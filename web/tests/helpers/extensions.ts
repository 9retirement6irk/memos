import { initExtensions } from "@/lib/extensions";

/** A theme extension like one an admin would upload: two themes, one that follows the system, and every theme hook. */
export const sampleTheme = {
  kind: "theme",
  revision: "rev1",
  size: 10,
  files: 2,
  installedTs: 1,
  manifest: {
    kind: "theme",
    id: "sample",
    name: "Sample",
    version: "1.0.0",
    stylesheet: "theme.css",
    appFrame: true,
    editorIcons: ["bold", "italic"],
    appIcons: { favicon: "app/favicon.png", icon192: "app/icon-192.png" },
    themes: [
      {
        value: "sample-system",
        system: { light: "sample", dark: "sample-dark" },
        labels: { en: "Sample (system)", de: "Beispiel (System)" },
        signIn: true,
      },
      { value: "sample", appearance: "sample-light", themeColor: "#123456", labels: { en: "Sample Light" } },
      { value: "sample-dark", appearance: "sample-dark", dark: true, themeColor: "#000011", labels: { en: "Sample Dark" } },
    ],
  },
};

/** A plugin extension that provides a paint mode. */
export const samplePlugin = {
  kind: "plugin",
  revision: "rev2",
  size: 10,
  files: 2,
  installedTs: 1,
  manifest: {
    kind: "plugin",
    id: "sample-paint",
    name: "Sample Paint",
    version: "2.0.0",
    script: "plugin.js",
    paintMode: { labels: { en: "Paint", fr: "Peinture" }, icon: "icon.png", sideWidth: 80, fullHeight: 500 },
  },
};

/** Installs extensions the way a page load finds them: saved on the device. Call with none to clear. */
export const installExtensions = (...extensions: unknown[]) => {
  localStorage.setItem("memos-extensions", JSON.stringify({ extensions }));
  initExtensions();
};

/** A second theme extension, with one theme and no hooks. */
export const otherTheme = {
  kind: "theme",
  revision: "rev9",
  size: 5,
  files: 2,
  installedTs: 2,
  manifest: {
    kind: "theme",
    id: "other",
    name: "Other",
    version: "0.1.0",
    stylesheet: "other.css",
    themes: [{ value: "other", appearance: "other-look", labels: { en: "Other" } }],
  },
};
