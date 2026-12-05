import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

const deliver = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/personal-assistant/reminders", () => ({
  deliverAssistantReminders: deliver,
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    CRON_SECRET: "other-cron",
    PA_REMINDER_DISPATCH_SECRET: "fixture-pa-secret",
    APP_SESSION_SECRET: "fixture-app-key",
  },
}));
import { POST } from "./route";

it("only accepts the dedicated scheduler credential before dispatching reminders", async () => {
  const url = "https://atlas.example.test/api/cron/pa-reminders";
  expect((await POST(new NextRequest(url))).status).toBe(401);
  expect(
    (
      await POST(
        new NextRequest(url, {
          headers: { authorization: "Bearer other-cron" },
        }),
      )
    ).status,
  ).toBe(401);
  expect(deliver).not.toHaveBeenCalled();
  deliver.mockResolvedValue({ sent: 1, failed: 0, uncertain: 0 });
  const response = await POST(
    new NextRequest(url, {
      headers: { authorization: "Bearer fixture-pa-secret" },
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ sent: 1, failed: 0, uncertain: 0 });
  expect(deliver).toHaveBeenCalledOnce();
});
