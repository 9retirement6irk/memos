import { useAppearance } from "@/hooks/useAppearance";
import { useExtensions } from "@/hooks/useExtensions";
import type { InstalledExtension, ThemeManifest } from "@/lib/extensions";

/** The theme extension, while one of its themes is the one on the page; otherwise undefined. */
export const useActiveTheme = (): InstalledExtension<ThemeManifest> | undefined => {
  const appearance = useAppearance();
  const theme = useExtensions().theme;
  return theme?.manifest.themes.some((entry) => entry.appearance === appearance) ? theme : undefined;
};
