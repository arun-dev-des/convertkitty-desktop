import type { ArchiveFormat, MagicFamily } from './formats.ts';

/** Bytes needed from the start of a file for sniffMagic() to see every signature it knows. */
export const MAGIC_BYTES_NEEDED = 0x8006;

const startsWith = (b: Uint8Array, sig: number[], offset = 0) =>
  b.length >= offset + sig.length && sig.every((v, i) => b[offset + i] === v);

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/**
 * An Android boot image (boot.img, recovery.img: a phone's kernel and ramdisk) or vendor boot image. They share the .img extension with disk
 * images but are a different format that ConvertKitty cannot open; 7-Zip half-recognises them and fails (ERR-0035, 2 Nov 2026).
 */
const isAndroidBootImage = (b: Uint8Array) => startsWith(b, ascii('ANDROID!')) || startsWith(b, ascii('VNDRBOOT'));

/**
 * A disk image: something 7-Zip can open as a disk, a partition or a virtual disk. .img is also used by firmware, cameras, games and other
 * devices; those files have none of these markers, and 7-Zip could only say it failed (ERR-0058). Every marker sits within MAGIC_BYTES_NEEDED.
 */
export function isDiskImage(b: Uint8Array): boolean {
  const at = (offset: number, s: string) => startsWith(b, ascii(s), offset);
  return (
    (b[510] === 0x55 && b[511] === 0xaa) || // MBR, or the boot sector of a FAT, NTFS or exFAT volume
    (b[0] === 0xeb && b[2] === 0x90) || b[0] === 0xe9 || // a boot sector's jump (old floppies lack 55 AA)
    at(512, 'EFI PART') || // GPT
    at(0x8001, 'CD001') || at(0x8001, 'BEA01') || // ISO 9660, UDF
    (b[1080] === 0x53 && b[1081] === 0xef) || // ext2, ext3, ext4
    at(1024, 'H+') || at(1024, 'HX') || at(1024, 'BD') || at(32, 'NXSB') || // HFS+, HFSX, HFS, APFS
    (at(0, 'ER') && at(512, 'PM')) || // Apple partition map
    at(0, 'hsqs') || at(0, 'sqsh') || startsWith(b, [0x45, 0x3d, 0xcd, 0x28]) || at(0, 'XFSB') || // squashfs, cramfs, XFS
    at(0, 'conectix') || at(0, 'vhdxfile') || at(0, 'KDMV') || at(0, '# Disk DescriptorFile') || startsWith(b, [0x51, 0x46, 0x49, 0xfb]) || // VHD, VHDX, VMDK, QCOW
    startsWith(b, [0x7f, 0x10, 0xda, 0xbe], 64) || // VirtualBox VDI
    startsWith(b, [0x3a, 0xff, 0x26, 0xed]) // Android sparse image (system.img)
  );
}

/** A classic ARC archive starts with 0x1A and a method byte; other formats that use .arc (FreeArc, game archives) don't. */
const isArcHeader = (b: Uint8Array) => b.length >= 2 && b[0] === 0x1a && b[1]! >= 1 && b[1]! <= 0x7f;

/** Identifies a file's signature family from its leading bytes, or undefined if unrecognised. */
export function sniffMagic(b: Uint8Array): MagicFamily | undefined {
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06])) return 'zip';
  if (startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
  if (startsWith(b, ascii('Rar!\x1a\x07'))) return 'rar';
  if (startsWith(b, [0x1f, 0x8b])) return 'gzip';
  if (startsWith(b, ascii('BZh'))) return 'bzip2';
  if (startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return 'xz';
  if (startsWith(b, ascii('LZIP'))) return 'lzip';
  if (startsWith(b, [0x89, 0x4c, 0x5a, 0x4f, 0x00, 0x0d, 0x0a, 0x1a, 0x0a])) return 'lzop';
  if (startsWith(b, [0x1f, 0x9d])) return 'compress';
  if (startsWith(b, ascii('RZIP'))) return 'rzip';
  if (startsWith(b, ascii('MSCF'))) return 'cab';
  if (startsWith(b, ascii('!<arch>\n'))) return 'ar';
  if (startsWith(b, [0xed, 0xab, 0xee, 0xdb])) return 'rpm';
  if (startsWith(b, ascii('**ACE**'), 7)) return 'ace';
  if (startsWith(b, ascii('ALZ\x01'))) return 'alz';
  if (startsWith(b, [0x60, 0xea])) return 'arj';
  if (startsWith(b, ascii('-lh'), 2) || startsWith(b, ascii('-lz'), 2)) return 'lha';
  if (startsWith(b, ascii('ustar'), 257)) return 'tar';
  if (startsWith(b, ascii('CD001'), 0x8001)) return 'iso';
  if (isArcHeader(b)) return 'arc';
  return undefined;
}

/**
 * Returns the detected family when it contradicts the format's expected family.
 * Unknown or matching signatures return undefined (not every format has a reliable signature).
 */
export function magicMismatch(format: ArchiveFormat, head: Uint8Array): MagicFamily | undefined {
  if (!format.magic) return undefined;
  const found = sniffMagic(head);
  if (!found || found === format.magic) return undefined;
  return found;
}

/**
 * The refusal message for a file that contradicts its format, or undefined if it is acceptable. ARC is the one format
 * whose signature is required, not just checked for contradictions: the extension .arc is shared with unrelated formats.
 */
export function magicProblem(format: ArchiveFormat, head: Uint8Array): string | undefined {
  if (isAndroidBootImage(head)) {
    return "This file is an Android boot image (a phone's kernel and ramdisk, such as boot.img or recovery.img), not a disk image or an archive. ConvertKitty can't open Android boot images.";
  }
  // An encrypted DMG (made with a password in Disk Utility) starts with its encryption header, "encrcdsa". 7-Zip can't decrypt it, in the
  // browser or on the server, and said only that it failed, so the page offered the server, which failed too (found 2026-11-08).
  if (format.id === 'dmg' && startsWith(head, ascii('encrcdsa'))) {
    return "This DMG is encrypted: it was made with a password. ConvertKitty can't open encrypted disk images. Open it on a Mac with the password and copy the files out, or ask the sender for an unencrypted copy or a ZIP.";
  }
  if (format.id === 'img' && !isDiskImage(head)) {
    return "This .img file is not a disk image: no partition table or file system was found in it. Other programs also use .img (firmware, cameras, games), and those can't be opened here.";
  }
  const mismatch = magicMismatch(format, head);
  if (mismatch) return `This file looks like ${mismatch.toUpperCase()} data, not ${format.label}.`;
  if (format.magic === 'arc' && !isArcHeader(head)) {
    return 'This file is not an ARC archive. Other programs also use the .arc extension (FreeArc and some game archives), and those cannot be opened here.';
  }
  return undefined;
}
