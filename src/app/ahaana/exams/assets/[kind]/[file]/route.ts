import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type NextRequest } from "next/server";
import {
  AHAANA_ACCESS_COOKIE_NAME,
  verifyAhaanaAccessToken,
} from "@/lib/ahaana-gate";

const assets = new Set(["standard_fonts", "cmaps", "wasm", "iccs"]);
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ kind: string; file: string }> },
) {
  if (
    !verifyAhaanaAccessToken(
      request.cookies.get(AHAANA_ACCESS_COOKIE_NAME)?.value,
    )
  )
    return new Response(null, { status: 401 });
  const { kind, file } = await params;
  if (
    !assets.has(kind) ||
    !/^[a-z0-9_-]+\.(?:bcmap|pfb|ttf|otf|wasm|icc|js)$/i.test(file)
  )
    return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(
      join(process.cwd(), "node_modules", "pdfjs-dist", kind, file),
    );
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": file.endsWith(".wasm")
          ? "application/wasm"
          : file.endsWith(".js")
            ? "text/javascript"
            : "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
