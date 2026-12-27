"""HTML to PDF with WeasyPrint, the only way the server uses it.

    python3 weasy.py input.html output.pdf
    python3 weasy.py --version

WeasyPrint fetches whatever an HTML page points at (pictures, style sheets, fonts). The worker has no network, but a page can also
name local files, so the fetcher below allows `data:` URLs and files inside the input's own folder (which holds only the input),
and refuses everything else.
"""
import pathlib
import sys
import urllib.parse

import weasyprint
from weasyprint import CSS, HTML, default_url_fetcher

if sys.argv[1:] == ['--version']:
    print(f'WeasyPrint version {weasyprint.__version__}')
    sys.exit(0)

source, target = pathlib.Path(sys.argv[1]).resolve(), sys.argv[2]
root = source.parent


def fetch(url, *args, **kwargs):
    if url.startswith('data:'):
        return default_url_fetcher(url, *args, **kwargs)
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme == 'file':
        path = pathlib.Path(urllib.parse.unquote(parsed.path)).resolve()
        if root == path.parent or root in path.parents:
            return default_url_fetcher(url, *args, **kwargs)
    raise ValueError(f'blocked: {url[:80]}')


# A page without its own @page rule gets a margin and a paper size (WeasyPrint's default is no margin at all).
PAGE = CSS(string='@page { size: A4; margin: 18mm 16mm; } pre, code { white-space: pre-wrap; overflow-wrap: anywhere; }')
HTML(filename=str(source), url_fetcher=fetch).write_pdf(target, stylesheets=[PAGE])
