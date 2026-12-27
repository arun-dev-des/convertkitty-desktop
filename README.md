# ConvertKitty for desktop

Converts documents, spreadsheets, presentations, e-books, pictures, camera RAW, drawings, fonts, archives, audio and video on your own
computer. Drop a file or a whole folder. Nothing is uploaded: the app itself refuses network connections.

**[Download the latest version](../../releases/latest)** · [convertkitty.com](https://convertkitty.com)

| Computer | File |
|---|---|
| Mac with an M1 or later | `ConvertKitty-…-arm64.dmg` |
| Mac with an Intel processor | `ConvertKitty-…-x64.dmg` |
| Windows 10 or 11, 64-bit | `ConvertKitty-…-Setup.exe` |

The Mac versions are signed and checked by Apple (macOS 13 or later). The Windows version is not signed yet, so Windows shows "Windows
protected your PC": choose *More info*, then *Run anyway*.

## Source code

This is the complete source code of the app, under the [GNU AGPL 3.0](LICENSE). The programs it converts with (LibreOffice, Inkscape,
calibre, FFmpeg, Ghostscript and others) are separate works with their own licences; [NOTICE.txt](apps/desktop/build/NOTICE.txt) lists each
one with its version and where its source code is.

    npm install
    cd apps/desktop
    node scripts/tools.ts <system>        darwin-arm64, darwin-x64 or win32-x64: downloads the programs inside, needs a Mac
    node scripts/programs.ts <system>
    npm start                             run it
    node scripts/dist.ts <system>         pack it

`apps/server` holds the converters the app shares with the former website server, `packages/shared` the lists of formats.
`try/` installs a release on a real Windows PC and an M1 Mac and converts sample files with it.
