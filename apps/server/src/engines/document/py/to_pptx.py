"""Pictures to PowerPoint, one slide each: python3 to_pptx.py output.pptx page1.png page2.png ...

The first picture sets the slide's shape; every picture is fitted into the slide.
"""
import sys

from PIL import Image
from pptx import Presentation
from pptx.util import Emu

target, pictures = sys.argv[1], sys.argv[2:]
presentation = Presentation()
with Image.open(pictures[0]) as first:
    width_px, height_px = first.size
# Slides are 10 inches wide, as tall as the first page is.
presentation.slide_width = Emu(9144000)
presentation.slide_height = Emu(int(9144000 * height_px / width_px))
blank = presentation.slide_layouts[6]
for picture in pictures:
    slide = presentation.slides.add_slide(blank)
    with Image.open(picture) as image:
        w, h = image.size
    scale = min(presentation.slide_width / w, presentation.slide_height / h)
    pw, ph = int(w * scale), int(h * scale)
    left, top = (presentation.slide_width - pw) // 2, (presentation.slide_height - ph) // 2
    slide.shapes.add_picture(picture, left, top, pw, ph)
presentation.save(target)
