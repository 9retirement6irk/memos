# Kid Pix mode: review log, pass 4 (moving paint, Wacky brushes after release, stamps)

16 November 2026. The original was run again under Wine (recipe in `gap-audit.md`). Fixes are in draft PR memos #23 (`feat/kidpix-moving-paint`). Draft PR #22 (loose stickers and text boxes) was still unmerged, so nothing here builds on it.

| Row | Was | Found in the original | Now |
|---|---|---|---|
| 4.9 | Not checked | All 25 Wacky brushes drawn and captured 0.4, 1.2, 2.5 and 5 s after release: no pixel changes (one brush showed 8 px of noise) | Matched: nothing animates after release |
| 6.4 | Partly | Not re-recorded; the animations are the disc's scripts in `Anims.MHK` (20 sets, 6,150 frames, 18 megapixels) | Built: each drop plays every other step over the paint, then lands |
| 9.2, 9.3 | Blocked / guessed | Rubber Stamps opens under Wine. Tray: folder name with count ("Ad Lib (112)"), up/down arrows, three sizes, an Edit pencil button, five stamps a page. A palm stamp previews at 34 x 44 px (middle) and 68 x 88 px (large) | Sizes corrected to 32 / 64 / 128 px |

## Notes

- **Stamps under Wine:** the stamp follows the pointer as a preview, but a click leaves nothing on the page, as with the Fill Bucket. Stickers was not retried.
- **Particle brush** left nothing visible on the page in this run (second row of page 02); worth a closer look against the fork's version.
- **Letter-stamp names (PR #22):** an offline speech recogniser (pocketsphinx) run over `TP.MHK` clips 22026 to 22059 heard "zero", "two", "four" at 22026, 22028, 22030 and "and", "plus", "minus", "equal" at 22038 to 22041. The stamps `& + - =` are bitmaps 22041 to 22044, so the clips are **not** in stamp order: three marks before `&` seem to have no clip. PR #22 maps clip = stamp number, which makes `&` say "equals". Best reading: digits 22026 to 22035; `!` and `?` 22036 and 22037; `, : ;` no clip; from `&` on, clip = stamp number minus 3. The recogniser was unreliable on the short clips, so this is inferred, not heard.
- **Moving paint timing:** one script step is about 110 ms; the fork shows every other step for 220 ms.

## Still blocked under Wine

- Big Eraser's 14 other effects (not drawn), Fill Bucket and so the Blend's slide (paints nothing), Add Graphic and Import Background (file dialog), Stickers (not retried).

## Still open

- Kaleidoscope and Pointilize against the original (not started).
- Text boxes: re-wrap on resize, copy and trash buttons, Kid Pix's spell-check window. Import Background. These wait on PR #22.
