import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  env: {
    GMAIL_EMAIL: "parent@gmail.com",
    GMAIL_APP_PASSWORD: undefined as string | undefined,
    YAHOO_EMAIL: "parent@yahoo.com",
    YAHOO_APP_PASSWORD: "yahoo-app" as string | undefined,
    SCHOOL_EMAIL_SENDERS: "noreply@managebac.com",
  },
  read: vi.fn(),
}));
vi.mock("@/lib/ai/providers", () => ({ callConfiguredImageProvider: vi.fn() }));
vi.mock("@/lib/env/server", () => ({ serverEnv: mocks.env }));
vi.mock("./reader", () => ({
  readSchoolMailbox: mocks.read,
  SchoolMailError: class extends Error {},
}));
import { checkSchoolMail } from "./server";
describe("independent mailbox testing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.GMAIL_APP_PASSWORD = undefined;
    mocks.env.YAHOO_APP_PASSWORD = "yahoo-app";
    mocks.read.mockResolvedValue({ messages: [], moreCandidates: false });
  });
  it("tests Yahoo when Gmail has an address but no password", async () => {
    await checkSchoolMail("test");
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ provider: "yahoo" }),
      "test",
    );
  });
  it("reads both inboxes once both have credentials", async () => {
    mocks.env.GMAIL_APP_PASSWORD = "gmail-app";
    await checkSchoolMail("read");
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });
  it("fails clearly without attempting a connection if neither password is set", async () => {
    mocks.env.YAHOO_APP_PASSWORD = undefined;
    await expect(checkSchoolMail("test")).rejects.toThrow(
      "at least one mailbox",
    );
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
