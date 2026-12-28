import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { profile, image } = vi.hoisted(() => ({
  profile: vi.fn(),
  image: vi.fn(),
}));
vi.mock("@/lib/access-gate", () => ({ getAccessProfile: profile }));
vi.mock("@/features/home/weekly-priorities", () => ({
  weeklyPrioritiesImage: image,
}));

function request(week: string) {
  return new NextRequest(
    `https://atlas.example/api/home/weekly-priorities?week=${week}`,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  profile.mockResolvedValue("full");
});

describe("weekly priorities image", () => {
  it.each([null, "shared"])(
    "rejects a %s profile before fetching the image",
    async (value) => {
      profile.mockResolvedValue(value);
      expect((await GET(request("2026-12-28"))).status).toBe(401);
      expect(image).not.toHaveBeenCalled();
    },
  );

  it("returns the requested JPEG with private cache headers", async () => {
    const bytes = [255, 216, 255];
    image.mockResolvedValue(new Uint8Array(bytes));
    const response = await GET(request("2026-12-28"));
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual(bytes);
    expect(image).toHaveBeenCalledWith("2026-12-28");
  });

  it("returns a 404 for a missing week and rejects invalid dates", async () => {
    image.mockResolvedValue(null);
    expect((await GET(request("2026-12-28"))).status).toBe(404);
    expect((await GET(request("2026-12-99"))).status).toBe(400);
    expect(image).toHaveBeenCalledTimes(1);
  });
});
