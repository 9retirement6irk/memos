import { useAppearance } from "@/hooks/useAppearance";
import { useExtensions } from "@/hooks/useExtensions";
import type { InstalledExtension, ThemeManifest } from "@/lib/extensions";

/** The theme extension whose theme is the one on the page; undefined under a built-in theme. */
export const useActiveTheme = (): InstalledExtension<ThemeManifest> | undefined => {
  const appearance = useAppearance();
  return useExtensions().themes.find((theme) => theme.manifest.themes.some((entry) => entry.appearance === appearance));
};
