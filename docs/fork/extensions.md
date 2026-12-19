# Extensions: themes and plugins from zip files

An instance can have several **themes** and several **plugins** (up to 16 of each), each uploaded as a zip by an admin under **Settings → System → Extensions**. The server unpacks a zip into a folder of its own in the data folder (`<data>/extensions/theme/<id>` or `<data>/extensions/plugin/<id>`, where `<id>` is the manifest's `id`), beside the attachments, so it stays through image updates. Nothing is written to the database. A zip whose `id` is already installed replaces that one; any other is added.

The fork's own repository holds no theme and no plugin. The owner keeps theirs in private repositories that build these zips.

## Who can do what

- Anyone, signed in or not, can read the list and the files: the sign-in page is themed too.
- Only an instance admin can upload or remove, and the request needs a Bearer token.
- A plugin's script runs in every visitor's browser with the page's full rights, like the instance's "additional script" setting. Install only a plugin you trust.

## The server (`server/extensions`)

| Route | What it does |
| --- | --- |
| `GET /api/extensions` | Lists what is installed: `{ "extensions": [{ kind, id, revision, size, files, installedTs, manifest }] }`. |
| `PUT /api/extensions/{theme\|plugin}` | Installs the zip in the request body. Admin only. |
| `PUT /api/extensions/{theme\|plugin}/{id}` | Updates the one with that id from the zip in the request body. Refused when the zip is some other extension's. Admin only. |
| `DELETE /api/extensions/{theme\|plugin}/{id}` | Removes the one with that id. Admin only. |
| `GET /api/extensions/{kind}/files/{revision}/{path}` | Serves one file. |

- The list gives each extension's `id` beside its `kind`, themes first, each kind oldest first.
- A file's address names the kind and the revision, not the id: a revision belongs to one upload, so it finds the extension. An address from before an update, or of an extension since removed, answers 404.
- An extension saved by the first version of this feature, when each kind held one (`<data>/extensions/<kind>/installed.json`), is moved into a folder of its own the first time the list is read. Its address stays the same.
- `revision` changes with every upload, so files are served as immutable and browsers keep them. The service worker keeps them too, so a theme is there offline.
- A zip may be at most 256 MB, hold at most 20,000 files and unpack to at most 512 MB.
- A zip whose files all sit in one top folder is read as if that folder were the top level. Hidden files and `__MACOSX` are left out.
- A zip is refused, and nothing changed, when it has no `manifest.json`, when the manifest's `kind` is not the one it was uploaded as, when `id`, `name` or `version` is missing, when the `id` holds anything but lower-case letters, digits, `-`, `_` and `.` (or does not start with a letter or digit), when there are already 16 of its kind and it would be one more, when a file the manifest names is not in the zip, or when a path would land outside the folder.
- Files are served by their extension as styles, scripts, pictures, fonts or sounds. Anything else, HTML included, is served as a download.

## Several at once

- **Themes:** every theme's stylesheet is linked, in the order the themes were installed, and their themes are listed in that order after the built-in ones. A theme value that two zips both name belongs to the first. The hooks a theme turns on (`appFrame`, `editorIcons`, `appIcons`) apply only while one of that zip's own themes is on.
- **Plugins:** each plugin that provides a paint mode gets its own button in the drawing sheet. Scripts are loaded one at a time, each when its feature is first used.

## A theme zip

```
manifest.json
theme.css
…pictures and fonts the stylesheet names by relative address
```

```json
{
  "kind": "theme",
  "id": "sample",
  "name": "Sample",
  "version": "1.0.0",
  "stylesheet": "theme.css",
  "themes": [
    { "value": "sample-system", "system": { "light": "sample", "dark": "sample-dark" }, "signIn": true, "labels": { "en": "Sample · Sync with system" } },
    { "value": "sample", "appearance": "sample-light", "themeColor": "#165caa", "labels": { "en": "Sample · Light", "de": "Sample · Hell" } },
    { "value": "sample-dark", "appearance": "sample-dark", "dark": true, "themeColor": "#0b1726", "labels": { "en": "Sample · Dark" } }
  ],
  "appFrame": true,
  "editorIcons": ["bold", "italic"],
  "appIcons": { "favicon": "app/favicon.png", "appleTouchIcon": "app/apple-touch-icon.png", "icon192": "app/icon-192.png", "icon512": "app/icon-512.png" }
}
```

- **`themes`:** the themes added to the theme list, after the built-in ones.
  - `value` is what is saved as the user's preference. It cannot be a built-in theme's value.
  - `appearance` is the `data-theme` value on `<html>` while the theme is on; it defaults to `value`. The stylesheet's rules must sit under it (`[data-theme="sample-light"] { … }`), because the stylesheet is linked whatever theme is on.
  - `dark: true` also turns on the app's own dark-only styles (`data-theme-dark` on `<html>`).
  - `themeColor` colors the browser chrome on phones.
  - `system` makes an entry that follows the device between two of the zip's other themes.
  - `signIn: true` gives the theme a button on the sign-in page.
  - `labels` is the theme's name by locale; `en` is the fallback.
- **A theme sets tokens and styles hooks.** Like the built-in Paper theme (`web/src/themes/README.md`), a theme sets every `--mu-*` token under its `data-theme` value. Beyond tokens, style the package's `mu-` classes and the app's styling hooks (`data-app-sidebar`, `data-memo-card`, `data-memo-editor`, `data-column-grid`, `data-calendar-date`, `data-current`, `data-pinned-mark`), not Tailwind class names, which change.
- **`appFrame: true`:** each page is wrapped in `[data-app-window]` with a caption bar (`[data-app-window-caption]`, `-title`, `-buttons`, `-close`) for the stylesheet to draw (`web/src/components/AppFrame.tsx`). The close button signs out.
- **`editorIcons`:** the editor controls whose icon the stylesheet draws. Each becomes an empty `.mbe-icon[data-theme-icon="<name>"]`. The text colour button follows as `data-theme-icon="textColour"`.
- **`appIcons`:** while one of the theme's themes is on, the browser tab, the home-screen icon and the installed app use these pictures.
- A saved preference for a theme the instance does not have shows as the fallback and stays saved, so it comes back when the theme is uploaded again.

## A plugin zip

```
manifest.json
plugin.js
…anything else the script loads
```

```json
{
  "kind": "plugin",
  "id": "sample-paint",
  "name": "Sample Paint",
  "version": "1.0.0",
  "script": "plugin.js",
  "paintMode": { "labels": { "en": "Paint mode" }, "icon": "icon.png", "sideWidth": 148, "fullHeight": 620, "sounds": true }
}
```

- **`script`** is an ES module. The app imports it the first time a feature it provides is used (`web/src/lib/extensions/plugin.ts`) and calls its default export once:

  ```js
  export default async function activate(host) {
    // host.apiVersion === 1
    // host.React, host.jsxRuntime: the app's own React. Do not bundle a second copy.
    // host.baseUrl: this plugin's folder on the server, ending in a slash.
    return { paintMode: { Layer } };
  }
  ```

  The same `host` is at `globalThis.__memosHost` before the script loads, for a bundle whose `react` import is replaced by a shim that reads it.
- **`paintMode`** adds a paint mode to the drawing sheet (`web/src/components/DrawingSheet/paintMode.ts`): a layer over the drawing with the plugin's own tools, whose paint is added to the drawing as pictures when the mode ends.
  - The manifest describes the button (`labels`, `icon`), how much room the mode's controls take on the left (`sideWidth`), the height below which it is asked for compact controls (`fullHeight`), and whether the sheet shows a sound switch (`sounds`).
  - `Layer` is a React component. It gets `view`, `paper`, `muted`, `compact`, `backdropSources`, `language` and `sound`, and its `ref` must give `hasPaint()`, `takeTiles(maxSide)` and `addPictures(files)`, and may give `takeSound()`. The types are in `paintMode.ts`.
  - **A page's sound:** `sound` is the sound saved with the page, a `Blob`, or `null` for none. The app keeps it as an audio attachment beside the drawing, named after it: `drawing-20261218-213800.sound.webm` goes with `drawing-20261218-213800.canvas.png` (`DrawingSheet/sound.ts`). When the mode ends, and at Done, the sheet calls `takeSound()`: resolve to the very `Blob` it was given when the sound did not change, another one to replace it, or `null` to remove it. While the sound is changed, `hasPaint()` returns true, so Cancel asks before discarding it.
  - `sound` is `undefined` where the app keeps no sounds (PDF markup), when the page's sound could not be read, and in apps from before December 2026. The layer then keeps its sounds to itself, and `takeSound()` is not called. A layer without `takeSound()` leaves the page's sound as it was. Both ways work with older plugins and apps, so `apiVersion` stays 1.
  - The plugin carries its own strings: the app tells it the `language` and translates nothing for it.

## What GZreader reads

[GZreader](https://github.com/9retirement6irk/GZreader), the e-reader app, puts Kid Pix stickers on a drawing. It has no browser, so it does not load the plugin: it fetches the sticker pictures straight from these routes, without signing in.

1. `GET /api/extensions`, where it looks for the entry with `kind: "plugin"` and `manifest.id: "kidpix"` and takes its `revision`.
2. `GET /api/extensions/plugin/files/{revision}/library/sticker-svg/index.json`, the list of categories and pictures.
3. `GET /api/extensions/plugin/files/{revision}/library/sticker-svg/{slug}/{n}.svgz`, one gzipped SVG for each sticker.

So these must stay as they are, or GZreader's Kid Pix tab stops working (it answers with the HTTP code it got):

- `GET /api/extensions` and the files route stay readable without signing in.
- An entry keeps `kind`, `revision` and `manifest.id`. A revision holds only letters, digits, `-`, `_` and `.`.
- The Kid Pix plugin keeps the id `kidpix` and the folder `library/sticker-svg/` with its `index.json` (`version`, `categories[].slug`, `name`, `items[].name`, `file`, `width`, `height`).
- Files are sent as they are in the zip: an `.svgz` file is not unzipped or compressed again on the way.

Until December 2026 the same files were at `/kidpix/sticker-svg/` in the web app. An older GZreader still asks there and gets a 404; the fix is GZreader pull request #744.

## Adding a hook

A plugin can only provide what the app has a slot for; today that is the paint mode. To let plugins provide something else, add the slot to the app (a typed entry in `PluginExports`, read where the feature lives), describe it here, and keep the app working with no plugin installed. Raise `apiVersion` when what the app hands over or expects back changes incompatibly.
