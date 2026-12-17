import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { getThemeWithFallback, isKnownTheme, isSystemTheme, loadTheme, setupSystemThemeListener } from "@/utils/theme";

/**
 * Hook that reactively applies user theme preference.
 * Priority: User setting → localStorage → system preference
 */
export const useUserTheme = () => {
  const { userGeneralSetting } = useAuth();

  // Apply theme when user setting changes or user logs in
  useEffect(() => {
    if (!userGeneralSetting) {
      return;
    }
    const theme = getThemeWithFallback(userGeneralSetting.theme);
    // A fallback shown for a theme this instance doesn't have (yet) is not remembered in its place.
    loadTheme(theme, { remember: !userGeneralSetting.theme || isKnownTheme(userGeneralSetting.theme) });
  }, [userGeneralSetting?.theme]);

  // Read the latest preference on each change, including local-only guest choices.
  useEffect(() => {
    return setupSystemThemeListener(() => {
      const theme = getThemeWithFallback(userGeneralSetting?.theme);
      if (isSystemTheme(theme)) {
        loadTheme(theme, { remember: false });
      }
    });
  }, [userGeneralSetting?.theme]);
};
