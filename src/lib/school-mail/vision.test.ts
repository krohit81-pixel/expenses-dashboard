import { describe, expect, it, vi } from "vitest";
import { enrichImageText } from "./vision";
import { buildReport, dailyWindow } from "./report";
import type { SchoolEmail } from "./reader";
const mail: SchoolEmail = {
  id: "1",
  address: "noreply@school.test",
  sender: "School",
  subject: "Lesson experience",
  receivedAt: null,
  unread: true,
  body: "A teacher has posted a new discussion. Click here to view.",
  bodyStatus: "complete",
  imageStatus: "pending",
  images: [{ mediaType: "image/png", data: "synthetic-image-bytes" }],
};
describe("image-aware lesson extraction", () => {
  it("preserves table rows separately from email boilerplate and removes image bytes from responses", async () => {
    const read = vi.fn().mockResolvedValue(
      JSON.stringify({
        status: "readable",
        text: "English | Read chapter 4\nMath | Bring geometry kit on 30 November",
        notes: [],
      }),
    );
    const result = await enrichImageText([mail], read);
    expect(result[0].body).toBe(mail.body);
    expect(result[0].imageText).toContain("English | Read chapter 4");
    expect(result[0].imageStatus).toBe("complete");
    expect(result[0].images).toBeUndefined();
  });
  it("flags small, blurry or blocked images rather than claiming the whole email was read", async () => {
    const result = await enrichImageText(
      [mail],
      async () =>
        '{"status":"partial","text":"Math | [unreadable]","notes":["Text too small"]}',
    );
    expect(result[0].imageStatus).toBe("partial");
    expect(result[0].imageNotes?.join(" ")).toContain("original lesson table");
    const failed = await enrichImageText([mail], async () => null);
    expect(failed[0].imageStatus).toBe("partial");
  });
  it("does not treat logos as lesson instructions and reuses repeated image results", async () => {
    const read = vi
      .fn()
      .mockResolvedValue('{"status":"decorative","text":"","notes":[]}');
    const result = await enrichImageText([mail, { ...mail, id: "2" }], read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result[0].imageText).toBe("");
    expect(result[0].imageStatus).toBe("complete");
  });
  it("retains an explicit missing-image warning even when another image is readable", async () => {
    const result = await enrichImageText(
      [{ ...mail, imageNotes: ["Hosted image not loaded"] }],
      async () => '{"status":"readable","text":"English lesson","notes":[]}',
    );
    expect(result[0].imageStatus).toBe("partial");
  });
  it("bounds distinct image extraction calls and marks excess images incomplete", async () => {
    const read = vi
      .fn()
      .mockResolvedValue(
        '{"status":"readable","text":"Legible text","notes":[]}',
      );
    const mails = Array.from({ length: 8 }, (_, i) => ({
      ...mail,
      id: String(i),
      images: [{ mediaType: "image/png" as const, data: String(i) }],
    }));
    const result = await enrichImageText(mails, read);
    expect(read).toHaveBeenCalledTimes(6);
    expect(result[7].imageStatus).toBe("partial");
  });
  it("passes extracted table content into the report and flags unreviewed visuals", async () => {
    const enriched = await enrichImageText(
      [mail],
      async () =>
        '{"status":"partial","text":"Math | Bring geometry kit","notes":[]}',
    );
    const generate = vi
      .fn()
      .mockResolvedValue(
        '{"items":[{"emailId":1,"category":"Actions for parents","summary":"Bring geometry kit; check the unreadable image text."}]}',
      );
    const report = await buildReport(enriched, dailyWindow(), generate);
    expect(generate.mock.calls[0][0]).toContain("Math | Bring geometry kit");
    expect(report).toContain("incomplete text for #1");
    expect(report).toContain("Actions for parents");
  });
  it("does not serialize lesson images behind repeated logos", async () => {
    let release!: (value: string) => void;
    const first = new Promise<string>((resolve) => {
      release = resolve;
    });
    const response = '{ "status":"decorative", "text":"", "notes":[] }';
    const read = vi.fn().mockReturnValueOnce(first).mockResolvedValue(response);
    const pending = enrichImageText(
      [
        {
          ...mail,
          images: [
            { mediaType: "image/png", data: "logo" },
            { mediaType: "image/png", data: "table" },
          ],
        },
        {
          ...mail,
          id: "2",
          images: [{ mediaType: "image/png", data: "logo" }],
        },
      ],
      read,
    );
    const started = read.mock.calls.length;
    release(response);
    await pending;
    expect(started).toBe(2);
  });
});
