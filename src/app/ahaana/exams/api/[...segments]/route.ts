import { type NextRequest } from "next/server";
import { examApi } from "@/features/exams/api";
export const runtime = "nodejs";
export const maxDuration = 60;
type Context = { params: Promise<{ segments: string[] }> };
async function handle(request: NextRequest, { params }: Context) {
  return examApi(request, (await params).segments, "student");
}
export { handle as GET, handle as POST, handle as PATCH };
