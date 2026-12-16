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
- **Kid Pix: paint goes on top of stickers and text boxes.** A paint tool's first press sticks loose stickers down; one Undo lifts them again. Don't restore the original's floating stickers. (November 2026)

## Known open problems

- **A typed reply under a drawing can be cut off in the PNG.** GZreader writes an AI reply as a text box at the bottom of the page; when it runs past the edge, the saved PNG holds only part of it, though the embedded scene holds it all. Text reading then misses the rest. The fix belongs in GZreader (keep the reply inside the page). A Memos-side alternative, reading typed text boxes from the scene, was considered and not built. (December 2026)
- **Upstream's newer screens have had no Aero theme pass:** the unified memo dialog, the batch selection bar, the Offline settings section and the About page. Expect unstyled spots. (December 2026)
- **Fork features still check "creator or instance admin"** (`isCreatorOrInstanceAdmin`): editing drawings, PDF markup, flashcards, transcribing a recording. Upstream now lets Space admins manage shared memos (`useCanManageMemo`); the fork's features were not opened up to them. (December 2026)
- **Database-stored attachments:** the drawing reader notices an edit by the file's storage path and size. With attachments kept in the database there is no path, so an edit that leaves the size unchanged is missed. (December 2026)
- **Tests that fail now and then** are listed under "CI on this fork" in the guide. Nobody has found their cause.

## Dead ends

- **Running the Go server in a cloud sandbox:** the Go version in `go.mod` can't be downloaded there and no container runtime is available, so `server/`, `store/` and the Offline suite can't be run locally. Use CI.
- **Embedding models on a low-power NPU:** timed out on Memos' batches of 32 texts within its 60-second limit. A GPU server was needed. This is a deployment matter, not a code one, but it explains "0 of N memos indexed" reports.
