import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { MAX_IMAGE_BYTES, validatedImage } from "./images";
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
    throw new Error("Image host is not approved");
  return url;
}
/** Pinned DNS prevents rebinding. No redirects, cookies, auth or Referer.
 * Exact hosts must be approved separately; no email can expand that list.
 */
export async function downloadRemoteImage(value: string, hosts: string[]) {
  const url = approvedImageUrl(value, hosts);
  let timeout: ReturnType<typeof setTimeout>;
  const addresses = await Promise.race([
    lookup(url.hostname, { all: true }),
    new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Image DNS timeout")), 5000);
    }),
  ]).finally(() => clearTimeout(timeout));
  if (
    !addresses.length ||
    addresses.some((a) => !publicImageAddress(a.address))
  )
    throw new Error("Image address is not public");
  const address = addresses[0];
  return new Promise<ReturnType<typeof validatedImage>>((resolve, reject) => {
    const deadline = setTimeout(() => {
      req.destroy(new Error("Image timeout"));
    }, 5000);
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
        if (
          res.statusCode !== 200 ||
          !/^image\/(png|jpeg)(?:;|$)/i.test(
            String(res.headers["content-type"] ?? ""),
          ) ||
          Number(res.headers["content-length"] ?? 0) > MAX_IMAGE_BYTES
        ) {
          res.destroy();
          req.destroy(new Error("Unsupported image response"));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_IMAGE_BYTES) {
            res.destroy();
            req.destroy(new Error("Image size limit"));
          } else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => resolve(validatedImage(Buffer.concat(chunks))));
      },
    );
    req.on("error", reject);
    req.on("close", () => clearTimeout(deadline));
    req.end();
  });
}
