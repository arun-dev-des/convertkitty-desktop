"""PDF to Word: python3 to_docx.py input.pdf output.docx

Tables are found by looking at every line and rectangle of a page, which takes seconds on most pages and minutes on a few (a page of
a paper with big result tables took 100 s). The caller first runs this with tables on and a time limit, and if that is not met,
again with PDF2DOCX_TABLES=0: the table cells then come out as paragraphs, and the whole document in a tenth of the time.
"""
import os
import sys

from pdf2docx import Converter

source, target = sys.argv[1], sys.argv[2]
tables = os.environ.get('PDF2DOCX_TABLES', '1') != '0'
converter = Converter(source)
try:
    converter.convert(target, start=0, end=None, multi_processing=False, parse_lattice_table=tables, parse_stream_table=tables)
finally:
    converter.close()
