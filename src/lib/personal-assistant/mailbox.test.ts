import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
const client = vi.hoisted(() => ({
  on: vi.fn(),
  connect: vi.fn(),
  close: vi.fn(),
  getMailboxLock: vi.fn(),
  search: vi.fn(),
  fetchAll: vi.fn(),
  fetchOne: vi.fn(),
  download: vi.fn(),
  mailbox: { uidValidity: 22n },
}));
vi.mock("server-only", () => ({}));
vi.mock("imapflow", () => ({
  ImapFlow: class {
    constructor() {
      return client;
    }
  },
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    YAHOO_EMAIL: "user@example.test",
    YAHOO_APP_PASSWORD: "test",
    GMAIL_EMAIL: "other@example.test",
    GMAIL_APP_PASSWORD: "test",
  },
}));
import { readInboxBodies, readReferencedMail, searchInbox } from "./mailbox";
beforeEach(() => {
  vi.resetAllMocks();
  client.getMailboxLock.mockResolvedValue({ release: vi.fn() });
});
it("reads both read and unread headers from INBOX without downloading or changing messages", async () => {
  client.search.mockResolvedValue([1, 2, 3]);
  const base = {
    internalDate: "2026-11-28T19:00:00Z",
    envelope: { subject: "Invoice", from: [{ address: "bank@example.test" }] },
  };
  client.fetchAll.mockResolvedValue([
    { ...base, uid: 1, flags: new Set(["\\Seen"]) },
    { ...base, uid: 2, flags: new Set() },
    { ...base, uid: 3, envelope: { subject: "Your OTP 123456" } },
  ]);
  const results = await searchInbox(
    "Yahoo",
    {
      start: new Date("2026-11-28T18:30:00Z"),
      end: new Date("2026-11-29T18:30:00Z"),
    },
    "bank",
  );
  expect(client.getMailboxLock).toHaveBeenCalledWith("INBOX", {
    readOnly: true,
  });
  expect(client.search.mock.calls[0][0]).not.toHaveProperty("seen");
  expect(client.search.mock.calls[0][0].or).toEqual([
    { from: "bank" },
    { subject: "bank" },
  ]);
  expect(results.refs.map((ref) => ref.uid)).toEqual([1, 2]);
  expect(client.download).not.toHaveBeenCalled();
});
it("opens only the selected plain-text attachment and scrubs authentication data", async () => {
  client.fetchOne.mockResolvedValue({
    envelope: { subject: "Invoice" },
    bodyStructure: {
      type: "multipart/mixed",
      childNodes: [
        { type: "text/plain", part: "1" },
        {
          type: "text/plain",
          part: "2",
          disposition: "attachment",
          dispositionParameters: { filename: "notice.txt" },
        },
      ],
    },
  });
  client.download.mockImplementation(async () => ({
    meta: { charset: "utf-8" },
    content: Readable.from([
      Buffer.from("Your OTP:\n123456\nPayment due tomorrow."),
    ]),
  }));
  const result = await readReferencedMail(
    {
      mailbox: "Gmail",
      uid: 9,
      uidValidity: "22",
      sender: "bank@example.test",
      subject: "Notice",
      received: "2026-11-28T19:00:00Z",
    },
    1,
  );
  expect(client.getMailboxLock).toHaveBeenCalledWith("INBOX", {
    readOnly: true,
  });
  expect(client.download).toHaveBeenCalledExactlyOnceWith(
    "9",
    "2",
    expect.objectContaining({ uid: true, maxBytes: 1048577 }),
  );
  expect(result.text).toContain("Payment due tomorrow.");
  expect(result.text).not.toContain("123456");
});

it("reads multiple candidate bodies using one read-only session and skips foreign or invalid references", async () => {
  client.fetchOne.mockResolvedValue({
    envelope: { subject: "Notice" },
    bodyStructure: { type: "text/plain", part: "1" },
  });
  client.download.mockImplementation(async () => ({
    meta: { charset: "utf-8" },
    content: Readable.from([Buffer.from("Please respond by Friday.")]),
  }));
  const ref = {
    mailbox: "Yahoo" as const,
    uid: 9,
    uidValidity: "22",
    sender: "bank@example.test",
    subject: "Notice",
    received: "2026-11-28T19:00:00Z",
  };
  const bodies = await readInboxBodies("Yahoo", [
    ref,
    { ...ref, uid: 10 },
    { ...ref, uid: 11, uidValidity: "23" },
    { ...ref, uid: 12, mailbox: "Gmail" },
  ]);
  expect([...bodies.keys()].map((item) => item.uid)).toEqual([9, 10]);
  expect(client.getMailboxLock).toHaveBeenCalledExactlyOnceWith("INBOX", {
    readOnly: true,
  });
  expect(client.download).toHaveBeenCalledTimes(2);
});
