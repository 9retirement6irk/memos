import type { Translations } from "@/utils/i18n";

// ============================================================================
// Types and Constants
// ============================================================================

/** The themes built into the app. */
const BUILT_IN_THEMES = ["system", "default", "default-dark", "paper"] as const;
type BuiltInTheme = (typeof BUILT_IN_THEMES)[number];

/**
 * The saved preference: the account setting `theme` and localStorage keep these values.
 * Besides the built-in ones it can be a theme of the installed theme extension
 * (lib/extensions.ts). A value this instance has no theme for shows as the fallback and is
 * left saved, so it comes back when its extension does.
 */
export type Theme = BuiltInTheme | (string & {});
/** A theme that is not "follow the system": what is actually drawn. */
export type ResolvedTheme = Theme;

/**
 * The `data-theme` value on <html>: `light` and `dark` are @usememos/ui's themes, `paper` is
 * memos' own, and a theme extension names its own.
 */
export type Appearance = "light" | "dark" | "paper" | (string & {});

/** One theme of the installed theme extension, as its manifest lists it. */
export interface ExtensionTheme {
  /** The saved preference. */
  value: string;
  /** The `data-theme` value its stylesheet styles. Not set on an entry that follows the system. */
  appearance?: string;
  /** Whether it is a dark theme: the app's dark-only styles then apply too. */
  dark?: boolean;
  /** The browser chrome's color on phones. */
  themeColor?: string;
  /** Set on an entry that follows the OS scheme: the values of the two themes it switches between. */
  system?: { light: string; dark: string };
  /** Its name by locale; `en` is the fallback. */
  labels: Record<string, string>;
  /** Whether the sign-in page offers it. */
  signIn?: boolean;
}

export interface ThemeOption {
  value: string;
  /** A built-in theme's name. */
  labelKey?: Translations;
  /** An extension theme's name, by locale. */
  labels?: Record<string, string>;
}

const STORAGE_KEY = "memos-theme";

const APPEARANCES: Record<Exclude<BuiltInTheme, "system">, Appearance> = {
  default: "light",
  "default-dark": "dark",
  paper: "paper",
};

/** Each theme's canvas, for the browser chrome on phones; the values in index.html match. */
const THEME_COLORS: Record<string, string> = {
  light: "#faf9f5",
  dark: "#0f0f0f",
  paper: "#f5ede4",
};

const BUILT_IN_OPTIONS: ThemeOption[] = [
  { value: "system", labelKey: "setting.preference.theme-system" },
  { value: "default", labelKey: "setting.preference.theme-light" },
  { value: "default-dark", labelKey: "setting.preference.theme-dark" },
  { value: "paper", labelKey: "setting.preference.theme-paper" },
];

// ============================================================================
// Extension Themes
// ============================================================================

let extensionThemes: ExtensionTheme[] = [];
let themeOptions: ThemeOption[] = BUILT_IN_OPTIONS;
const themeListeners = new Set<() => void>();
/** The account's theme as last asked for, to apply again when the extension themes change. */
let lastUserTheme: string | undefined;

const isBuiltIn = (theme: string): theme is BuiltInTheme => (BUILT_IN_THEMES as readonly string[]).includes(theme);

const extensionTheme = (theme: string): ExtensionTheme | undefined => extensionThemes.find((entry) => entry.value === theme);

/** The extension themes that can be drawn: an entry that follows the system needs both of its themes. */
const usable = (all: ExtensionTheme[]): ExtensionTheme[] => {
  // With several theme extensions, a value belongs to the first that names it.
  const seen = new Set<string>();
  const entries = all.filter((entry) => !seen.has(entry.value) && Boolean(seen.add(entry.value)));
  const drawn = new Set(
    entries.filter((entry) => !entry.system && entry.appearance && !isBuiltIn(entry.value)).map((entry) => entry.value),
  );
  return entries.filter((entry) =>
    entry.system ? !isBuiltIn(entry.value) && drawn.has(entry.system.light) && drawn.has(entry.system.dark) : drawn.has(entry.value),
  );
};

/**
 * Sets the themes of the installed theme extensions (none when there is no extension) and
 * applies the preference again, since it may name one of them.
 */
