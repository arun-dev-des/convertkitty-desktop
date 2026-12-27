"""PDF to Markdown: python3 to_markdown.py input.pdf output.md"""
import sys

import pymupdf4llm

source, target = sys.argv[1], sys.argv[2]
text = pymupdf4llm.to_markdown(source)
with open(target, 'w', encoding='utf-8') as out:
    out.write(text)
