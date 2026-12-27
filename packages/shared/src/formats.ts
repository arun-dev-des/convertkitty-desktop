/**
 * Single source of truth for every archive format the converter knows about.
 * Which engine can actually read/write each format lives in capabilities.json,
 * which `npm run probe` regenerates from real conversions.
 */

export type FormatKind =
  /** Holds many entries: zip, 7z, rar, iso… */
  | 'container'
  /** Compresses a single stream: gz, bz2, xz… */
  | 'stream'
  /** A tar inside a stream or container: tar.gz, tgz, tar.7z… */
  | 'compound';

/** Signature families used to sanity-check that a file is what its extension claims. */
export type MagicFamily =
  | 'zip'
  | '7z'
  | 'rar'
  | 'gzip'
  | 'bzip2'
  | 'xz'
  | 'lzip'
  | 'lzop'
  | 'compress'
  | 'rzip'
  | 'cab'
  | 'ar'
  | 'rpm'
  | 'tar'
  | 'iso'
  | 'ace'
  | 'alz'
  | 'arj'
  | 'lha'
  | 'arc';

export type ServerEngineId = 'sevenzip' | 'bsdtar' | 'unar' | 'legacy' | 'stream';

export interface ArchiveFormat {
  id: string;
  label: string;
  description: string;
  kind: FormatKind;
  /** Lowercase, leading dot. First entry is used when naming output files. */
  extensions: string[];
  magic?: MagicFamily;
  /** Server extraction engines in preference order. */
  serverEngines: ServerEngineId[];
}

const f = (
  id: string,
  description: string,
  kind: FormatKind,
  extensions: string[],
  magic: MagicFamily | undefined,
  serverEngines: ServerEngineId[],
): ArchiveFormat => ({ id, label: id.toUpperCase(), description, kind, extensions, magic, serverEngines });

const SZ_BSD: ServerEngineId[] = ['sevenzip', 'bsdtar'];
const BSD_SZ: ServerEngineId[] = ['bsdtar', 'sevenzip'];

