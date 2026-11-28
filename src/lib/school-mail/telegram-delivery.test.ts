import { describe, expect, it, vi } from "vitest";
import { sendSchoolReportPart } from "./telegram-delivery";
describe("Telegram report confirmation", () => {
  it("sends bounded plain text to the supplied existing destination", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, result: { message_id: 123 } }),
      );
    expect(
      await sendSchoolReportPart(
        "test-token",
        "configured-chat",
        "School mails",
        "• Sports day",
        fetcher,
      ),
    ).toBe("123");
    const payload = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(payload).toEqual({
      chat_id: "configured-chat",
      text: "School mails\n• Sports day",
      link_preview_options: { is_disabled: true },
    });
  });
  it("does not claim success without a confirmed Telegram message ID", async () => {
    for (const data of [
      { ok: false },
      { ok: true, result: {} },
      { ok: false, result: { message_id: 123 } },
    ])
      await expect(
        sendSchoolReportPart(
          "test-token",
          "chat",
          "School mails",
          "body",
          vi.fn().mockResolvedValue(Response.json(data)),
        ),
      ).rejects.toThrow("confirm");
  });
  it("does not retry transport failures", async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValue(new Error("network outcome unknown"));
    await expect(
      sendSchoolReportPart(
        "test-token",
        "chat",
        "School mails",
        "body",
        fetcher,
      ),
    ).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("refuses oversized parts before contacting Telegram", async () => {
    const fetcher = vi.fn();
    await expect(
      sendSchoolReportPart(
        "test-token",
        "chat",
        "School mails",
        "a".repeat(1601),
        fetcher,
      ),
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
