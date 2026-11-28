import type { ImageFact } from "./image-extraction";

/** Prioritise parent requirements, then share the quote budget across images.
 * A poster's heading/marketing facts must not consume a later page's ID,
 * refund or safety conditions. This only ranks already-grounded source quotes.
 */
export function selectReportImageFacts(facts: ImageFact[], maximum = 12) {
  const score = (fact: ImageFact) => {
    const critical =
      /\b(?:refunds?|(?:id|identity)\s*cards?|must|required|bring|deadline|consent|permission|insufficient|negative|recharg\w*)\b|final date|\bby\s+\d/i.test(
        fact.text,
      );
    return (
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