export const setExtensionThemes = (entries: ExtensionTheme[]): void => {
  extensionThemes = usable(entries);
  themeOptions = [...BUILT_IN_OPTIONS, ...extensionThemes.map((entry) => ({ value: entry.value, labels: entry.labels }))];
  if (typeof document !== "undefined") {
    loadTheme(getThemeWithFallback(lastUserTheme), { remember: false });
  }
  for (const listener of themeListeners) listener();
};

/** Calls `listener` when the list of themes changes. */
export const subscribeThemes = (listener: () => void): (() => void) => {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
};

/** Every theme that can be chosen: the built-in ones, then the extension's. The same array until the list changes. */
export const getThemeOptions = (): ThemeOption[] => themeOptions;

/** The extension's themes, as its manifest lists them. */
export const getExtensionThemes = (): ExtensionTheme[] => extensionThemes;

/** A theme's name in `language`, falling back to the language without its region, then English. */
export const themeLabel = (option: ThemeOption, t: (key: Translations) => string, language: string): string => {
  if (option.labelKey) return t(option.labelKey);
  const labels = option.labels ?? {};
  return labels[language] ?? labels[language.split("-")[0]] ?? labels.en ?? option.value;
};

// ============================================================================
// Theme Validation and Detection
// ============================================================================

/** Whether this instance has the theme: a built-in one or one of the extension's. */
export const isKnownTheme = (theme: string | undefined): theme is Theme =>
  Boolean(theme) && (isBuiltIn(theme as string) || Boolean(extensionTheme(theme as string)));

/**
 * Validates and normalizes a theme string to a valid theme.
 * Falls back to "default" (Light) for unknown values.
 */
const validateTheme = (theme: string): Theme => (isKnownTheme(theme) ? theme : "default");

/** Whether a preference follows the OS color scheme: `system`, or an extension theme that does. */
export const isSystemTheme = (theme: Theme): boolean => theme === "system" || Boolean(extensionTheme(theme)?.system);

const prefersDark = (): boolean => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);

/**
 * Detects the system's preferred color scheme.
 * @returns "default-dark" or "default"
 */
export const getSystemTheme = (): ResolvedTheme => (prefersDark() ? "default-dark" : "default");

/**
 * Resolves a theme that follows the OS to the actual theme based on the OS preference.
 * Other themes are returned as-is after validation.
 */
export const resolveTheme = (theme: string): ResolvedTheme => {
  const validTheme = validateTheme(theme);
  if (validTheme === "system") return getSystemTheme();
  const family = extensionTheme(validTheme)?.system;
  return family ? (prefersDark() ? family.dark : family.light) : validTheme;
};

/** The `data-theme` value a resolved theme selects. */
const toAppearance = (theme: ResolvedTheme): Appearance =>
  isBuiltIn(theme) && theme !== "system" ? APPEARANCES[theme] : (extensionTheme(theme)?.appearance ?? "light");

export const isDarkTheme = (theme: ResolvedTheme): boolean => toAppearance(theme) === "dark" || Boolean(extensionTheme(theme)?.dark);

const themeColor = (theme: ResolvedTheme): string =>
  extensionTheme(theme)?.themeColor ?? THEME_COLORS[toAppearance(theme)] ?? (isDarkTheme(theme) ? THEME_COLORS.dark : THEME_COLORS.light);

// ============================================================================
// LocalStorage Helpers
// ============================================================================

/**
 * Safely reads the theme from localStorage.
 * @returns The stored theme, or null if not found, unavailable or not one this instance has
 */
const getStoredTheme = (): Theme | null => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored && isKnownTheme(stored) ? stored : null;
  } catch {
    return null;
  }
};

/**
 * Safely stores the theme to localStorage.
 */
const setStoredTheme = (theme: Theme): void => {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // localStorage might not be available (SSR, private browsing, etc.)
  }
};

// ============================================================================
// Theme Selection with Fallbacks
// ============================================================================

/**
 * Gets the theme for initial page load (before user settings are available).
 * Priority: localStorage -> system preference
 */
export const getInitialTheme = (): Theme => {
  return getStoredTheme() ?? "system";
};