export const FORMATS: readonly ArchiveFormat[] = [
  f('7z', '7-Zip archive', 'container', ['.7z'], '7z', SZ_BSD),
  f('ace', 'ACE archive', 'container', ['.ace'], 'ace', ['unar', 'legacy']),
  f('alz', 'ALZip archive', 'container', ['.alz'], 'alz', ['unar', 'legacy']),
  f('arc', 'ARC archive', 'container', ['.arc'], 'arc', ['unar', 'legacy']),
  f('arj', 'ARJ archive', 'container', ['.arj'], 'arj', ['sevenzip', 'unar']),
  f('bz', 'bzip compressed file', 'stream', ['.bz'], 'bzip2', ['sevenzip', 'stream']),
  f('bz2', 'bzip2 compressed file', 'stream', ['.bz2'], 'bzip2', ['sevenzip', 'stream']),
  f('cab', 'Microsoft Cabinet archive', 'container', ['.cab'], 'cab', SZ_BSD),
  f('cpio', 'CPIO archive', 'container', ['.cpio'], undefined, BSD_SZ),
  f('deb', 'Debian package', 'container', ['.deb'], 'ar', SZ_BSD),
  f('dmg', 'Apple disk image', 'container', ['.dmg'], undefined, ['sevenzip']),
  f('gz', 'gzip compressed file', 'stream', ['.gz'], 'gzip', ['sevenzip', 'stream']),
  f('img', 'Disk image', 'container', ['.img'], undefined, ['sevenzip']),
  f('iso', 'ISO 9660 disc image', 'container', ['.iso'], 'iso', SZ_BSD),
  f('jar', 'Java archive', 'container', ['.jar'], 'zip', SZ_BSD),
  f('lha', 'LHA/LZH archive', 'container', ['.lha', '.lzh'], 'lha', ['sevenzip', 'bsdtar', 'unar']),
  f('lz', 'lzip compressed file', 'stream', ['.lz'], 'lzip', ['stream', 'sevenzip']),
  f('lzma', 'LZMA compressed file', 'stream', ['.lzma'], undefined, ['sevenzip', 'stream']),
  f('lzo', 'lzop compressed file', 'stream', ['.lzo'], 'lzop', ['stream']),
  f('rar', 'RAR archive', 'container', ['.rar'], 'rar', ['sevenzip', 'bsdtar', 'unar']),
  // 7-Zip only unpacks an RPM's cpio payload as one file; libarchive yields the actual files.
  f('rpm', 'RPM package', 'container', ['.rpm'], 'rpm', BSD_SZ),
  f('rz', 'rzip compressed file', 'stream', ['.rz'], 'rzip', ['stream']),
  f('tar', 'Tape archive', 'container', ['.tar'], 'tar', BSD_SZ),
  f('tar.7z', 'Tar inside 7-Zip', 'compound', ['.tar.7z'], '7z', ['sevenzip']),
  f('tar.bz', 'Tar compressed with bzip', 'compound', ['.tar.bz'], 'bzip2', BSD_SZ),
  f('tar.bz2', 'Tar compressed with bzip2', 'compound', ['.tar.bz2'], 'bzip2', BSD_SZ),
  f('tar.gz', 'Tar compressed with gzip', 'compound', ['.tar.gz'], 'gzip', BSD_SZ),
  f('tar.lzo', 'Tar compressed with lzop', 'compound', ['.tar.lzo'], 'lzop', ['stream', 'bsdtar']),
  f('tar.xz', 'Tar compressed with xz', 'compound', ['.tar.xz'], 'xz', BSD_SZ),
  f('tar.z', 'Tar compressed with compress', 'compound', ['.tar.z'], 'compress', BSD_SZ),
  f('tbz', 'Tar compressed with bzip', 'compound', ['.tbz'], 'bzip2', BSD_SZ),
  f('tbz2', 'Tar compressed with bzip2', 'compound', ['.tbz2'], 'bzip2', BSD_SZ),
  f('tgz', 'Tar compressed with gzip', 'compound', ['.tgz'], 'gzip', BSD_SZ),
  f('tz', 'Tar compressed with compress', 'compound', ['.tz'], 'compress', BSD_SZ),
  f('tzo', 'Tar compressed with lzop', 'compound', ['.tzo'], 'lzop', ['stream', 'bsdtar']),
  f('xz', 'xz compressed file', 'stream', ['.xz'], 'xz', ['sevenzip', 'stream']),
  f('z', 'Unix compress file', 'stream', ['.z'], 'compress', ['sevenzip', 'stream']),
  f('zip', 'ZIP archive', 'container', ['.zip'], 'zip', SZ_BSD),
];

/** How each output format is produced with 7-Zip: an archive step plus an optional compression step. */
export interface OutputRecipe {
  archiveType: 'zip' | '7z' | 'tar';
  compress?: 'gzip' | 'bzip2' | 'xz';
}

export const OUTPUT_RECIPES: Readonly<Record<string, OutputRecipe>> = {
  zip: { archiveType: 'zip' },
  '7z': { archiveType: '7z' },
  tar: { archiveType: 'tar' },
  'tar.gz': { archiveType: 'tar', compress: 'gzip' },
  'tar.bz2': { archiveType: 'tar', compress: 'bzip2' },
  'tar.xz': { archiveType: 'tar', compress: 'xz' },
};

/**
 * RAR is written by RarLab's proprietary `rar` program, which needs a license (see README). It is
 * server-only and only offered when the server finds a `rar` binary; 7-Zip can't write it.
 */
export const RAR_OUTPUT = 'rar';

export const OUTPUT_FORMAT_IDS: string[] = [...Object.keys(OUTPUT_RECIPES), RAR_OUTPUT];

const BY_ID = new Map(FORMATS.map((fmt) => [fmt.id, fmt]));

export function getFormat(id: string): ArchiveFormat | undefined {
  return BY_ID.get(id.toLowerCase());
}

export function isOutputFormat(id: string): boolean {
  return id in OUTPUT_RECIPES || id === RAR_OUTPUT;
}
