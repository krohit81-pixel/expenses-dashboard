import type { ImageFact } from "./image-extraction";

/** Literal clauses from OCR, not new model inferences. Covers critical policy
 * statements even when the model's optional fact list omitted them. */
export function literalPolicyFacts(text: string): ImageFact[] {
  const headings = [...text.matchAll(/\[Image (\d+)\]/g)];
  const result: ImageFact[] = [];
  for (const match of text.matchAll(/[^.!?]+[.!?]?/g)) {
    const quote = match[0]
      .trim()
      .replace(/^\[Image \d+\]\s*/, "")
      .replace(/^[•o-]\s+/, "");
    if (
      quote.length < 20 ||
      quote.length > 500 ||
      !/\b(?:no refunds?|non[- ]refundable|must|required|mandatory|consent|permission|deadline|final date|insufficient|negative)\b/i.test(
        quote,
      )
    )
      continue;
    const header = headings
      .filter(
        (h) =>
          h.index! <=
          match.index! +
            Math.max(
              0,
              match[0].search(
                /\b(?:no refunds?|non[- ]refundable|must|required|mandatory|consent|permission|deadline|final date|insufficient|negative)\b/i,
              ),
            ),
      )
      .at(-1);
    result.push({
      kind: /\b(?:id|identity)\s*cards?\b/i.test(quote)
        ? "materials"
        : "action",
      text: quote,
      image: header ? Number(header[1]) : 1,
    });
  }
  return result;
}

/** Prioritise parent requirements, then share the quote budget across images.
 * A poster's heading/marketing facts must not consume a later page's ID,
 * refund or safety conditions. This only ranks already-grounded source quotes.
 */
export function selectReportImageFacts(facts: ImageFact[], maximum = 12) {
  const score = (fact: ImageFact) => {
    const topic = /\brefunds?\b|non[- ]refundable/i.test(fact.text)
      ? 500
      : /\b(?:id|identity)\s*cards?\b/i.test(fact.text)
        ? 250
        : /deadline|final date|\bconsent\b|\bpermission\b/i.test(fact.text)
          ? 200
          : 0;
    const critical =
      /\b(?:refunds?|(?:id|identity)\s*cards?|must|required|bring|deadline|consent|permission|insufficient|negative|recharg\w*)\b|final date|\bby\s+\d/i.test(
        fact.text,
      );
    return (
      topic +
      (critical ? 100 : 0) +
      { materials: 50, action: 40, date: 30, amount: 20, event: 0 }[fact.kind]
    );
  };
  const images = new Map<number, ImageFact[]>();
  for (const fact of facts) {
    const group = images.get(fact.image ?? 0) ?? [];
    group.push(fact);
    images.set(fact.image ?? 0, group);
  }
  const groups = [...images.values()].map((group) =>
    group.sort((a, b) => score(b) - score(a)),
  );
  // Give each source image a turn before admitting a second quote from one.
  const selected: ImageFact[] = [];
  for (let round = 0; selected.length < maximum; round++) {
    let added = false;
    for (const group of groups) {
      if (!group[round] || selected.length >= maximum) continue;
      selected.push(group[round]);
      added = true;
    }
    if (!added) break;
  }
  return selected.sort((a, b) => score(b) - score(a));
}
