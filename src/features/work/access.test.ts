import { expect, it, vi } from "vitest";
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => ({ value: jar.get(name) }) }),
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: { APP_SESSION_SECRET: "fixture-parent-session-signing-secret" },
}));
import { createSignedToken } from "@/lib/access-gate-core";
import { hasAtlasWorkAccess } from "./access";

it("admits the existing Atlas session and rejects anonymous and Ahaana sessions", async () => {
  jar.clear();
  const ahaana = createSignedToken(
    "fixture-parent-session-signing-secret:ahaana-gate",
  );
  expect(await hasAtlasWorkAccess()).toBe(false);
  jar.set("ahaana_access", ahaana);
  expect(await hasAtlasWorkAccess()).toBe(false);
  jar.set("app_access", ahaana);
  expect(await hasAtlasWorkAccess()).toBe(false);
  jar.set(
    "app_access",
    createSignedToken("fixture-parent-session-signing-secret"),
  );
  expect(await hasAtlasWorkAccess()).toBe(true);
});
