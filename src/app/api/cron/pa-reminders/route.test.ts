import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

const { deliver, assistant } = vi.hoisted(() => ({
  deliver: vi.fn(),
  assistant: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/personal-assistant/reminders", () => ({
  deliverAssistantReminders: assistant,
}));
vi.mock("@/lib/personal-assistant/weekly-infographic", () => ({
  deliverWeeklyInfographic: deliver,
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    CRON_SECRET: "other-cron",
    PA_REMINDER_DISPATCH_SECRET: "fixture-pa-secret",
    APP_SESSION_SECRET: "fixture-app-key",
  },
}));
import { POST } from "./route";

it("only accepts the dedicated scheduler credential and only dispatches the household infographic", async () => {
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
  deliver.mockResolvedValue({ status: "sent" });
  const response = await POST(
    new NextRequest(url, {
      headers: { authorization: "Bearer fixture-pa-secret" },
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "sent" });
  expect(deliver).toHaveBeenCalledOnce();
  expect(assistant).not.toHaveBeenCalled();
});
