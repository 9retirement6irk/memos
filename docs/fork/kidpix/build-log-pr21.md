# Kid Pix mode: build log for memos #21 (panels, cursors, Stamp Editor, picker, textures, help, Idea Machine)

16 November 2026. Draft PR memos #21 (`feat/kidpix-panels-and-more`), after the scissors (#19, merged). These were builds from the disc's files, not side-by-side comparisons; the emulator was not run. Where a checklist row appears, this standing replaces the checklist's.

| Row | Was | Now |
|---|---|---|
| 8.1 | Missing | Built: Mega-Mixer / Mini-Mixer panel, animated (scripts 18090 to 18095, clips 18031 to 18036) |
| 12.1 | Missing | Built: Little Eraser / Big Eraser panel (scripts 18134 to 18139, clips 18046 to 18051) |
| 1.5 | Missing | Built: 29 cursors decoded; tool-to-cursor mapping read off the pictures, not verified |
| 9.3 | Missing | Built: 32 / 64 / 96 px; small and large not measured |
| 9.4 | Missing | Built: Stamp Editor in the disc's window art with its clips |
| 2.x (picker) | Differs | Built: the disc's picker panel and grid, Eye Dropper |
| 3.6, 4.10 | Missing | Built: 20 textures for Chalk, Crayon, Marker; applied when a stroke ends, not while drawing |
| 13.2 | Missing | Built: question-mark help, 83 lines with narration; window is the fork's own |
| 13.4 | Missing | Built: Idea Machine, 572 starters in 52 folders; window is the fork's own |
| 1.8 | Missing | Idea Machine and Help cap buttons work; Play and Go to SlideShow stay out of scope |

## Formats found

- **Cursors** (`General.MHK`, `tCUR`, 68 bytes): 16 x 16 one-bit picture, 16 x 16 mask, then the hot spot as (row, column).
- **Stamp Editor** (`StampEd.MHK`): window frame 0 at (154, 99); drawing square 256 px at (320, 124); preview at (611, 124); colour grid frame 31; six tool buttons and three text buttons as script triples (rest, pressed with clip, pointed at) from 14004.
- **Picker** (`BigPicker.MHK`): panel frame 0, grid frame 6 at (21, 12) on the panel, Eye Dropper frames 2 to 5 at (63, 185); clips 1500 close, 1501 open, 1502 dropper.
- **Textures** (`TextureMaps.MHK`): 20 `tBMP`, 600 x 452, 8-bit run-length (format 0x12), full-range gray.
- **Help**: `KP.cfg` gives each key a clip number (9000 to 9179, in `RHelpDlg.MHK`); `kplang_en.ini` `[HelpStrings]` gives the words. Clips are 16-bit, some IMA ADPCM at 44.1 kHz, some plain at 22.05 kHz.
- **Idea Machine** (`.kpx`): a Mohawk archive with the picture twice as `tBMP` holding a JPEG (600 x 452), a 96 x 72 `tTHM` thumbnail, and sometimes a `tWAV` (21 files; not used).
- Several `TP.MHK` frames end a few bytes short; padding the data before decoding recovers them.

## Open points from this build

- The help line for the editor's blue-arrow button says "upside down"; the guide says flip left to right. The fork flips left to right.
- Help calls the kinds "Big Mixer", "Mixer Wand" and "Mini Eraser"; the fork labels them Mega-Mixer, Mini-Mixer and Little Eraser.
- An edited stamp is not kept after the mode closes, and the tray shows the original.
- `web/public/kidpix` is now 34 MB (was 19 MB).
- Still not built: Sound Art, tool help for the text tray's controls, the letter stamps beyond A to Z, loose stickers and text boxes, moving-paint animation, blend-fill dragging, Undo Guy's redo.
