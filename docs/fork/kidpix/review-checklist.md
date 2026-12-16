# Kid Pix mode: review checklist against the original

Written 13 November 2026, against `main` at memos #8. Each row is one thing to compare: what Kid Pix Deluxe 4 does, and whether the fork's Kid Pix mode (`web/src/components/DrawingSheet/kidpix`) matches. `gap-audit.md` holds the findings so far; this list is the plan for finishing the comparison.

## Where each row comes from

- **User Guide** (`Kid Pix 4 User Guide.pdf`, 58 pages): read in full, including the SlideShow, menus and questions chapters. It says how each tool is meant to be used, step by step. Rows it adds or changes are marked **(guide)**.
- **`KP.exe` tool table:** 139 tools, listed in `data.ts` as `KIDPIX_TOOL_NAMES`. Tool numbers below are indexes into it.
- **`KP.cfg`:** 2,888 lines. Per-brush settings (`[Airbrush]`, `[CustomBrush1-16]`, ...), per-tool sounds (`[<Tool>Snd]`), and which archive each screen loads.
- **`kplang_en.ini`:** every menu item, tooltip and help sentence. The `[HelpStrings]` section names each control on the screen, so it doubles as the original's own feature list.
- **Archives:** `TP.MHK` (tray art and button scripts), `Easel.MHK`, `Icons.MHK`, `Brushes.MHK`, `Anims.MHK`, `Cyclic.MHK`, `CutRgns.MHK`, `StampEd.MHK`, `TextureMaps.MHK`, the pickers, and `Libraries/*.klb`.
- **The program running under Wine** (recipe in the gap audit). This is the only source for behaviour that lives in code, such as how a Wacky Brush draws.

Where the sources disagree on a name, the guide's is given first: Mega-mixer and Mini-mixer are "Big Mixer" and "Mixer Wand" in the help text; Little Eraser is "Mini Eraser".

## How to review a row

1. Read the guide's steps for it, then do them in the original and record: screen with `ffmpeg -f x11grab -c:v ffv1`, sound from the ALSA file device.
2. Do the same steps in the fork through the test page and Playwright, at 1280 x 768.
3. Compare four things: what is drawn, timing, sound (clip identified by cross-correlation), and what the tray shows.
4. Set the row's standing, and put any difference in the gap audit.

## Standing

- **Matched:** compared with the running original and found the same.
- **Built:** in the fork, but not yet compared side by side.
- **Stand-in:** in the fork, drawn by code written for it, known not to be the original's.
- **Differs:** in the fork, and known to work another way.
- **Missing:** not in the fork.
- **Blocked:** can't be compared yet. The original stops responding under Wine when Stickers is opened, so the library tools need another way in. Until then the guide is the reference for them.

