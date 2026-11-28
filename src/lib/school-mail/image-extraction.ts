import { z } from "zod";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";

export const imageFactSchema = z.object({
  kind: z.enum(["action", "date", "amount", "materials", "event"]),
  text: z.string().trim().min(1).max(500),
});
export type ImageFact = z.infer<typeof imageFactSchema> & { image?: number };
export const imageExtractionSchema = z.object({
  status: z.enum(["readable", "partial", "unreadable", "decorative"]),
  text: z.string().max(limits.imageTextCharacters),
  notes: z.array(z.string().max(200)).max(5),
  facts: z.array(imageFactSchema).max(20).default([]),
});
export type ImageExtraction = z.infer<typeof imageExtractionSchema>;
// Provider-compatible schema; local Zod validation enforces lengths too.
export const IMAGE_EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    status: {
      type: "string",
      enum: ["readable", "partial", "unreadable", "decorative"],
    },
    text: {
      type: "string",
      description:
        "Literal transcription, at most 24000 characters. Keep table headings and row relationships.",
    },
    notes: {
      type: "array",
      items: { type: "string", description: "At most 200 characters." },
    },
    facts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["action", "date", "amount", "materials", "event"],
          },
          text: {
            type: "string",
            description:
              "A verbatim contextual quote from text, at most 500 characters; include the action/subject as well as the date or amount.",
          },
        },
        required: ["kind", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["status", "text", "notes", "facts"],
  additionalProperties: false,
};

export const literalKey = (text: string) =>
  text.replace(/\s+/g, " ").trim().toLowerCase();
/** Detect differing numeric values in otherwise identical quoted fields. */
export function conflictingImageFacts(facts: ImageFact[]): boolean {
  const values = new Map<string, string>();
  for (const fact of facts) {
    const text = literalKey(fact.text);
    const context = text.replace(/\p{N}+/gu, "#");
    if (context === text) continue;
    const key = fact.kind + ":" + context;
    if (values.has(key) && values.get(key) !== text) return true;
    values.set(key, text);
  }
  return false;
}
/** A model's extracted fact must actually occur in its transcription. This
 * checks grounding, not whether the visual transcription itself is correct. */
export function groundedImageFacts(text: string, facts: ImageFact[]) {
  const source = literalKey(text);
  const seen = new Set<string>();
  return facts.filter((f) => {
    const key = literalKey(f.text);
    if (!source.includes(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
