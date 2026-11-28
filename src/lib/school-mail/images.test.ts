import { describe, expect, it } from "vitest";
import {
  htmlBody,
  imageParts,
  imageReferences,
  normalizeCid,
  validatedImage,
  MAX_IMAGE_BYTES,
} from "./images";
import { approvedImageUrl, publicImageAddress } from "./remote-images";
function png(width = 640, height = 240) {
  const bytes = Buffer.alloc(32);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.write("IHDR", 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}
describe("school email visual content", () => {
  it("finds high-resolution, lazy-loaded and CSS images without visiting links", () => {
    expect(
      imageReferences(
        `<img src="small.png" srcset="https://images.school.test/small.png 320w, https://images.school.test/full.png 1600w"><img src="data:placeholder" data-src="cid:lazy"><td style="background-image:url('https://images.school.test/poster.png')"><a href="https://school.test/discussion">Read more</a>`,
      ),
    ).toEqual([
      "https://images.school.test/full.png",
      "cid:lazy",
      "https://images.school.test/poster.png",
    ]);
  });
  it("recognises CSS-sized tracking pixels and percent-encoded CID brackets", () => {
    expect(
      imageReferences(
        '<img src="https://track.school.test/open" style="width:1px;height:1px;">',
      ),
    ).toEqual([]);
    expect(normalizeCid("cid:%3Clesson%40school%3E")).toBe("lesson@school");
  });
  it("reads legacy and entity-quoted CSS backgrounds", () => {
    expect(
      imageReferences(
        '<table background="https://images.school.test/a.png"><td style="background-image:url(&quot;https://images.school.test/b.png&quot;)">',
      ),
    ).toEqual([
      "https://images.school.test/b.png",
      "https://images.school.test/a.png",
    ]);
  });
  it("reads attachment-labelled images only when explicitly referenced by inline CID, excluding forwarded mail", () => {
    const included = {
      type: "image/png",
      part: "2",
      id: "<lesson>",
      disposition: "attachment",
    };
    const unrelated = {
      type: "image/png",
      part: "3",
      id: "<private-photo>",
      disposition: "attachment",
    };
    const root = {
      type: "multipart/mixed",
      childNodes: [
        included,
        unrelated,
        { type: "message/rfc822", childNodes: [included] },
      ],
    };
    expect(imageParts(root, new Set(["lesson"]))).toEqual([included]);
    expect(imageParts(root)).toEqual([]);
  });
  it("detects a ManageBac-style inline lesson image and skips a tracking pixel", () => {
    const html =
      '<p>New discussion</p><img src="cid:lesson%40school"><img width="1" height="1" src="https://tracking.test/open"><p>Click here to view full discussion</p>';
    expect(imageReferences(html)).toEqual(["cid:lesson%40school"]);
    expect(normalizeCid("<lesson@school>")).toBe(
      normalizeCid("cid:lesson%40school"),
    );
  });
  it("detects hosted images without following the discussion link", () => {
    expect(
      imageReferences(
        '<img src="https://school.example/lesson.png?a=1&amp;b=2"><a href="https://school.example/discussion">Click here</a>',
      ),
    ).toEqual(["https://school.example/lesson.png?a=1&b=2"]);
  });
  it("selects HTML alternatives to inspect images while excluding attached forwarded content", () => {
    const html = { type: "text/html", part: "1.2" };
    const image = { type: "image/png", part: "2", id: "<lesson>" };
    const mime = {
      type: "multipart/mixed",
      childNodes: [
        { type: "text/plain", part: "1.1" },
        html,
        image,
        {
          type: "message/rfc822",
          childNodes: [{ type: "image/jpeg", part: "3.1" }],
        },
      ],
    };
    expect(htmlBody(mime)).toEqual(html);
    expect(imageParts(mime)).toEqual([image]);
  });
  it("accepts bounded image signatures and rejects unsupported or huge dimensions", () => {
    expect(validatedImage(png())?.mediaType).toBe("image/png");
    expect(validatedImage(Buffer.from("<svg>not an image</svg>"))).toBeNull();
    expect(validatedImage(png(9000, 9000))).toBeNull();
    expect(validatedImage(Buffer.alloc(MAX_IMAGE_BYTES + 1))).toBeNull();
  });
  it("accepts a four-MiB image and 32-megapixel dimensions at the configured boundary", () => {
    const bytes = Buffer.alloc(4 * 1024 * 1024);
    png(8000, 4000).copy(bytes);
    expect(validatedImage(bytes)?.mediaType).toBe("image/png");
    expect(validatedImage(Buffer.concat([bytes, Buffer.from([0])]))).toBeNull();
    expect(validatedImage(png(8000, 4001))).toBeNull();
  });
  it("requires an exact approved HTTPS host without credentials or alternate ports", () => {
    expect(
      approvedImageUrl("https://images.school.test/table.png", [
        "images.school.test",
      ]).hostname,
    ).toBe("images.school.test");
    for (const url of [
      "http://images.school.test/a",
      "https://images.school.test.evil.test/a",
      "https://user:pass@images.school.test/a",
      "https://images.school.test:8443/a",
      "https://127.0.0.1/a",
    ])
      expect(() =>
        approvedImageUrl(url, ["images.school.test", "127.0.0.1"]),
      ).toThrow();
  });
  it("blocks loopback, private, metadata, mapped IPv6 and reserved image addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "192.168.0.1",
      "100.64.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "2001:db8::1",
      "2002:7f00:1::",
    ])
      expect(publicImageAddress(address)).toBe(false);
    expect(publicImageAddress("8.8.8.8")).toBe(true);
    expect(publicImageAddress("2606:4700:4700::1111")).toBe(true);
  });
});
