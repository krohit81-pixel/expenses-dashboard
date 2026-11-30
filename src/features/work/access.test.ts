import { expect, it, vi } from "vitest";
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: jar.get(name) }),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    APP_SESSION_SECRET: "fixture-parent-session-signing-secret",
    WORK_KNOWLEDGE_ACCESS_PASSWORD: "separate-work-fixture-secret",
  },
}));
import { createSignedToken } from "@/lib/access-gate-core";
import { unlockWork, workAccess } from "./access";
it("requires both independent gates and binds Work to the current Atlas session", async () => {
  jar.clear();
  jar.set(
    "ahaana_access",
    createSignedToken("fixture-parent-session-signing-secret:ahaana-gate"),
  );
  expect(await unlockWork("separate-work-fixture-secret")).toBe(false);
  jar.set(
    "app_access",
    createSignedToken("fixture-parent-session-signing-secret", 250000),
  );
  expect(await workAccess()).toEqual({ atlas: true, work: false });
  expect(await unlockWork("separate-work-fixture-secret")).toBe(true);
  expect(await workAccess()).toEqual({ atlas: true, work: true });
  jar.set(
    "app_access",
    createSignedToken("fixture-parent-session-signing-secret", 300000),
  );
  expect(await workAccess()).toEqual({ atlas: true, work: false });
});
