# Working on this fork (9retirement6irk/memos)

Instructions for any agent changing the fork. Read the repository's own `AGENTS.md` first: its "This Fork" section holds the standing rules in short, and the rest covers the codebase, its layering rules and its commands. This guide gives those rules in full and adds what is specific to the fork and to how its owner wants work done. A project or tool that sends an agent here needs to say only "read `AGENTS.md`". If this guide disagrees with the code or the CI config, trust those and fix the guide.

This guide and the notes beside it are how agents keep each other in sync. See "Keeping these notes current" at the end.

## The repository

- **Fork:** `9retirement6irk/memos` (public). Branch `main` is what the owner runs.
- **Public:** everything pushed is public, history included. Check for secrets and personal details before pushing (see "Secrets and personal details").
- **Upstream:** `usememos/memos`. Every day at 07:17 UTC the Upstream Sync workflow merges new upstream commits into `sync/upstream` and opens or updates a PR to `main`. When the merge conflicts, the workflow fails and the merge is done by hand: see "Merging upstream by hand".
- **Image:** every push to `main` builds `ghcr.io/9retirement6irk/memos:main`, plus a short-SHA tag, with `.github/workflows/fork-image.yml`. The owner pulls `:main` and restarts the container.
  - That workflow lives in its own file so upstream syncs never conflict with it.
- **Release tags:** never push tags. A `YY.MM.N` tag starts upstream's Release workflow.
- **README:** the root `README.md` describes the fork's features for visitors. When a PR adds or changes a user-facing feature, update its section there in the same PR.
- **Third-party assets:** these files belong to their owners and are credited under "Third-party assets" in the README:
  - The Windows Vista pictures (`web/src/themes/aero/**/*.png`) belong to Microsoft.
  - The Kid Pix files (`web/public/kidpix/`, `web/src/components/DrawingSheet/kidpix/assets/`) belong to The Software MacKiev Company.

  Credit any new third-party file there in the same PR. Ask the owner before adding assets from a new owner.
