import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  model: vi.fn(),
  atlas: vi.fn(),
  work: vi.fn(),
  scheduleReminder: vi.fn(),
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
  readInboxBodies: async (_: string, refs: unknown[]) =>
    new Map(
      await Promise.all(
        refs.map(async (ref) => [ref, await mocks.read(ref)] as const),
      ),
    ),
}));
vi.mock("./atlas-data", () => ({ readAtlas: mocks.atlas }));
vi.mock("./reminders", () => ({
  scheduleAssistantReminder: mocks.scheduleReminder,
}));
vi.mock("@/features/work/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/work/store")>()),
  readWork: mocks.work,
}));
import {
  generateFiveDayPriorities,
  handlePersonalAssistant,
} from "./assistant";
import { inboxRange } from "./intent";
import { redactMailText } from "./privacy";
import { topPriorityLimit } from "./top-priorities";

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
  for (const mock of [
    mocks.rpc,
    mocks.model,
    mocks.search,
    mocks.read,
    mocks.atlas,
    mocks.work,
  ])
    expect(mock).not.toHaveBeenCalled();
});
it("schedules a timed request only from the authorized user and uses Telegram's send date in IST", async () => {
  vi.setSystemTime(new Date("2026-12-05T22:05:00Z")); // 3:35 a.m. IST on Dec 6
  const reminder = {
    ...request,
    sentAt: new Date("2026-12-05T18:28:00Z"),
    text: "Send me message at 4:40 am tomorrow morning to collect the glasses from the car.",
  };
  await handlePersonalAssistant({ ...reminder, userId: "99" });
  await handlePersonalAssistant({ ...reminder, chatId: "-456" });
  expect(mocks.scheduleReminder).not.toHaveBeenCalled();
  mocks.scheduleReminder.mockResolvedValue("Reminder queued.");

  await handlePersonalAssistant(reminder);

  expect(mocks.scheduleReminder).toHaveBeenCalledExactlyOnceWith(reminder, {
    dueAt: new Date("2026-12-05T23:10:00Z"),
    message: "collect the glasses from the car.",
  });
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.model).not.toHaveBeenCalled();
  expect(mocks.send).toHaveBeenCalledWith("-123", {
    title: "Atlas Assistant",
    body: "Reminder queued.",
  });
});

it("asks for a clear date and time without scheduling incomplete or past reminders", async () => {
  for (const text of [
    "Remind me tomorrow to call",
    "Remind me on 2026-11-31 at 16:00 to call",
    "Remind me today at 04:40 to call",
  ])
    await handlePersonalAssistant({ ...request, text });
  expect(mocks.scheduleReminder).not.toHaveBeenCalled();
  expect(mocks.send).toHaveBeenCalledTimes(3);
  expect(mocks.model).not.toHaveBeenCalled();
});

it("answers today's top three from card statements, school and Mizuho without ledger rows or Gemini", async () => {
  claim();
  vi.setSystemTime(new Date("2026-11-30T23:00:00Z")); // Dec 1 in India
  mocks.atlas.mockImplementation(async ({ tool }) => ({
    items:
      {
        cards: [
          {
            label: "Example Bank card",
            date: "2026-12-03",
            detail: "INR 2500.00 · Statement due",
            statementAmount: "₹2,500.00",
          },
          {
            label: "Later card",
            date: "2026-12-07",
            detail: "INR 800.00 · Statement due",
          },
        ],
        school: [
          {
            attention: "action",
            date: "2026-12-01",
            detail: "Return Class 8B consent form on 1 December 2026.",
            source: "School Mails digest · 1 Dec 2026",
          },
          {
            attention: "upcoming",
            detail: "Event with unclear date",
            source: "School Mails digest",
          },
          {
            attention: "action",
            date: "2026-11-29",
            detail: "Old school deadline",
            source: "School Mails digest",
          },
        ],
        calendar: [
          {
            label: "Optional event",
            date: "2026-12-01",
            detail: "1 Dec 2026",
            source: "Atlas calendar",
          },
        ],
      }[tool as "cards" | "school" | "calendar"] ?? [],
    notes: [
      "Earlier retained notices were included because they may announce upcoming dates.",
    ],
  }));
  mocks.work.mockResolvedValue({
    total: 3,
    records: [
      {
        title: "Completed Mizuho task",
        status: "completed",
        as_of: "2026-12-01",
        priority: 1,
        details: {},
      },
      {
        title: "Old speculative work item",
        status: "needs_review",
        as_of: "2026-11-01",
        priority: 1,
        details: {},
      },
      {
        title: "Confirm the stakeholder follow-up",
        status: "needs_review",
        as_of: "2026-12-01",
        priority: 2,
        details: {},
      },
    ],
  });

  await handlePersonalAssistant({
    ...request,
    text: "what is my top 3 priorities for today",
  });

  expect(mocks.atlas.mock.calls.map(([query]) => query.tool)).toEqual([
    "cards",
    "school",
    "calendar",
  ]);
  expect(mocks.atlas).toHaveBeenCalledWith(
    {
      tool: "cards",
      from: "2026-12-01",
      through: "2026-12-05",
      mode: "upcoming",
    },
    expect.any(Date),
  );
  expect(mocks.work).toHaveBeenCalledWith("actions", { limit: 60 });
  expect(mocks.model).not.toHaveBeenCalled();
  expect(mocks.search).not.toHaveBeenCalled();
  expect(mocks.send).toHaveBeenCalledTimes(1);
  expect(mocks.send.mock.calls[0][1].body).toBe(
    [
      "Today’s priorities · 1 Dec",
      "1. Return Class 8B consent form on 1 December 2026.\nSchool Mails digest · 1 Dec 2026",
      "2. Example Bank card\nStatement due 3 Dec · ₹2,500.00 · Atlas Cards",
      "3. Confirm the stakeholder follow-up\nMizuho · Needs confirmation · 1 Dec update",
    ].join("\n\n"),
  );
});

