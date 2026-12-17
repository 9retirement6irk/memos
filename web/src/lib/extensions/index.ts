import { apiRequest } from "@/lib/journal/api";
import { type ExtensionTheme, setExtensionThemes } from "@/utils/theme";

/**
 * Extensions: the themes and plugins an admin uploads as zip files in Settings → System. An
 * instance can hold several of each; a zip replaces the one with the same id.
 * The server (server/extensions) keeps them as files in its data folder and serves them under
 * an address that changes with every upload. docs/fork/extensions.md describes the zips.
 *
 * A theme is a stylesheet and its pictures; its manifest lists the themes it adds and the
 * app's theme hooks it uses. A plugin is a script, loaded when the feature it provides is used.
 */

export type ExtensionKind = "theme" | "plugin";

/** The app icons a theme can swap in while it is on, as paths inside the theme. */
export interface ThemeAppIcons {
  favicon?: string;
  appleTouchIcon?: string;
  icon192?: string;
  icon512?: string;
}

export interface ThemeManifest {
  kind: "theme";
  id: string;
  name: string;
  version: string;
  stylesheet: string;
  themes: ExtensionTheme[];
  /** Frames each page in a window with a caption bar (components/AppFrame.tsx) for the theme to draw. */
  appFrame?: boolean;
  /** The editor controls whose icon the stylesheet draws, in an empty slot named by `data-theme-icon`. */
  editorIcons?: string[];
  appIcons?: ThemeAppIcons;
}

/** What a plugin's manifest says about the paint mode it adds to the drawing sheet. */
export interface PluginPaintMode {
  /** The button's label by locale; `en` is the fallback. */
  labels: Record<string, string>;
  /** The button's icon, a path inside the plugin. */
  icon?: string;
  /** Room the mode's own side panel takes on the left, in px. */
  sideWidth?: number;
  /** Below this sheet height, in px, the mode is asked for its compact controls. */
  fullHeight?: number;
  /** Whether the mode makes sounds: the sheet then shows a switch for them. */
  sounds?: boolean;
}

export interface PluginManifest {
  kind: "plugin";
  id: string;
  name: string;
  version: string;
  script: string;
  paintMode?: PluginPaintMode;
}

export interface InstalledExtension<M = ThemeManifest | PluginManifest> {
  kind: ExtensionKind;
  revision: string;
  size: number;
  files: number;
  installedTs: number;
  manifest: M;
}

export interface Extensions {
  themes: InstalledExtension<ThemeManifest>[];
  plugins: InstalledExtension<PluginManifest>[];
}

const NONE: Extensions = { themes: [], plugins: [] };

const CACHE_KEY = "memos-extensions";
/** The service worker keeps extension files here, so a theme is there offline too (sw/sw.ts). */
export const EXTENSION_FILE_CACHE = "memos-extension-files";
/** Marks the <link> of a theme's stylesheet. */
const STYLESHEET_MARK = "data-extension-theme";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

const labelsOf = (value: unknown): Record<string, string> =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => isText(entry[1]))) : {};

const themeOf = (value: unknown): ExtensionTheme | undefined => {
  if (!isRecord(value) || !isText(value.value)) return undefined;
  const system =
    isRecord(value.system) && isText(value.system.light) && isText(value.system.dark)
      ? { light: value.system.light, dark: value.system.dark }
      : undefined;
  return {
    value: value.value,
    appearance: system ? undefined : isText(value.appearance) ? value.appearance : value.value,
    dark: value.dark === true,
    themeColor: isText(value.themeColor) ? value.themeColor : undefined,
    system,
    labels: labelsOf(value.labels),
    signIn: value.signIn === true,
  };
};

const pathsOf = (value: unknown): ThemeAppIcons | undefined => {
  if (!isRecord(value)) return undefined;
  const pick = (key: keyof ThemeAppIcons) => (isText(value[key]) ? (value[key] as string) : undefined);
  return { favicon: pick("favicon"), appleTouchIcon: pick("appleTouchIcon"), icon192: pick("icon192"), icon512: pick("icon512") };
};

/** Reads what the server (or the saved copy) says is installed, keeping only what is well formed. */
export const parseExtensions = (value: unknown): Extensions => {
  const result: Extensions = { themes: [], plugins: [] };
  const taken = new Set<string>();
  const list = isRecord(value) && Array.isArray(value.extensions) ? value.extensions : [];
  for (const item of list) {
    if (!isRecord(item) || !isText(item.revision) || !isRecord(item.manifest)) continue;
    const manifest = item.manifest;
    if (!isText(manifest.id) || !isText(manifest.name) || !isText(manifest.version)) continue;
    // One of each id for a kind; the server keeps to that, and a saved copy is held to it too.
    if (taken.has(`${String(item.kind)}:${manifest.id}`)) continue;
    const base = {
      revision: item.revision,
      size: Number(item.size) || 0,
      files: Number(item.files) || 0,
      installedTs: Number(item.installedTs) || 0,
    };
    const named = { id: manifest.id, name: manifest.name, version: manifest.version };
    if (item.kind === "theme" && manifest.kind === "theme" && isText(manifest.stylesheet)) {
      const themes = (Array.isArray(manifest.themes) ? manifest.themes : []).map(themeOf).filter((theme) => theme !== undefined);
      taken.add(`theme:${manifest.id}`);
      result.themes.push({
        ...base,
        kind: "theme",
        manifest: {
          ...named,
          kind: "theme",
          stylesheet: manifest.stylesheet,
          themes,
          appFrame: manifest.appFrame === true,
          editorIcons: Array.isArray(manifest.editorIcons) ? manifest.editorIcons.filter(isText) : undefined,
          appIcons: pathsOf(manifest.appIcons),
        },
      });
    } else if (item.kind === "plugin" && manifest.kind === "plugin" && isText(manifest.script)) {
      const paint = manifest.paintMode;
      taken.add(`plugin:${manifest.id}`);
      result.plugins.push({
        ...base,
        kind: "plugin",
        manifest: {
          ...named,
          kind: "plugin",
          script: manifest.script,
          paintMode: isRecord(paint)
            ? {
                labels: labelsOf(paint.labels),
                icon: isText(paint.icon) ? paint.icon : undefined,
                sideWidth: typeof paint.sideWidth === "number" ? paint.sideWidth : undefined,
                fullHeight: typeof paint.fullHeight === "number" ? paint.fullHeight : undefined,
                sounds: paint.sounds === true,
              }
            : undefined,
        },
      });
    }
  }
  return result;
};

