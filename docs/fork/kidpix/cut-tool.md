# Kid Pix mode: how the original's cut tool works

Measured 15 November 2026 by running Kid Pix Deluxe 4 under Wine (recipe in `gap-audit.md`), with the User Guide and `KP.cfg` for what the screen doesn't show. When this was written the fork had none of it: its "Moving Van" moved all the paint at once (checklist rows 11.1 to 11.5). It has since been built; see the last section.

## The tray

- **Two kinds:** the hand (Grab) and the scissors (Cut).
- **Three small buttons** beside them: Trash Can, Duplicate (two faces), Paste (a jar).
- **Fourteen options over three pages** when the scissors are in hand:
  - Page 1: free-form, polygon, oval, rectangle, then two cookie cutters (square, tall rectangle).
  - Page 2: cutters: circle, tall oval, heart, house, pear, car.
  - Page 3: cutters: tree, leaf.
- Art and cutter shapes are in `Data/Tools/CutRgns.mhk` (14 icons, 10 regions).

## Selecting

| Option | Gesture | While making it |
|---|---|---|
| Rectangle, oval | Drag corner to corner | A thin black outline |
| Free-form | Drag round the area | The path as a line. Let go anywhere: the shape closes with a straight line back to the start |
| Polygon | A click per corner; click the first corner to close | Set sides in a 2 px black line, a thin line out to the pointer |
| Cookie cutter | One click | The cutter's shape follows the pointer, already hatched, before the click. The square cutter is 64 px |

Once made, the selection is shown by a fine diagonal hatch over the whole area (lighter green over green, pale blue over white). There are no marching ants round the edge.

## What a selection does

- **Drag it:** the piece lifts and follows the pointer. The place it came from turns white.
- **It floats.** While selected it sits above the picture: dragging it across other paint leaves that paint untouched.
- **It sticks when you click elsewhere** on the picture, or start another selection. Then it is part of the picture, and covers what is under it.
- **The piece is solid.** White inside the selected shape travels with it and covers what it lands on. Only the shape's outline is the mask; nothing is see-through.
- **Trash Can:** deletes a floating piece. On a selection that hasn't been moved, it cuts the area out, leaving white.
- **Duplicate:** copies the selection. Nothing changes on screen.
- **Paste:** drops the copy at the centre of the page as a new floating piece. It can be pressed again for another.
- **Delete key:** did nothing to a floating piece in this test, though the guide says it removes a selected object.
- **Undo Guy:** one step back; a second click redoes it.
- **Background only.** The guide says the scissors cut the background, not stickers, text boxes or animations; those are moved with the hand.

## Sounds

- Dragging out a rectangle or oval: clip 7314 looping (`[ModifierCutSquareSnd]`, `[ModifierCutCircleSnd]`). Free-form: 7313. Polygon: 7314, then 7315 on closing.
- Selection made: 7428 (`[CutShapeActiveSnd]`). Dragging a piece: 7429 (`[CutShapeDragSnd]`). `[CutShapePosSnd]` 7427 and `[CutShapeEndSnd]` 7430 are in the cfg; when they play was not pinned down.
- All of these are in the mode's sound sprite.

## Built in the fork (PR #19, draft)

Built as described above, in `CutTool.tsx` and `cut.ts`; the package README's "The scissors" section is the reference from here on. Points found while building:

- The sixth cutter on page 2 is a **car** (an earlier version of this note called it a cloud; the region decodes to a car's outline).
- A cutter region (`MRGN`) is a plain list of rectangles: `rgnR`, four zero bytes, width, height, the count twice, then left, top, right, bottom for each.
- The Grab kinds' panel is `TP.MHK` frame 434 with scripts 18128 to 18133 (clips 18040 to 18045); the Trash Can is frames 584 to 587, Duplicate 501 to 503, Paste 504 to 506.
- **Different on purpose:** a piece carries only paint and leaves no white hole, because the paint sits over the memos drawing.
- **Still unverified:** clip 7430 is played when a piece is let go, and the three buttons use the tray's option click; neither was heard in the original. 7427 is not used.
- The fork's tray shows as many options as fit rather than the original's three pages.
- The tool button is still named Moving Van; renaming it to Grab is one of the open naming decisions.