it("ranks only calendar events where Rohit is tagged in the daily priorities reply", async () => {
  claim();
  const events = [
    { label: "Untagged appointment", time: "06:00", calendarPeople: [] },
    {
      label: "Another attendee",
      time: "07:00",
      calendarPeople: ["Rohit Sharma"],
    },
    { label: "Calculus", time: "08:00", calendarPeople: ["Rohana"] },
    {
      label: "Shared appointment",
      time: "09:00",
      calendarPeople: ["Rohana", " Rohit  Kohli "],
    },
    { label: "Dentist", time: "10:00", calendarPeople: ["Rohit"] },
  ];
  mocks.atlas.mockImplementation(async ({ tool }) => ({
    items:
      tool === "calendar"
        ? events.map((event) => ({
            ...event,
            date: "2026-11-29",
            detail: `${event.time} IST`,
            source: "Atlas recurring calendar",
          }))
        : [],
    notes: [],
  }));
  mocks.work.mockResolvedValue({ total: 0, records: [] });

  await handlePersonalAssistant({
    ...request,
    text: "What is my top 3 priorities for today",
  });

  expect(mocks.send.mock.calls[0][1].body).toBe(
    [
      "Today’s priorities · 29 Nov",
      "1. Shared appointment\n09:00 IST · Atlas recurring calendar",
      "2. Dentist\n10:00 IST · Atlas recurring calendar",
    ].join("\n\n"),
  );
});

it("returns useful results and one coverage line when a priority source fails", async () => {
  claim();
  mocks.atlas.mockImplementation(async ({ tool }) => {
    if (tool === "school") throw new Error("School database unavailable");
    return { items: [], notes: [] };
  });
  mocks.work.mockResolvedValue({
    total: 2,
    records: [
      {
        title: "Send milestone update",
        status: "outstanding",
        as_of: "2026-11-29",
        due_date: "2026-11-29",
        priority: 2,
        details: {},
      },
      {
        title: "Future deferred task",
        status: "deferred",
        as_of: "2026-11-29",
        due_date: "2026-11-30",
        priority: 1,
        details: {},
      },
    ],
  });

  await handlePersonalAssistant({
    ...request,
    text: "What are my priorities today?",
  });

  expect(mocks.send.mock.calls[0][1].body).toBe(
    "Today’s priorities · 29 Nov\n\n1. Send milestone update\nMizuho · Due 29 Nov\n\nCouldn’t check School Mails.",
  );
});

