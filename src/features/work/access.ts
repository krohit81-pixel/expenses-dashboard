import "server-only";
import { cookies } from "next/headers";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import {
  createSignedToken,
  timingSafeStringEqual,
  verifySignedToken,
} from "@/lib/access-gate-core";
import { serverEnv } from "@/lib/env/server";

const workCookie = "atlas_work_access";
const signingKey = (session: string) =>
  serverEnv.APP_SESSION_SECRET + ":atlas-work-knowledge:" + session;
export const workConfigured = () =>
  Boolean(serverEnv.WORK_KNOWLEDGE_ACCESS_PASSWORD);

export async function workAccess() {
  const jar = await cookies();
  const session = jar.get(ACCESS_COOKIE_NAME)?.value;
  const atlas = Boolean(session && verifyAccessToken(session));
  return {
    atlas,
    work: Boolean(
      atlas &&
      session &&
      workConfigured() &&
      verifySignedToken(signingKey(session), jar.get(workCookie)?.value),
    ),
  };
}

export async function unlockWork(password: string) {
  const expected = serverEnv.WORK_KNOWLEDGE_ACCESS_PASSWORD;
  const jar = await cookies();
  const session = jar.get(ACCESS_COOKIE_NAME)?.value;
  if (
    !session ||
    !verifyAccessToken(session) ||
    !expected ||
    password.length > 512 ||
    !timingSafeStringEqual(signingKey(session), expected, password)
  )
    return false;
  jar.set(workCookie, createSignedToken(signingKey(session), 8 * 3600000), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/home/work",
    maxAge: 8 * 3600,
  });
  return true;
}

export async function lockWork() {
  (await cookies()).set(workCookie, "", {
    path: "/home/work",
    maxAge: 0,
    httpOnly: true,
  });
}
