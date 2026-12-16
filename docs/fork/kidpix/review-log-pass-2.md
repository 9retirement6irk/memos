# Kid Pix mode: review log, pass 2 (the stand-ins)

14 November 2026. Continues `review-log.md` (pass 1, merged as memos #11). Fixes here are in draft PR memos #12 (`fix/kidpix-review-pass-2`). Where a row appears, this standing replaces the checklist's.

| Row | Was | Found in the original | Now |
|---|---|---|---|
| 4.3 | Stand-in | Each Realistic brush presses a tip bitmap from `Brushes.MHK` (60 tips: 20 brushes at three sizes, `brushID` + 0/1/2) along the stroke. A tap of RealBrush is its tip exactly, colour at tip/255 strength | Matched for all 20 (model fitted to pixels, then compared by eye) |
| 4.4 | Matched | The three sizes choose the tip bitmap | Matched |
| 4.5 | Stand-in | See the table of brushes below | 20 of 25 follow the original |
| 4.9 | Not checked | Only Particle changes after the stroke is let go. The other 44 brushes are still at release | Checked; nothing to build except Particle's animation |
| 8.2 | Stand-in | See the mixers below | 20 of 22 match (8 to the value, 12 by eye) |
| 8.3 | Stand-in | Not compared on their own; they share the colour effects fixed for 8.2 | Still stand-in |
| 12.3 | Stand-in | Not started | Still stand-in |

## What the Realistic brushes' settings do

Fitted by simulating the model in Python against one tap and one L-shaped stroke of each brush, at the middle size.

- **`spacing`:** px between presses. 0 or absent behaves as 1 for most; where the cfg gives none it was fitted: RealBrush 1, ExtrusionBrush 3, CustomBrush1 3, 2 1, 3 1, 4 4, 9 2, 14 2, 15 2.
- **`oscillation`:** a press lands anywhere within about 1.6 times this many px of the stroke.
- **`shadowOffset`, `shadowBias`:** a black copy of the tip, offset down and right, at 1/bias of the tip's strength. A tap's size is the tip's plus the offset. Fits 14 brushes across biases 1 to 30.
- **`densityBias`:** the tip marks at 1/density strength.
- **`spatter`:** when set, strength is not thinned; instead a pixel is kept with chance 1/(spatter x density). Airbrush (1, 4) keeps a quarter; CustomBrush15 (3, 0) a third.
- **Not modeled:** `glintOffset`/`glintBias`, `dryOutRate`/`dryOutThreshold`, `smearBias`. No fading showed along a 230 px stroke. CustomBrush2's tap has a faint dark copy up and left as well, which may be the glint.
- **ExtrusionBrush** has no settings in the cfg but draws with a shadow; it is given CustomBrush14's (3, 2), which uses the same tip.
- **Tips 1008, 1009 and 1021** are stored as 16-bit sprites, not masks: the shape is solid. Tip 1007, the small size of the same ball, is stored as an outline and is filled to match.

## Wacky brushes

Stroke used: right 200 px, then down 100 px, then a tap elsewhere.

| Tool | Brush | In the original | Fork now |
|---|---|---|---|
| 20 | Madona | A two-colour wedge from the press point; a tap leaves a square of four triangles | Not done: shape unclear |
| 21 | Drippy | 7 px line with teardrop drips | Matched (more drips) |
| 22 | Spiral | One huge many-coloured spiral centred on the press, growing with the stroke | Not done |
| 23 | Poly | One filled triangle in the colour | Not done: rule unclear |
| 24, 25 | TriSpin, WhispyCircle | 15 px black tiles with a fan or a ring; garbled under Wine | Not done |
| 26 | Particle | A cloud of single-pixel specks; the only brush that animates after release | Matched, without the animation |
| 27 | Garland | Dense bursts of short many-coloured lines | Matched |
| 28 | LeakyPen | Oval blots about every 12 px, no line between | Matched |
| 29 | ScratchyPen | A 1 px line with occasional jerks aside | Matched |
| 30 | LoopingLine | A 2 px line that trails the pointer and rounds corners | Matched (spring) |
| 31 | LoopingLine2 | A saw-tooth across the stroke | Matched |
| 32, 33 | Bricks, Log | 32 x 16 tiles from `Icons.MHK` (3613-3618, 3606-3612) in courses; bricks offset half a brick every other course | Matched |
| 34 | Window | Dragged as a box: bitmap 3605 (479 x 479) stretched to it | Matched |
| 35 | Door | Box: pale door, rows of panes (3600), a knob (3601) | Matched |
| 36 | DoorPlain | Box: orange door, square panels (3602) over tall ones (3603, 3604) | Matched |
| 37 | Roof | Box: shingle tile (3300) in the colour, narrowing to the ridge | Close |
| 38 | DotToDot | Small numbered dots, no joining lines | Matched |
| 39 | ABC | The brush's text ("Kid Pix" by default), a letter about every 55 px | Matched; text still fixed |
| 40 | Rainbow | Box: an arch | Close |
| 41 | ColorTile | Box: a block of the colour | Matched |
| 42 | 8WayMirror | 1 px lines mirrored about the middle | Matched |
| 43 | Splat | Blobs of random colours at every point | Matched |
| 44 | Tree | A small tree in the colour where pressed | Close |

## Mega-mixers

Each was run on one test picture (green shapes on white) in the original; the same picture was put through `mixPixels`.

- **Brightness is the strongest channel.** Sepia turns both white and pure green to (255, 189, 132); StripColor turns both white; Solarize turns both black; Colorize turns both the colour in hand.
- **Lighten** adds 8 to each channel (one step of 15-bit colour). **ColorCycle** turns the hue 30 degrees. **Nuclear** turns it 180. **XRay** is the negative.
- **Flip** mirrors left to right. The fork flipped top to bottom.
- **Ripple, Bubbles, Burlap, Pulse, Shear** are far gentler than the fork's were: a few px of displacement.
- **Emboss** works on brightness, so an edge between two bright colours does not show.
- **Kaleidoscope and Pointilize** are still only close.
- No mixer animates: the captures 1 s and 4 s after the click are identical.
- A mixer plays one short clip (XRay: 7411). Undo Guy restores the picture exactly, and all 22 run under Wine.

## Method notes

- A fresh start of the original restores the last-used tray page, so brushes are identified by what they draw or play, not by position. Paging wraps.
- Per-brush captures need a clean page each: the XRay mixer left the page black in pass 1 and confused several captures.
- The fork's Firecracker takes about 5.5 s to finish; test scripts that clear between brushes must wait 7 s.
- Tools: `tips.py` (decode tips), `packtips.py` (sheet and `tips.ts`), `sim.py` (the brush model and its fit). These scripts are not in the repository.

## Left for the next pass

- Wacky: Madona, Spiral, Poly, TriSpin, WhispyCircle; Particle's animation.
- Mixer wands (8.3) on their own, with sizes.
- Big Eraser effects (12.3): 15 to record.
- Mixers as a two-kind panel (8.1) is a build, not a comparison.