it("recognizes short priority questions while leaving explicit domain questions on their existing paths", () => {
  expect(topPriorityLimit("What are my top three priorities today?")).toBe(3);
  expect(topPriorityLimit("Show me my top two priorities for today")).toBe(2);
  expect(topPriorityLimit("Top 3 priorities for today")).toBe(3);
  expect(topPriorityLimit("What should I focus on today?")).toBe(3);
  expect(topPriorityLimit("My Mizuho priorities today")).toBeNull();
  expect(topPriorityLimit("What are my priorities this week?")).toBeNull();
  expect(topPriorityLimit("What are my credit card dues today?")).toBeNull();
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

it("answers an unambiguous calendar request in IST without Gemini", async () => {
  vi.setSystemTime(new Date("2026-11-28T20:00:00Z"));
  claim();
  mocks.atlas.mockResolvedValue({ items: [], notes: [] });
  await handlePersonalAssistant({
    ...request,
    text: "What's on my calendar tomorrow?",
  });
  expect(mocks.atlas).toHaveBeenCalledWith(
    { tool: "calendar", from: "2026-11-30", through: "2026-11-30" },
    expect.any(Date),
  );
  expect(mocks.model).not.toHaveBeenCalled();
  expect(mocks.search).not.toHaveBeenCalled();
});

it("reviews Atlas and inboxes together, applies preferences and offers the next inbox set", async () => {
  mocks.rpc.mockResolvedValue({
    data: {
      status: "claimed",
      preferences: ["Routine card receipts are routine."],
      context: [],
    },
  });
  mocks.atlas.mockResolvedValue({
    notes: [],
    items: [
      {
        key: "event",
        label: "School meeting",
        detail: "29 Nov · 09:00 IST",
        source: "Atlas calendar",
        attention: "upcoming",
      },
    ],
  });
  mocks.model.mockResolvedValueOnce(
    JSON.stringify({
      kind: "atlas",
      queries: [
        { tool: "calendar", from: "2026-11-29", through: "2026-11-29" },
      ],
      mail: { from: "2026-11-29", through: "2026-11-29" },
    }),
  );
  mocks.model.mockResolvedValueOnce(
    JSON.stringify({
      items: Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        category: "Routine",
        summary: "Receipt",
      })),
    }),
  );
  const refs = Array.from({ length: 13 }, (_, i) => ({ ...ref, uid: i + 1 }));
  mocks.search.mockImplementation(async (mailbox) => {
    if (mailbox === "Gmail") throw Error("unavailable");
    return { mailbox, total: 13, refs, limited: true };
  });
  mocks.read.mockResolvedValue({ ref, text: "Receipt", attachments: [] });
  await handlePersonalAssistant(request);
  const text = mocks.send.mock.calls.map((call) => call[1].body).join("");
  expect(text).toContain("School meeting");
  expect(text).toContain("Gmail unavailable");
  expect(text).toContain("1 retrieved match is still unclassified");
  expect(text).toContain("Mailbox search returned a limited sample");
  expect(mocks.model).toHaveBeenCalledTimes(2);
  expect(mocks.model.mock.calls[1][1]).toContain(
    "Routine card receipts are routine.",
  );
  const context = mocks.update.mock.calls[0][0].context;
  expect(context.map((entry: { kind?: string }) => entry.kind)).toEqual([
    "atlas",
    "inbox-page",
  ]);
  claim(context);
  mocks.model.mockResolvedValueOnce(
    '{"items":[{"id":1,"category":"Routine","summary":"Receipt"}]}',
  );
  await handlePersonalAssistant({
    ...request,
    messageId: 26,
    text: "Continue inbox",
  });
  expect(mocks.model).toHaveBeenCalledTimes(3);
  expect(mocks.read).toHaveBeenLastCalledWith(refs[12]);
});

it("looks up the latest named card statement from Atlas without Gemini or IMAP", async () => {
  claim();
  mocks.atlas.mockResolvedValue({
    items: [
      {
        key: "statement",
        label: "HDFC Infinia",
        detail: "INR 1250.00 · due 7 Dec 2026",
        source: "Atlas card statements",
      },
    ],
    notes: [],
  });
  await handlePersonalAssistant({
    ...request,
    text: "How much I have to pay for my latest hdfc infinia card and when it is due ?",
  });
  expect(mocks.atlas).toHaveBeenCalledWith(
    {
      tool: "cards",
      keyword: "infinia",
      mode: "status",
      from: "2026-11-29",
      through: "2026-11-29",
    },
    expect.any(Date),
  );
  expect(mocks.model).not.toHaveBeenCalled();
  expect(mocks.search).not.toHaveBeenCalled();
  expect(mocks.send.mock.calls[0][1].body).toContain("due 7 Dec 2026");
});

it("reviews exactly five IST calendar days and reuses PA sources without sending Telegram", async () => {
  mocks.atlas.mockResolvedValue({ items: [], notes: [] });
  mocks.search.mockResolvedValue({
    mailbox: "Yahoo",
    total: 0,
    refs: [],
    limited: false,
  });
  const now = new Date("2026-11-29T20:00:00Z");
  const result = await generateFiveDayPriorities("school-key", [], now);
  expect(result.day_from).toBe("2026-11-30");
  expect(result.day_through).toBe("2026-12-04");
  expect(mocks.atlas.mock.calls.map(([query]) => query.tool)).toEqual([
    "calendar",
    "cards",
    "school",
  ]);
  expect(mocks.atlas).toHaveBeenCalledWith(
    {
      tool: "cards",
      mode: "upcoming",
      from: "2026-11-30",
      through: "2026-12-04",
    },
    now,
  );
  expect(mocks.search).toHaveBeenCalledTimes(2);
  expect(mocks.send).not.toHaveBeenCalled();
  expect(mocks.model).not.toHaveBeenCalled();
});

it("fails a web refresh when both inboxes are unavailable so the last report can be kept", async () => {
  mocks.atlas.mockResolvedValue({ items: [], notes: [] });
  mocks.search.mockRejectedValue(new Error("unavailable"));
  await expect(
    generateFiveDayPriorities("school-key", [], new Date()),
  ).rejects.toThrow("Both inboxes are unavailable");
  expect(mocks.send).not.toHaveBeenCalled();
});
