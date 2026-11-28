/** Capacity for the existing 300-second Node job; no plan upgrade required.
 * These are ceilings, not a promise to finish every ceiling simultaneously.
 * Provider errors and exhausted budgets must remain visible to the parent.
 */
export const SCHOOL_MAIL_LIMITS = {
  imageBytes: 4 * 1024 * 1024,
  imagePixels: 32_000_000,
  imageDimension: 8000,
  imagesPerEmail: 10,
  referencesPerEmail: 30,
  imageAttemptsPerMailbox: 100,
  imageBytesPerMailbox: 64 * 1024 * 1024,
  mailboxMs: 80_000,
  mailboxImagesMs: 70_000,
  remoteImageMs: 10_000,
  bodyBytes: 128 * 1024,
  visionImages: 32,
  visionConcurrency: 4,
  visionMs: 100_000,
  visionCallMs: 30_000,
  visionTokens: 8192,
  imageTextCharacters: 24_000,
  reportBodyCharacters: 12_000,
  reportImageCharacters: 48_000,
  reportBatchEmails: 5,
  reportBatchBytes: 192 * 1024,
  summaryMs: 60_000,
  browserResultBytes: 3 * 1024 * 1024,
  jobMs: 280_000,
} as const;
