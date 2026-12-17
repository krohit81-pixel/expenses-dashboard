import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("server-only", () => ({}));
const { env, hourly, daily } = vi.hoisted(() => ({
  env: {
    PA_REMINDER_DISPATCH_SECRET: "fixture-dispatch-secret",
    APP_SESSION_SECRET: "test-session-secret",
  },
  hourly: vi.fn(async () => ({ sent: 0, failed: 0 })),
  daily: vi.fn(async (_date: string) => ({ sent: 0, failed: 0 })),
}));
vi.mock("@/lib/env/server", () => ({ serverEnv: env }));
vi.mock("@/services/ReminderService", () => ({
  runHourlyReminders: hourly,
  runReminders: daily,
}));

const secret = createHmac("sha256", env.PA_REMINDER_DISPATCH_SECRET)
  .update("atlas-calendar-reminders")
  .digest("hex");
function request(cadence: string, token = secret) {
  return new NextRequest(
    `https://atlas.example/api/cron/calendar-reminders?cadence=${cadence}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    },
  );
}

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("Calendar reminder dispatch", () => {
  it("requires the Calendar-specific credential and a known cadence", async () => {
    expect(
      (await POST(request("hourly", env.PA_REMINDER_DISPATCH_SECRET))).status,
    ).toBe(401);
    expect((await POST(request("unknown"))).status).toBe(400);
    expect(hourly).not.toHaveBeenCalled();
    expect(daily).not.toHaveBeenCalled();
  });

  it("runs hourly reminders and reports delivery errors", async () => {
    hourly.mockResolvedValueOnce({ sent: 0, failed: 1 });
    expect((await POST(request("hourly"))).status).toBe(503);
    expect(hourly).toHaveBeenCalledOnce();
  });

  it("uses today's India date for day-based reminders", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T22:00:00Z"));
    expect((await POST(request("daily"))).status).toBe(200);
    expect(daily).toHaveBeenCalledWith("2026-12-18");
  });
});
