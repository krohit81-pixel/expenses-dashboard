import "server-only";
import { cookies } from "next/headers";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";

export async function hasAtlasWorkAccess() {
  return verifyAccessToken((await cookies()).get(ACCESS_COOKIE_NAME)?.value);
}
