import { type NextRequest } from "next/server";
import { z } from "zod";
import { getAccessProfile } from "@/lib/access-gate";
import { weeklyPrioritiesImage } from "@/features/home/weekly-priorities";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: NextRequest) {
  if ((await getAccessProfile()) !== "full") {
    return new Response(null, { status: 401, headers });
  }

  const week = z.iso.date().safeParse(request.nextUrl.searchParams.get("week"));
  if (!week.success) return new Response(null, { status: 400, headers });

  try {
    const image = await weeklyPrioritiesImage(week.data);
    if (!image) return new Response(null, { status: 404, headers });
    return new Response(image, {
      headers: { ...headers, "Content-Type": "image/jpeg" },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