## 1. Screen and chrome

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 1.1 | Tool tube: ten tools, two to a row (Draw, Text, Paint, Fill Bucket, Stickers, Rubber Stamps, Mixer, Backgrounds, Grab, Eraser), plus Animations and Sounds | Order, art and position of each button; the two the fork leaves out | Built; Animations and Sounds missing by design |
| 1.2 | A tube button loops five frames at about 107 ms while pointed at; the tool in hand rests on its lit frame | Frame order and pace per tool, all ten | Matched for Paint and Fill Bucket (memos #8); other eight Built |
| 1.3 | Hover and select clips per button (`Easel.MHK` button scripts) | Clip played on hover and on click, per tool | Built |
| 1.4 | Rollover names on every control (`[ToolTips]`: "Draw", "Paint", "Fill Bucket", "Grab", ...) | The fork shows "Pencil", "Wacky Brush", "Paint Can", "Moving Van" | Differs: names to settle |
| 1.5 | Tool cursors: 29 in `General.MHK` | Cursor per tool | Missing |
| 1.6 | Tray: kinds panel, mode buttons, options, paging arrows with a page number | Layout per tool at 800 x 600 | Matched for pencil, brush, can, buckets, text |
| 1.7 | The Draw tray shows its shapes as two rows of half-height icons beside the size control (seen in today's capture; the guide's figure groups them as freehand, curve, straight, then filled and empty shapes) | The fork shows the nine shapes in one row of full-size cells | Differs: re-check, the audit says one row everywhere |
| 1.8 | Top-cap buttons: Idea Machine, Help. Tray end: Play, Go to SlideShow | Art only in the fork | Missing (see section 13) |
| 1.9 | Splash screen and startup sound | The fork's splash and jingle | Stand-in |
| 1.10 | **(guide)** The menu bar is always visible: File, Edit, Add, Toolbox, Controls, Help | The fork has none; its items are tracked in section 13 | Missing by design |

## 2. Colour

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 2.1 | **(guide)** Moving the mouse toward the colour splotch pops the picker up; moving off it closes it | The fork opens on a click | Differs |
| 2.2 | Picker grid: regular colours, greys, skin tones (`LittlePicker.MHK`, `BigPicker.MHK`), 4 clips | The fork uses its own palette | Missing |
| 2.3 | **(guide)** Eye Dropper: click it, move over the picture and the splotch shows the colour under the pointer; a click takes it and closes the picker | | Missing |
| 2.4 | The colour in hand shows on the splotch, the tray's kinds and the first 20 brush icons | Tint and shading on each | Matched for pencils, brush, buckets |
| 2.5 | Colour click, clip 31504 | | Built |
| 2.6 | **(guide)** The colour in hand also sets the colour of selected text | See 10.8 | Built for new text only |

## 3. Draw (tools 99-110)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 3.1 | Four kinds: Pencil (solid), Chalk (soft, fuzzy), Crayon (hard, fuzzy), Marker (see-through); settings in `[Chalk]`, `[Crayon]`, `[Marker]` | Stroke texture and opacity per kind, on white and over paint; the Marker must let what is under it show | Built; look not compared |
| 3.2 | Three sizes; widths 1/10/20, 8/12/18, 8/14/22, 10/17/23 px | Width per kind and size | Matched |
| 3.3 | Kind animations: put down, pick up, wiggle | Frames, pace, clips | Matched |
| 3.4 | Freehand, line, curve, box, filled box, oval, filled oval, polygon, filled polygon | Each gesture step by step (rows 3.7 to 3.9) | Built |
| 3.5 | A sound set per shape (`[ModifierLineSnd]` ... `[ModifierFPolySnd]`) and per kind (`[MarkerSnd]`, `[CrayonSnd]`, `[ChalkSnd]`) | Start, loop and stop clips | Built |
| 3.6 | Paper texture shows through Chalk, Crayon and Marker: 20 textures from Add > Add Paper Texture, the chosen one shown beside its button | | Missing |
| 3.7 | **(guide)** Curve: hold and drag a line, release, then bend it to the curve wanted | Whether the bend follows the pointer without a button held, and what ends it | Built; gesture differs (the fork bends with a second drag) |
| 3.8 | **(guide)** Polygon: a click after each side, finished by clicking the starting point | | Built |
| 3.9 | **(guide)** Empty shapes let the background show through; filled ones cover it | | Built |

## 4. Paint: brush (tools 0-44)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 4.1 | Three kinds in the panel: Paintbrush, Sound Art (microphone), Spray Can | The fork has two; the middle mold is empty | Sound Art missing |
| 4.2 | Realistic / Wacky mode buttons; the options change with the mode | | Matched |
| 4.3 | Realistic: 20 brushes (tools 0-19) built from 60 tips in `Brushes.MHK` and settings such as spacing, density, spatter, dry-out. "Paints like a real brush" | One stroke of each, same path, compared by eye | Stand-in |
| 4.4 | Sizes: "not all tools have sizes" | Realistic has them, Wacky not | Matched |
| 4.5 | Wacky: 25 brushes (tools 20-44): Madona, Drippy, Spiral, Poly, TriSpin, WhispyCircle, Particle, Garland, LeakyPen, ScratchyPen, LoopingLine, LoopingLine2, Bricks, Log, Window, Door, DoorPlain, Roof, DotToDot, ABC, Rainbow, ColorTile, 8WayMirror, Splat, Tree | One stroke and one tap of each, same path | Stand-in; none compared |
| 4.6 | Each brush's start, loop and stop clips (`[<Tool>Snd]`, `[Tray1.1]` to `[Tray4.5]`) | Clip per brush | Built |
| 4.7 | ABC Text brush: type the text in Toolbox > Edit ABC Text, then paint it; it becomes background at once | The fork's text is fixed | Missing |
| 4.8 | Brush icons: 45, the first 20 in the colour in hand | | Built |
| 4.9 | **(guide)** Wacky Brushes "animate for a short period, then flatten into the background" | Record a stroke of each and watch the seconds after release | Not checked; the fork's strokes are still once drawn |
| 4.10 | **(guide)** Some Realistic brushes let the paper texture show through | Depends on 3.6 | Missing |

## 5. Paint: Sound Art (tools 45-64)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 5.1 | Mouse-move (10 brushes): paints where you drag while the button is down and there is sound; size and shape follow the pitch and volume of the microphone. Has a size control | | Missing |
| 5.2 | Hands-free (10 brushes): the sound alone does the painting | | Missing |

## 6. Paint: Spray Can (tools 119-121)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 6.1 | 3D Shapes / Moving Paint mode buttons; no sizes | | Matched |
| 6.2 | A picture on the pointer at press, then one every 108 ms, picked at random | | Matched |
| 6.3 | 3D shapes: 15 sets; clip 7200 loops while held, a tap is silent | | Matched |
| 6.4 | Moving paint: 20 sets that "dance, fly, hop or wiggle"; each drop plays one animation, then flattens on its last frame, with its own clip | The fork draws only the last frame | Partly: animations missing |
| 6.5 | Can pick-up, put-down and wiggle | | Matched |

## 7. Fill Bucket (tools 116-118)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 7.1 | Three kinds: Solid, Blend, Pattern, animated | | Matched (animation); fills Built |
| 7.2 | Solid uses the colour in hand, plain or through one of 42 single-colour patterns | Each pattern's tile | Built |
| 7.3 | Blend ignores the colour in hand. Hold the button while the blend appears, then move to change where its colours fall | The fork fills on click only | Missing (the drag) |
| 7.4 | Pattern ignores the colour in hand; multicolour patterns | Count and tiles against the disc | Built |
| 7.5 | A fill bleeds out of an area that isn't enclosed | Fill the same test picture in both; compare what it stops at | Built; not compared |
| 7.6 | `[FillSolidSnd]`, `[FillPatternSnd]`, `[FillGradientSnd]` | | Built |
| 7.7 | **(guide)** Two-colour patterns: fill with a solid, change colour, fill the same area with a single-colour pattern | The second fill must cover the whole area the first did, and leave the first colour between the pattern's marks | Built; not compared |

## 8. Mixer (tools 65-98)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 8.1 | Two kinds, animated: Mega-mixer (whole picture, one click) and Mini-mixer (where you drag) | The fork has one strip and no kinds | Missing |
| 8.2 | Mega-mixer: 22 effects (XRay, Nuclear, Emboss, Lighten, Sepia, Colorize, ColorCycle, StripColor, Pointilize, Posterize, Solarize, Pinch, Spherize, Ripple, Bubbles, Burlap, Whirl, Pulse, Wavelet, Shear, Flip, Kaleidoscope) | Apply each to one test picture in both | Stand-in; none compared |
| 8.3 | Mini-mixer: 12 effects (Smear, Blur, Greyscale, Colorize, XRay, Emboss, Edge, Nuclear, Solarize, HueShift, Posterize, Mosaic). Sizes for some of them | Drag each over one test picture; note which have sizes | Stand-in; no sizes |
| 8.4 | A clip per effect | | Built |
| 8.5 | **(guide)** Mixers work on an imported photograph | Mix a picture added with Insert image | Built; not compared |

## 9. Rubber Stamps, Stickers, Backgrounds

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 9.1 | Library tray: folder name (click and hold for a pop-up list, or scroll with arrows), the number of pictures in the folder, up and down arrows for more | The fork has a drop-down list and the paging arrows; no count | Partly; Blocked |
| 9.2 | Stamps: click a stamp, then click the picture; it is background at once. Clip 7320. 2,240 stamps | Categories and counts against the `.klb` files | Built; Blocked for behaviour |
| 9.3 | Three stamp sizes | The fork has one | Missing |
| 9.4 | Stamp Editor: Pencil, Fill Bucket with its own colour picker, Undo, Restore Original, Firecracker (erase), Flip left to right, Rotate 90 degrees a click, Cancel, OK; 11 clips | | Missing |
| 9.5 | Letter stamps: 82 glyphs with spoken names. In Small Kids Mode the Text tool is these stamps, and clicking one in the tray says its name | The fork has 26 | Partly |
| 9.6 | Stickers: **dragged** from the tray onto the picture; 935 | The fork places on a click; 4 left out | Differs; Blocked |
| 9.7 | Sticker frame: drag inside to move; two Scale handles; lower-left handle flips top to bottom, upper-right flips left to right; Delete removes it | Which corner does what in the fork's frame | Built; corners not compared |
| 9.8 | Every sticker stays loose until Toolbox > Flatten Stickers and Animations (the selected one, or all); clicking a loose sticker shows its frame again | Every sticker and text box stays loose (memos #22), but **by the owner's choice (memos #34) the first press with a paint tool sticks them all down**, so paint goes on top; one Undo lifts them off loose again. Flatten Stickers is in the tray | Differs by decision: keep |
| 9.9 | Add > Import Sticker | | Missing |
| 9.10 | Backgrounds: dragged from the tray; 180. **(guide)** A new background replaces everything drawn so far ("those shapes go away"); Undo Guy brings it back | The fork puts a background behind the paint and keeps the paint | Differs |
| 9.11 | Import Background and Add Graphic, each with four fits: Shrink/Stretch to Fit, Fill without Shrinking/Scaling, Centre at Original Size, Repeat Many Times. An added graphic then has handles to size and move it | The fork's Insert image lands in the sticker frame at up to 70% of the paper; no fits, no background import | Partly |
| 9.12 | Toolbox > Pick Background Color | SlideShow only in the original | Out of scope |

## 10. Text

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 10.1 | Font box and size box, each with arrows and a click-and-hold list; bold, italic, underline; three alignments | Tray art and states | Matched (layout); 22 fonts Built |
| 10.2 | Click the picture and type; the box grows as it fills | | Built |
| 10.3 | Text box frame: blue drag bar on top (works without the Grab tool), handles to resize, text re-wraps inside the new shape; editable until flattened | The fork flattens a box when it is left | Partly |
| 10.4 | Enter starts a new line | | Built |
| 10.5 | Read Text button reads the selected box; the Voice box picks the voice per box; Play reads every box, top to bottom and left to right | The fork reads the box being typed, with the browser's voices | Partly; untested with real voices |
| 10.6 | Copy, paste, scissors and trash for text boxes; Delete key removes a selected box | | Missing |
| 10.7 | Toolbox: Check Spelling (Change, Skip, Learn), Say It This Way, Flatten Text (selected or all). Add > Special Characters | | Missing |
| 10.8 | **(guide)** Font, size, style and colour apply to the **highlighted** text, so one box can mix them | The fork styles the whole box | Differs |
| 10.9 | **(guide)** Font names in the list are shown in their own fonts | | Not checked |
| 10.10 | **(guide)** A sound plays when a box runs out of room; a box dragged partly off the page stops growing | | Missing |
| 10.11 | Controls > Turn Text-To-Speech On/Off | | Missing |
| 10.12 | Open defect: typed text reported to vanish in Chrome | Re-test on the current image | Open |

## 11. Grab (tools 111-114, 122)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 11.1 | Hand: click a sticker, animation, movie or text box, drag it, click to release | The fork's "Moving Van" moves all the paint | Differs |
| 11.2 | Trash Can cuts the selected thing, Copy copies it, Paste Jar then a click pastes it; Delete key removes it | | Missing |
| 11.3 | Scissors, background only: Free (drag around), Polygon (three or more clicks, closed on the first point), Circle and Square (drag corner to corner) | | Missing |
| 11.4 | Cookie Cutters: 14 shapes, click the picture to cut; arrows show more | | Missing |
| 11.5 | Marching ants around a selection; `[ModifierCut*Snd]`, `[CutShape*Snd]` | | Missing |

## 12. Eraser, Undo Guy, Firecracker (tools 115, 123-138)

| # | Original | Check in the fork | Standing |
|---|---|---|---|
| 12.1 | Two kinds, animated: Little Eraser and Big Eraser | The fork has no kinds | Missing |
| 12.2 | Little Eraser: sizes, a round or square outline, **and its own options**; leaves white where you drag | The fork has four square sizes; whether it leaves white or clears to the drawing beneath | Partly |
| 12.3 | Big Eraser: pick one of 16 effects (Firecracker, ClockFace, IrisHeart, IrisStar, Windmill, PageTear, Spiral, Implode, Engulf, Fade, Explode, Kaleidoscope, Waterfall, WipeRight, Vanish, MZ), then click the picture. Paper texture and attached sound stay | Run each on one test picture | Stand-in; none compared |
| 12.4 | Firecracker on the tube: click and release; erases everything, textures and sounds too | Fuse, boom, clip, timing | Built |
| 12.5 | Erasers don't touch stickers, animations, movies or text boxes | In the fork the eraser is a paint tool: it sticks loose stickers down first, then erases them like paint (memos #34, see 9.8) | Differs by decision |
| 12.6 | Undo Guy: one step back; a second click redoes. 20 spoken lines with mouth frames | The fork undoes 12 steps and has no redo | Differs |

## 13. Menus and what doesn't fit a still drawing

| # | Original | In the fork | Standing |
|---|---|---|---|
| 13.1 | Controls > Turn Tool Sounds On/Off (tools, trays and buttons) | No switch | Missing |
| 13.2 | Help: click the question mark, then anything; a window shows the text and a voice reads it (180 clips), with Replay, OK and, for some items, a Movie button. Help > Turn Tool Tips On/Off | | Missing |
| 13.3 | Edit > Undo/Redo, Cut, Copy, Paste | Paste of a picture only | Partly |
| 13.4 | Idea Machine: 572 picture starters (crafts, calendars, cards, maps); Publish to Idea Machine | | Missing |
| 13.5 | Small Kids Mode: all art tools, text by letter stamps, menus and SlideShow hidden | | Missing |
| 13.6 | Play / Stop: loops every animation and movie, plays the attached sound, reads the text boxes. Animations library (loop and frame-by-frame handles), Sounds library (one sound a page, record, import), Add Movie | Can't live in a PNG | Out of scope |
| 13.7 | SlideShow: load, reorder, advance options (timer of 7 s by default, click, key, text read), transitions with sounds, audio options, background colour, manual advance, clean up | | Out of scope |
| 13.8 | New, Open, Save As, Export (JPEG, PICT, BMP, Flash, standalone, QuickTime), Print (full page, 2x2 and 3x3 poster, reverse), log-in and per-user settings, Spanish, teacher notes | Memos saves and names the drawing | Out of scope |

## 14. The fork's side

Not in the original, but each review pass should confirm these still hold:

- Entering and leaving the mode: paint is lifted onto the drawing as tiles in the right place, at any zoom, on every page.
- Fill Bucket and mixers read the memos drawing under the paint.
- Phone layout: scrolling option strip, 44 px controls, no hover needed for anything.
- Every label is translated in every locale; product names are left as they are.
- No Kid Pix file is fetched before the mode is opened; a library category is fetched on first use.
- Paint goes on top of stickers and text boxes: a paint tool's first press sticks them down as one undo step (9.8).

## Order to work through it

1. **Rows that are Built but never compared**, cheapest first: 1.2, 1.3, 3.1, 3.5, 3.7 to 3.9, 4.6, 7.2, 7.4, 7.5, 7.7, 8.5, 12.4.
2. **Stand-ins**, where the fork will differ most: 4.3, 4.5, 4.9, 8.2, 8.3, 12.3. That is 95 tools, one recording each.
3. **Settle by decision, not measurement**, because the fork chose another way: 1.4 (names), 1.7 (Draw tray), 2.1 (picker on hover), 9.6 (drag or click), 9.10 (a background replacing the paint), 10.8 (styling highlighted text), 12.6 (undo depth). Already settled: 9.8 and 12.5, paint sticks loose stickers down (memos #34); don't restore the original's floating stickers.
4. **Unblock the libraries** (section 9): find why Stickers hangs under Wine. Until then, review those rows against the guide and the archives and mark them as such.
5. **Missing rows** are work to build, already ranked in the gap audit.
