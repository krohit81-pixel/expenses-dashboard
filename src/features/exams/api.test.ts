import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSignedToken } from "@/lib/access-gate-core";
const state = vi.hoisted(() => ({
  tokens: new Map<string, string>(),
  db: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: state.tokens.get(name) }),
  }),
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: { APP_SESSION_SECRET: "fixture" },
}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: state.db }));
import { examApi } from "./api";

const origin = "https://atlas.example.test";
const documentId = "58bd8154-6f7c-4e40-91c2-3c51a22e3788";
beforeEach(() => {
  state.tokens.clear();
  vi.clearAllMocks();
});

it("student and parent cookies cannot access the other audience's APIs", async () => {
  const api = new NextRequest(origin + "/resource");
  expect(
    (await examApi(api, ["documents", documentId], "student")).status,
  ).toBe(401);
  state.tokens.set("ahaana_access", createSignedToken("fixture:ahaana-gate"));
  expect((await examApi(api, ["library"], "parent")).status).toBe(401);
  state.tokens.clear();
  state.tokens.set("app_access", createSignedToken("fixture"));
  expect((await examApi(api, ["library"], "student")).status).toBe(401);
  expect(state.db).not.toHaveBeenCalled();
});

it("rejects cross-origin changes and student use of parent upload operations", async () => {
  state.tokens.set("ahaana_access", createSignedToken("fixture:ahaana-gate"));
  const foreign = new NextRequest(origin + "/resource", {
    method: "POST",
    headers: { origin: "https://foreign.example.test" },
  });
  expect((await examApi(foreign, ["attempts"], "student")).status).toBe(403);
  const same = new NextRequest(origin + "/resource", {
    method: "POST",
    headers: { origin },
  });
  expect((await examApi(same, ["upload", "ticket"], "student")).status).toBe(
    404,
  );
});
