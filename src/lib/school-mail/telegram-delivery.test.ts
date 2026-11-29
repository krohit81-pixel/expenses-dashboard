import { describe, expect, it, vi } from "vitest";
import { sendSchoolReportPart } from "./telegram-delivery";
describe("Telegram report confirmation", () => {
  it("bolds report headings and escapes email text", async () => {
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
        "Upcoming events\n• Sports day <Hall A> & rehearsal",
        fetcher,
      ),
    ).toBe("123");
    const payload = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(payload).toEqual({
      chat_id: "configured-chat",
      text: "<b>School mails</b>\n<b>Upcoming events</b>\n• Sports day &lt;Hall A&gt; &amp; rehearsal",
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
  });
  it("sends a copy-ready reminder as the entire message", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, result: { message_id: 124 } }),
      );
    const command =
      "Remind Rohit, Ahaana, and Aradhana about the PTM on 5 Dec 2026 at 10:30 IST.";
    await sendSchoolReportPart(
      "test-token",
      "configured-chat",
      "",
      command,
      fetcher,
    );
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
      chat_id: "configured-chat",
      text: command,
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
