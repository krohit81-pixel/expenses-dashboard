import sharp from "sharp";
import { validatedImage } from "./images";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";

/** Headers alone accept truncated JPEGs which viewers fill with grey. Decode
 * every admitted image fully before sending it to an image model. */
export async function completeImage(bytes: Buffer) {
  const image = validatedImage(bytes);
  if (!image) return null;
  await sharp(bytes, { failOn: "error", limitInputPixels: limits.imagePixels })
    .timeout({ seconds: 2 })
    .stats();
  return image;
}
