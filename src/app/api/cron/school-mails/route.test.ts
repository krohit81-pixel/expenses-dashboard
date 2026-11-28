import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), run: vi.fn() }));
vi.mock("@/lib/cron-auth", () => ({ checkCronAuth: mocks.auth }));
vi.mock("@/services/SchoolMailReportService", () => ({
  runSchoolMailReport: mocks.run,
}));
import { GET } from "./route";
describe("School mails cron", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockReturnValue({ ok: true });
  });
  it("rejects unauthenticated invocations before processing emails", async () => {
    mocks.auth.mockReturnValue({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });
    expect(
      (await GET(new NextRequest("https://atlas.test/api/cron/school-mails")))
        .status,
    ).toBe(401);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("reports incomplete or uncertain jobs as operational failures", async () => {
    mocks.run.mockResolvedValue({ status: "uncertain" });
    expect(
      (await GET(new NextRequest("https://atlas.test/api/cron/school-mails")))
        .status,
    ).toBe(503);
  });
  it("does not expose raw failure details", async () => {
    mocks.run.mockRejectedValue(new Error("private email and credential"));
    const result = await GET(
      new NextRequest("https://atlas.test/api/cron/school-mails"),
    );
    expect(result.status).toBe(500);
    expect(JSON.stringify(await result.json())).not.toContain("private email");
  });
});
