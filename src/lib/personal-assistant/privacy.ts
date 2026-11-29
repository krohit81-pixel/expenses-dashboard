const accountTemplate =
  /\b(?:otp|one[ -]time (?:password|code|passcode)|verification code|security code|password reset|reset (?:your )?password|authentication code|passcode)\b/i;

export function isSensitiveMail(subject: string) {
  return accountTemplate.test(subject);
}

/** Apply to mailbox data before prompting and again to outbound text. */
export function redactMailText(text: string) {
  const lines = text.split(/\r?\n/);
  const sensitive = (line: string) =>
    accountTemplate.test(line) ||
    /\b(?:password|passwd|secret|access[ _-]?token|(?:api|private)[ _-]?key|cvv|pin)\b/i.test(
      line,
    );
  return lines
    .map((line, index) =>
      sensitive(line) ||
      (index > 0 &&
        sensitive(lines[index - 1]) &&
        /^\s*[\w+/=_-]{3,}\s*$/.test(line))
        ? "[sensitive line withheld]"
        : line,
    )
    .join("\n")
    .replace(/https?:\/\/\S+/gi, "[link withheld]")
    .replace(/\b(?:bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, "[token withheld]")
    .replace(
      /\b(?:Bearer\s+\S+|sk-[\w-]{12,}|AIza[\w-]{25,})/gi,
      "[token withheld]",
    )
    .replace(
      /\b[A-Z]{2}\d{2}(?:[A-Z0-9] ?){11,30}\b/gi,
      "[identifier withheld]",
    )
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[identifier withheld]")
    .replace(/\b(?:\d[ -]?){9,}\d\b/g, "[number withheld]")
    .replace(
      /\b(?:account|a\/c|card|customer id|upi id|ifsc|iban|routing|sort code)\s*(?:(?:number|no\.?|ending|is)\s*|[:#=-]\s*)(?:[a-z0-9@.-]*\d[a-z0-9@. -]*)/gi,
      "[identifier withheld]",
    );
}
