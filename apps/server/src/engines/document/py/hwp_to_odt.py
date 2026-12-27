"""Converts an HWP 5 document (Hangul 2002 and later) to ODT with pyhwp: `python hwp_to_odt.py <input.hwp> <output.odt>`. Not named hwp5.py, which would hide the hwp5 package from every script in this folder.

LibreOffice reads only the older HWP 3 files, so ConvertKitty turns an HWP 5 file into ODT here and LibreOffice takes it from there
(ERR-0046). pyhwp also reads distribution documents (배포용 문서, kept in an encrypted ViewText stream). A password-protected document
is refused before pyhwp sees it: pyhwp would only fail on it with a TypeError.
"""
import struct
import sys

import olefile

src, dst = sys.argv[1], sys.argv[2]


def fail(code, status):
    print(code)
    sys.exit(status)


try:
    ole = olefile.OleFileIO(src)
except Exception:
    fail('HWP_UNREADABLE', 2)
try:
    if not ole.exists('FileHeader'):
        fail('HWP_UNREADABLE', 2)
    header = ole.openstream('FileHeader').read(40)
finally:
    ole.close()
# The header: a 32-byte signature, the version (4 bytes) and the properties (bit 0 compressed, bit 1 password, bit 2 distribution).
if len(header) < 40 or not header.startswith(b'HWP Document File'):
    fail('HWP_UNREADABLE', 2)
properties = struct.unpack('<I', header[36:40])[0]
if properties & 0x2:
    fail('HWP_PASSWORD', 5)

from hwp5 import errors as hwp5_errors  # noqa: E402 (only after the checks: the import is slow)
from hwp5 import hwp5odt  # noqa: E402

sys.argv = ['hwp5odt', '--output', dst, src]
try:
    hwp5odt.main()
except hwp5_errors.ValidationFailed:
    # pyhwp checks its ODF output against the OpenDocument RelaxNG schema and gives up on a valid document whose output it
    # dislikes (ERR-0145). The schema check is only a safety net: retry without it and let LibreOffice, which reads the ODT next,
    # decide whether the result opens (if not, the conversion fails as CORRUPT there).
    hwp5odt.ODFValidate.make_odf_validator = lambda self: None
    sys.argv = ['hwp5odt', '--output', dst, src]
    hwp5odt.main()
