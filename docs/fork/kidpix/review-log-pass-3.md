# Kid Pix mode: review log, pass 3 (wands, erasers, the last five brushes)

14 November 2026. Continues `review-log-pass-2.md` (merged as memos #12). Fixes here are in draft PR memos #13 (`fix/kidpix-review-pass-3`). Where a row appears, this standing replaces the checklist's.

| Row | Was | Found in the original | Now |
|---|---|---|---|
| 4.5 | 20 of 25 | The last five recorded as frame sequences (below) | All 25 follow the original |
| 8.3 | Stand-in | Twelve wands dragged across one test picture (below) | Matched for the nine that show on flat colour |
| 8.1 | Missing | Tray has two kinds (Mega-mixer, wand), the size control, and six butterfly previews a page | Still missing as a panel; sizes now show for a wand |
| 12.1 | Missing | Tray has two kinds: Little Eraser, Big Eraser | Still missing as a panel |
| 12.2 | Partly | Little Eraser: 2, 10 or 20 px; round or square (a two-button toggle); leaves white; plays the pencil's clips (7286, and its direction clips) | Matched, except it shows the drawing beneath instead of white |
| 12.3 | Stand-in | Firecracker and Explode are the rings, centred on the click. The other 14 clear the page at once under Wine | 2 of 16 matched; 14 Blocked |

## Mixer wands

- **Once per stroke.** A stroke that crosses itself does not apply the effect twice. An XRay band is evenly negative along its whole length.
- **Tip:** a hard-edged disc 10, 15 or 23 px across (69, 181 and 401 px for a tap). The original starts at the smallest.
- **Per wand, on green shapes over white:** Smear drags neighbouring colour along the stroke, softly. Greyscale gives white on pure green (brightness is the strongest channel). Colorize gives the colour in hand. XRay the negative. Emboss flat grey. Edge near-white. Nuclear magenta on green, white unchanged. Solarize black. HueShift a blue-green (+30 degrees). Blur, Posterize and Mosaic show no change on flat colour.
- **Clips:** Smear 7295 and 7296; Blur 7295 and 7289 (the plain brush's set, not its cfg section's 7255/7256); the other ten 7255 and 7256.
- Undo Guy restores the picture exactly after each wand stroke.

## Little Eraser

- The size control's three positions give 2, 10 and 20 px. With the square tip chosen, the size control itself shows squares.
- Round: taps of 76 and 308 px (discs of 10 and 20). Square: 100 and 400 px.
- The tray's second box, beside the round/square toggle, is empty for the Little Eraser.

## Big Eraser

- Five effects a page, four pages; the first is the Firecracker.
- Firecracker (effect 1) and Explode (effect 11) are identical: the 20 px negative rings from pass 1, but centred on the click, over about 2.8 s.
- For the other 14 only two frames change at 20 frames a second: the picture, then a white page. Slowing the process to about 6% with SIGSTOP/SIGCONT made no difference, so the transition is not drawn to the screen under Wine at all.
- Undo Guy restores the picture after every effect.

## The last five Wacky brushes

| Tool | Brush | In the original |
|---|---|---|
| 20 | Madona | Redrawn as the pointer moves. A pyramid seen from above: a 20 px square base centred on the press, the tip at the pointer, each of the four faces its own colour, picked per stroke. A tap alone shows four triangles in a square |
| 22 | Spiral | Redrawn as the pointer moves. A disc centred on the press, out to the pointer, filled with many thin coloured bands that wind about one and a half turns between centre and edge at 224 px |
| 23 | Poly | Redrawn as the pointer moves. A thin line from the press to the pointer at first, then a filled shape in the colour that gains a fixed corner about every 0.9 s. A tap leaves nothing |
| 24 | TriSpin | A 30 px black tile at each pointer sample, with a triangle shaded dark blue to olive to red that turns a few degrees from one stamp to the next |
| 25 | WhispyCircle | The same black tile with two thin rings, green outside and brownish inside |

## Method notes

- The Wacky tray's pages on a fresh start: 01 is Madona to TriSpin, 02 WhispyCircle to ScratchyPen, 03 LoopingLine to Window, 04 Door to ABC, 05 Rainbow to Tree.
- A Firecracker click between recordings sometimes fails to register; check the page is clean before trusting a capture.
- Size balls sit at about (468-476, 603 / 621 / 646) on the 1024 x 768 screen; the top one is small and easy to miss.

## Still open after three passes

- **Blocked under Wine:** Fill Bucket (7.2, 7.4, 7.5, 7.7), 14 Big Eraser effects (12.3), Stickers and the other library tools (section 9, 12.5), Add Graphic (8.5).
- **Not modeled:** Particle's animation after release; glint, dry-out and smear settings of the Realistic brushes; Kaleidoscope and Pointilize are only close.
- **Builds, not comparisons:** the mixer and eraser kind panels (8.1, 12.1), Sound Art, and the rest of the Missing rows.
- **Decisions waiting:** tool names (1.4), the Draw tray's two-row shapes (1.7), picker on hover (2.1), drag or click for stickers (9.6), a background replacing the paint (9.10), styling highlighted text (10.8), undo depth (12.6), and whether the Little Eraser should leave white.
