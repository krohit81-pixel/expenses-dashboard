import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mock = vi.hoisted(() => ({
  verify: vi.fn(),
  read: vi.fn(),
  catalog: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "session" }) }),
}));
vi.mock("@/lib/access-gate", () => ({
  ACCESS_COOKIE_NAME: "app_access",
  verifyAccessToken: mock.verify,
}));
vi.mock("@/lib/school-mail/original-image", () => ({
  originalSchoolImage: mock.read,
  originalSchoolImageCatalog: mock.catalog,
}));
import { GET } from "./route";
const digest = "a".repeat(64);
function request(overrides: Record<string, string> = {}) {
  return new NextRequest(
    "https://atlas.test/api/school-mail/image?" +
      new URLSearchParams({
        provider: "yahoo",
        day: "2026-11-27",
        message: "stable-school-message",
        image: "1",
        digest,
        ...overrides,
      }),
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.verify.mockReturnValue(true);
  mock.read.mockResolvedValue({
    mediaType: "image/png",
    data: Buffer.from("synthetic PNG bytes").toString("base64"),
    width: 640,
    height: 240,
    mimeBytes: 1234,
  });
});
describe("private original school image", () => {
  it("keeps the metadata catalog behind the same login gate", async () => {
    mock.verify.mockReturnValue(false);
    expect((await GET(request({ catalog: "1" }))).status).toBe(401);
    expect(mock.catalog).not.toHaveBeenCalled();
  });
  it("returns only the configured inbox/date catalog without image bytes", async () => {
    mock.catalog.mockResolvedValue([
      { id: "school-message", images: [{ image: 1, bytes: 100, digest }] },
    ]);
    const r = await GET(request({ catalog: "1" }));
    expect(r.status).toBe(200);
    expect(mock.catalog).toHaveBeenCalledExactlyOnceWith({
      provider: "yahoo",
      day: "2026-11-27",
    });
    expect(mock.read).not.toHaveBeenCalled();
    expect(r.headers.get("cache-control")).toContain("no-store");
  });
  it("rejects unauthenticated access before loading email", async () => {
    mock.verify.mockReturnValue(false);
    expect((await GET(request())).status).toBe(401);
    expect(mock.read).not.toHaveBeenCalled();
  });
  const invalidSelectors: Record<string, string>[] = [
    { provider: "other" },
    { day: "bad" },
    { image: "11" },
    { image: "0" },
    { image: "1.5" },
    { digest: "invalid" },
    { message: "" },
  ];
  it.each(invalidSelectors)("rejects invalid selectors %j", async (params) => {
    expect((await GET(request(params))).status).toBe(400);
    expect(mock.read).not.toHaveBeenCalled();
  });
  it("returns bounded raster bytes privately, preserving the exact selection", async () => {
    const r = await GET(request());
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("synthetic PNG bytes");
    expect(mock.read).toHaveBeenCalledExactlyOnceWith({
      provider: "yahoo",
      day: "2026-11-27",
      messageId: "stable-school-message",
      image: 1,
      digest,
    });
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-type")).toBe("image/png");
  });
  it("does not expose unavailable images or provider error details", async () => {
    mock.read.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(404);
    mock.read.mockRejectedValue(
      new Error("password and private provider detail"),
    );
    const r = await GET(request());
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain("password");
  });
});
