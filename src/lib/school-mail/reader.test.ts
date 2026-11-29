import sharp from "sharp";
import { Readable } from "node:stream";
import type { ImapFlow, FetchMessageObject } from "imapflow";
import { describe, expect, it, vi } from "vitest";
import { readSchoolMailbox } from "./reader";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
const config = {
  email: "parent@yahoo.com",
  password: "app password",
  senders: "@school.test",
};
function fixture() {
  const client = {
    on: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    getMailboxLock: vi.fn().mockResolvedValue({ release: vi.fn() }),
    search: vi.fn().mockResolvedValue([1, 2]),
    fetchAll: vi
      .fn()
      .mockResolvedValue([
        message(1, "other@personal.test"),
        message(2, "notice@school.test"),
      ]),
    download: vi.fn().mockImplementation(async () => ({
      meta: { charset: "utf-8" },
      content: Readable.from([Buffer.from("Exam tomorrow at 10 am")]),
    })),
    usable: true,
    mailbox: { uidValidity: 123n },
    logout: vi.fn().mockResolvedValue(undefined),
    close: vi.fn(),
  };
  const create = vi.fn(() => client as unknown as ImapFlow);
  return { client, create };
}
function message(uid: number, address: string): FetchMessageObject {
  return {
    uid,
    seq: uid,
    envelope: { from: [{ name: "School", address }], subject: "Exam schedule" },
    internalDate: new Date("2026-11-28T06:00:00Z"),
    flags: new Set(),
    bodyStructure: { type: "text/plain", part: "1" },
  };
}
it("skips routine ManageBac account templates before downloading email bodies", async () => {
  const { client, create } = fixture();
  const subjects = [
    "New Sign-In",
    "New Sign-In",
    "[Chatrabhuj Narsee School, Amanora Park Town] Password Reset Request",
    "Verification Code",
    "Class 8B: Sign-in instructions for homework",
    "Password reset request: school portal workshop",
    "New Sign-In",
  ];
  client.search.mockResolvedValue(subjects.map((_, i) => i + 1));
  client.fetchAll.mockResolvedValue(
    subjects.map((subject, i) => ({
      ...message(
        i + 1,
        i === 6 ? "notice@school.test" : "noreply@managebac.com",
      ),
      envelope: {
        subject,
        from: [
          { address: i === 6 ? "notice@school.test" : "noreply@managebac.com" },
        ],
      },
    })),
  );
  const result = await readSchoolMailbox(
    { ...config, senders: "@school.test;noreply@managebac.com" },
    "read",
    create,
  );
  expect(result.messages.map((mail) => mail.subject)).toEqual(
    subjects.slice(4).reverse(),
  );
  expect(client.download.mock.calls.map(([uid]) => uid)).toEqual([
    "7",
    "6",
    "5",
  ]);
});
describe("image-bearing school emails", () => {
  it("recovers a truncated JPEG using one larger bounded UID download", async () => {
    const { client, create } = fixture();
    const pixels = Buffer.alloc(640 * 240 * 3);
    for (let i = 0; i < pixels.length; i++)
      pixels[i] = (i * 31 + (i >> 8)) % 256;
    const jpg = await sharp(pixels, {
      raw: { width: 640, height: 240, channels: 3 },
    })
      .jpeg({ quality: 95 })
      .toBuffer();
    const truncated = jpg.subarray(0, Math.floor(jpg.length / 2));
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: {
          type: "multipart/related",
          childNodes: [
            { type: "text/html", part: "1" },
            {
              type: "image/jpeg",
              id: "<table>",
              part: "2",
              size: Math.ceil(jpg.length * 1.37),
            },
          ],
        },
      },
    ]);
    let reads = 0;
    client.download.mockImplementation(async (_uid, part) => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        part === "1"
          ? Buffer.from('<img src="cid:table">')
          : ++reads === 1
            ? truncated
            : jpg,
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(reads).toBe(2);
    expect(Buffer.from(result.messages[0].images![0].data, "base64")).toEqual(
      jpg,
    );
    expect(result.messages[0].imageStatus).toBe("pending");
    expect(client.download).toHaveBeenLastCalledWith("2", "2", {
      uid: true,
      maxBytes: limits.imageBytes + 1,
      chunkSize: Math.ceil((limits.imageBytes + 1) * 1.4) + 1024,
    });
  });
  it("rejects a header-only image after bounded recovery instead of sending grey pixels to the LLM", async () => {
    const { client, create } = fixture();
    const png = Buffer.alloc(32);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.write("IHDR", 12);
    png.writeUInt32BE(640, 16);
    png.writeUInt32BE(240, 20);
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: {
          type: "multipart/related",
          childNodes: [
            { type: "text/html", part: "1" },
            { type: "image/png", id: "<table>", part: "2" },
          ],
        },
      },
    ]);
    client.download.mockImplementation(async (_uid, part) => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        part === "1" ? Buffer.from('<img src="cid:table">') : png,
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(client.download).toHaveBeenCalledTimes(3);
    expect(result.messages[0].images).toHaveLength(0);
    expect(result.messages[0].imageStatus).toBe("partial");
    expect(result.messages[0].imageNotes?.join(" ")).toContain("fully decoded");
  });
  it("charges failed image decodes against the inbox byte budget", async () => {
    const { client, create } = fixture();
    const parts = Array.from({ length: 17 }, (_, i) => ({
      type: "image/png",
      part: String(i + 2),
      id: `<bad${i}>`,
    }));
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: {
          type: "multipart/related",
          childNodes: [{ type: "text/html", part: "1" }, ...parts],
        },
      },
    ]);
    const invalid = Buffer.alloc(limits.imageBytes);
    client.download.mockImplementation(async (_uid, part) => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        part === "1"
          ? Buffer.from(parts.map((_, i) => `<img src="cid:bad${i}">`).join(""))
          : invalid,
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages[0].images).toHaveLength(0);
    expect(result.messages[0].imageStatus).toBe("partial");
    expect(client.download).toHaveBeenCalledTimes(17); // one body + sixteen four-MiB images
  });
  it("reads bounded PNG data images embedded directly in HTML without network access", async () => {
    const { client, create } = fixture();
    const png = await sharp({
      create: { width: 640, height: 240, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: { type: "text/html", part: "1" },
      },
    ]);
    client.download.mockResolvedValue({
      meta: { charset: "utf-8" },
      content: Readable.from([
        Buffer.from(
          `<img src="data:image/png;base64,${png.toString("base64")}">`,
        ),
      ]),
    });
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages[0].images).toHaveLength(1);
    expect(client.download).toHaveBeenCalledTimes(1);
  });
  it("reads ten images per email and enforces the shared 64-MiB inbox budget", async () => {
    const { client, create } = fixture();
    const parts = Array.from({ length: 10 }, (_, i) => ({
      type: "image/png",
      part: String(i + 2),
      id: `<image${i}>`,
      size: limits.imageBytes,
    }));
    client.fetchAll.mockResolvedValue(
      [1, 2].map((uid) => ({
        ...message(uid, "notice@school.test"),
        bodyStructure: {
          type: "multipart/related",
          childNodes: [{ type: "text/html", part: "1" }, ...parts],
        },
      })),
    );
    const png = Buffer.alloc(limits.imageBytes);
    (
      await sharp({
        create: { width: 640, height: 240, channels: 3, background: "white" },
      })
        .png()
        .toBuffer()
    ).copy(png);
    client.download.mockImplementation(async (_uid, part) => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        part === "1"
          ? Buffer.from(
              parts.map((_, i) => `<img src="cid:image${i}">`).join(""),
            )
          : png,
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages.map((m) => m.images?.length)).toEqual([10, 6]);
    expect(result.messages[1].imageStatus).toBe("partial");
    expect(result.messages[1].imageNotes?.join(" ")).toContain("limit reached");
    const total = result.messages
      .flatMap((m) => m.images ?? [])
      .reduce((n, i) => n + Buffer.byteLength(i.data, "base64"), 0);
    expect(total).toBe(limits.imageBytesPerMailbox);
  });
  it("flags excess image references without downloading beyond ten per email", async () => {
    const { client, create } = fixture();
    const parts = Array.from({ length: 11 }, (_, i) => ({
      type: "image/png",
      part: String(i + 2),
      id: `<image${i}>`,
    }));
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: {
          type: "multipart/related",
          childNodes: [{ type: "text/html", part: "1" }, ...parts],
        },
      },
    ]);
    const png = await sharp({
      create: { width: 640, height: 240, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    client.download.mockImplementation(async (_uid, part) => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        part === "1"
          ? Buffer.from(
              parts.map((_, i) => `<img src="cid:image${i}">`).join(""),
            )
          : png,
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages[0].images).toHaveLength(10);
    expect(result.messages[0].imageStatus).toBe("partial");
    expect(client.download).toHaveBeenCalledTimes(11);
  });
  it("reads a CID lesson table from the HTML alternative using the same read-only mailbox", async () => {
    const { client, create } = fixture();
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: {
          type: "multipart/related",
          childNodes: [
            {
              type: "multipart/alternative",
              childNodes: [
                { type: "text/plain", part: "1.1" },
                { type: "text/html", part: "1.2" },
              ],
            },
            {
              type: "image/png",
              id: "<lesson@school>",
              part: "2",
              encoding: "base64",
              size: 6 * 1024 * 1024,
            },
          ],
        },
      },
    ]);
    const png = Buffer.alloc(limits.imageBytes);
    (
      await sharp({
        create: { width: 640, height: 240, channels: 3, background: "white" },
      })
        .png()
        .toBuffer()
    ).copy(png);
    client.download.mockImplementation(async (_uid, part) => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        part === "2"
          ? png
          : Buffer.from(
              '<p>New discussion</p><img src="cid:lesson@school"><a href="https://managebac.test/discussion">Click here</a>',
            ),
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages[0].images).toHaveLength(1);
    expect(result.messages[0].imageStatus).toBe("pending");
    expect(client.download).toHaveBeenCalledWith("2", "2", {
      uid: true,
      maxBytes: limits.imageBytes + 1,
    });
    expect(client.getMailboxLock).toHaveBeenCalledWith("INBOX", {
      readOnly: true,
    });
  });
  it("explicitly flags blocked external lesson images instead of silently dropping them", async () => {
    const { client, create } = fixture();
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: { type: "text/html", part: "1" },
      },
    ]);
    client.download.mockImplementation(async () => ({
      meta: { charset: "utf-8" },
      content: Readable.from([
        Buffer.from(
          '<p>Lesson experience</p><img src="https://images.school.test/table.png">',
        ),
      ]),
    }));
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages[0].imageStatus).toBe("partial");
    expect(result.messages[0].imageNotes?.join(" ")).toContain(
      "images.school.test",
    );
    expect(result.messages[0].images).toHaveLength(0);
  });
});
describe("multiple mailbox support", () => {
  it("connects to the official Gmail IMAP host", async () => {
    const { client, create } = fixture();
    await readSchoolMailbox({ ...config, provider: "gmail" }, "test", create);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "imap.gmail.com",
        port: 993,
        secure: true,
      }),
    );
    expect(client.download).not.toHaveBeenCalled();
  });
  it("filters exact timestamp boundaries independently of broad IMAP date search", async () => {
    const { client, create } = fixture();
    const window = {
      start: new Date("2026-11-27T22:30:00Z"),
      end: new Date("2026-11-28T22:30:00Z"),
    };
    client.fetchAll.mockResolvedValue([
      { ...message(1, "notice@school.test"), internalDate: window.start },
      {
        ...message(2, "notice@school.test"),
        internalDate: new Date(window.start.valueOf() - 1),
      },
      { ...message(3, "notice@school.test"), internalDate: window.end },
    ]);
    const result = await readSchoolMailbox(config, "read", create, window);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].id).toContain(":1");
  });
});
describe("read-only Yahoo mailbox", () => {
  it("tests connection without searching or downloading any messages", async () => {
    const { client, create } = fixture();
    const result = await readSchoolMailbox(
      { ...config, senders: undefined },
      "test",
      create,
    );
    expect(result.messages).toEqual([]);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "imap.mail.yahoo.com",
        port: 993,
        secure: true,
        logger: false,
        auth: { user: config.email, pass: "apppassword" },
      }),
    );
    expect(client.getMailboxLock).toHaveBeenCalledWith("INBOX", {
      readOnly: true,
    });
    expect(client.search).not.toHaveBeenCalled();
    expect(client.download).not.toHaveBeenCalled();
    expect(client.logout).toHaveBeenCalled();
    expect(client.close).toHaveBeenCalled();
  });
  it("fails closed without credentials or sender filters", async () => {
    const { create } = fixture();
    await expect(readSchoolMailbox({}, "test", create)).rejects.toThrow(
      "Configure",
    );
    await expect(
      readSchoolMailbox({ ...config, senders: undefined }, "read", create),
    ).rejects.toThrow("SCHOOL_EMAIL_SENDERS");
    expect(create).not.toHaveBeenCalled();
  });
  it("fetches metadata before bodies, filters exact senders and uses stable UID downloads", async () => {
    const { client, create } = fixture();
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages).toEqual([
      expect.objectContaining({
        id: "yahoo:parent@yahoo.com:INBOX:123:2",
        body: "Exam tomorrow at 10 am",
        unread: true,
        bodyStatus: "complete",
        address: "notice@school.test",
      }),
    ]);
    expect(client.download).toHaveBeenCalledExactlyOnceWith("2", "1", {
      uid: true,
      maxBytes: limits.bodyBytes,
      chunkSize: Math.ceil(limits.bodyBytes * 1.4) + 1024,
    });
    expect(client.fetchAll.mock.invocationCallOrder[0]).toBeLessThan(
      client.download.mock.invocationCallOrder[0],
    );
    expect(client.search).toHaveBeenCalledWith(
      { since: expect.any(Date), from: "@school.test" },
      { uid: true },
    );
  });
  it("handles empty search results without fetching invalid IMAP ranges", async () => {
    const { client, create } = fixture();
    client.search.mockResolvedValue(false);
    expect((await readSchoolMailbox(config, "read", create)).messages).toEqual(
      [],
    );
    expect(client.fetchAll).not.toHaveBeenCalled();
  });
  it("reports partial body failures without claiming the text was read", async () => {
    const { client, create } = fixture();
    client.download.mockRejectedValue(new Error("secret internal detail"));
    const result = await readSchoolMailbox(config, "read", create);
    expect(result.messages[0]).toMatchObject({
      body: "",
      bodyStatus: "unavailable",
    });
  });
  it("never downloads attachment-only message bodies", async () => {
    const { client, create } = fixture();
    client.fetchAll.mockResolvedValue([
      {
        ...message(2, "notice@school.test"),
        bodyStructure: { type: "application/pdf", disposition: "attachment" },
      },
    ]);
    expect(
      (await readSchoolMailbox(config, "read", create)).messages[0].bodyStatus,
    ).toBe("unavailable");
    expect(client.download).not.toHaveBeenCalled();
  });
  it("flags bounded body content as truncated", async () => {
    const { client, create } = fixture();
    client.download.mockResolvedValue({
      meta: { charset: "utf-8" },
      content: Readable.from([Buffer.alloc(limits.bodyBytes, 65)]),
    });
    expect(
      (await readSchoolMailbox(config, "read", create)).messages[0].bodyStatus,
    ).toBe("truncated");
  });
  it("bounds fetched metadata and body downloads", async () => {
    const { client, create } = fixture();
    client.search.mockResolvedValue(
      Array.from({ length: 150 }, (_, i) => i + 1),
    );
    client.fetchAll.mockResolvedValue(
      Array.from({ length: 100 }, (_, i) =>
        message(i + 1, "notice@school.test"),
      ),
    );
    const result = await readSchoolMailbox(config, "read", create);
    expect(client.fetchAll.mock.calls[0][0]).toHaveLength(100);
    expect(client.download).toHaveBeenCalledTimes(20);
    expect(result.messages).toHaveLength(20);
    expect(result.moreCandidates).toBe(true);
    expect(result.messages[0].id).toBe("yahoo:parent@yahoo.com:INBOX:123:100");
  });
  it("sanitizes auth errors and closes failed connections", async () => {
    const { client, create } = fixture();
    client.connect.mockRejectedValue(
      Object.assign(new Error("secret"), { authenticationFailed: true }),
    );
    await expect(readSchoolMailbox(config, "test", create)).rejects.toThrow(
      "Yahoo rejected the login",
    );
    expect(client.close).toHaveBeenCalled();
  });
  it("releases mailbox locks on search failures without returning server errors", async () => {
    const { client, create } = fixture();
    client.search.mockRejectedValue(new Error("private details"));
    await expect(readSchoolMailbox(config, "read", create)).rejects.toThrow(
      "Could not read",
    );
    expect(
      (await client.getMailboxLock.mock.results[0].value).release,
    ).toHaveBeenCalled();
    expect(client.close).toHaveBeenCalled();
  });
});
