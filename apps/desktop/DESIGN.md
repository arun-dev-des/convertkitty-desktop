# ConvertKitty for the desktop: how it should feel

The website converts a file at a time and hands back a download. On a computer the files are already there, there are often hundreds of
them, and nothing has to be downloaded. So this is not the website in a window.

## The one path everybody takes

1. **Drop** files and folders, any mix, any number.
2. **Check** one format for each kind of file (videos to MP4, pictures to JPG…). It is already filled in.
3. **Convert.** The results are on the disk as they finish.

Dropping and pressing the one big button must be enough. Everything else is optional.

## Decisions

- **Files are grouped by kind, and the format is chosen for the group.** 300 photos are one decision, not 300. One file, or a selection,
  can still be given another format.
- **There is no download step.** Results are saved next to the originals, or in a folder the person picks. Folders that were dropped keep
  their shape inside it.
- **Originals are never changed, and nothing is ever overwritten.** A name that is taken gets " (2)".
- **One bad file never stops the rest.** Problems are collected under their own tab, each with a reason and what to do, and can be tried again.
- **Room on the disk is checked first**, and a half-made file never appears under its final name.
- **Progress is about the whole batch:** how many are done, about how long is left; pause and stop. The Dock shows it too, and the Mac does not
  go to sleep in the middle.
- **Locked archives ask for their password in the list**, and one password can be used for all of them.
- **Files that can't be converted are said once, in one line**, not as a hundred red rows.
- **Nothing leaves the computer.** The app refuses every connection its window could make, and ffmpeg may open files only. On the Mac every
  program it starts is cut off from the network by macOS; on Windows they are only pointed at a proxy that doesn't exist.
- **A menu shows only what this file can really become**, and gets a second column when the list is long.
- **The programs that do the work stay out of sight:** no window, no place in the Dock, none left running after Stop or Quit.

## The window

- *Empty:* the whole window is the place to drop.
- *With files:* the list, one bar below it: where to save on the left, the one button on the right.
- *Working:* the same bar turns into the progress of the batch.
- *Finished:* the same bar says what was saved, with Show in Finder.

Keys: Cmd-O add, Cmd-Return convert, Space preview, Delete remove, Cmd-A all, Esc nothing.
