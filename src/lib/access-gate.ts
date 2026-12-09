import "server-only";

import { cookies } from "next/headers";

import { serverEnv } from "@/lib/env/server";
import {
  createSignedToken,
  deriveAccessKey,
  timingSafeStringEqual,
  verifySignedToken,
} from "@/lib/access-gate-core";

export const ACCESS_COOKIE_NAME = "app_access";
export type AccessProfile = "full" | "shared";

export function isSharedAccessPage(pathname: string): boolean {
  return pathname === "/calendar" || pathname === "/travel";
}

function matches(expected: string, submitted: string): boolean {
  return timingSafeStringEqual(
    serverEnv.APP_SESSION_SECRET,
    expected,
    submitted,
  );
}

function sharedPassword(): string | undefined {
  const password = serverEnv.APP_SHARED_ACCESS_PASSWORD;
  if (password?.trim() && !matches(serverEnv.APP_ACCESS_PASSWORD, password)) {
    return password;
  }
}

export function matchAccessPassword(submitted: string): AccessProfile | null {
  if (matches(serverEnv.APP_ACCESS_PASSWORD, submitted)) return "full";
  const password = sharedPassword();
  return password && matches(password, submitted) ? "shared" : null;
}

function sharedSessionKey() {
  const password = sharedPassword();
  return (
    password &&
    deriveAccessKey(serverEnv.APP_SESSION_SECRET, "shared-session", password)
  );
}

/** Full access retains the original signing key so existing sessions still work. */
export function createAccessToken(profile: AccessProfile): string {
  const key =
    profile === "full" ? serverEnv.APP_SESSION_SECRET : sharedSessionKey();
  if (!key) throw new Error("Shared access is disabled");
  return createSignedToken(key);
}

export function verifyAccessToken(token: string | undefined): boolean {
  return verifySignedToken(serverEnv.APP_SESSION_SECRET, token);
}

export function resolveAccessProfile(
  token: string | undefined,
): AccessProfile | null {
  if (verifyAccessToken(token)) return "full";
  const key = sharedSessionKey();
  return key && verifySignedToken(key, token) ? "shared" : null;
}

export async function getAccessProfile(): Promise<AccessProfile | null> {
  return resolveAccessProfile((await cookies()).get(ACCESS_COOKIE_NAME)?.value);
}

export function calendarFeedKey(profile: AccessProfile): string | undefined {
  const password =
    profile === "full" ? serverEnv.APP_ACCESS_PASSWORD : sharedPassword();
  return (
    password &&
    deriveAccessKey(serverEnv.APP_SESSION_SECRET, "calendar-feed", password)
  );
}

export function verifyCalendarFeedKey(key: string | null): boolean {
  if (!key) return false;
  return (["full", "shared"] as const).some((profile) => {
    const expected = calendarFeedKey(profile);
    return !!expected && matches(expected, key);
  });
}
