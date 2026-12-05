import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  send: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    PERSONAL_ASSISTANT_CHAT_ID: "-123",
    PERSONAL_ASSISTANT_USER_ID: "321",
    PA_REMINDER_DISPATCH_SECRET: "fixture",
  },
}));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("@/lib/notifications/providers/telegram", () => ({
  telegramProvider: { isConfigured: () => true, send: mocks.send },
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    rpc: mocks.rpc,
    from: () => ({ update: mocks.update }),
  }),
}));
import {
  deliverAssistantReminders,
  scheduleAssistantReminder,
} from "./reminders";

beforeEach(() => {
  vi.resetAllMocks();
  const chain = {
    eq: mocks.eq,
    then: (resolve: (value: { error: null }) => unknown) =>
      Promise.resolve({ error: null }).then(resolve),
  };
  mocks.eq.mockReturnValue(chain);
  mocks.update.mockReturnValue(chain);
});

it("confirms only a persisted reminder and suppresses a duplicate webhook", async () => {
  const input = { chatId: "-123", userId: "321", messageId: 101 };
  const reminder = {
    dueAt: new Date("2026-12-05T23:10:00Z"),
    message: "collect the glasses",
  };
  mocks.rpc
    .mockResolvedValueOnce({ data: "scheduled" })
    .mockResolvedValueOnce({ data: "duplicate" });
  expect(await scheduleAssistantReminder(input, reminder)).toMatch(
    /4:40 am.*IST/,
  );
  expect(mocks.rpc).toHaveBeenCalledWith("enqueue_pa_reminder", {
    p_user_id: "owner",
    p_chat_id: "-123",
    p_telegram_user_id: "321",
    p_message_id: 101,
    p_message: "collect the glasses",
    p_due_at: "2026-12-05T23:10:00.000Z",
  });
  expect(await scheduleAssistantReminder(input, reminder)).toBeNull();
  expect(mocks.send).not.toHaveBeenCalled();
});

it("sends only claimed reminders to the configured chat and records uncertain outcomes separately", async () => {
  mocks.rpc
    .mockResolvedValueOnce({
      data: [{ id: "first", message: "collect the glasses" }],
    })
    .mockResolvedValueOnce({
      data: [{ id: "second", message: "make the call" }],
    })
    .mockResolvedValue({ data: [] });
  mocks.send
    .mockResolvedValueOnce({ ok: true, providerMessageId: "402" })
    .mockRejectedValueOnce(new Error("unknown outcome"));
  expect(await deliverAssistantReminders()).toEqual({
    sent: 1,
    failed: 0,
    uncertain: 1,
  });
  expect(mocks.rpc).toHaveBeenCalledWith("claim_pa_reminder", {
    p_user_id: "owner",
    p_chat_id: "-123",
    p_telegram_user_id: "321",
  });
  expect(mocks.send).toHaveBeenCalledWith("-123", {
    title: "Atlas Reminder",
    body: "collect the glasses",
  });
  expect(mocks.update).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ status: "sent", provider_message_id: "402" }),
  );
  expect(mocks.update).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ status: "uncertain", provider_message_id: null }),
  );
  expect(await deliverAssistantReminders()).toEqual({
    sent: 0,
    failed: 0,
    uncertain: 0,
  });
  expect(mocks.send).toHaveBeenCalledTimes(2);
});
