import { useSyncExternalStore } from "react";
import { type Extensions, getExtensions, subscribeExtensions } from "@/lib/extensions";
import { getThemeOptions, subscribeThemes, type ThemeOption } from "@/utils/theme";

const none: Extensions = { themes: [], plugins: [] };

/** The installed themes and plugins; re-renders when an admin changes them. */
export const useExtensions = (): Extensions => useSyncExternalStore(subscribeExtensions, getExtensions, () => none);

/** Every theme that can be chosen: the built-in ones, then the theme extension's. */
export const useThemeOptions = (): ThemeOption[] => useSyncExternalStore(subscribeThemes, getThemeOptions, getThemeOptions);
