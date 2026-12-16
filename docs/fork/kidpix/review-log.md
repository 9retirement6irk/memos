# Kid Pix mode: review log

Results of working through `review-checklist.md`. Where a row appears here, this standing replaces the one in the checklist.

## Pass 1: rows built but never compared (13 November 2026)

Fixes are in draft PR memos #11 (`fix/kidpix-review-pass-1`). "Matched" below means matched once that PR is merged.

| Row | Was | Found in the original | Now |
|---|---|---|---|
| 1.2 | Built | Each button's hover script has its own frame order: Fill Bucket 0,1,2,3,4,3; Backgrounds 1,2,3,2 from frame 1; Eraser 1,2,3,4,1,2; Text and Stickers four frames. 110 ms a step. The fork looped 0..n in order | Matched (five buttons checked against their scripts) |
| 1.3 | Built | Hover plays the tool's own clip on every pass of the script (Text twice a pass). A click plays 1002 (1000 for libraries), and the button being replaced plays 1001. The fork had hover and click swapped | Matched |
| 1.2 | - | The chosen button flashes its lit frame for one step, then rests; nothing marks the tool in hand on the tube | Matched; the fork keeps its yellow ring on purpose |
| 1.6 | Matched | Tray pages go round: back from page 1 is the last page | Matched |
| 3.1 | Built | Pencil: hard-edged disc, a click leaves a dot. Chalk: 33% of a disc's pixels take 9% colour a press, a press every 3.5 px. Crayon: 27% take 26%, every px. Marker: a slanted oval tip, 29% (22% at the largest), every 3 px. The fork drew 1.5 px blobs and a flat band | Matched (line-centre coverage within a few percent) |
| 3.2 | Matched | Full reach of a press is 1/10/20, 9/15/23, 9/15/23, 13/19/25. The earlier figures measured the visibly inked part | Matched, with the new figures |
| 3.5 | Built | `continuous = off` tools (Draw kinds, most Realistic brushes) sound their loop only while moving: it stops within 50 ms of the pointer stopping, button still down. Direction clips play when a stroke sets off or reverses on an axis, vertical before horizontal; the cfg's north is down the screen. Shape sounds run from first press to last. Filled polygon plays 7314 and 7315 (its cfg section is malformed) | Matched |
| 3.7 | Differs | After the drag is let go the line bends toward the pointer with no button held; a click sets it. The curve is a cubic with both control points at the pointer | Matched; a second drag still works for touch |
| 3.8, 3.9 | Built | As the guide says | Matched |
| 4.6 | Built | All 45 brushes stroked and their clips named: every one matches `KIDPIX_TOOL_SOUNDS` | Matched |
| 12.4 | Built | Pointed at: fuse sparks, clip 1028 (script 1079). Click: lit frame, clip 1027. After 1.5 s: rings of 20 px spread from (50%, 89%) of the paper at one band per 110 ms, each band the picture's negative, with clip 7219; then the page is white. This is tool 123, the Big Eraser's Firecracker | Matched, except that the fork's rings do not travel (see below) |
| 7.2 | Built | 42 solid patterns confirmed (six pages of seven); solid clip 7217 confirmed | Blocked for the fills themselves |
| 7.4, 7.5, 7.7 | Built | - | Blocked |
| 8.5, 12.5 | Built / Not checked | - | Blocked |

### Differences kept on purpose

- **Firecracker rings.** In the original the bands also move outward a band a step, so every pixel flips to its negative about nine times a second for three seconds. The fork's rings stay where they land, and are skipped under reduced motion, to stay under three flashes a second.
- **Tool in hand.** The yellow ring on the chosen tube button is the fork's; the original shows nothing.

### New things seen on the way

- The brush tray shows its three-ball size control in Wacky mode too. Whether it does anything there is not yet checked (row 4.4).
- The Draw tray shows no page number when everything fits on one page; the fork does the same.
- 12.3: the Firecracker eraser's effect is now measured (the rings above). The other 15 Big Eraser effects are still stand-ins.
- Canvas captures of one stroke of every Realistic and Wacky brush in the original are saved for pass 2.

### What blocks the rest

- **Fill Bucket under Wine:** a fill plays its clip but paints nothing, on 24-bit and 16-bit displays, and the program then answers clicks very slowly. Fills, and anything that needs a filled picture, can't be compared until that is solved.
- **Stickers under Wine:** still stops the program, so library tools and row 12.5 wait.
- **File dialogs:** Add Graphic was not attempted (row 8.5).

### Method notes

- Clip timing: the recorded audio runs about three times faster than real time and not evenly, so a clip's position is taken as a fraction of the recording and scaled to the wall-clock length of the action.
- `xdotool` must leave 0.3 s between selecting a tray option and using it, or the original drops the click.
- Button scripts are read with a small parser (`tscr.py`): op 0x10 draws frames, 0x01 waits a step, 0x03 plays a clip. A button has three in a row: rest, chosen, pointed at.
