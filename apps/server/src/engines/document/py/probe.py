"""Prints which of the document tools' Python modules can be imported, as one JSON line."""
import importlib
import json

found = {}
for name, module in {'pdf2docx': 'pdf2docx', 'pymupdf4llm': 'pymupdf4llm', 'pptx': 'pptx', 'openpyxl': 'openpyxl', 'fitz': 'fitz', 'hwp5': 'hwp5.hwp5odt'}.items():
    try:
        importlib.import_module(module)
        found[name] = True
    except Exception:
        found[name] = False
print(json.dumps(found))
