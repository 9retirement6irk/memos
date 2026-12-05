# Memos

A personal fork of [Memos](https://github.com/usememos/memos), the self-hosted note-taking app. It
adds Windows Vista's Aero look, a journaling mode, connections to Immich, Dawarich, Mealie and
Home Assistant, multi-page drawings with Kid Pix mode, and inline PDFs. It stays close to
upstream: upstream changes come in every day, and the database is left exactly as stock Memos
expects, so you can go back to stock Memos at any time.

- [What this fork adds](#what-this-fork-adds)
- [Your data stays stock Memos](#your-data-stays-stock-memos)
- [Install](#install)
- [What it connects to](#what-it-connects-to)
- [License](#license)

## What this fork adds

### Aero themes

Four extra themes in **Settings → Preferences → Theme**: **Aero · Light**, **Aero · Dark**,
**Aero · Paper**, and **Aero · Sync with system**, which follows your device's light or dark mode.

- **Windows:** a glass sidebar with a spiral binding, and each page in a Vista window. The red
  close button signs out, and with two or more memo columns the window narrows to fit them.
- **Memos:** sticky notes in seven colours, with tape, a curled corner and a gold star when
  pinned. On the board they sit at slight angles; a memo opened on its own page lies straight.
  Tags are glossy pills.
- **Controls:** Vista buttons, fields, menus, checkboxes, switches, dialogs, toast balloons and an
  orange calendar pad.
- **Icons:** Vista icons in place of the usual ones, on the editor's formatting toolbar too.
  Profile pictures are square, in the Vista user frame.
- **App icon:** while an Aero theme is on, the browser tab, home-screen icon and installed app use
  a Windows Journal notebook named after your instance.

### Journaling mode

Choose a journal Space in **Settings → Journal**. New memos there open as journal entries, and
the ＋ menu has a **Journaling mode** switch for writing an entry anywhere else. Journal entries
start with your own default audience (Private unless you changed it), where other memos written in a
Space start shared with its members.
A **Spaces** section in the sidebar, above Views, lists your Spaces, so the journal is one click
away; **Home** takes you back to your own memos. **Settings → Preferences → Spaces in the sidebar**
chooses which Spaces are listed.

- **Entries:** each one has a dated heading, a rotating prompt, your text, a checklist of daily
  goals, the activities you did, and an optional place and weather line.
- **Moods:** modelled on Apple's State of Mind.
  - Rate the whole day or right now, on a seven-step scale from very unpleasant to very pleasant.
  - Optionally add feeling words (Apple's 38) and what had the biggest impact (Apple's 18
    causes to start with; in Settings → Journal you can take any off the list and add your own,
    as with activities).
  - **Log how I feel** in the ＋ menu adds a quick check-in to any memo.
  - A **State of mind** panel at the foot of the memo shows the mood on its scale, the feelings,
    what they were because of, and the activities you did, each as a small chip. It replaces the line of
    journal tags at the end of the memo, and clicking an item shows the memos with its tag.
    The goals you met and the weather show there as chips too. They are tags like the rest
    (`#goals/worked-out`, `#weather/clear/37f`), so clicking one shows the memos with it, and you
    can change both prefixes in Settings → Journal. Entries from before these were tags keep
    the checklist and weather line they were written with, as text.
- **Place and weather:** the place can be where you are now, where Dawarich says you were, or a
  search. The weather comes from Open-Meteo for that place and hour, past dates included.
- **Suggestions from your photos:** recent Immich photos are grouped into outings. **Write about
  this** starts an entry dated when they were taken, at the place you visited, with the photos
  and, optionally, a route map attached.
- **Journal panel:** beside the journal Space you get:
  - your streak and On This Day from the past five years
  - a mood calendar for the month and a mood trend over eight weeks
  - the activities and causes linked with your best and hardest days
- **Its own view:** the journal Space can keep its own layout, such as a newest-first list,
  without changing Home's.
- **Streak reminders:** reminders through Home Assistant at the times and on the days you choose.
  They can be sent only on days you haven't written, and warn you when a streak is at risk.
  Set them up in **Settings → Connections → Home Assistant**.

Entries are ordinary Markdown memos with tags such as `#mood/pleasant`, `#felt/grateful` and
`#did/family`, so they read and search the same in stock Memos.

### Immich

Connect your own [Immich](https://immich.app) server in **Settings → Connections → Immich**. Each user connects
separately. Then:

- **Insert image → Photos from Immich** in the editor's ＋ menu adds full-size copies to a memo. They keep
  working if Immich is offline or the photo is deleted there.
- The drawing sheet can insert Immich photos.
- The journal uses them for its suggestions.

Your API key stays on the Memos server and is never sent back to the browser.

### Dawarich

Connect [Dawarich](https://dawarich.app) in **Settings → Connections → Dawarich**, again per user.

- **Add route** in the ＋ menu, under **Add location**, attaches a map of a day's travel, or of
  one journey. It shows the times and distance, over OpenStreetMap tiles that you can turn off.
- The journal uses your visits to name places.

### Mealie

Connect [Mealie](https://mealie.io) in **Settings → Connections → Mealie**, per user, with an API token from your
Mealie profile.

- **Add recipe** in the ＋ menu, under **Add route**, finds one of your recipes by name and attaches
  it as a recipe card: a picture with its photo (you can leave it off), the servings and times, the
  ingredients, the numbered steps and any notes, with the recipe's Mealie address in the small
  print. A very long recipe is cut short at a whole line and says the rest is in Mealie.
- Memos only reads from Mealie. The card is an ordinary image, so stock Memos shows it too.

### Scent cards from Home Assistant

If your Home Assistant keeps track of the fragrance you're wearing or the scents in your rooms,
**Add scents** in the ＋ menu attaches the day's scents to a memo as a picture.

- **What it shows:** what you wore, oldest first so the most recent is at the bottom, each with
  its brand, the time you put it on and its picture; then each room's scent. Choose both, only
  what you wore, or only the house; the choice is remembered on that device.
- **Setup:** in **Settings → Connections → Home Assistant**, under **Scent card**, name the entity whose value is what
  you're wearing, the to-do list of your fragrances, and an entity for each room with the room's
  name. With nothing chosen yet they are found for you, by how your entities are named, and
  **Find my scents** looks again; what is found only fills the form, for you to check and save.
  Your Home Assistant's entities are also offered as you type. It uses the Home Assistant
  connection saved for streak reminders.
- **Where it reads:** the fragrances worn come from that entity's history for the day, plus any
  fragrance whose list item says `Last used:` that day. `Brand:` and `Image:` lines in an item's
  description give the brand and the picture. A room's scent is every value its entity had that
  day; a scent's picture and colour come from whichever entity is named for it, as a Pura
  diffuser's slot is.
- Memos only reads from Home Assistant, and the pictures are fetched by the Memos server, so
  your access token never reaches the browser. The card is an ordinary image, so stock Memos
  shows it too.

### Drawings

- **Pages:** a memo's drawings work as pages of one drawing, with tabs in the drawing sheet and the
  viewer. **Add page** puts a new page after the current one.
- **Download:** the button at the top of the drawing viewer saves the page on screen as a PNG
  (`Drawing.png`, without the `.canvas`), for anyone who can see the memo.
- **Markup on images:** upstream's Markup, on this sheet. **Markup** on an image in the composer or
  in a saved memo's image preview draws over it in red; the original stays and the markup is added
  right after it.
- **Notebook paper:** draw on college-ruled, wide-ruled, Gregg-ruled, graph or dot-grid paper.
- **Kid Pix mode:** a second set of tools in the style of Kid Pix Deluxe 4, with its art, fonts and
  sounds:
  - tools: the Wacky Brush, Spray Can, Electric Mixer and dynamite
  - the Pencil's shapes: straight line, curve, rectangle, oval and polygon, empty or filled
  - three Fill Buckets: Solid (the color in hand, plain or through a one-color pattern), Blend and
    Pattern
  - scissors: cut out part of the picture freehand, as a polygon, oval or rectangle, or with one of ten
    cookie cutters, then move it, throw it away, or duplicate and paste it
  - stickers and text boxes that stay loose, to move, resize, flip or retype, until you flatten them
    or paint: paint goes on top of them
  - rubber stamps in three sizes, and the Stamp Editor to change one a pixel at a time
  - Kid Pix's color picker with its Eye Dropper, and twenty paper textures for chalk, crayon and marker
  - the question-mark help, narrated, and the Idea Machine's 572 picture starters
  - your own pictures, from the device or from Immich, placed the same way and painted over
  - text in any of Kid Pix's 22 fonts, with size, bold, italic, underline and alignment, and Read Aloud
  - over 2,000 rubber stamps, over 900 stickers and 180 backgrounds
  - Undo Guy

  What you paint is added to the drawing when you leave the mode.

- **GZreader's writing tools:** a drawing made on a Kindle with
  [GZreader](https://github.com/9retirement6irk/GZreader) looks in the viewer and the drawing
  sheet as it did on the Kindle, and keeps that look when you save it again:
  - the pencil's graphite texture, with the pen's pressure and tilt
  - the fountain pen's thin line that swells as you press
  - the marker's even line, broader with the pen laid over
  - the highlighter and the shader as an even wash that leaves the writing under it dark

  The lines still move, resize and erase like any other stroke.

Each page is still an ordinary `.canvas.png` attachment, so stock Memos shows every drawing.

### Inline PDFs

A PDF attached to a memo shows in the memo, one page at a time, with page turning, open and
download. PDFs load only when they scroll into view. Clicking a page (away from its links) opens
it full screen, the way a drawing opens, with your writing on it, its links working, and the
arrow keys turning pages. **Edit** in the top corner, for whoever may edit the memo, opens that
page to write on.

Its links work, so a linked planner (like the Kindle Scribe ones, with tabs and an index) is
used as it is on the Scribe: a link to another page turns to it, a link to a memo on your instance
(`https://your-instance/memos/…`) opens that memo, and a web or mail link opens in a new tab.
Other kinds of link (`javascript:`, `file:`) are ignored.

**Write on it** (the pencil under the PDF, for whoever may edit the memo) opens the drawing sheet
with each page of the PDF locked under the pen, as on a Kindle Scribe. The PDF's links work there
too: a tap or click on one follows it (another page turns to it; anything else opens in a new
tab), while a stylus, and any drag, still writes. Each page written on is saved as a drawing named
for the PDF and the page (`plan.pdf.p4.canvas.png`), right after the PDF, and the memo shows the
writing over the page rather than as a separate image. Opening it again loads the writing back.
**Open** under a written-on PDF gives a copy with the writing on its pages, made in your browser
when you ask for it (its text, links and pages kept as they were). **Download** asks which you
want: **With your writing**, that copy, or **Original**, the PDF as uploaded. The writing looks as
it does on the sheet, in the memo, the viewer and the PDF alike: GZreader's pencil as graphite,
its fountain pen and marker as drawn, and a highlight as a wash the text shows through. Text
written as a link on a page (a memo's address on your instance, or a web address) can be tapped
there. The PDF itself isn't changed; stock Memos shows the written pages as images.

### Text colours and highlights

The formatting toolbar has a colour button (after the link button): nine text colours and five
highlights, or none. They're saved in the memo as `<span data-color="red">…</span>` and
`<span data-highlight="yellow">…</span>`, the same as GZreader writes. Dark themes show lighter
shades of the same colours. While editing, coloured words show in their colour and the tags stay
hidden; source mode shows the tags. Stock Memos keeps the spans and shows the words without colour.

### HEIC photos

Photos from an iPhone or Mac are often HEIC, which only Safari can show. The editor converts
them to JPEG as you add them, so they show in every browser, get thumbnails, and have their
location and camera details removed like any other photo. The original HEIC isn't kept.
Safari converts them itself; other browsers load a HEIC decoder (about 800 KB) the first time
you add one. HEIC photos uploaded before this aren't changed, but **Read text** can read them.

### All your share links

Stock Memos lists share links one memo at a time. **Settings → Share links** lists every link
you've made, newest first: the memo each one shows, when it stops working, and buttons to copy or
revoke it. New links are still made on a memo, from **Share**.

### Reading text from files

**Read text** pulls the text out of an image, a drawing or a PDF, handwriting included, using
Claude or Gemini. It's in the image viewer, the drawing viewer and under a PDF in a memo. You
can edit the text, copy it, or **Add to memo**, which adds it to the end of the memo as a
collapsed "Text from …" section that stock Memos shows too.

- **Setup:** an admin picks one of the Anthropic (Claude) or Gemini providers in Settings → AI,
  under **Text extraction**. It's off until then. The providers themselves are stock Memos':
  **Add provider** in the same page.
- **What's sent:** only what's needed. Images are scaled down first. A PDF's own text is read in
  your browser, and only its scanned pages are sent; a PDF with text on every page is never sent.
- **Unreadable pages:** when the AI can't make out any writing, you get "No text was found"
  and nothing is added to the memo, rather than the AI's explanation of why. Sideways and
  upside-down writing is read in its own direction.
- **Limits:** 20 scanned pages at a time, and 30 reads an hour for each user, since each one is
  paid for with the instance's key.

**Drawings read as they're saved.** Search only sees a memo's typed text, so a memo that is all
handwriting can't be found by what it says. An admin can turn on **Read drawings as they're
saved** under Text extraction: each new or edited drawing is then read and its text added under
the memo's own, in the same collapsed section **Add to memo** makes. Ordinary search and AI
search both find it, and you can correct a misread word like any other text.

- **The server does the reading,** so it doesn't matter what saved the drawing: the web app,
  [GZreader](https://github.com/9retirement6irk/GZreader) on a Kindle, or anything else that
  uses the API. No browser needs to be open.
- **Only what was saved is looked at.** The server notes each drawing as it is saved and checks
  just those, once a minute; while nothing is saved and nothing waits, it does nothing. It goes
  through all drawings only when it starts, when this is turned on, and when someone asks for
  their older drawings.
- **Editing a drawing replaces its section** with what the new page says; there is never a
  second copy. A drawing that no longer holds any text loses its section.
- **It waits about three minutes** after a drawing was last saved, so a page you are still
  working on is read once, when you're done.
- **Read my older drawings,** in Settings → Preferences, has the server read your drawings from
  before this was on as well, and shows how many still wait. It reads up to 30 an hour for each
  user, the same limit as **Read text**, so a large backlog takes a while; you can close the page.
- With attachments stored in the database (rather than on disk or S3), an edit is noticed by the
  file's size changing.

Every drawing read this way is sent to the chosen provider.

### Transcribing a recording later

Stock Memos transcribes a voice note while you record it, or from the editor. Here a recording
that is already on a memo can also be transcribed without opening the editor: click the
recording's name to open its player and press **Transcribe**. The text is added at the end of
the memo (before a journal entry's line of tags), and the recording stays as it is. It shows for
whoever may edit the memo, when an admin has set up transcription under Settings → AI.

### AI search with your own model server

Stock Memos' AI search ("find memos about…") scores every memo against the question and keeps
those above one fixed score. That score suits the hosted models; a model you run yourself, such
as Qwen3-Embedding through Ollama, llama.cpp or another OpenAI-compatible server, scores even
unrelated memos above it, so a search for nonsense still returned memos. The fork changes two
things:

- **Results have to stand out.** A memo is kept only when it scores clearly above what unrelated
  memos score for that same question, judged from the scores of all your memos. Weak matches at
  the end of the list and searches about nothing in your memos drop away, whatever the model's
  scale. With fewer than 20 memos indexed there is too little to judge by, and only the fixed
  score applies.
- **The model is told which text is the question.** Qwen3-Embedding, the English bge models and
  mxbai-embed are trained to see a short instruction in front of a search query. The fork adds
  it for those models; memos are indexed as before, so nothing is re-indexed.

### Share links

Stock Memos' share links show one memo to someone who isn't signed in, even with public browsing
off. The fork makes them easier to reach and more complete:

- **Share** is in each memo's ⋯ menu, not only in the memo page's sidebar.
- Pictures written into the memo's text load on the share page, not only the attachment gallery.
- Link previews show on the share page. The server only fetches a preview for a link that is
  written in the shared memo, so a visitor can't make it fetch any other address.

### Flashcards

A memo tagged `#flashcards` shows its cards as a deck: one card at a time, tapped to turn it
over, with arrows to step through. Cards are written the way GZreader writes them, one collapsed
section per card with the question as its title and the answer inside, or as `Q:` and `A:` lines.
The rest of the memo, such as its heading, shows above the deck.

- **Making cards:** type `/` in the editor for **Flashcard**, **Multiple-choice question** or
  **Flashcard deck**. In a `#flashcards` memo each card is edited as a card, not as Markdown:
  the question, then the answer or the answers to choose from (tick every right one; a question
  can have more than one), then an optional note. **Add flashcard** and **Add question** under a
  card or the deck's heading add another, and the heading's title, part and tags are fields too.
  Everything is saved as the collapsed sections GZreader writes, with a multiple-choice answer as
  a task list (`- [x] right`, `- [ ] wrong`), so stock Memos shows a folded checklist.
- **Notes:** a callout in a card's answer (`> [!NOTE]`, or TIP, IMPORTANT, WARNING, CAUTION) is
  its note, such as why the answer is right. Without one, whatever follows the answer's first
  paragraph is the note. The note shows under the answer on the back of the card, and in the
  quiz only once you've answered, so it never gives the right choice away.
- **Quiz:** first choose which cards (all of them, the ones you missed last time, or the ones you
  missed more than once in your last five saved quizzes) and how many (10, 20, 50 or all), picked at
  random. A card you miss comes round once more. The end shows how many you got right the first
  time, how long it took, and each card you missed with your answer, the right one and its note,
  with a button to quiz just those.
- **Multiple choice:** a multiple-choice question offers the answers written into it, and asks
  for all of them when more than one is right. For other cards, when an admin has set up **Text
  generation** in Settings → AI, the AI writes three plausible wrong answers, shown with the right
  one. Without it, or if that fails, you turn each card over and say whether you knew it.
- **Saved results:** **Save to the deck** adds the result as a private comment on the deck: the
  score and a collapsed list of the cards you missed, which stock Memos shows as an ordinary
  comment. The deck then shows your last score and a line of your scores on the whole deck, and
  the quiz offers the cards you missed. Save a quiz on just your missed cards too, so the next
  "missed last time" is what's still wrong. GZreader's review boxes on the Kindle aren't changed.
- **What's sent:** only the questions and answers of the cards chosen for the quiz, and only for a
  memo you can read: up to 200, sent to the AI 50 at a time, and 20 quizzes an hour for each user.

The memo's Markdown isn't changed, so stock Memos shows the cards as collapsed sections.

## Your data stays stock Memos

The fork never changes the database schema. Its extras are kept where stock Memos ignores them:

- **Settings and connections:** each user's settings and connections, and the fork's own
  instance settings such as text extraction, are stored as rows in Memos' existing settings table.
- **Content:** ordinary memos, tags and attachments.
- **Some display choices:** kept in your browser.

To go back, point a stock Memos image at the same data folder. Use a version at least as new as
the fork's last upstream sync. You keep every memo, entry, mood tag, drawing and photo. Only the
fork's extra features and settings go away.

## Install

With Docker installed, run:

```bash
docker run -d \
  --name memos \
  -p 5230:5230 \
  -v ~/.memos:/var/opt/memos \
  ghcr.io/9retirement6irk/memos:main
```

Open http://localhost:5230 and create the first account. Everything Memos keeps is in `~/.memos`,
so back up that one folder.

**Updates:** every change to `main` publishes a new `ghcr.io/9retirement6irk/memos:main` image
(also tagged with its short commit). Pull it and restart the container to update. Upstream
changes arrive through a daily pull request and reach the image once it's merged.

Memos' own [deployment guide](https://usememos.com/docs/deploy) covers Docker Compose and reverse
proxies. Use this image in place of `neosmemo/memos`.

**Behind a proxy or ingress:** let through GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS. Stock
Memos gets by with GET and POST, but the fork's settings save with PUT and its connections
disconnect with DELETE. A blocked method shows as an error naming its HTTP status.

## What it connects to

The fork's extras reach outside your server only when you use them:

| Service | When | What it sends |
| --- | --- | --- |
| Immich, Dawarich, Mealie, Home Assistant | After you connect them in Settings → Connections, which has a tab for each | Requests from the Memos server, with the key you gave it. Keys never go back to the browser. |
| The sites your scents' pictures are on | Adding a scent card whose scents have pictures elsewhere, such as a diffuser maker's shop | A request for the picture, from the Memos server, without any key |
| [Open-Meteo](https://open-meteo.com) | Weather in a journal entry | The entry's place and hour, from your browser |
| [Nominatim](https://nominatim.openstreetmap.org) (OpenStreetMap) | Searching for, or naming, a place | The search text or coordinates, from your browser |
| OpenStreetMap tiles | Route maps with the map turned on | The map area shown, from your browser |
| Anthropic (Claude) or Google (Gemini), whichever an admin chose | Read text; saving a drawing, when an admin has drawings read as they're saved | The picture of an image, drawing or scanned PDF page, from the Memos server with the instance's key |

Addresses you enter for Immich, Dawarich, Mealie and Home Assistant are checked before the server
connects, and so is the address of the provider that **Read text** calls. Loopback, link-local and
cloud metadata addresses are refused, and redirects are followed only on the same host.

## Based on Memos

### Simple note-taking for your everyday thoughts.

Memos is an open-source, self-hosted note-taking app that brings your everyday thoughts together in a personal timeline. Your data stays yours, and you choose what to keep private or share.

All the credit for Memos itself goes to its authors. For help with Memos itself, see its
[docs](https://usememos.com/docs), [Discord](https://discord.gg/tfPJa4UmAv) and
[GitHub](https://github.com/usememos/memos), and consider
[sponsoring it](https://github.com/sponsors/usememos). Problems with this fork's own features
belong in [this repository's issues](../../issues), not upstream's.

## License

Memos is open source under the [MIT License](LICENSE). This fork's own code is under the same
license, and so are the files made for it: the notebook paper backgrounds in
`web/src/components/DrawingSheet/paper/` and the hand-drawn SVGs in `web/src/themes/aero/`
(the check marks and the window caption buttons).

HEIC photos are decoded with [heic-to](https://github.com/hoppergee/heic-to), a build of
[libheif](https://github.com/strukturag/libheif), under the LGPL-3.0. It is an unmodified npm
dependency, bundled into its own file that the app loads only when it needs it.

### Third-party assets

The MIT License does not cover the files below. They belong to their owners, who keep all
rights in them, and they are not licensed for reuse. They are here for a personal,
non-commercial project. This fork is not affiliated with, sponsored or endorsed by Microsoft
or The Software MacKiev Company.

**Windows Vista icons and pictures:** © Microsoft Corporation.

- Files: the PNGs in `web/src/themes/aero/icons/`, `aero/toolbar/`, `aero/ui/` and `aero/app/`.
  The Aero themes use them.
- The files in `icons/` are named after the Windows resource each was taken from: `imageres_3.png`
  is icon 3 in `imageres.dll`.
  Some were taken from the [windows-ui-assets](https://github.com/bartekl1/windows-ui-assets)
  collection, whose MIT license covers its own text, not the pictures.
- Windows and Windows Vista are trademarks of the Microsoft group of companies.

**Kid Pix:** art, fonts and sounds from *Kid Pix Deluxe 4* (Riverdeep / The Learning Company, 2004).

- Kid Pix was created by Craig Hickman and first published by Brøderbund. The Software
  MacKiev Company now owns it and publishes current versions at [mackiev.com](https://www.mackiev.com/kidpix/).
- Files: `web/public/kidpix/` (stamps, stickers, backgrounds and spray art) and
  `web/src/components/DrawingSheet/kidpix/assets/` (the interface art, the eight fonts and the
  sounds).
- The tables generated into `kidpix/data.ts` and `kidpix/library.ts` were read from the same
  disc. The Kid Pix mode code around them is this fork's own.
- Kid Pix is a trademark of its owner.

If you hold rights in any of these files and want them removed, please
[open an issue](../../issues/new) and they will be taken out.
