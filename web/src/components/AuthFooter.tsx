import { Toggle, ToggleGroup, Tooltip } from "@usememos/ui";
import { MonitorIcon, MoonIcon, PaintbrushIcon, SunIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useThemeOptions } from "@/hooks/useExtensions";
import { cn } from "@/lib/utils";
import type { Translations } from "@/utils/i18n";
import { loadLocale, useTranslate } from "@/utils/i18n";
import { getExtensionThemes, getInitialTheme, loadTheme, type Theme, themeLabel } from "@/utils/theme";
import { LocalePickerButton } from "./LocalePicker";

const THEMES: { value: Theme; icon: React.ReactElement; labelKey: Translations }[] = [
  { value: "system", icon: <MonitorIcon />, labelKey: "setting.preference.theme-system-short" },
  { value: "default", icon: <SunIcon />, labelKey: "setting.preference.theme-light" },
  { value: "default-dark", icon: <MoonIcon />, labelKey: "setting.preference.theme-dark" },
];

/**
 * The toggle that stands for a saved theme. A theme extension gets a button for each of its
 * themes marked for the sign-in page; its other themes light the first of those.
 */
const toggleValue = (theme: Theme): Theme => {
  const added = getExtensionThemes();
  if (!added.some((entry) => entry.value === theme)) return theme;
  return added.find((entry) => entry.value === theme && entry.signIn)?.value ?? added.find((entry) => entry.signIn)?.value ?? theme;
};

interface Props {
  className?: string;
}

/** The auth card's bottom row: the visitor's language and theme, saved on this device until they sign in. */
const AuthFooter = ({ className }: Props) => {
  const t = useTranslate();
  const { i18n } = useTranslation();
  // Re-renders when the theme extension's themes arrive.
  useThemeOptions();
  const [chosen, setTheme] = useState<Theme>();
  const theme = chosen ?? getInitialTheme();
  const themes = [
    ...THEMES.map(({ value, icon, labelKey }) => ({ value, icon, label: t(labelKey) })),
    ...getExtensionThemes()
      .filter((entry) => entry.signIn)
      .map((entry) => ({ value: entry.value, icon: <PaintbrushIcon />, label: themeLabel(entry, t, i18n.language) })),
  ];

  const handleThemeChange = (next: Theme) => {
    loadTheme(next);
    setTheme(next);
  };

  return (
    <div className={cn("flex min-h-10 items-center justify-between gap-2 py-2", className)}>
      {/* A ghost button's fill only shows on hover, so its icon, not its edge, lines up with the content. */}
      <div className="-ms-1.5">
        <LocalePickerButton value={i18n.language as Locale} onChange={loadLocale} />
      </div>
      <ToggleGroup
        size="sm"
        aria-label={t("setting.preference.theme")}
        value={[toggleValue(theme)]}
        // One theme always stays chosen: pressing the chosen item again keeps it.
        onValueChange={([next]) => next && handleThemeChange(next as Theme)}
      >
        {themes.map(({ value, icon, label }) => (
          <Tooltip.Root key={value}>
            <Tooltip.Trigger render={<Toggle value={value} icon={icon} aria-label={label} />} />
            <Tooltip.Popup>{label}</Tooltip.Popup>
          </Tooltip.Root>
        ))}
      </ToggleGroup>
    </div>
  );
};

export default AuthFooter;
