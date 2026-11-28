import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import {
  originalSchoolImage,
  originalSchoolImageCatalog,
} from "@/lib/school-mail/original-image";
import { SCHOOL_MAIL_LIMITS as limits } from "@/lib/school-mail/limits";

export const runtime = "nodejs";
export const maxDuration = 120;
const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; sandbox",
};
export async function GET(request: NextRequest) {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE_NAME)?.value))
    return NextResponse.json(
      { error: "Sign in to Atlas first." },
      { status: 401, headers: privateHeaders },
    );
  const query = request.nextUrl.searchParams;
  const digest = query.get("digest") ?? "";
  const provider = query.get("provider"),
    day = query.get("day") ?? "",
    messageId = query.get("message") ?? "",
    image = Number(query.get("image"));
  if (query.get("catalog") === "1") {
    if (
      !["gmail", "yahoo"].includes(provider ?? "") ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day)
    )
      return NextResponse.json(
        { error: "Choose a configured inbox and date." },
        { status: 400, headers: privateHeaders },
      );
    try {
      return NextResponse.json(
        await originalSchoolImageCatalog({
          provider: provider as "gmail" | "yahoo",
          day,
        }),
        { headers: privateHeaders },
      );
    } catch {
      return NextResponse.json(
        { error: "Could not inspect the school images." },
        { status: 503, headers: privateHeaders },
      );
    }
  }
  if (
    !["gmail", "yahoo"].includes(provider ?? "") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !messageId ||
    messageId.length > 512 ||
    !Number.isInteger(image) ||
    image < 1 ||
    image > limits.imagesPerEmail ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    return NextResponse.json(
      { error: "Choose a valid school email image." },
      { status: 400, headers: privateHeaders },
    );
  try {
    const original = await originalSchoolImage({
      provider: provider as "gmail" | "yahoo",
      day,
      messageId,
      image,
      digest,
    });
    if (!original)
      return NextResponse.json(
        { error: "The original image is not available." },
        { status: 404, headers: privateHeaders },
      );
    const bytes = Buffer.from(original.data, "base64");
    if (
      bytes.length > limits.imageBytes ||
      !["image/png", "image/jpeg"].includes(original.mediaType)
    )
      throw new Error("Invalid original");
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...privateHeaders,
        "Content-Type": original.mediaType,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `inline; filename="school-image-${image}.${original.mediaType === "image/png" ? "png" : "jpg"}"`,
        "X-Atlas-Image-Width": String(original.width ?? 0),
        "X-Atlas-Image-Height": String(original.height ?? 0),
        "X-Atlas-Mime-Bytes": String(original.mimeBytes ?? 0),
      },
    });
  } catch {
    return NextResponse.json(
      {
        error:
          "Could not retrieve this school email image. Check the email connection and selected date.",
      },
      { status: 503, headers: privateHeaders },
    );
  }
}
