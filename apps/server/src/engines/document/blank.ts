/**
 * Results that come out blank. Two readers lose what a file shows while reporting success: libcdr reads the shapes of drawings saved by
 * recent CorelDRAW versions but not their colours (every fill "none", text white), and libetonyek reads Keynote '09 and later presentations
 * as one empty slide. Both were found on 8 November 2026 with public test files (libcdr-test: CorelDRAW 12 to 2023; LibreOffice's Keynote
 * files); neither library's newest code fixes them. A blank result is refused with the reason instead of being handed over as a success
 * (and nothing is charged, as for any failure).
 */
export const CDR_BLANK =
  "This CorelDRAW drawing came out empty: ConvertKitty's CorelDRAW reader can't show everything in files from recent CorelDRAW versions (placed pictures and colours can be lost). In CorelDRAW, export a copy as PDF or SVG (File → Export) and convert that instead; most other tools can open those too.";
// ERR-0061 (2026-11-09): a CorelDRAW 2021 drawing that is mostly a placed picture came out as white shapes; libcdr decodes such pictures
// but never draws them (0.1.6, 0.1.9 and upstream master alike). The old wording blamed colours only.

/**
 * Illustrator 8 and older saved their native files as PostScript that calls Adobe's own drawing procedures without including them
 * (ERR-0067: an Illustrator 6 file, "%AI5_FileFormat 2.0"). Ghostscript draws such a file only when the procedures are inside (saved as
 * EPS, or with "Include Document Thumbnails/Procset"); Inkscape reads only the PDF-compatible kind (Illustrator 9 and later).
 */
export const AI_POSTSCRIPT =
  "This Illustrator file is in the old format of Illustrator 8 and earlier, which only Adobe's own software can draw. In Illustrator (or Affinity Designer, CorelDRAW), save a copy as PDF, as EPS, or as an Illustrator file with \u201cCreate PDF Compatible File\u201d ticked, and convert that.";

/**
 * An Illustrator file saved with "Create PDF Compatible File" unticked is still a PDF, but its only page is Adobe's notice "This is an
 * Adobe Illustrator File that was saved without PDF Content"; the drawing itself is in Illustrator's private data, which no other program
 * reads (ERR-0114, 2026-11-26: nine such files, 5-19 MB, became 15 KB EPS files of that notice in 100 ms, and one visitor tried eight).
 */
export const AI_NO_PDF_CONTENT =
  "This Illustrator file was saved without \u201cCreate PDF Compatible File\u201d, so the drawing inside it can only be read by Illustrator itself: other programs see just Adobe's notice saying so. In Illustrator, choose File \u2192 Save As, tick \u201cCreate PDF Compatible File\u201d (or save a copy as PDF or EPS), and convert that.";

/** Whether a page's text is Illustrator's notice that the file holds no PDF content (AI_NO_PDF_CONTENT). */
export const isAiNoPdfNotice = (text: string): boolean => /saved\s+without\s+PDF\s+Content/i.test(text);

/** The smallest preview worth handing over instead of a refusal: the long side, in pixels. */
export const CDR_PREVIEW_MIN_SIDE = 400;
/** Said with a picture made from the preview CorelDRAW stored in the file, when its reader could draw nothing (2026-11-13). */
export const cdrPreviewNote = (width: number, height: number, why: 'blank' | 'lost' = 'blank') =>
  `${why === 'blank' ? "ConvertKitty's CorelDRAW reader couldn't draw this file" : "ConvertKitty's CorelDRAW reader lost fills or colours of this drawing"}, so this picture is the preview CorelDRAW saved inside it (${width} × ${height} pixels). For the full drawing, export a PDF or SVG from CorelDRAW (File → Export) and convert that.`;

/**
 * Said with a CorelDRAW PDF or SVG whose first page has far less ink or colour than the preview CorelDRAW saved in the file (ERR-0120,
 * ERR-0118): libcdr dropped fills, placed pictures or colours. The drawing is still handed over (its shapes and text are there), with
 * what to do for a complete one; picture results use the preview itself when it is big enough (document-pipeline.ts).
 */
export const CDR_LOST_FILLS =
  "ConvertKitty's CorelDRAW reader lost some fills, colours or placed pictures of this drawing: the preview CorelDRAW saved inside the file shows more. The shapes and text are here; for a complete copy, export a PDF or SVG from CorelDRAW (File → Export) and use that.";

/** Said with the result when a CorelDRAW page is empty and the artwork lies beside it, on CorelDRAW's desktop (ERR-0060). */
export const CDR_OFF_PAGE =
  'The page of this CorelDRAW file is empty: the artwork lies outside it, on the desktop around the page. The result shows the artwork itself.';

export const KEYNOTE_BLANK =
  'This Keynote presentation came out empty: ConvertKitty can read presentations from the first versions of Keynote, but not from Keynote ’09 or later. Open it free on iCloud.com (Keynote → More → Download a Copy → PowerPoint or PDF), or ask for a PowerPoint export (Share → Export and Send → PowerPoint).';
