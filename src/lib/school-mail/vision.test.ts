import { describe, expect, it, vi } from "vitest";
import { enrichImageText } from "./vision";
import { buildReport, dailyWindow } from "./report";
import type { SchoolEmail } from "./reader";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
import sharp from "sharp";
import { validatedImage } from "./images";
import { joinImageSections } from "./vision";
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
  it("retains uncertainty notes and discards facts absent from the literal transcription", async () => {
    const result = await enrichImageText([mail], async () =>
      JSON.stringify({
        status: "readable",
        text: "Bring ID on 28 November.",
        notes: ["The fee is blurred."],
        facts: [
          { kind: "action", text: "Bring ID on 28 November." },
          { kind: "amount", text: "Pay Rs 500." },
        ],
      }),
    );
    expect(result[0].imageStatus).toBe("partial");
    expect(result[0].imageNotes).toContain("The fee is blurred.");
    expect(result[0].imageFacts).toEqual([
      { kind: "action", text: "Bring ID on 28 November.", image: 1 },
    ]);
    expect(result[0].imageAudit?.[0].passes).toBe(1);
  });
  it("recovers bottom-of-poster requirements through overlapping sections", async () => {
    const bytes = await sharp({
      create: { width: 600, height: 3200, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const read = vi.fn().mockImplementation(async (prompt: string) => {
      if (!prompt.includes("This is section"))
        return JSON.stringify({
          status: "partial",
          text: "School cafeteria",
          notes: ["Small text below is unreadable."],
          facts: [],
        });
      const text = prompt.includes("section 4/4")
        ? "Bring your school ID. No refund after enrolment."
        : "School cafeteria";
      return JSON.stringify({
        status: "readable",
        text,
        notes: [],
        facts: prompt.includes("section 4/4") ? [{ kind: "action", text }] : [],
      });
    });
    const result = await enrichImageText(
      [{ ...mail, images: [validatedImage(bytes)!] }],
      read,
    );
    expect(result[0].imageText).toContain("No refund after enrolment.");
    expect(result[0].imageStatus).toBe("complete");
    expect(result[0].imageAudit?.[0].passes).toBe(5);
    expect(result[0].imageFacts?.[0].text).toContain("school ID");
  });
  it("does not call an incompletely read set of sections complete", async () => {
    const bytes = await sharp({
      create: { width: 600, height: 3200, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const read = vi.fn().mockImplementation(async (prompt: string) =>
      prompt.includes("section 2/4")
        ? null
        : JSON.stringify({
            status: prompt.includes("This is section") ? "readable" : "partial",
            text: "Some visible content",
            notes: [],
            facts: [],
          }),
    );
    const result = await enrichImageText(
      [{ ...mail, images: [validatedImage(bytes)!] }],
      read,
    );
    expect(result[0].imageStatus).toBe("partial");
    expect(result[0].imageNotes?.join(" ")).toContain(
      "Section reading was incomplete",
    );
  });
  it("repairs malformed JSON once and distinguishes rate limits from illegible images", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce("not JSON")
      .mockResolvedValueOnce(
        '{"status":"readable","text":"Bring ID","notes":[],"facts":[]}',
      );
    const result = await enrichImageText([mail], read);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result[0].imageStatus).toBe("complete");
    const rate = vi
      .fn()
      .mockRejectedValue(new Error("Gemini API returned 429: private detail"));
    const failed = await enrichImageText([mail], rate);
    expect(rate).toHaveBeenCalledTimes(1);
    expect(failed[0].imageAudit?.[0].notes).toEqual([
      "Image provider rate limit reached.",
    ]);
    expect(JSON.stringify(failed)).not.toContain("private detail");
  });
  it("removes only repeated adjacent overlap when joining sections", () => {
    expect(
      joinImageSections([
        "English\nMath homework",
        "Math homework\nScience\nEnglish",
      ]),
    ).toBe("English\nMath homework\nScience\nEnglish");
  });
  it("accepts transcriptions beyond the former 12,000-character limit", async () => {
    const result = await enrichImageText([mail], async () =>
      JSON.stringify({
        status: "readable",
        text: "t".repeat(limits.imageTextCharacters),
        notes: [],
      }),
    );
    expect(result[0].imageText).toHaveLength(limits.imageTextCharacters);
    expect(result[0].imageStatus).toBe("complete");
  });
  it("prioritizes parent-action subjects when the distinct-image ceiling is reached", async () => {
    const read = vi
      .fn()
      .mockResolvedValue('{"status":"readable","text":"text","notes":[]}');
    const notifications = Array.from(
      { length: limits.visionImages },
      (_, i) => ({
        ...mail,
        id: String(i),
        subject: "School achievements",
        images: [{ mediaType: "image/png" as const, data: "notification" + i }],
      }),
    );
    await enrichImageText(
      [
        ...notifications,
        {
          ...mail,
          subject: "Action required: consent",
          images: [{ mediaType: "image/png", data: "action" }],
        },
      ],
      read,
    );
    expect(read.mock.calls[0][1].data).toBe("action");
    expect(read).toHaveBeenCalledTimes(limits.visionImages);
  });
  it("ends stalled image calls at the aggregate budget and marks unread content", async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn().mockImplementation(() => new Promise(() => {}));
      const images = Array.from({ length: limits.visionImages }, (_, i) => ({
        ...mail,
        id: String(i),
        images: [{ mediaType: "image/png" as const, data: String(i) }],
      }));
      const resultPromise = enrichImageText(images, read);
      await vi.advanceTimersByTimeAsync(limits.visionMs);
      const result = await resultPromise;
      expect(read).toHaveBeenCalledTimes(16);
      expect(result.every((m) => m.imageStatus === "partial")).toBe(true);
      expect(read.mock.calls[0][2].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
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
    const mails = Array.from({ length: limits.visionImages + 2 }, (_, i) => ({
      ...mail,
      id: String(i),
      images: [{ mediaType: "image/png" as const, data: String(i) }],
    }));
    const result = await enrichImageText(mails, read);
    expect(read).toHaveBeenCalledTimes(limits.visionImages);
    expect(result[limits.visionImages + 1].imageStatus).toBe("partial");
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
