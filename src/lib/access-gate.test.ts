import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { env, cookies, settings, listTrips } = vi.hoisted(() => ({
  env: {
    APP_ACCESS_PASSWORD: "owner-test-password",
    APP_SHARED_ACCESS_PASSWORD: "family-test-password",
    APP_SESSION_SECRET: "a-random-session-secret-for-the-tests",
  },
  cookies: vi.fn(),
  settings: vi.fn(),
  listTrips: vi.fn(async () => []),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("@/lib/env/server", () => ({ serverEnv: env }));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: settings }));
vi.mock("@/lib/ahaana-gate", () => ({
  AHAANA_ACCESS_COOKIE_NAME: "ahaana_access",
  verifyAhaanaAccessToken: () => false,
}));
vi.mock("@/services/TripService", () => ({ listTrips }));
vi.mock("@/services/CalendarEventService", () => ({
  listCalendarEvents: async () => [],
}));
vi.mock("@/services/RecurringCalendarEventService", () => ({
  listRecurringCalendarEvents: async () => [],
}));

import { GET as calendarFeed } from "@/app/api/calendar.ics/route";
import { middleware } from "@/middleware";
import { createSignedToken } from "./access-gate-core";
import {
  calendarFeedKey,
  createAccessToken,
  matchAccessPassword,
  resolveAccessProfile,
  verifyAccessToken,
} from "./access-gate";

function request(path: string, token?: string, method = "GET") {
  return new NextRequest(`https://atlas.example${path}`, {
    headers: token ? { cookie: `app_access=${token}` } : {},
    method,
  });
}

beforeEach(() => {
  env.APP_SHARED_ACCESS_PASSWORD = "family-test-password";
  cookies.mockReset();
  cookies.mockResolvedValue({ get: () => undefined });
  settings.mockReset();
  const maybeSingle = async () => ({ data: { user_id: "owner" }, error: null });
  settings.mockReturnValue({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  });
  listTrips.mockClear();
});

describe("Atlas access profiles", () => {
  it("matches the configured password and honors existing owner sessions", () => {
    expect(matchAccessPassword("wrong password")).toBeNull();
    expect(matchAccessPassword(env.APP_ACCESS_PASSWORD)).toBe("full");
    expect(matchAccessPassword(env.APP_SHARED_ACCESS_PASSWORD)).toBe("shared");
    const shared = createAccessToken("shared");
    expect(resolveAccessProfile(shared)).toBe("shared");
    expect(verifyAccessToken(shared)).toBe(false);
    expect(
      resolveAccessProfile(createSignedToken(env.APP_SESSION_SECRET)),
    ).toBe("full");
  });

  it("invalidates shared sessions and subscriptions when the shared password changes", async () => {
    const shared = createAccessToken("shared");
    const key = calendarFeedKey("shared");
    const owner = createAccessToken("full");
    env.APP_SHARED_ACCESS_PASSWORD = "new-family-password";
    expect(resolveAccessProfile(shared)).toBeNull();
    expect(resolveAccessProfile(owner)).toBe("full");
    expect(
      (await calendarFeed(request(`/api/calendar.ics?key=${key}`))).status,
    ).toBe(401);
    env.APP_SHARED_ACCESS_PASSWORD = env.APP_ACCESS_PASSWORD;
    expect(calendarFeedKey("shared")).toBeUndefined();
  });

  it.each(["/calendar", "/travel"])(
    "protects %s and restricts shared sessions to reads",
    async (path) => {
      const anonymous = await middleware(request(path));
      expect(new URL(anonymous.headers.get("location")!).pathname).toBe(
        "/login",
      );
      const shared = createAccessToken("shared");
      const allowed = await middleware(request(path, shared));
      expect(allowed.headers.get("x-middleware-next")).toBe("1");
      expect(allowed.headers.get("cache-control")).toContain("no-store");
      expect((await middleware(request(path, shared, "POST"))).status).toBe(
        403,
      );
      const owner = await middleware(
        request(path, createAccessToken("full"), "POST"),
      );
      expect(owner.headers.get("x-middleware-next")).toBe("1");
      expect(settings).not.toHaveBeenCalled();
    },
  );

  it("keeps other tabs and private APIs outside the shared profile", async () => {
    const shared = createAccessToken("shared");
    for (const path of ["/home", "/cards", "/log", "/more", "/travel/import"]) {
      const response = await middleware(request(path, shared));
      expect(new URL(response.headers.get("location")!).pathname).toBe(
        "/login",
      );
    }
    expect(
      (await middleware(request("/api/reports/credit-cards", shared))).status,
    ).toBe(403);
    expect(
      (await middleware(request("/ahaana", shared))).headers.get("location"),
    ).toBe("https://atlas.example/ahaana/login");
    expect(settings).not.toHaveBeenCalled();
    expect(
      (
        await middleware(request("/cards", createAccessToken("full")))
      ).headers.get("x-middleware-next"),
    ).toBe("1");
  });

  it("authenticates calendar subscriptions before fetching data", async () => {
    const path = "/api/calendar.ics";
    for (const key of [
      "",
      "wrong",
      createAccessToken("shared"),
      env.APP_SHARED_ACCESS_PASSWORD,
    ]) {
      expect((await calendarFeed(request(`${path}?key=${key}`))).status).toBe(
        401,
      );
    }
    expect(listTrips).not.toHaveBeenCalled();
    const response = await calendarFeed(
      request(`${path}?key=${calendarFeedKey("shared")}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toContain("BEGIN:VCALENDAR");
  });
});