/**
 * Gets the theme with full fallback chain.
 * Priority:
 * 1. User setting (if logged in and has preference)
 * 2. localStorage (from previous session)
 * 3. System preference
 */
export const getThemeWithFallback = (userTheme?: string): Theme => {
  lastUserTheme = userTheme;
  // Priority 1: User setting
  if (isKnownTheme(userTheme)) {
    return userTheme;
  }

  // Priority 2: localStorage
  const stored = getStoredTheme();
  if (stored) {
    return stored;
  }

  // Priority 3: System preference
  return "system";
};

// ============================================================================
// DOM Manipulation
// ============================================================================

/**
 * Sets the data-theme attribute on the document element. The stylesheets select the
 * tokens and the `color-scheme` from it, and popups portaled to <body> inherit them.
 * `data-theme-dark` marks an extension's dark theme, for the app's dark-only styles.
 */
const setThemeAttribute = (appearance: Appearance, dark: boolean): void => {
  const root = document.documentElement;
  if (root.getAttribute("data-theme") === appearance && root.hasAttribute("data-theme-dark") === dark) return;
  root.classList.add("memos-theme-changing");
  root.setAttribute("data-theme", appearance);
  root.toggleAttribute("data-theme-dark", dark);
  // Commit every surface and text color together before restoring interaction transitions.
  void root.offsetHeight;
  root.classList.remove("memos-theme-changing");
};

/**
 * Updates the theme-color meta tag to match the current theme background.
 * This colors the browser/status bar on mobile devices.
 */
const updateThemeColorMeta = (theme: Theme): void => {
  const lightMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][media*="light"]');
  const darkMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][media*="dark"]');

  if (isSystemTheme(theme)) {
    const family = extensionTheme(theme)?.system ?? { light: "default", dark: "default-dark" };
    if (lightMeta) {
      lightMeta.content = themeColor(family.light);
    }
    if (darkMeta) {
      darkMeta.content = themeColor(family.dark);
    }
    return;
  }

  const color = themeColor(resolveTheme(theme));
  if (lightMeta) {
    lightMeta.content = color;
  }
  if (darkMeta) {
    darkMeta.content = color;
  }
};

// ============================================================================
// Main Theme Loading
// ============================================================================

/**
 * Loads and applies a theme.
 * This function:
 * 1. Validates the theme
 * 2. Resolves "system" to actual theme
 * 3. Sets data-theme attribute
 * 4. Updates browser native UI colors
 * 5. Persists to localStorage, unless `remember` is false: a fallback shown in place of a
 *    theme this instance doesn't have (yet) must not replace the saved choice
 */
export const loadTheme = (themeName: string, { remember = true }: { remember?: boolean } = {}): void => {
  const validTheme = validateTheme(themeName);
  const resolvedTheme = resolveTheme(validTheme);

  setThemeAttribute(toAppearance(resolvedTheme), isDarkTheme(resolvedTheme) && toAppearance(resolvedTheme) !== "dark");
  updateThemeColorMeta(validTheme);
  if (remember) {
    setStoredTheme(validTheme); // Store original theme preference (not resolved)
  }
};

/**
 * Applies theme early during initial page load to prevent FOUC.
 * Uses only localStorage and system preference (no user settings yet).
 */
export const applyThemeEarly = (): void => {
  loadTheme(getInitialTheme(), { remember: false });
};

// ============================================================================
// System Theme Listener
// ============================================================================

/**
 * Sets up a listener for OS-level theme preference changes.
 * Supports both modern (addEventListener) and legacy (addListener) APIs.
 *
 * @param onThemeChange - Callback invoked when system theme changes
 * @returns Cleanup function to remove the listener
 */
export const setupSystemThemeListener = (onThemeChange: () => void): (() => void) => {
  // Guard against SSR
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  // Modern API (preferred)
  if (mediaQuery.addEventListener) {
    mediaQuery.addEventListener("change", onThemeChange);
    return () => mediaQuery.removeEventListener("change", onThemeChange);
  }

  // Legacy API (Safari < 14)
  if (mediaQuery.addListener) {
    mediaQuery.addListener(onThemeChange);
    return () => mediaQuery.removeListener(onThemeChange);
  }

  return () => {};
};
