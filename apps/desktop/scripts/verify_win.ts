/** Checks the Windows set without running it: every library a program names must be beside it, or be Windows' own.   node scripts/verify_win.ts */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { imports } from './windows.ts';

const root = path.join(import.meta.dirname, '../tools/win32-x64');
const all = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(exe|dll|com|bin|pyd)$/i.test(f));
/** Folders a program looks in: its own, and the program folders it belongs to. */
const names = (dir: string) => new Set(readdirSync(path.join(root, dir)).map((n) => n.toLowerCase()));
const shared = new Map([['LibreOffice', ['program']], ['Inkscape', ['bin']], ['calibre', ['app/bin', '']], ['fontforge', ['bin']], ['unix', ['bin']], ['python', ['', 'DLLs', 'Lib/site-packages/numpy.libs', 'Lib/site-packages/pymupdf']]].map(([k, v]) => [k as string, (v as string[]).map((d) => names(path.join(k as string, d)))]));
const own = /^(api-ms-win-.*|ext-ms-.*|kernel32|kernelbase|ntdll|advapi32|avrt|bcrypt|bcryptprimitives|cfgmgr32|combase|comctl32|comdlg32|credui|crypt32|cryptbase|cryptui|d2d1|d3d9|d3d10(_1)?|d3d11|d3d12|d3dcompiler_47|d3dscache|dbghelp|dcomp|dhcpcsvc|dnsapi|dwmapi|dwrite|dxgi|dxva2|esent|fontsub|gdi32|gdiplus|hid|httpapi|imagehlp|imm32|iphlpapi|mf|mfplat|mfreadwrite|mfcore|mpr|mscoree|msi|msimg32|msvcrt|mswsock|ncrypt|netapi32|normaliz|odbc32|oleacc|ole32|oleaut32|opengl32|pdh|powrprof|propsys|psapi|rpcrt4|secur32|sensapi|setupapi|shcore|shell32|shlwapi|sspicli|t2embed|uiautomationcore|urlmon|user32|userenv|usp10|uxtheme|version|winhttp|wininet|winmm|winscard|wintrust|wldap32|ws2_32|wsock32|wtsapi32|xinput.*|xmllite|icuuc|icuin|icu|directml|avicap32|mfc.*|ktmw32|winusb|bluetoothapis|wlanapi|tdh|dsound|ddraw|glu32|msacm32|msvfw32|rstrtmgr|cabinet|dsrole|winspool|mscms|dbgeng|activeds|mfplay|oledlg|wer|authz|mmdevapi|evr)\.(dll|drv)$/;
/** Parts nothing here uses: Java, Windows Media, Qt's extra bindings, terminal and database modules of FontForge's Python. */
const unused = /^(jawt|bthprops|qt6\w+|libncursesw6|libpanelw6|libmpdec-4|libcrypto-4-x64|libssl-4-x64|libsqlite3-0|tcl86|tk86|libx264-165|libgnutls-30|libavif-16)\.(dll|cpl)$/;
const missing = new Map<string, string[]>();
for (const file of all) {
  const beside = names(path.dirname(file));
  const near = shared.get(file.split(path.sep)[0]!) ?? [names('')];
  for (const name of imports(path.join(root, file)).map((n) => n.toLowerCase())) if (!own.test(name) && !unused.test(name) && !beside.has(name) && !near.some((s) => s.has(name))) missing.set(name, [...(missing.get(name) ?? []), file]);
}
console.log(`${all.length} programs and libraries, ${missing.size} names not found`);
for (const [name, by] of missing) console.log(name, '←', by.length, by.slice(0, 3).join(', '));
process.exitCode = missing.size ? 1 : 0;
