# Kid Pix mode: what the original has that the fork doesn't

Audit of Kid Pix Deluxe 4 against the fork's Kid Pix mode (`web/src/components/DrawingSheet/kidpix`), 13 November 2026. State compared: main plus the Spray Can change.

## Status since the audit

- **Done, merged (memos #3):** #1 pencil shapes; #6 three Fill Buckets with the 42 one-colour patterns (dragging a blend while held is still missing); #10 stickers in a frame to move, resize and flip (only the last one stays loose).
- **Built, in draft (memos #4):** #20 inserting pictures from the device or Immich, placed in the sticker's frame. The four fit choices and Import Background are not built.
- **Built, in draft (memos #6):** Spray Can timing and sounds (#5, apart from the mode toggle), and the tray's tool-kind animations for the pencils, the brush and can, and the buckets.
- Everything else in the table is still open.

## Side by side with the original (13 November 2026)

The original runs under Wine, so behaviour can be measured, not inferred. Corrections and findings so far:

- **Spray Can has no sizes** (the size panel is blank for it). Gap #5's "sizes" was wrong.
- **Spray Can timing:** one picture exactly on the pointer at press, then one every 108 ms, moving or not. No scatter. Picked at random from the set.
- **3D shapes sound:** clip 7200 loops while held (exact match to a recording); a single tap is silent. The config reading that said "silent" was wrong: the can's class inherits `SimpleBitmap`'s start sound.
- **Moving paint:** each drop plays one animation script once, then its last frame stays as paint. Each script has its own clip.
- **Tray kinds:** three button scripts each, in this order: put down (ends in the resting pose), pick up (ends in the held pose), wiggle (played on pointing at a resting kind). Steps are about 110 ms. On a click the new kind is picked up first; the old one is put down after, and the options change then. Pointing at, or clicking, the kind already in hand does nothing.
- **Sprite placement:** a frame's top-left is the script's rectangle origin plus the step's position, less `REGS[frame + 1]`. The tray panels sit at (114, 485) on the 800 x 600 screen: 429 for pencils, 433 for paint, 431 for buckets.
- **Tray paging:** the original shows one row of 5 to 7 options with a page number between the arrows. The fork shows two rows and scrolls.
- **Sizes:** the Pencil and the paint brush have one three-size control, not five dots.
- **Paint tray:** two mode buttons (Realistic / Wacky for the brush, mouse-move / hands-free for Sound Art, 3D shapes / moving paint for the can) sit left of the options.
- **Text tray:** font box with arrows, size box, bold / italic / underline, three alignments, a read-aloud button and a voice box.
- **Not yet compared:** stickers, stamps, mixers, backgrounds, sounds, animations, grab and erasers. The original stopped responding when the Stickers tool was opened under Wine; the library tools need another way in.

### Running the original

- 32-bit Wine prefix; the install folder holds `Program/*` from the installer plus the discs' `Data`, `Fonts`, `Idea Machine`, `Libraries`, `QTmovies`. The same folders are mapped as drive D:, typed `cdrom`, with a `.windows-label` file saying `Kp_cd`.
- It refuses to start without a sound device. An ALSA `file` device over `null` satisfies it and records what it plays (32-bit float, stereo, 48 kHz, written faster than real time).
- `Xvfb` at 1024 x 768; the 800 x 600 game sits at (112, 103). `xdotool` drives it; `ffmpeg -f x11grab -c:v ffv1` records it losslessly.
- Clips are identified by normalised cross-correlation of the recording against every clip on the disc.

## What was checked

- The disc's own User Guide (PDF on disc 2): the tools, text, grab, libraries, import, picture and menu chapters were read in full. The SlideShow chapter and the FAQ were skipped.
- Every archive on both discs (68 `.MHK`, 194 `.klb`), by resource type and count, with the unused bitmap groups rendered and looked at.
- The program's tool table (139 tools, from `KP.exe`) and the section list of `KP.cfg`.
- Not done: reading all 2,888 lines of `KP.cfg`, or further disassembly of `KP.exe`. Tool behaviour that lives only in the program (how each Wacky Brush draws) can now be measured by running it.

## Gaps that fit a still drawing

Ordered roughly by how visible they are in the original's tray. The "In the fork" column is as of the audit; see Status above for what has changed.

| # | Original | In the fork at the audit | Assets on disc |
|---|---|---|---|
| 1 | **Pencil shapes**: freehand, straight line, curve, rectangle, oval, polygon; filled or empty | Freehand only, 5 sizes | Tray icons in `TP.MHK` frames 510-536; tools 103-110 |
| 2 | **Paintbrush modes**: Realistic (20 brushes, with sizes) and Wacky (25) as a toggle | All 45 in one strip, no sizes, strokes are stand-ins | 60 brush tips in `Brushes.MHK`; per-brush settings in `KP.cfg` (`[RealBrush]`, `[CustomBrush1-16]`) |
| 3 | **ABC Text brush**: type your own text for Wacky brush 39 to paint | Brush exists, text is fixed | `RABCTextDlg.MHK` |
| 4 | **Sound Art**: 10 mouse-move and 10 hands-free brushes driven by the microphone | Not built | Icons 3545-3564 in `Icons.MHK` |
| 5 | **Spray Can** the 3D Shapes / Moving Paint toggle, and moving paint's own sounds and animations | One strip of 35 sets, silent | `Anims.MHK`: 144 clips, 752 scripts |
| 6 | **Three Fill Buckets**: Solid (plain colour or one of 42 one-colour patterns), Blend, Pattern. A blend can be dragged while held | One strip: colour, 49 patterns, 63 blends. The 42 one-colour patterns are missing | `TP.MHK` bitmaps 20500-20541, 21500-21541 |
| 7 | **Mixers**: Mega (whole picture) and Mini (where you drag) as two kinds; Mini has sizes | One strip of 34, no sizes | Kind art in `TP.MHK` |
| 8 | **Rubber Stamps**: three sizes; Stamp Editor (pencil, fill, flip, rotate, undo, restore) | One size, no editor | `StampEd.MHK` (art, palette, 11 clips) |
| 9 | **Letter stamps**: 82 glyphs (A-Z, digits, punctuation, more) with spoken names | 26 letters | `TP.MHK` bitmaps 22000-22081, 93 clips |
| 10 | **Stickers** stay movable, with scale and flip handles, until flattened | Stamped at once at one size | Handle art under `[EditFrame]` |
| 11 | **Text boxes**: font, size, bold, italic, underline, alignment, colour; read aloud; spell check | One line, one size, 8 fonts | 21 fonts in `Fonts/` |
| 12 | **Grab tool**: hand, scissors (free, polygon, circle, square), 14 cookie cutters, trash, copy, paste | "Moving Van" moves all the paint | `CutRgns.MHK` (14 icons, 10 regions) |
| 13 | **Erasers**: Little Eraser with round or square tip, Big Eraser (whole picture) | 4 square sizes and 16 screen wipes | Kind art in `TP.MHK` |
| 14 | **Colour Picker**: Kid Pix's own grid (regular colours, greys, skin tones) and the Eye Dropper | The fork's own palette pop-up, no dropper | `LittlePicker.MHK`, `BigPicker.MHK` (4 clips) |
| 15 | **Paper Texture**: 20 textures that show through Crayon, Chalk and Marker | Not built | `TextureMaps.MHK` (600 x 452 each) |
| 16 | **Undo Guy redoes** on a second click | Undo only (12 steps, where Kid Pix has 1) | - |
| 17 | **Tool cursors** | Browser cursor | 29 in `General.MHK` |
| 18 | **Help button**: click it, then anything, to hear it explained; tool tips | Top-cap buttons are art only | `RHelpDlg.MHK` (180 clips), `EaselHelp.MHK` |
| 19 | **Idea Machine**: picture starters (cards, masks, maps, calendars) | Not built | 572 `.kpx` templates, 86 MB; format not yet decoded |
| 20 | **Add Graphic / Import Background** with four fit choices | The sheet's own image insert, outside the mode | - |
| 21 | **Tray paging**: one row of options with a page number | Two rows, scrolled | Digit art in `TP.MHK` |
| 22 | **Tray animations** for the mixers, erasers and grab kinds | Those tools have no kinds yet | Scripts 18090-18095, 18128-18139 |

## Parts of the original that don't fit a still drawing

A memo's drawing is saved as a PNG, so these have nowhere to live without a new design:

- Animations library (`Toons`, 10 folders, 106 animations) and the Play button.
- Sounds library (13 folders, 112 sounds), recording, and a picture's attached sound.
- QuickTime movies (12 on the disc).
- SlideShow, its 30 transitions and their 31 sounds.
- Printing, export, user log-in, Small Kids Mode, Spanish mode, e-mail, teacher notes.

## Known defects still open

- Text typed with the text tool is reported to vanish on Enter or click-out in Chrome. Not reproduced in headless Chrome (dev and production builds, desktop and phone sizes), including against the fork's paged drawing sheet.
- The hand and eraser buttons sit a row higher than in Kid Pix, so a faint square shows behind them.
- The options panel's pointed right end is hidden under the paging arrows.

## Sounds

The mode ships 225 clips in its main sprite (249 with memos #6, which also ships moving paint's 144 as a file per set). Not shipped: help narration (180), slide transitions (31), the file picker (21), the Stamp Editor (11), the colour picker (4), and the letter-stamp names beyond A-Z. `FeltPenSnds.MHK` (8) is never loaded by the program itself.