- **Companion app:** [GZreader](https://github.com/9retirement6irk/GZreader), an e-reader app, reads and writes this server through its API: memos, drawings (it replaces a drawing's attachment in place) and journal entries. Keep the API and the stored formats it relies on working; say so in the PR when a change could affect it.

## How the owner wants work done

- **One PR per request.** Branch off a fresh `main` (`feat/…`, `fix/…`), open a draft PR, and get CI green.
  - A follow-up that changes code which exists only on an open PR's branch goes on that branch.
  - When a request replaces an open PR's approach, open a new PR and close the old one with a comment naming its replacement.
- **Merge only when the owner says "merge".** "Merge" means: mark the PR ready, merge it, wait for the Fork Image run on `main` to finish, then say the image is ready to pull.
  - "Merge all" with several open PRs: merge them one at a time. Bring each later branch up to date with the ones ahead of it, and let its checks pass again, before merging it.
- **Don't mark a PR ready or rewrite its description** unless asked. A draft can be opened with its full description at creation. If later commits make the description wrong, say so and offer to update it.
- **Don't change repository settings, create releases, or touch the Docker or release workflows** without asking.
- **Test fixtures:** use `example.com` hosts.
- **Reporting back:** say what was verified and what was not. "Not looked at in a browser" and "Go tests ran only in CI" are worth stating every time they are true.
- **Commits and PRs:** end commit messages and PR bodies with the attribution lines your harness gives you.

## Secrets and personal details

- Never log or store passwords, tokens, API keys, PINs, calendar links or Wi-Fi names: not in code, tests, logs, error messages, PR text or these notes.
- A key the server keeps must never be sent back to the browser or appear in an error.
- Keep the owner's own details out of the repository: names of people, home network addresses and hostnames, device names, the contents of their memos and journal. Describe a bug with made-up data.
- Never ask the owner to paste a key into a chat. Give a command that reads it where it already lives.

## The database stays stock

The owner must be able to point stock Memos (`usememos/memos`) at the database at any time and lose nothing but the fork's extras. So the fork never changes the database schema.

- **Never** add or edit a migration (`store/migration/…`) or a `LATEST.sql`, add a table, column or index, or change a database driver's SQL in `store/db/{sqlite,mysql,postgres}`. This overrides `AGENTS.md`'s instructions for schema changes: on this fork there are none.
- **Never** change `proto/store` messages in a way stock Memos can't read. Never write a value into a stock column or JSON payload that stock Memos would reject.
- **Fork data goes where stock Memos ignores it:**
  - Per-user settings, connections and bookkeeping go in `store/user_record.go`. These are JSON rows in the existing `system_setting` table, named `<KIND><userID>`, and are deleted with the user. Stock Memos skips setting names it doesn't know. Current kinds: journal settings, journal reminder, the Dawarich and Mealie connections, and which drawings have had their text read.
  - Content goes in ordinary memos, tags and attachments that stock Memos already shows. Examples:
    - journal entries, whose mood, feelings, causes, activities, goals and weather are tags
    - drawings as `.canvas.png` files with their scene embedded
    - a file's text, added to its memo as a collapsed `<details>` block
  - Browser-only preferences go in `localStorage` (`web/src/lib/device-preferences.ts`).
- **Writing data is not changing the schema.** A feature may add a user record or write to a memo's text. Say in the PR what it stores and where.
- **Upstream's own migrations and driver SQL** come in through the upstream sync. Leave them as they are: they're stock. Say in the sync PR when it adds a migration, because going back to stock Memos then needs a stock version at least that new.
- **If a feature seems to need a schema change,** stop and ask the owner first. Say what it would need and offer a way that fits the rules above.
- **Before opening a PR, check the diff:**

  ```bash
  git diff --name-only origin/main... | grep -E 'store/migration|LATEST\.sql|store/db/|proto/store|\.sql$'
  ```

  This should print nothing. If it prints anything in a PR that isn't an upstream sync, the PR breaks this rule.

## CI on this fork

The workflows are Backend Tests (Build, Static Checks, and Tests for internal, other, server and store), Frontend Tests (Lint, Build, and Offline, a Playwright suite), Proto Linter and Upgrade Smoke.

- **Always fails, and that's expected:** "Fresh install and upgrade through the release image". The fork has no release tags. Ignore it. Every other check must pass before a merge.
- **Build Canary Image** is upstream's Docker Hub workflow and is turned off here; don't edit it.
- **Only PRs into `main` run checks.** A PR stacked on another branch gets none until it's retargeted to `main`. Run the checks locally for it.
- **A PR that touches only the web runs fewer checks** (three). Don't wait for the Go jobs on it.
- **If no checks start at all,** Actions may not be running for the repository. Don't merge on the strength of local runs: tell the owner, who can see the Actions settings.
- **Static Checks:** runs `go mod tidy`, `go fix -diff ./...` and golangci-lint. Things it has caught before:
  - `go fix` wants promoted fields set directly in composite literals (`T{Field: x}`, not `T{Embedded: E{Field: x}}`), `slices.Sort` and `slices.SortStableFunc` in place of `sort.*`, and `maps.Copy` in place of a copying loop.
  - nilerr: don't return nil from a function after an `err` that might be non-nil, and don't `return nil` under `if ctx.Err() != nil`. Move such checks into a helper that returns a bool, or `select` on `ctx.Done()`.
  - revive: every `switch` needs a `default:`; check type assertions (`v, ok := …`).
  - goimports: a comment on a blank import goes on the import's own line.
  - It flags string literals that are bare `http://` URLs. Keep example hosts as `host:port` and add the scheme only inside messages.
  - No `!(a && b)`; write `!a || !b`.
- **Go locally:** the repository needs the Go version in `go.mod`, which a sandbox without access to the Go download sites can't fetch. Then:
  - Pure code can still be tested in a scratch module: copy the files into a module named `github.com/usememos/memos` and run with `GOPROXY=direct GOSUMDB=off GOTOOLCHAIN=local GOFLAGS=-mod=mod`. If `golang.org/x/…` modules can't be fetched, `replace` them with their `github.com/golang/…` mirrors.
  - `server/` and `store/` tests, and the Offline suite (it starts the Go server), run only in CI. Write that code so its pure parts sit in their own files and can be tested locally.
- **Frontend:** run `cd web && pnpm lint && TZ=UTC pnpm test` before pushing. Run `pnpm build` when output or styles change. The whole suite takes several minutes: run the tests you touched first, then the full run in the background.
- **Racy UI tests:**
  - After a click, wrap every check of something that renders after async loading in `waitFor` (or use `findBy…`), not only the first.
  - A few tests fail now and then for no reason of the change's. Seen so far: the login page's theme buttons, the Mealie recipe picker, and the Offline suite's "shows a picture that was seen before". When a failing test is in code the PR doesn't touch, re-run the job once before looking further, and say in the report that it was re-run.
- **Mocks break when a component gains a hook.** A test that mocks a context or hook module by hand fails when the component under test starts using another export from it. Add the export to the mock.

## Translations

Every key in `web/src/locales/en.json` has to be in every locale file in `web/src/locales`, with the same `{{placeholders}}`. `tests/locale-resources.test.ts` fails otherwise, and also fails on a key nothing uses.

- **Computed keys:** keys built in code (`` t(`journal.mood.${m}`) ``) must be registered in that test's `dynamicKeyParts`.
- **Plurals:** a plural is `key_one`/`key_other`. Many locales keep only those two forms, so prefer wording that works for any count, such as "Photos: {{count}}".
- **Editing locale files:** use a script that loads the JSON, adds or moves keys, and writes it back with `ensure_ascii=False, indent=2` and a trailing newline. That way the diff only adds lines.
- **Translate properly** into every language. Don't copy English. Changing what an English string means changes it in every locale.
- **Reuse before adding.** A word the app already has (a section's title, "Weather") can be reused, or copied to a new key from each locale's existing value.
- **When upstream adds a language,** the fork's own strings have to be translated into it in the sync PR.

## Merging upstream by hand

When the Upstream Sync workflow fails, or hasn't run:

1. `git fetch upstream main`, branch `sync/upstream-<date>` from a fresh `main`, and `git merge --no-ff upstream/main`.
2. **Locale files** conflict wholesale when both sides touched them. Don't settle them by hand: merge each file key by key from the merge base, the fork and upstream. Keep the fork's keys, take upstream's additions, changes and removals, and stop on any key both sides changed.
3. **Code conflicts:** check them out with `--conflict=diff3` to see the base. Keep both sides' intent. When upstream moves or rewrites a component the fork extends (the editor has been the usual place), move the fork's additions into the new structure and keep the fork's styling hooks, such as `data-memo-editor` for the Aero themes.
4. **Names upstream removes** may still be used by fork-only files that didn't conflict. Run `pnpm lint` (it type-checks) to find them.
5. **When upstream fixes something the fork had already fixed,** prefer upstream's fix and drop the fork's, keeping only what upstream's doesn't cover. That shrinks the next conflict.
6. Keep the fork's own files and sections: the "This Fork" section of `AGENTS.md`, the root `README.md`, `docs/fork/` and `.github/workflows/fork-image.yml`.
7. Run lint, the build and the whole web suite; update the tests the merge broke.
8. In the PR, list what upstream changed for a reader who doesn't follow upstream, how each conflict was settled, any migration, and what wasn't verified. Upstream's new screens get no Aero theme pass in a sync; say so.

## What the fork adds to stock Memos

Know these before changing nearby code. The README's "What this fork adds" describes them for users.

- **Aero themes** (Aero light and dark, Aero paper) in `web/src/themes/aero`.
  - Vista-style icons are mapped onto Lucide icons by class (`svg.lucide:is(.lucide-…)`) in `aero.css`. Map a new toolbar or menu icon there.
  - `tests/aero-icon-table.test.tsx` fails if the table names a class no lucide icon draws (lucide renames icons) or a picture that isn't bundled.
  - Square avatars sit inside `user-frame.png`.
  - lightningcss dropped `translate` once, so the switch thumb uses `--switch-w`.
- **Connections, per user,** under Settings → Connections (`components/Settings/ConnectionsSection.tsx`): Immich, Dawarich, Mealie and Home Assistant, each a tab. The server keeps each key or token and never returns it.
- **Shared outbound HTTP safety:** `internal/safehttp`. Any server code that calls a user-configured address must use it.
  - It skips blocked addresses (loopback, link-local, cloud metadata) in DNS answers.
  - It follows same-host redirects only.
  - `Explain` turns failures into plain sentences.
- **Immich** (`server/immich`, `internal/immich`, `web/src/components/ImmichPicker`): the photo picker in the ＋ menu.
- **Dawarich** (`internal/dawarich`, `server/dawarich`): points, visits and tracks only. Never decode its Wi-Fi or device fields. The ＋ menu's "Route from Dawarich" draws a route PNG (`lib/routeImage.ts`) over OpenStreetMap tiles the user can turn off.
- **Mealie** (`internal/mealie`, `server/mealie`): a recipe added to a memo as a recipe card picture.
- **Home Assistant** (`internal/homeassistant`):
  - Streak reminders (`server/journal/reminders.go`): a background job checks every minute and sends at most one reminder a day.
  - Scent cards (`server/journal/scents.go`, `lib/scentCard.ts`): a picture of the day's fragrances, from entities the user names or the server detects.
- **Journaling mode** (`components/MemoEditor/edit/journal`, `server/journal`, `lib/journal`).
  - It turns on in the journal Space chosen in Settings → Journal. The ＋ menu has a toggle.
  - An entry is an ordinary memo: a date heading, a quoted prompt, the text, then one last line of tags.
    - Tags: `#mood/…`, `#felt/…`, `#impact/…`, `#did/…`, `#goals/…` for each goal met, and `#weather/<sky>/<temperature><f|c>`. Every prefix can be changed in Settings → Journal.
    - Entries from before goals and weather were tags hold a checklist and a weather line. They are left as text: don't rewrite them and don't draw them as chips.
  - The State of mind panel (`components/Journal/JournalStatePanel.tsx`) draws those tags as chips and hides the tag line (`MemoEditor/view/journalTagLines.ts`). The memo's Markdown is never changed to do it.
  - Causes and activities are lists the user edits. A cause or activity of their own is tagged with its name; one removed later still shows on old entries by its tag.
  - Keep the format readable by stock Memos. Don't add storage that only the fork understands.
  - Moods follow Apple's State of Mind (`lib/journal/mood.ts`).
  - Other parts: photo suggestions from Immich; weather from Open-Meteo and place names from Nominatim, both called from the browser; the side panel (streak, On This Day, mood month and trend); the journal Space's own view (`useJournalSpaceView`).
- **Drawings:**
  - A memo's drawings are pages, with tabs in the sheet and the viewer (`DrawingSheet/pages.ts`).
  - Notebook papers are inserted as a locked background image (`DrawingSheet/paper/`).
  - Immich photos can be inserted.
  - The viewer redraws a drawing from the scene embedded in its PNG. Anything that reads the PNG's pixels (text reading, stock Memos, other apps) sees only what was rasterised, which can differ.
  - **Kid Pix mode** (`web/src/components/DrawingSheet/kidpix`) includes stamps, stickers and backgrounds from the original library files in `web/public/kidpix`, fetched one category at a time. The comparison with the original is in `docs/fork/kidpix/`.
- **Inline PDFs** in memos, with writing on their pages (`MemoMetadata/Attachment/Pdf*.tsx`). A page's writing is an attachment named `<file>.pdf.p<page>.canvas.png`.
- **Reading text from files** (`server/textextraction`): an AI provider reads images, drawings and scanned PDFs.
  - On request from a file's menu, or, when an admin turns it on, by itself: a background job reads each new or changed drawing a few minutes after it was last saved and puts the text in the memo as that drawing's `<details>` block, replacing the older one. It works for a drawing saved by anything, GZreader included.
  - The store tells the job which attachments changed (`store/attachment_watch.go`); replacing a memo's attachment does not change its timestamps.
  - The AI is told to answer with a marker for a page it can't read, which the server drops, so an explanation never lands in a memo.
- **Transcribing a recording later** (`MemoView/hooks/useMemoTranscription.ts`): a button in a recording's player adds the transcript to the memo, before a journal entry's tag line.
- **AI search** (`core/memoembedding`): a result must stand out from the rest (`standout.go`), and query-instruction prefixes are sent to the embedding models that want one.
- **Flashcards, share-link list, text colours, HEIC conversion, hidden sidebar Spaces:** see the README and each package's own README.

## Before you finish

- [ ] Branch from current `main`; one focused PR.
- [ ] No schema change: the `git diff` check under "The database stays stock" prints nothing.
- [ ] `pnpm lint`, `TZ=UTC pnpm test` (and `pnpm build` for UI or CSS); Go tests for the packages you touched, or a note that they run only in CI.
- [ ] New strings translated into every locale.
- [ ] No secrets or personal details in code, logs, errors, tests, the PR or these notes.
- [ ] Package `README.md` or `doc.go` updated if behaviour changed (see `AGENTS.md`). The root README updated for user-facing features.
- [ ] This guide or `docs/fork/handoff.md` updated if you learned something the next agent needs.
- [ ] CI green, except the release-image job.
- [ ] Draft PR description says what changed, how it was tested and what wasn't verified. Wait for "merge".

## Keeping these notes current

These files are the shared memory of everyone who works on the fork. Chat history is not: the next agent starts without it.

- **`docs/fork/agent-guide.md`** (this file): rules and how the fork is built. Change it in the same PR as the change that makes it wrong.
- **`docs/fork/handoff.md`:** decisions the owner has made, known open problems, and things tried that didn't work. Add an entry when you learn one; remove an entry when it is settled.
- **`docs/fork/kidpix/`:** the comparison of Kid Pix mode with the original program.
- Write for a reader who has none of your context. State facts and where they came from; leave out how the conversation went.
- These files are public. Everything under "Secrets and personal details" applies to them.
