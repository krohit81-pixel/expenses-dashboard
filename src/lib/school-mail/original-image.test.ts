import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ accounts: vi.fn(), read: vi.fn() }));
vi.mock("./server", () => ({ schoolMailAccounts: mocks.accounts }));
vi.mock("./reader", () => ({ readSchoolMailbox: mocks.read }));
vi.mock("./date-window", () => ({
  schoolDateWindow: () => ({
    start: new Date("2026-11-26T18:30Z"),
    end: new Date("2026-11-27T18:30Z"),
  }),
}));
import { originalSchoolImage } from "./original-image";
const image = { mediaType: "image/png" as const, data: "synthetic-data" };
const selection = {
  provider: "yahoo" as const,
  day: "2026-11-27",
  messageId: "yahoo:configured:folder:validity:12",
  image: 1,
  digest: createHash("sha256").update(image.data).digest("hex"),
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.accounts.mockReturnValue([
    {
      provider: "yahoo",
      email: "school-parent@yahoo.test",
      password: "configured-app",
      senders: "@school.test",
    },
  ]);
  mocks.read.mockResolvedValue({
    messages: [{ id: selection.messageId, images: [image] }],
  });
});
describe("school source selection", () => {
  it("uses configured credentials, existing sender filters and a fixed date window", async () => {
    expect(await originalSchoolImage(selection)).toEqual(image);
    expect(mocks.read).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "yahoo", senders: "@school.test" }),
      "read",
      undefined,
      {
        start: new Date("2026-11-26T18:30Z"),
        end: new Date("2026-11-27T18:30Z"),
      },
    );
  });
  it("refuses another identity or changed bytes rather than returning a different image", async () => {
    expect(
      await originalSchoolImage({ ...selection, messageId: "another-message" }),
    ).toBeNull();
    expect(
      await originalSchoolImage({ ...selection, digest: "f".repeat(64) }),
    ).toBeNull();
  });
  it("does not connect without the configured provider", async () => {
    await expect(
      originalSchoolImage({ ...selection, provider: "gmail" }),
    ).rejects.toThrow("Mailbox unavailable");
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
