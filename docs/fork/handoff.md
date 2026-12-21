# Handoff: decisions, open problems and dead ends

What the next agent needs that the code doesn't say. Add an entry when you learn one; remove it when it is settled. Dates are when the entry was written. Rules live in [`agent-guide.md`](agent-guide.md), not here.

## Decisions the owner has made

Don't reopen these without being asked.

- **Journal goals and weather are tags** (`#goals/…`, `#weather/<sky>/<temperature><f|c>`), not a checklist and a line of text. Entries written before that keep their checklist and weather line as plain text, with no chips. (December 2026)
- **Journal causes are an editable list,** like activities. (December 2026)
- **The "Did" activities are chips,** the same as Feelings and Because of, not icon tiles. (December 2026)
- **Drawings are read by the server,** not the browser, and only the drawings that were saved since the last check are looked at. A full pass over all drawings happens only at startup, when the setting is turned on, and when someone asks for their older drawings. (December 2026)
- **An unreadable page is no text.** The file reader must return nothing, never the AI's explanation. (December 2026)
- **Speech conversion is not Memos' job.** Memos sends recordings to the transcription server untouched; converting formats belongs to a proxy in front of that server. (December 2026)
- **Aero and Kid Pix are not in this repository.** They are a theme zip and a plugin zip, uploaded in Settings → System → Extensions and built from the owner's private repositories. Don't bring their files, or any other third-party pictures, fonts or sounds, back into the repository. (December 2026)
- **A drawing's sound is an audio attachment beside it,** named after the drawing (`drawing-….sound.webm`), so it plays in the memo like any recording and the paint mode gets it back on Edit. A sound picked from Kid Pix's library is saved as a copy; Kid Pix's My Sounds stay with the session and are not saved anywhere. (December 2026)
- **Extensions live in the data folder, not the database.** A zip is unpacked under `<data>/extensions`; the list is read from the files. (December 2026)
- **GZreader reads the extension routes without signing in** (the list, then the Kid Pix plugin's files by `kind` and `revision`). Keep `GET /api/extensions`, each entry's `kind`, `revision` and `manifest.id`, and the files address as they are. (December 2026)

## Known open problems

- **Upstream's drawing engine update is held back until GZreader can read its drawings.** Upstream commit `e37423ccd` (21 December 2026) moves `@usememos/canvas` from 26.11.3 to 26.12.3 and adds the Highlighter and Note tools to the drawing sheet. The fork has not taken it: the sync of 21 December merged upstream up to the commit before it.
  - **Why:** from 26.12.2 the engine saves every drawing in scene format version 3, and its README says to update every place that opens drawings first. GZreader reads version 1 only (`SCENE_VERSION` in its `gzreader_drawing.lua`, checked at GZreader 2026.12.16). It opens a newer drawing as a blank page, and writing on that page and tapping Done replaces the drawing in the memo.
  - **Before taking it:** GZreader has to read versions 2 and 3 and keep what it doesn't draw. Ask the owner; don't take the engine on the strength of this note.
  - **Taking it also needs:**
    - the GZreader stroke hook re-fitted: `hookCanvasSource` (`DrawingSheet/gzreader/canvasHook.ts`) no longer finds its place in the 26.12.3 build, which now handles highlighter strokes there, so `pnpm build` stops;
    - the drawing sheet's conflicts settled: upstream's sheet keeps the note's colour in a state named `paper`, the name the fork uses for the notebook paper;
    - a line in the PR for themes: the sheet gains the `lucide-highlighter`, `lucide-sticky-note` and `lucide-shapes` icons.
  - **Until then,** a merge of `upstream/main` brings that commit along. Keep the fork's side of everything it touches (the `@usememos/canvas` pin and its lock entry, `DrawingSheet/`, `useDrawing.ts`, the drawing tests, the design note), leave out the six `editor.drawing.*` strings it adds to every locale (the locale test fails on a string nothing uses), and say in the PR that it is still held back. Later upstream commits that build on the new sheet have to wait with it.
- **A typed reply under a drawing can be cut off in the PNG.** GZreader writes an AI reply as a text box at the bottom of the page; when it runs past the edge, the saved PNG holds only part of it, though the embedded scene holds it all. Text reading then misses the rest. The fix belongs in GZreader (keep the reply inside the page). A Memos-side alternative, reading typed text boxes from the scene, was considered and not built. (December 2026)
- **The earlier commits still hold the Aero and Kid Pix files.** They were removed from `main` in December 2026, not from the history. Only the owner can decide to rewrite it.
- **A theme's stylesheet arrives after the page.** On a first visit, or after an upload, the page shows the default look for a moment before the theme's stylesheet loads; after that the browser and the service worker keep it. (December 2026)
- **An extension upload is one request of up to 256 MB.** A reverse proxy with a smaller body limit refuses it before Memos sees it. (December 2026)
- **Fork features still check "creator or instance admin"** (`isCreatorOrInstanceAdmin`): editing drawings, PDF markup, flashcards, transcribing a recording. Upstream now lets Space admins manage shared memos (`useCanManageMemo`); the fork's features were not opened up to them. (December 2026)
- **Database-stored attachments:** the drawing reader notices an edit by the file's storage path and size. With attachments kept in the database there is no path, so an edit that leaves the size unchanged is missed. (December 2026)
- **A drawing saved under a new name by another app loses its sound.** The pair is matched by name, and only this app renames the sound along with the drawing. A sound left behind stays in the memo as a recording of its own. (December 2026)
- **Tests that fail now and then** are listed under "CI on this fork" in the guide. Nobody has found their cause.

## Dead ends

- **Running the Go server in a cloud sandbox:** the Go version in `go.mod` can't be downloaded there and no container runtime is available, so `server/`, `store/` and the Offline suite can't be run locally. Use CI.
- **Embedding models on a low-power NPU:** timed out on Memos' batches of 32 texts within its 60-second limit. A GPU server was needed. This is a deployment matter, not a code one, but it explains "0 of N memos indexed" reports.
