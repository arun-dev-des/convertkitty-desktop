"""Checks a Mac's set of programs without running them: python3 scripts/verify.py tools/darwin-arm64 arm64

Every program and library must hold code for the chip, and every library it names must be there (or be macOS' own)."""
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

root, chip = os.path.abspath(sys.argv[1]), sys.argv[2]
MAGIC = {b'\xcf\xfa\xed\xfe', b'\xca\xfe\xba\xbe'}
files = []
for base, _, names in os.walk(root):
    for name in names:
        full = os.path.join(base, name)
        if os.path.islink(full) or os.path.getsize(full) < 4096:
            continue
        with open(full, 'rb') as f:
            if f.read(4) in MAGIC and not name.endswith('.class'):
                files.append(full)


def sh(*args):
    return subprocess.run(args, capture_output=True, text=True).stdout


def look(file):
    bad = []
    if chip not in sh('lipo', '-archs', file).split():
        return [f'{file}: {sh("lipo", "-archs", file).strip()}']
    load = sh('otool', '-arch', chip, '-l', file)
    rpaths = re.findall(r'cmd LC_RPATH\n.*\n\s+path (.*) \(offset', load)
    here = os.path.dirname(file)
    # What @executable_path means depends on the program that loads the library: any program folder above it will do.
    above = []
    at = here
    while at.startswith(root):
        above += [at, os.path.join(at, 'MacOS'), os.path.join(at, 'bin')]
        at = os.path.dirname(at)
    for kind, name in re.findall(r'cmd (LC_LOAD_DYLIB|LC_LOAD_WEAK_DYLIB|LC_REEXPORT_DYLIB)\n.*\n\s+name (.*) \(offset', load):
        if name.startswith(('/usr/lib/', '/System/')) or kind == 'LC_LOAD_WEAK_DYLIB':
            continue
        spots = []
        if name.startswith('@loader_path'):
            spots = [name.replace('@loader_path', here)]
        elif name.startswith('@executable_path'):
            spots = [name.replace('@executable_path', a) for a in above]
        elif name.startswith('@rpath'):
            for r in rpaths + ['@loader_path', '@loader_path/../lib', '@executable_path/../Frameworks', '@executable_path/../lib']:
                for a in above if '@executable_path' in r else [here]:
                    spots.append(name.replace('@rpath', r.replace('@loader_path', here).replace('@executable_path', a)))
        if not any(os.path.exists(s) for s in spots):
            bad.append(f'{os.path.relpath(file, root)} needs {name}')
    return bad


with ThreadPoolExecutor(6) as pool:
    bad = [b for found in pool.map(look, files) for b in found]
print(f'{len(files)} programs and libraries for {chip}, {len(bad)} problems')
print('\n'.join(bad[:40]))
sys.exit(1 if bad else 0)
