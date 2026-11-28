import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  read: vi.fn(),
  cookies: vi.fn(),
}));
vi.mock("@/services/SchoolMailReportService", () => ({
  previewSchoolReport: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/access-gate", () => ({
  ACCESS_COOKIE_NAME: "app_access",
  verifyAccessToken: mocks.verify,
}));
vi.mock("@/lib/school-mail/server", () => ({ checkSchoolMail: mocks.read }));
import { schoolMailAction } from "./actions";
import { SchoolMailError } from "@/lib/school-mail/reader";
function form(mode: string) {
  const data = new FormData();
  data.set("mode", mode);
  return data;
}
describe("school email action authentication", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.cookies.mockResolvedValue({
      get: () => ({ value: "signed-cookie" }),
    });
    mocks.verify.mockReturnValue(true);
  });
  it("rejects unauthenticated calls before touching the mailbox", async () => {
    mocks.verify.mockReturnValue(false);
    expect((await schoolMailAction({}, form("read"))).error).toContain(
      "Sign in",
    );
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("rejects arbitrary action input", async () => {
    expect((await schoolMailAction({}, form("send"))).error).toContain(
      "Choose",
    );
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("returns verified results only after the reader succeeds", async () => {
    mocks.read.mockResolvedValue({
      checkedAt: "2026-11-28",
      messages: [],
      moreCandidates: false,
    });
    expect(await schoolMailAction({}, form("test"))).toMatchObject({
      mode: "test",
      result: { messages: [] },
    });
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith("test");
  });
  it("returns safe configuration errors", async () => {
    mocks.read.mockRejectedValue(new SchoolMailError("Set sender filters"));
    expect(await schoolMailAction({}, form("read"))).toEqual({
      error: "Set sender filters",
    });
  });
  it("does not expose unexpected errors or provider credentials", async () => {
    mocks.read.mockRejectedValue(new Error("app-password and server detail"));
    expect(await schoolMailAction({}, form("read"))).toEqual({
      error: "Could not check school email. Please retry.",
    });
  });
});