/** The same shape the server answers with, for the saved copy. */
const toList = (extensions: Extensions) => ({ extensions: [...extensions.themes, ...extensions.plugins] });

/** The address of a file inside an installed extension. */
export const extensionFileUrl = (extension: Pick<InstalledExtension, "kind" | "revision">, path: string): string =>
  `/api/extensions/${extension.kind}/files/${extension.revision}/${path.split("/").map(encodeURIComponent).join("/")}`;

const readSaved = (): Extensions => {
  try {
    return parseExtensions(JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null"));
  } catch {
    return NONE;
  }
};

let current: Extensions = NONE;
let signature = "";
const listeners = new Set<() => void>();

/**
 * Links every theme's stylesheet, in the order the themes were installed. Each one's rules only
 * match under its own `data-theme` values.
 */
const linkStylesheets = (themes: Extensions["themes"]): void => {
  if (typeof document === "undefined") return;
  const wanted = themes.map((theme) => extensionFileUrl(theme, theme.manifest.stylesheet));
  const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>(`link[${STYLESHEET_MARK}]`));
  if (links.length === wanted.length && links.every((link, index) => link.getAttribute("href") === wanted[index])) return;
  for (const link of links) link.remove();
  // First in <head>: where the app's own stylesheet and a theme tie, the app's rule stands,
  // as it would for a theme built into the app's stylesheet ahead of the app's own rules.
  const fragment = document.createDocumentFragment();
  for (const href of wanted) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.setAttribute(STYLESHEET_MARK, "");
    link.href = href;
    fragment.appendChild(link);
  }
  document.head.prepend(fragment);
};

/** Drops the files of revisions that are no longer installed from the offline copy. */
const pruneFileCache = async (extensions: Extensions): Promise<void> => {
  if (typeof caches === "undefined") return;
  const keep = [...extensions.themes, ...extensions.plugins].map((item) => extensionFileUrl(item, ""));
  try {
    const cache = await caches.open(EXTENSION_FILE_CACHE);
    for (const request of await cache.keys()) {
      const { pathname } = new URL(request.url);
      if (!keep.some((prefix) => pathname.startsWith(prefix))) await cache.delete(request);
    }
  } catch {
    // The offline copy is a convenience; it is pruned the next time.
  }
};

const apply = (next: Extensions, save: boolean): void => {
  const nextSignature = JSON.stringify(toList(next));
  if (nextSignature === signature) return;
  current = next;
  signature = nextSignature;
  if (save) {
    try {
      localStorage.setItem(CACHE_KEY, nextSignature);
    } catch {
      // Without storage the list is fetched again on the next visit.
    }
    void pruneFileCache(next);
  }
  linkStylesheets(next.themes);
  // A theme value belongs to the first theme that names it.
  setExtensionThemes(next.themes.flatMap((theme) => theme.manifest.themes));
  for (const listener of listeners) listener();
};

/** What is installed, as last heard from the server. The same object until it changes. */
export const getExtensions = (): Extensions => current;

export const subscribeExtensions = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Starts with the list saved on this device, so a theme is on the page before the first
 * request answers. Call before the theme is first applied.
 */
export const initExtensions = (): void => {
  apply(readSaved(), false);
};

/** Asks the server what is installed. A failed request (offline) keeps the saved list. */
export const refreshExtensions = async (): Promise<Extensions> => {
  try {
    const response = await fetch("/api/extensions", { credentials: "same-origin", cache: "no-store" });
    if (response.ok) apply(parseExtensions(await response.json()), true);
  } catch {
    // Offline: the saved list stands.
  }
  return current;
};

/**
 * Uploads a zip. It replaces the extension of that kind with the same id, or joins the others.
 * With `id` it is an update of that one, and the server refuses a zip that is some other
 * extension's. Admins only.
 */
export const uploadExtension = async (kind: ExtensionKind, file: Blob, id?: string): Promise<void> => {
  const path = id ? `/api/extensions/${kind}/${encodeURIComponent(id)}` : `/api/extensions/${kind}`;
  await apiRequest(path, { method: "PUT", body: file, headers: { "Content-Type": "application/zip" } });
  await refreshExtensions();
};

/** Removes one extension. Admins only. */
export const removeExtension = async (kind: ExtensionKind, id: string): Promise<void> => {
  await apiRequest(`/api/extensions/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" });
  await refreshExtensions();
};
