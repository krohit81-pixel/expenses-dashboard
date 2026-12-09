"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  ACCESS_COOKIE_NAME,
  createAccessToken,
  isSharedAccessPage,
  matchAccessPassword,
} from "@/lib/access-gate";

export interface AccessGateFormState {
  error?: string;
}

export async function submitAccessPasswordAction(
  _prevState: AccessGateFormState,
  formData: FormData,
): Promise<AccessGateFormState> {
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/home");

  const profile = matchAccessPassword(password);
  if (!profile) {
    return { error: "Incorrect password." };
  }

  const cookieStore = await cookies();
  cookieStore.set(ACCESS_COOKIE_NAME, createAccessToken(profile), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days, matches the token's own expiry
  });

  const base = "https://atlas.invalid";
  const destination = URL.canParse(next, base) ? new URL(next, base) : null;
  if (
    destination?.origin === base &&
    next.startsWith("/") &&
    !destination.pathname.startsWith("//")
  ) {
    if (profile === "full" || isSharedAccessPage(destination.pathname)) {
      redirect(destination.pathname + destination.search + destination.hash);
    }
  }

  redirect(profile === "shared" ? "/calendar" : "/home");
}

export async function logoutAction(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ACCESS_COOKIE_NAME);
  redirect("/login");
}
