"""Converts one font to another with FontForge: `fontforge -lang=py -script font.py <input> <output>` (the extensions say which formats).

FontForge reads and writes TTF, OTF, WOFF, WOFF2 and SVG fonts, but not EOT (its ".eot" output is a Type 1 file), so EOT is handled here:
an EOT file is a small header (names, weight, character ranges) in front of the TrueType or OpenType font, so reading one is cutting the header off
and writing one is putting a header on a TTF that FontForge made. A compressed EOT (MicroType Express, what Internet Explorer was served)
is unpacked by libeot's eot2ttf first (ERR-0045).
"""
import os
import shutil
import struct
import subprocess
import sys

import fontforge

src, dst = sys.argv[1], sys.argv[2]
work = os.getcwd()


def fail(code, status):
    print(code)
    sys.exit(status)


def unpack_mtx(path):
    """The TrueType font inside a compressed EOT file, unpacked by eot2ttf (which also undoes the XOR), or a FONT_COMPRESSED failure."""
    tool = shutil.which('eot2ttf')
    if not tool:
        fail('FONT_COMPRESSED', 4)
    out = os.path.join(work, 'eot-unpacked.ttf')
    try:
        done = subprocess.run([tool, path, out], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60)
    except subprocess.TimeoutExpired:
        fail('FONT_COMPRESSED_UNREADABLE', 2)
    if done.returncode != 0 or not os.path.exists(out) or os.path.getsize(out) < 12:
        fail('FONT_COMPRESSED_UNREADABLE', 2)
    with open(out, 'rb') as fh:
        return fh.read()


def unwrap_eot(data, path):
    """The font inside an EOT file, or None when the file is no EOT."""
    if len(data) < 82 or data[34:36] != b'LP':
        return None
    eot_size, font_size, _version, flags = struct.unpack('<IIII', data[:16])
    if flags & 0x4:  # TTEMBED_TTCOMPRESSED: MicroType Express
        return unpack_mtx(path)
    if font_size == 0 or font_size > eot_size or eot_size > len(data):
        return None
    font = data[eot_size - font_size:eot_size]
    if flags & 0x10000000:  # TTEMBED_XORENCRYPTDATA
        font = bytes(b ^ 0x50 for b in font)
    return font


def sfnt_tables(data):
    count = struct.unpack('>H', data[4:6])[0]
    tables = {}
    for i in range(count):
        tag, _sum, offset, length = struct.unpack('>4sIII', data[12 + 16 * i:28 + 16 * i])
        tables[tag.decode('latin1')] = data[offset:offset + length]
    return tables


def font_name(name_table, name_id):
    """A name in the Windows (UTF-16BE) records, or the Mac Roman ones, or empty."""
    count, string_offset = struct.unpack('>HH', name_table[2:6])
    found = {}
    for i in range(count):
        platform, _enc, _lang, nid, length, offset = struct.unpack('>HHHHHH', name_table[6 + 12 * i:18 + 12 * i])
        if nid == name_id:
            raw = name_table[string_offset + offset:string_offset + offset + length]
            found[platform] = raw.decode('utf-16-be', 'replace') if platform in (0, 3) else raw.decode('mac_roman', 'replace')
    return found.get(3) or found.get(0) or found.get(1) or ''


def wrap_eot(ttf):
    """An EOT file (version 2.1, not compressed) around a TrueType or OpenType font."""
    t = sfnt_tables(ttf)
    os2 = t.get('OS/2', b'')
    head = t.get('head', b'\0' * 54)
    weight = struct.unpack('>H', os2[4:6])[0] if len(os2) >= 6 else 400
    fs_type = struct.unpack('>H', os2[8:10])[0] if len(os2) >= 10 else 0
    panose = os2[32:42] if len(os2) >= 42 else b'\0' * 10
    ranges = struct.unpack('>IIII', os2[42:58]) if len(os2) >= 58 else (0, 0, 0, 0)
    codepages = struct.unpack('>II', os2[78:86]) if len(os2) >= 86 else (0, 0)
    italic = 1 if (struct.unpack('>H', head[44:46])[0] & 2) else 0
    adjustment = struct.unpack('>I', head[8:12])[0]
    names = [font_name(t.get('name', b'\0\0\0\0\0\0'), n).encode('utf-16-le') for n in (1, 2, 5, 4)]
    body = b''
    for raw in names:
        body += struct.pack('<HH', 0, len(raw)) + raw  # padding, size, string
    body += struct.pack('<HH', 0, 0)  # padding, empty root string
    header = (
        struct.pack('<I', 0x00020001)
        + struct.pack('<I', 0)  # flags: not compressed, not XOR-encrypted
        + panose
        + struct.pack('<BBIHH', 1, italic, weight, fs_type, 0x504C)
        + struct.pack('<IIII', *ranges)
        + struct.pack('<II', *codepages)
        + struct.pack('<I', adjustment)
        + struct.pack('<IIII', 0, 0, 0, 0)
        + body
    )
    total = 8 + len(header) + len(ttf)
    return struct.pack('<II', total, len(ttf)) + header + ttf


source = src
if src.lower().endswith('.eot'):
    with open(src, 'rb') as fh:
        inner = unwrap_eot(fh.read(), src)
    if inner is None:
        fail('FONT_UNREADABLE', 2)
    source = os.path.join(work, 'eot-inner.otf' if inner[:4] == b'OTTO' else 'eot-inner.ttf')
    with open(source, 'wb') as fh:
        fh.write(inner)

try:
    font = fontforge.open(source)
except Exception:
    fail('FONT_UNREADABLE', 2)
if len(list(font.glyphs())) == 0:
    fail('FONT_EMPTY', 3)

if dst.lower().endswith('.eot'):
    middle = os.path.join(work, 'eot-made.ttf')
    font.generate(middle)
    with open(middle, 'rb') as fh:
        wrapped = wrap_eot(fh.read())
    with open(dst, 'wb') as fh:
        fh.write(wrapped)
else:
    font.generate(dst)
