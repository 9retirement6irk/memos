import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paintModes } from "@/components/DrawingSheet/paintMode";
import { extensionFileUrl, getExtensions, parseExtensions, refreshExtensions } from "@/lib/extensions";
import { themeEditorIcons } from "@/lib/extensions/editor-icons";
import {
  getInitialTheme,
  getThemeOptions,
  getThemeWithFallback,
  isDarkTheme,
  isKnownTheme,
  isSystemTheme,
  loadTheme,
  resolveTheme,
  themeLabel,
} from "@/utils/theme";
import { installExtensions, otherTheme, samplePlugin, sampleTheme } from "./helpers/extensions";

const root = document.documentElement;
const t = (key: string) => key;
const none = { themes: [], plugins: [] };

const preferDark = (dark: boolean) =>
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );

beforeEach(() => {
  localStorage.clear();
  installExtensions();
  preferDark(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  installExtensions();
});

describe("parseExtensions", () => {
  it("reads a theme and a plugin", () => {
    const { themes, plugins } = parseExtensions({ extensions: [sampleTheme, samplePlugin, otherTheme] });
    expect(themes.map((theme) => theme.manifest.id)).toEqual(["sample", "other"]);
    expect(themes[0].manifest.themes.map((entry) => entry.value)).toEqual(["sample-system", "sample", "sample-dark"]);
    expect(themes[0].manifest.appFrame).toBe(true);
    expect(plugins[0].manifest.paintMode?.labels.fr).toBe("Peinture");
    // One of each id: a second with the same id is left out.
    expect(parseExtensions({ extensions: [sampleTheme, { ...sampleTheme, revision: "again" }] }).themes).toHaveLength(1);
  });

  it("leaves out what is not well formed", () => {
    expect(parseExtensions(null)).toEqual(none);
    expect(
      parseExtensions({ extensions: [{ kind: "theme", revision: "r", manifest: { kind: "theme", id: "x", name: "X", version: "1" } }] }),
    ).toEqual(none);
    // A plugin in the theme slot is not a theme.
    expect(parseExtensions({ extensions: [{ ...samplePlugin, kind: "theme" }] })).toEqual(none);
    const { themes } = parseExtensions({
      extensions: [{ ...sampleTheme, manifest: { ...sampleTheme.manifest, themes: [{ labels: {} }, "x", { value: "only" }] } }],
    });
    expect(themes[0].manifest.themes).toEqual([
      { value: "only", appearance: "only", dark: false, themeColor: undefined, system: undefined, labels: {}, signIn: false },
    ]);
  });

  it("addresses a file by kind and revision", () => {
    expect(extensionFileUrl({ kind: "theme", revision: "rev1" }, "icons/a b.png")).toBe("/api/extensions/theme/files/rev1/icons/a%20b.png");
  });
});

describe("a theme extension", () => {
  it("adds its themes after the built-in ones", () => {
    expect(getThemeOptions().map((option) => option.value)).toEqual(["system", "default", "default-dark", "paper"]);
    installExtensions(sampleTheme);
    expect(getThemeOptions().map((option) => option.value)).toEqual([
      "system",
      "default",
      "default-dark",
      "paper",
      "sample-system",
      "sample",
      "sample-dark",
    ]);
  });

  it("lists every theme extension's themes, in the order the extensions were installed", () => {
    installExtensions(sampleTheme, otherTheme);
    expect(
      getThemeOptions()
        .map((option) => option.value)
        .slice(4),
    ).toEqual(["sample-system", "sample", "sample-dark", "other"]);
    loadTheme("other");
    expect(root).toHaveAttribute("data-theme", "other-look");
    // Removing one theme leaves the other's themes, and falls back from a theme that went with it.
    installExtensions(sampleTheme);
    expect(isKnownTheme("other")).toBe(false);
    expect(isKnownTheme("sample")).toBe(true);
  });

  it("gives a theme value two extensions both name to the first", () => {
    installExtensions(sampleTheme, {
      ...otherTheme,
      manifest: { ...otherTheme.manifest, themes: [{ value: "sample", appearance: "stolen", labels: {} }] },
    });
    loadTheme("sample");
    expect(root).toHaveAttribute("data-theme", "sample-light");
    expect(getThemeOptions().filter((option) => option.value === "sample")).toHaveLength(1);
  });

  it("names a theme in the reader's language, then English", () => {
    installExtensions(sampleTheme);
    const option = getThemeOptions()[4];
    expect(themeLabel(option, t, "de-AT")).toBe("Beispiel (System)");
    expect(themeLabel(option, t, "fr")).toBe("Sample (system)");
    expect(themeLabel(getThemeOptions()[0], t, "fr")).toBe("setting.preference.theme-system");
  });

  it("links its stylesheet, and unlinks it when the extension goes", () => {
    installExtensions(sampleTheme);
    const links = () => Array.from(document.head.querySelectorAll("link[data-extension-theme]")).map((link) => link.getAttribute("href"));
    installExtensions(sampleTheme);
    expect(links()).toEqual(["/api/extensions/theme/files/rev1/theme.css"]);
    // A second theme's stylesheet is linked beside the first's.
    installExtensions(sampleTheme, otherTheme);
    expect(links()).toEqual(["/api/extensions/theme/files/rev1/theme.css", "/api/extensions/theme/files/rev9/other.css"]);
    installExtensions(otherTheme);
    expect(links()).toEqual(["/api/extensions/theme/files/rev9/other.css"]);
    installExtensions();
    expect(links()).toEqual([]);
  });

  it("draws its themes: data-theme, the dark mark and the browser chrome's color", () => {
    document.head.innerHTML += '<meta name="theme-color" media="(prefers-color-scheme: light)" content="" />';
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    installExtensions(sampleTheme);
    loadTheme("sample");
    expect(root).toHaveAttribute("data-theme", "sample-light");
    expect(root).not.toHaveAttribute("data-theme-dark");
    expect(meta?.content).toBe("#123456");
    loadTheme("sample-dark");
    expect(root).toHaveAttribute("data-theme", "sample-dark");
    expect(root).toHaveAttribute("data-theme-dark");
    expect(isDarkTheme("sample-dark")).toBe(true);
    // The built-in dark theme is marked by data-theme alone.
    loadTheme("default-dark");
    expect(root).toHaveAttribute("data-theme", "dark");
    expect(root).not.toHaveAttribute("data-theme-dark");
    meta?.remove();
  });

  it("follows the system between its own two themes", () => {
    installExtensions(sampleTheme);
    expect(isSystemTheme("sample-system")).toBe(true);
    expect(resolveTheme("sample-system")).toBe("sample");
    preferDark(true);
    expect(resolveTheme("sample-system")).toBe("sample-dark");
    expect(resolveTheme("system")).toBe("default-dark");
  });

  it("leaves out a theme that follows the system between themes it doesn't have", () => {
    installExtensions({
      ...sampleTheme,
      manifest: { ...sampleTheme.manifest, themes: [{ value: "lost", system: { light: "nowhere", dark: "default-dark" }, labels: {} }] },
    });
    expect(isKnownTheme("lost")).toBe(false);
  });

  it("cannot take the place of a built-in theme", () => {
    installExtensions({
      ...sampleTheme,
      manifest: { ...sampleTheme.manifest, themes: [{ value: "default", appearance: "other", labels: {} }] },
    });
    loadTheme("default");
    expect(root).toHaveAttribute("data-theme", "light");
    expect(getThemeOptions()).toHaveLength(4);
  });

  it("keeps a saved theme it doesn't have yet, and shows it once the extension is there", () => {
    localStorage.setItem("memos-theme", "sample-dark");
    // No extension: the fallback is shown, and the saved choice is left alone.
    expect(getInitialTheme()).toBe("system");
    loadTheme(getInitialTheme(), { remember: false });
    expect(root).toHaveAttribute("data-theme", "light");
    expect(localStorage.getItem("memos-theme")).toBe("sample-dark");
    // The extension arrives: the saved theme is drawn without anyone choosing again.
    installExtensions(sampleTheme);
    expect(root).toHaveAttribute("data-theme", "sample-dark");
    expect(localStorage.getItem("memos-theme")).toBe("sample-dark");
  });

  it("applies the account's theme again when the extension arrives", () => {
    expect(getThemeWithFallback("sample")).toBe("system");
    installExtensions(sampleTheme);
    expect(root).toHaveAttribute("data-theme", "sample-light");
    // And falls back when it is removed, without forgetting the account's choice.
    installExtensions();
    expect(root).toHaveAttribute("data-theme", "light");
    expect(getThemeWithFallback("sample")).toBe("system");
  });

  it("makes empty editor icon slots for the stylesheet to draw in", () => {
    const icons = themeEditorIcons(["bold"]) as Record<string, HTMLElement>;
    expect(icons.bold.className).toBe("mbe-icon");
    expect(icons.bold.dataset.themeIcon).toBe("bold");
  });
});

describe("refreshExtensions", () => {
  it("takes the server's list and saves it for the next visit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ extensions: [sampleTheme] }), { status: 200 })),
    );
    await refreshExtensions();
    expect(getExtensions().themes[0].manifest.name).toBe("Sample");
    expect(JSON.parse(localStorage.getItem("memos-extensions") ?? "{}").extensions).toHaveLength(1);
  });

  it("keeps the saved list when the server can't be reached", async () => {
    installExtensions(sampleTheme);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    await refreshExtensions();
    expect(getExtensions().themes[0].revision).toBe("rev1");
  });
});

