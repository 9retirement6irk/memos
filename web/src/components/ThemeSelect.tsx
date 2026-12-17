import { Select } from "@usememos/ui";
import { Monitor, Moon, Paintbrush, Palette, Sun } from "lucide-react";
import { Fragment, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useThemeOptions } from "@/hooks/useExtensions";
import { useTranslate } from "@/utils/i18n";
import { loadTheme, themeLabel } from "@/utils/theme";

interface ThemeSelectProps {
  value?: string;
  onValueChange?: (theme: string) => void;
  className?: string;
  compact?: boolean;
}

const THEME_ICONS: Record<string, ReactElement> = {
  system: <Monitor className="mu-icon" />,
  default: <Sun className="mu-icon" />,
  "default-dark": <Moon className="mu-icon" />,
  paper: <Palette className="mu-icon" />,
};

/** The icon of a theme that a theme extension adds. */
const ADDED_ICON = <Paintbrush className="mu-icon" />;

const ThemeSelect = ({ value, onValueChange, className, compact = false }: ThemeSelectProps = {}) => {
  const t = useTranslate();
  const currentTheme = value || "system";
  const { i18n } = useTranslation();
  const themeOptions = useThemeOptions();
  const options = themeOptions.map((option) => ({ value: option.value, label: themeLabel(option, t, i18n.language) }));
  // The built-in themes, then the theme extension's under its own separator.
  const firstAdded = themeOptions.findIndex((option) => !option.labelKey);
  const triggerLabel =
    currentTheme === "system" ? t("setting.preference.theme-system-short") : options.find((option) => option.value === currentTheme)?.label;

  const handleThemeChange = (newTheme: string) => {
    // Apply theme globally immediately
    loadTheme(newTheme);
    // Also notify parent component if callback is provided
    if (onValueChange) {
      onValueChange(newTheme);
    }
  };

  return (
    <Select.Root value={currentTheme} items={options} onValueChange={(value) => value !== null && handleThemeChange(value)}>
      <Select.Trigger className={className}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {compact && (THEME_ICONS[currentTheme] ?? ADDED_ICON)}
          {compact ? <span className="truncate">{triggerLabel}</span> : <Select.Value className="truncate" />}
        </div>
      </Select.Trigger>
      <Select.Popup>
        {options.map((option, index) => (
          <Fragment key={option.value}>
            {index === firstAdded && <Select.Separator />}
            <Select.Item value={option.value} icon={THEME_ICONS[option.value] ?? ADDED_ICON}>
              {option.label}
            </Select.Item>
          </Fragment>
        ))}
      </Select.Popup>
    </Select.Root>
  );
};

export default ThemeSelect;
