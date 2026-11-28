import sharp from "sharp";
import type { EmailImage } from "./images";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";

export interface RecoveryImage {
  image: EmailImage;
  region: string;
}
/** Local decoding only: no network access, EXIF stripped, bounded pixels,
 * native processing timeout and at most four overlapping views covering the
 * entire original. Enlargement helps presentation; it cannot restore lost text.
 */
export async function recoveryImages(
  image: EmailImage,
): Promise<RecoveryImage[]> {
  try {
    const input = Buffer.from(image.data, "base64");
    if (input.length > limits.imageBytes) return [];
    const oriented = sharp(input, {
      limitInputPixels: limits.imagePixels,
      failOn: "error",
    })
      .rotate()
      .flatten({ background: "#ffffff" });
    const encode = (pipeline: sharp.Sharp) =>
      image.mediaType === "image/png"
        ? pipeline.png({ compressionLevel: 3 })
        : pipeline.jpeg({ quality: 95, chromaSubsampling: "4:4:4" });
    const original = await encode(oriented)
      .timeout({ seconds: 2 })
      .toBuffer({ resolveWithObject: true });
    const { width, height } = original.info;
    if (width > limits.imageDimension || height > limits.imageDimension)
      return [];
    let columns = 1,
      rows = 1;
    if (Math.max(width, height) > 1600) {
      if (height > width * 2) rows = 4;
      else if (width > height * 2) columns = 4;
      else {
        columns = 2;
        rows = 2;
      }
    }
    const result: RecoveryImage[] = [];
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < columns; col++) {
        const left = Math.max(0, Math.floor((col * width) / columns) - 64);
        const top = Math.max(0, Math.floor((row * height) / rows) - 64);
        const right = Math.min(
          width,
          Math.ceil(((col + 1) * width) / columns) + 64,
        );
        const bottom = Math.min(
          height,
          Math.ceil(((row + 1) * height) / rows) + 64,
        );
        const scale = Math.min(2, 2000 / Math.max(right - left, bottom - top));
        const view = sharp(original.data, {
          limitInputPixels: limits.imagePixels,
        })
          .extract({ left, top, width: right - left, height: bottom - top })
          .resize(
            Math.max(1, Math.round((right - left) * scale)),
            Math.max(1, Math.round((bottom - top) * scale)),
          );
        const bytes = await encode(view).timeout({ seconds: 2 }).toBuffer();
        if (bytes.length > limits.imageBytes) return [];
        result.push({
          image: { mediaType: image.mediaType, data: bytes.toString("base64") },
          region: `section ${result.length + 1}/${rows * columns}, x=${left}..${right}, y=${top}..${bottom} of ${width}x${height}`,
        });
      }
    return result;
  } catch {
    return [];
  }
}
