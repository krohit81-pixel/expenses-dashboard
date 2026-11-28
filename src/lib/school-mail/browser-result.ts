import type { SchoolMailResult } from "./reader";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
import {
  selectReportImageFacts,
  literalPolicyFacts,
} from "./report-image-facts";

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
function clip(text: string, allowance: number): string {
  if (bytes(text) - 2 <= allowance) return text;
  let low = 0,
    high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (bytes(text.slice(0, mid)) - 2 <= allowance) low = mid;
    else high = mid - 1;
  }
  if (low && /[\ud800-\udbff]/.test(text[low - 1])) low--;
  return text.slice(0, low);
}

/** Large images stay server-side; bound source previews below Vercel's 4.5 MB
 * response ceiling, accounting for Unicode and JSON escaping, not just chars.
 * This only clips browser inspection text, never the daily summary input.
 */
export function browserSchoolMailResult(
  result: SchoolMailResult,
): SchoolMailResult {
  const skeleton = {
    ...result,
    messages: result.messages.map(({ images: _images, ...mail }) => {
      void _images;
      return {
        ...mail,
        body: "",
        imageText: "",
        imageFacts:
          mail.imageFacts || mail.imageText
            ? selectReportImageFacts([
                ...(mail.imageFacts ?? []),
                ...literalPolicyFacts(mail.imageText ?? ""),
              ])
            : undefined,
        imageNotes:
          (mail.imageFacts?.length ?? 0) > 12
            ? [
                ...(mail.imageNotes ?? []),
                "Additional image details were shortened in this source preview; review the original.",
              ]
            : mail.imageNotes,
      };
    }),
  };
  const allowance = Math.floor(
    (limits.browserResultBytes -
      bytes(skeleton) -
      result.messages.length * 1024) /
      Math.max(1, result.messages.length * 2),
  );
  if (allowance < 0)
    throw new Error(
      "Email source preview is too large. Narrow the date range.",
    );
  const bounded: SchoolMailResult = {
    ...skeleton,
    messages: skeleton.messages.map((mail, index) => {
      const original = result.messages[index];
      const body = clip(original.body, allowance);
      const imageText = clip(original.imageText ?? "", allowance);
      const imageClipped = imageText.length < (original.imageText?.length ?? 0);
      return {
        ...mail,
        body,
        imageText,
        bodyStatus:
          body.length < original.body.length ? "truncated" : mail.bodyStatus,
        imageStatus: imageClipped ? "partial" : mail.imageStatus,
        imageNotes: imageClipped
          ? [
              ...(mail.imageNotes ?? []),
              "Source preview shortened for browser size limits; check the original email.",
            ]
          : mail.imageNotes,
      };
    }),
  };
  if (bytes(bounded) > limits.browserResultBytes)
    throw new Error("Email source preview is too large.");
  return bounded;
}
