import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  model: vi.fn(),
  read: vi.fn(),
  search: vi.fn(),
  rpc: vi.fn(),
  send: vi.fn(),
  update: vi.fn(),
  env: {
    PERSONAL_ASSISTANT_CHAT_ID: "-123",
    PERSONAL_ASSISTANT_USER_ID: "321",
    GEMINI_API_KEY: "school-key",
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/server", () => ({ serverEnv: mocks.env }));
vi.mock("@/lib/ai/providers", () => ({ callGemini: mocks.model }));
vi.mock("@/lib/notifications/providers/telegram", () => ({
  telegramProvider: { send: mocks.send },
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    rpc: mocks.rpc,
    from: () => ({ update: mocks.update }),
  }),
}));
vi.mock("./mailbox", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mailbox")>()),
  searchInbox: mocks.search,
  readReferencedMail: mocks.read,
}));
import { handlePersonalAssistant } from "./assistant";
import { inboxRange } from "./intent";
import { redactMailText } from "./privacy";

const request = {
  chatId: "-123",
  userId: "321",
  messageId: 25,
  text: "Review today",
};
const ref = {
  mailbox: "Yahoo",
  uid: 7,
  uidValidity: "55",
  sender: "billing@example.test",
  subject: "Invoice",
  received: "2026-11-29T02:15:00.000Z",
};
const claim = (context: unknown[] = []) =>
  mocks.rpc.mockResolvedValue({
    data: { status: "claimed", preferences: [], context },
  });
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T04:00:00Z"));
  mocks.send.mockResolvedValue({ ok: true });
  mocks.update.mockImplementation(() => {
    const chain = {
      eq: vi.fn(),
      select: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { last_message_id: 25 } }),
    };
    chain.eq.mockReturnValue(chain);
    chain.select.mockReturnValue(chain);
    return chain;
  });
});
afterEach(() => vi.useRealTimers());

it("keeps unauthorized requests and the school window away from the model and mailboxes", async () => {
  await handlePersonalAssistant({ ...request, userId: "99" });
  await handlePersonalAssistant({ ...request, chatId: "-456" });
  expect(mocks.send).not.toHaveBeenCalled();
  vi.setSystemTime(new Date("2026-11-28T22:30:00Z"));
  await handlePersonalAssistant(request);
  expect(mocks.send.mock.calls[0][1].body).toContain("4:30 a.m. IST");
  for (const mock of [mocks.rpc, mocks.model, mocks.search, mocks.read])
    expect(mock).not.toHaveBeenCalled();
});
it("does not replay a claimed request", async () => {
  mocks.rpc.mockResolvedValue({ data: { status: "duplicate" } });
  await handlePersonalAssistant(request);
  expect(mocks.model).not.toHaveBeenCalled();
  expect(mocks.search).not.toHaveBeenCalled();
});
it("records a Gemini 429 without retrying and honors the persisted cooldown", async () => {
  claim();
  mocks.model.mockRejectedValueOnce(
    new Error("Gemini API returned 429: quota exceeded"),
  );
  await handlePersonalAssistant(request);
  expect(mocks.model).toHaveBeenCalledTimes(1);
  expect(mocks.search).not.toHaveBeenCalled();
  expect(mocks.update.mock.calls[0][0]).toMatchObject({
    quota_until: "2026-11-29T05:00:00.000Z",
  });
  expect(mocks.send.mock.calls[0][1].body).toContain("pauses for an hour");
  mocks.rpc.mockResolvedValue({ data: { status: "quota_cooldown" } });
  await handlePersonalAssistant({ ...request, messageId: 26 });
  expect(mocks.model).toHaveBeenCalledTimes(1);
});
it("reports partial mailbox coverage and grounds a deadline in the returned email", async () => {
  claim();
  mocks.model
    .mockResolvedValueOnce(
      JSON.stringify({
        kind: "search",
        from: "2026-11-29",
        through: "2026-11-29",
      }),
    )
    .mockResolvedValueOnce(
      JSON.stringify({
        items: [
          {
            id: 1,
            category: "Action required",
            summary: "Pay the invoice.",
            deadlineQuote: "Payment due by 5 December.",
          },
        ],
      }),
    );
  mocks.search.mockImplementation(async (mailbox) => {
    if (mailbox === "Gmail") throw Error("unavailable");
    return { mailbox, total: 1, refs: [ref], limited: false };
  });
  mocks.read.mockResolvedValue({
    ref,
    text: "Payment due by 5 December.",
    attachments: [],
  });
  await handlePersonalAssistant(request);
  expect(mocks.search).toHaveBeenCalledTimes(2);
  expect(mocks.model.mock.calls.every(([key]) => key === "school-key")).toBe(
    true,
  );
  const body = mocks.send.mock.calls.map((call) => call[1].body).join("");
  expect(body).toContain("Yahoo checked");
  expect(body).toContain("Gmail unavailable");
  expect(body).toContain("Deadline: Payment due by 5 December.");
  expect(mocks.update.mock.calls[0][0].context).toEqual([ref]);
});
it("uses the selected follow-up email, keeps list order, and produces a draft only", async () => {
  const second = { ...ref, uid: 8, subject: "Reply requested", active: true };
  claim([ref, second]);
  mocks.model
    .mockResolvedValueOnce('{"kind":"draft","email":null}')
    .mockResolvedValueOnce('{"answer":"Thanks, I received your note."}');
  mocks.read.mockResolvedValue({
    ref: second,
    text: "Can you confirm receipt?",
    attachments: [],
  });
  await handlePersonalAssistant({ ...request, text: "Draft a short reply" });
  expect(mocks.read).toHaveBeenCalledWith(second, undefined);
  expect(mocks.send.mock.calls[0][1].body).toContain("Draft reply");
  expect(
    mocks.update.mock.calls[0][0].context.map((x: { uid: number }) => x.uid),
  ).toEqual([7, 8]);
});
it("persists explicit preferences without using the model or accessing email", async () => {
  claim();
  await handlePersonalAssistant({
    ...request,
    text: "Remember: deadlines from school are important",
  });
  expect(mocks.update.mock.calls[0][0].preferences).toEqual([
    "deadlines from school are important",
  ]);
  expect(mocks.model).not.toHaveBeenCalled();
  expect(mocks.search).not.toHaveBeenCalled();
});
it("uses exact IST boundaries and masks split-line secrets and financial numbers", () => {
  const range = inboxRange("2026-11-28", "2026-11-28", new Date());
  expect(range?.start.toISOString()).toBe("2026-11-27T18:30:00.000Z");
  expect(range?.end.toISOString()).toBe("2026-11-28T18:30:00.000Z");
  expect(inboxRange("2026-11-31", "2026-11-31", new Date())).toBeUndefined();
  expect(
    redactMailText(
      "Your OTP:\n123456\nCard number: 4111 1111 1111 1111\nPay by 5 Dec.",
    ),
  ).not.toMatch(/123456|4111/);
});
