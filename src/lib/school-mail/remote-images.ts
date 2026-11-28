import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { MAX_IMAGE_BYTES, validatedImage } from "./images";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(address, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [address, prefix] of [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const)
  blocked.addSubnet(address, prefix, "ipv6");
export function publicImageAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4
    ? !blocked.check(address, "ipv4")
    : family === 6 &&
        globalV6.check(address, "ipv6") &&
        !blocked.check(address, "ipv6");
}
export class ImageRetrievalError extends Error {}
export function approvedImageUrl(value: string, hosts: string[]): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    isIP(url.hostname) ||
    !hosts.includes(url.hostname.toLowerCase())
  )
    throw new ImageRetrievalError(
      `Image host ${url.hostname} is not approved in SCHOOL_MAIL_IMAGE_HOSTS`,
    );
  return url;
}
/** Pinned DNS prevents rebinding. Redirects require the same explicit host
 * approvals and public-address checks at every hop. No cookies/auth/Referer.
 * Exact hosts must be approved separately; no email can expand that list.
 */
export async function downloadRemoteImage(
  value: string,
  hosts: string[],
  options: {
    maxBytes?: number;
    deadlineAt?: number;
    onBytes?: (bytes: number) => void;
  } = {},
  redirects = 0,
): Promise<ReturnType<typeof validatedImage>> {
  const deadlineAt = options.deadlineAt ?? Date.now() + limits.remoteImageMs;
  const maxBytes = Math.min(
    options.maxBytes ?? MAX_IMAGE_BYTES,
    MAX_IMAGE_BYTES,
  );
  if (Date.now() >= deadlineAt || maxBytes <= 0)
    throw new ImageRetrievalError(
      "Image retrieval time or byte budget reached",
    );
  const url = approvedImageUrl(value, hosts);
  let timeout: ReturnType<typeof setTimeout>;
  const addresses = await Promise.race([
    lookup(url.hostname, { all: true }),
    new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(
        () => reject(new Error("Image DNS timeout")),
        Math.min(5000, Math.max(1, deadlineAt - Date.now())),
      );
    }),
  ]).finally(() => clearTimeout(timeout));
  if (
    !addresses.length ||
    addresses.some((a) => !publicImageAddress(a.address))
  )
    throw new Error("Image address is not public");
  const address =
    addresses.find((address) => address.family === 4) ?? addresses[0];
  const result = await new Promise<
    ReturnType<typeof validatedImage> | { redirect: string }
  >((resolve, reject) => {
    let settled = false;
    function finish(
      error: Error | null,
      image: ReturnType<typeof validatedImage> | { redirect: string } = null,
    ) {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve(image);
    }
    const req = request(
      url,
      {
        method: "GET",
        agent: false,
        family: address.family,
        headers: { Accept: "image/png,image/jpeg" },
        lookup: (_host, _options, callback) =>
          callback(null, address.address, address.family),
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0)) {
          if (!res.headers.location)
            finish(
              new ImageRetrievalError("Image redirect has no destination"),
            );
          else {
            try {
              finish(null, {
                redirect: new URL(res.headers.location, url).href,
              });
            } catch {
              finish(
                new ImageRetrievalError(
                  "Image redirect has an invalid destination",
                ),
              );
            }
          }
          res.destroy();
          req.destroy();
          return;
        }
        if (
          res.statusCode !== 200 ||
          !/^image\/(png|jpeg)(?:;|$)/i.test(
            String(res.headers["content-type"] ?? ""),
          ) ||
          Number(res.headers["content-length"] ?? 0) > maxBytes
        ) {
          // Reject before destroying the socket: already-closed requests need
          // not emit another error event in response to destroy(error).
          finish(
            new ImageRetrievalError(
              `Image host ${url.hostname} returned HTTP ${res.statusCode}; type ${String(res.headers["content-type"] ?? "unknown").match(/^[a-z0-9.+-]+\/[a-z0-9.+-]+/i)?.[0] ?? "unknown"}`,
            ),
          );
          res.destroy();
          req.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          options.onBytes?.(chunk.length);
          size += chunk.length;
          if (size > maxBytes) {
            finish(new Error("Image size limit"));
            res.destroy();
            req.destroy();
          } else chunks.push(chunk);
        });
        res.once("error", (error) => finish(error));
        res.once("aborted", () =>
          finish(new Error("Image stream interrupted")),
        );
        res.once("end", () =>
          finish(null, validatedImage(Buffer.concat(chunks))),
        );
      },
    );
    const deadline = setTimeout(
      () => {
        finish(new Error("Image timeout"));
        req.destroy();
      },
      Math.max(1, deadlineAt - Date.now()),
    );
    req.once("error", (error) => finish(error));
    req.once("close", () =>
      finish(new Error("Image connection closed before completion")),
    );
    req.end();
  });
  if (result && "redirect" in result) {
    if (redirects >= 2)
      throw new ImageRetrievalError("Image redirect limit reached");
    return downloadRemoteImage(
      result.redirect,
      hosts,
      { maxBytes, deadlineAt, onBytes: options.onBytes },
      redirects + 1,
    );
  }
  if (!result)
    throw new ImageRetrievalError(
      "Image bytes could not be decoded within the image limits",
    );
  return result;
}