describe("plugins' paint modes", () => {
  it("are absent without a plugin, so the drawing sheet shows no way in", () => {
    expect(paintModes("en")).toEqual([]);
    // A plugin that provides something else adds no paint mode either.
    installExtensions({ ...samplePlugin, manifest: { ...samplePlugin.manifest, paintMode: undefined } });
    expect(paintModes("en")).toEqual([]);
  });

  it("are described by each plugin's manifest, in the reader's language", () => {
    installExtensions(samplePlugin);
    const [mode] = paintModes("fr-CA");
    expect(mode).toMatchObject({
      id: "sample-paint",
      name: "Peinture",
      iconUrl: "/api/extensions/plugin/files/rev2/icon.png",
      sideWidth: 80,
      fullHeight: 500,
    });
    expect(paintModes("ja")[0].name).toBe("Paint");
    // The same array each render, and the same layer whatever the language.
    expect(paintModes("fr-CA")).toBe(paintModes("fr-CA"));
    expect(paintModes("ja")[0].Layer).toBe(mode.Layer);
  });

  it("come one from each plugin that has one", () => {
    const second = {
      ...samplePlugin,
      revision: "rev5",
      manifest: { ...samplePlugin.manifest, id: "second", paintMode: { labels: { en: "Second" } } },
    };
    installExtensions(samplePlugin, second);
    expect(paintModes("en").map((mode) => [mode.id, mode.name])).toEqual([
      ["sample-paint", "Paint"],
      ["second", "Second"],
    ]);
    expect(paintModes("en")[0].Layer).not.toBe(paintModes("en")[1].Layer);
  });
});
