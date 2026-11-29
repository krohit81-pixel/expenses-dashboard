import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  claim: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  generate: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "session" }) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/access-gate", () => ({
  ACCESS_COOKIE_NAME: "app_access",
  verifyAccessToken: mocks.verify,
}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    PERSONAL_ASSISTANT_CHAT_ID: "-1",
    PERSONAL_ASSISTANT_USER_ID: "1",
    GEMINI_API_KEY: "key",
  },
}));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("@/lib/personal-assistant/assistant", () => ({
  generateFiveDayPriorities: mocks.generate,
  isGeminiQuotaError: () => false,
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    rpc: mocks.claim,
    from: () => ({ upsert: mocks.upsert, update: mocks.update }),
  }),
}));
import { refreshPriorities } from "./actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verify.mockReturnValue(true);
  mocks.claim.mockResolvedValue({
    data: {
      status: "claimed",
      lease: "lease",
      preferences: ["Only real deadlines"],
    },
  });
  const filter = { eq: () => filter };
  mocks.update.mockReturnValue(filter);
  mocks.upsert.mockResolvedValue({ error: null });
});

it("requires the parent gate before reading the assistant state", async () => {
  mocks.verify.mockReturnValue(false);
  await expect(refreshPriorities()).resolves.toMatchObject({
    error: "Sign in to refresh priorities.",
  });
  expect(mocks.claim).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("only replaces the stored owner report after a successful manual refresh", async () => {
  mocks.generate.mockRejectedValueOnce(new Error("Mailbox down"));
  await expect(refreshPriorities()).resolves.toHaveProperty("error");
  expect(mocks.upsert).not.toHaveBeenCalled();
  expect(mocks.update).toHaveBeenCalledOnce();
  const report = {
    day_from: "2026-11-29",
    day_through: "2026-12-03",
    report: "Review results",
  };
  mocks.generate.mockResolvedValueOnce(report);
  await expect(refreshPriorities()).resolves.toMatchObject({ report });
  expect(mocks.generate).toHaveBeenLastCalledWith(
    "key",
    ["Only real deadlines"],
    expect.any(Date),
  );
  expect(mocks.upsert).toHaveBeenCalledWith(
    expect.objectContaining({ user_id: "owner", ...report }),
  );
  expect(mocks.revalidate).toHaveBeenCalledWith("/home");
});
