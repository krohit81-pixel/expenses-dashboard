import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
const run = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/features/work/daily-digest", () => ({ runDailyWorkDigest: run }));
vi.mock("@/lib/env/server", () => ({
  serverEnv: { CRON_SECRET: "fixture", APP_SESSION_SECRET: "fixture-key" },
}));
import { GET } from "./route";

it("blocks unsigned calls and accepts the existing Vercel cron credential", async () => {
  const endpoint = "https://atlas.example.test/api/cron/work-priorities";
  expect((await GET(new NextRequest(endpoint))).status).toBe(401);
  expect(run).not.toHaveBeenCalled();
  run.mockResolvedValue({ status: "sent" });
  expect(
    (
      await GET(
        new NextRequest(endpoint, {
          headers: { authorization: "Bearer fixture" },
        }),
      )
    ).status,
  ).toBe(200);
  expect(run).toHaveBeenCalledOnce();
});
