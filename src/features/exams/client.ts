import type { Metadata } from "./model";
export const studentApi = "/ahaana/exams/api";
export const parentApi = "/api/education/exams";
export const libraryPath = "/ahaana/exams";
export async function requestJson<T>(
  url: string,
  method = "GET",
  value?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    ...(value !== undefined
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(value),
        }
      : {}),
  });
  const payload = response.headers
    .get("content-type")
    ?.includes("application/json")
    ? await response.json()
    : null;
  if (!response.ok || !payload)
    throw new Error(
      payload?.error || "Sign in again or check your connection.",
    );
  return payload;
}
export async function uploadBlob<T>(
  endpoint: string,
  blob: Blob,
  path: string,
  metadata?: Metadata,
  sourceCollection?: string,
) {
  const type =
    blob.type || (/\.pdf$/i.test(path) ? "application/pdf" : "text/plain");
  const file = { path, size: blob.size, type };
  const { ticket, url } = await requestJson<{ ticket: string; url: string }>(
    endpoint + "/ticket",
    "POST",
    file,
  );
  const form = new FormData();
  form.append("cacheControl", "0");
  form.append("", blob);
  const upload = await fetch(url, { method: "PUT", body: form });
  if (!upload.ok) throw new Error("Upload to private storage failed.");
  return requestJson<T>(endpoint + "/finish", "POST", {
    ...file,
    ticket,
    metadata,
    sourceCollection,
  });
}
