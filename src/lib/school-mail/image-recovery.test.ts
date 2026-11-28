import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { recoveryImages } from "./image-recovery";
import { validatedImage } from "./images";

describe("bounded native image recovery", () => {
  it("covers a tall image in four overlapping views including its bottom", async () => {
    const source = await sharp({
      create: { width: 600, height: 3200, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const views = await recoveryImages(validatedImage(source)!);
    expect(views).toHaveLength(4);
    expect(views[0].region).toContain("y=0..");
    expect(views[3].region).toContain("..3200");
    for (const view of views) {
      const meta = await sharp(
        Buffer.from(view.image.data, "base64"),
      ).metadata();
      expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(2000);
    }
  });
  it("enlarges a small table without claiming to create missing detail", async () => {
    const source = await sharp({
      create: { width: 600, height: 200, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const views = await recoveryImages(validatedImage(source)!);
    expect(views).toHaveLength(1);
    const meta = await sharp(
      Buffer.from(views[0].image.data, "base64"),
    ).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 400]);
  });
  it("handles rotation and rejects corrupt image bytes", async () => {
    const rotated = await sharp({
      create: { width: 300, height: 100, channels: 3, background: "white" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const views = await recoveryImages({
      mediaType: "image/jpeg",
      data: rotated.toString("base64"),
    });
    const meta = await sharp(
      Buffer.from(views[0].image.data, "base64"),
    ).metadata();
    expect(meta.height).toBeGreaterThan(meta.width!);
    expect(meta.orientation).toBeUndefined();
    expect(
      await recoveryImages({ mediaType: "image/png", data: "corrupt" }),
    ).toEqual([]);
  });
});
