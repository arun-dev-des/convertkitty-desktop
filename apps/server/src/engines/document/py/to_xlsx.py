"""PDF tables to Excel: python3 to_xlsx.py input.pdf output.xlsx

Every table PyMuPDF finds becomes a sheet ("Page 2 table 1"). A PDF with no table gets one sheet with its text, a line to a row.
The last line printed is JSON: {"tables": n}.
"""
import json
import sys

import fitz
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE


def clean(text):
    """Without the control characters some PDFs have between words, which Excel refuses."""
    return ILLEGAL_CHARACTERS_RE.sub(' ', text)


source, target = sys.argv[1], sys.argv[2]
doc = fitz.open(source)
book = Workbook()
book.remove(book.active)
found = 0
for number, page in enumerate(doc, start=1):
    if number > 200:
        break
    try:
        tables = page.find_tables().tables
    except Exception:
        tables = []
    for index, table in enumerate(tables, start=1):
        rows = table.extract()
        if not rows:
            continue
        sheet = book.create_sheet(f'Page {number} table {index}'[:31])
        for row in rows:
            sheet.append([clean(cell or '') for cell in row])
        found += 1
if found == 0:
    sheet = book.create_sheet('Text')
    for number, page in enumerate(doc, start=1):
        if number > 200:
            break
        for line in page.get_text().splitlines():
            if line.strip():
                sheet.append([clean(line)])
book.save(target)
print(json.dumps({'tables': found}))
