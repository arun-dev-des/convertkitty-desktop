/**
 * Checks of a result, not of the file: a conversion can end "successfully" with a result nobody wants (a blank page, a picture traced into
 * one blob). Found the hard way on 8 November 2026: CorelDRAW drawings without their colours, Keynote presentations as one empty slide,
 * and every traced picture as a single shape had all been counted as successes. A result that is certainly wrong is refused
 * (EMPTY_RESULT); one that only looks suspicious is handed over with a note and counted under these codes (analytics `quality`).
 */
export const QUALITY_CODES = {
  /** The result shows nothing, and the input could not be looked at to tell whether it is blank too. */
  blank: 'Looks blank',
  /** A picture traced to SVG became one or two shapes although it has detail. */
  'trace-blob': 'Trace has almost no shapes',
  // ---- the original and the result compared (apps/server/src/compare.ts)
  /** The result has fewer pages than the original (the page cap, or pages lost). */
  'pages-missing': 'Fewer pages than the original',
  /** Pages that show something in the original came out empty. */
  'blank-pages': 'Some pages came out blank',
  /** A colour original came out grey. */
  'colour-lost': 'Colours lost',
  /** A picture came out much smaller than the original without being asked to. */
  shrunk: 'Picture much smaller',
  /** A text result holds much less text than the original. */
  'text-short': 'Much less text',
  /** An archive result holds fewer files than the original. */
  'entries-missing': 'Files missing from the archive',
  /** Sound or video of a different length. */
  'length-differs': 'Different length',
  /** Pages with far less on them than the original's. */
  faint: 'Far less on the pages',
  /** A tiny result from a big original, with no other explanation. */
  tiny: 'Tiny result',
  // ---- the result against the file's own preview (apps/server/src/witness.ts)
  /** The file's own preview shows something; the result's first page is empty. */
  'witness-blank': 'Empty, though the file’s own preview shows something',
  /** The result has far less ink than the file's own preview (a fill or a picture dropped). */
  'witness-faint': 'Much less than the file’s own preview shows',
  /** The file's own preview is in colour; the result is not. */
  'witness-colour': 'Colours lost (the file’s own preview has them)',
  /** The result looks very different from the file's own preview. */
  'witness-differs': 'Looks different from the file’s own preview',
} as const;

export type QualityCode = keyof typeof QUALITY_CODES;

export const isQualityCode = (v: unknown): v is QualityCode => typeof v === 'string' && Object.hasOwn(QUALITY_CODES, v);

/** The note a visitor sees with a result that looks suspicious. */
export const QUALITY_NOTES: Record<QualityCode, string> = {
  blank: 'The result looks blank. If the original shows something, please tell us with “Result looks wrong?”.',
  'trace-blob':
    'The traced picture has almost no shapes. Try another preset in Options (Poster or Black and white), and tell us with “Result looks wrong?” if it still looks wrong.',
  'pages-missing': 'The result has fewer pages than the original. Please tell us with “Result looks wrong?” if pages are missing.',
  'blank-pages': 'Some pages came out empty although the original shows something there. Please tell us with “Result looks wrong?”.',
  'colour-lost': 'The result has lost the original’s colours. Please tell us with “Result looks wrong?” if it should be in colour.',
  shrunk: 'The picture came out much smaller than the original. Set the size in Options if you need it larger.',
  'text-short': 'The result holds much less text than the original. Please tell us with “Result looks wrong?” if text is missing.',
  'entries-missing': 'The result holds fewer files than the original. Please tell us with “Result looks wrong?” if files are missing.',
  'length-differs': 'The result is not the same length as the original. Please tell us with “Result looks wrong?” if the end is missing.',
  faint: 'The result shows far less on its pages than the original. Please tell us with “Result looks wrong?” if parts are missing.',
  tiny: 'The result is tiny compared with the original. Please tell us with “Result looks wrong?” if it is incomplete.',
  'witness-blank': 'The first page of the result is empty, but the file’s own preview shows something there. Please tell us with “Result looks wrong?”.',
  'witness-faint': 'The result shows much less than the file’s own preview: parts may be missing. Please tell us with “Result looks wrong?”.',
  'witness-colour': 'The result has lost the colours the file’s own preview shows. Please tell us with “Result looks wrong?” if it should be in colour.',
  'witness-differs': 'The result looks different from the file’s own preview. Please tell us with “Result looks wrong?” if it is wrong.',
};
