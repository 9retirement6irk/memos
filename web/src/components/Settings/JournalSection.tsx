import { Button, Input, Select, Switch } from "@usememos/ui";
import { PlusIcon, SparklesIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ActivityIconView } from "@/components/Journal/ActivityIconView";
import { IMPACT_ICONS } from "@/components/Journal/JournalStatePanel";
import { MemoDisplaySettingsContent } from "@/components/MemoDisplaySettingMenu";
import { useAuth } from "@/contexts/AuthContext";
import { ViewProvider } from "@/contexts/ViewContext";
import { useJournalSettings, useSaveJournalSettings } from "@/hooks/useJournalQueries";
import { useSpaces } from "@/hooks/useSpaceQueries";
import { normalizePrefix, tagSegment } from "@/lib/journal/entry";
import { impactLabel, isBuiltInImpact } from "@/lib/journal/mood";
import { impactsFromNames, type JournalSettings } from "@/lib/journal/settings";
import { showErrorToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";
import { useTranslate } from "@/utils/i18n";
import { connectionHash } from "./connections";
import SettingGroup from "./SettingGroup";
import { SettingList, SettingListItem } from "./SettingList";
import SettingSection from "./SettingSection";

const NO_SPACE = "none";

type ToggleKey = "addLocation" | "addWeather" | "useMomentDate" | "addRouteImage" | "showPrompt" | "showSuggestions" | "dateHeading";
const TOGGLES: ToggleKey[] = [
  "addLocation",
  "addWeather",
  "useMomentDate",
  "addRouteImage",
  "showPrompt",
  "showSuggestions",
  "dateHeading",
];

/** A text field that saves when it loses focus or on Enter, not on every key. */
const SavedInput = ({
  value,
  onSave,
  ...props
}: { value: string; onSave: (value: string) => void } & Omit<React.ComponentProps<typeof Input>, "value" | "onChange">) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onSave(draft);
  return (
    <Input
      {...props}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === "Enter" && commit()}
    />
  );
};

/** One item per line with a remove button, and a field to add one. */
const EditableList = ({
  items,
  label,
  addLabel,
  onChange,
  render,
}: {
  items: string[];
  label: string;
  addLabel: string;
  onChange: (items: string[]) => void;
  render?: (item: string, index: number) => React.ReactNode;
}) => {
  const t = useTranslate();
  const [draft, setDraft] = useState("");
  const add = () => {
    const value = draft.trim();
    if (!value) return;
    onChange([...items, value]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={label} className="flex flex-wrap gap-2">
        {items.map((item, index) => (
          <li
            key={`${item}-${index}`}
            className="mu-label flex items-center gap-1.5 rounded-mu-md border border-mu-line bg-mu-surface py-1 pr-1 pl-2.5"
          >
            {render ? render(item, index) : item}
            <Button
              variant="ghost"
              size="xs"
              icon={<XIcon />}
              aria-label={t("journal.settings.remove", { name: item })}
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            />
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input
          aria-label={addLabel}
          placeholder={addLabel}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button variant="neutral" icon={<PlusIcon />} onClick={add} disabled={!draft.trim()}>
          {t("common.add")}
        </Button>
      </div>
    </div>
  );
};

/**
 * How the user's journal works: which Space holds it, what a new entry fills in, the tags it
 * writes, and the activities and goals to pick from. Entries never depend on these settings. Its
 * streak reminder is set up with the Home Assistant connection (Settings > Connections).
 */
const JournalSection = () => {
  const t = useTranslate();
  const { currentUser } = useAuth();
  const { data: spaces = [] } = useSpaces(currentUser?.name);
  const { settings, isLoaded } = useJournalSettings();
  const saveSettings = useSaveJournalSettings();

  const impactName = (id: string) => impactLabel(id, settings.impacts, (builtIn) => t(`journal.impact.${builtIn}` as never));
  const save = (patch: Partial<JournalSettings>) => {
    saveSettings.mutate({ ...settings, ...patch }, { onError: (failure) => showErrorToast(failure.message) });
  };

  const spaceItems = useMemo(
    () => [
      { value: NO_SPACE, label: t("journal.settings.no-space") },
      ...spaces.map((space) => ({ value: space.name, label: space.title || space.name })),
    ],
    [spaces, t],
  );

  return (
    <SettingSection title={t("setting.journal.label")} description={t("journal.settings.description")}>
      <SettingGroup title={t("journal.settings.space-title")} description={t("journal.settings.space-description")}>
        <SettingList>
          <SettingListItem label={t("journal.settings.space")}>
            <Select.Root
              value={settings.space || NO_SPACE}
              items={spaceItems}
              disabled={!isLoaded}
              onValueChange={(value) => value && save({ space: value === NO_SPACE ? "" : value })}
            >
              <Select.Trigger className="min-w-40" aria-label={t("journal.settings.space")}>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {spaceItems.map((item) => (
                  <Select.Item key={item.value} value={item.value}>
                    {item.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </SettingListItem>
          <SettingListItem
            label={t("journal.settings.open-in-journal-mode")}
            description={t("journal.settings.open-in-journal-mode-description")}
          >
            <Switch
              aria-label={t("journal.settings.open-in-journal-mode")}
              checked={settings.openInJournalMode}
              disabled={!isLoaded || !settings.space}
              onCheckedChange={(openInJournalMode) => save({ openInJournalMode })}
            />
          </SettingListItem>
        </SettingList>
      </SettingGroup>

      <SettingGroup title={t("journal.settings.view-title")} description={t("journal.settings.view-description")} showSeparator>
        <SettingList>
          <SettingListItem label={t("journal.settings.own-view")} description={t("journal.settings.own-view-description")}>
            <Switch
              aria-label={t("journal.settings.own-view")}
              checked={settings.view.own}
              disabled={!isLoaded || !settings.space}
              onCheckedChange={(own) => save({ view: { ...settings.view, own } })}
            />
          </SettingListItem>
        </SettingList>
        {settings.view.own && settings.space && (
          <div className="max-w-sm" data-journal-view="">
            <ViewProvider override={{ state: settings.view, update: (patch) => save({ view: { ...settings.view, ...patch } }) }}>
              <MemoDisplaySettingsContent />
            </ViewProvider>
          </div>
        )}
      </SettingGroup>

      <SettingGroup title={t("journal.settings.entries-title")} description={t("journal.settings.entries-description")} showSeparator>
        <SettingList>
          {TOGGLES.map((key) => (
            <SettingListItem
              key={key}
              label={t(`journal.settings.${key}` as never)}
              description={t(`journal.settings.${key}-description` as never)}
            >
              <Switch
                aria-label={t(`journal.settings.${key}` as never)}
                checked={settings[key]}
                disabled={!isLoaded}
                onCheckedChange={(on) => save({ [key]: on })}
              />
            </SettingListItem>
          ))}
          <SettingListItem label={t("journal.settings.default-city")} description={t("journal.settings.default-city-description")}>
            <SavedInput
              aria-label={t("journal.settings.default-city")}
              placeholder="Boston, MA"
              value={settings.defaultCity}
              disabled={!isLoaded}
              onSave={(defaultCity) => save({ defaultCity: defaultCity.trim() })}
              className="w-48"
            />
          </SettingListItem>
          <SettingListItem label={t("journal.settings.unit")}>
            <Select.Root
              value={settings.temperatureUnit}
              items={[
                { value: "fahrenheit", label: "°F" },
                { value: "celsius", label: "°C" },
              ]}
              onValueChange={(value) => value && save({ temperatureUnit: value as JournalSettings["temperatureUnit"] })}
            >
              <Select.Trigger className="min-w-20" aria-label={t("journal.settings.unit")}>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                <Select.Item value="fahrenheit">°F</Select.Item>
                <Select.Item value="celsius">°C</Select.Item>
              </Select.Popup>
            </Select.Root>
          </SettingListItem>
        </SettingList>
      </SettingGroup>

      <SettingGroup title={t("journal.settings.tags-title")} description={t("journal.settings.tags-description")} showSeparator>
        <SettingList>
          <SettingListItem label={t("journal.settings.mood-prefix")} description={`#${normalizePrefix(settings.moodTagPrefix)}pleasant`}>
            <SavedInput
              aria-label={t("journal.settings.mood-prefix")}
              value={settings.moodTagPrefix}
              onSave={(value) => save({ moodTagPrefix: normalizePrefix(value) })}
              className="w-36"
            />
          </SettingListItem>
          <SettingListItem
            label={t("journal.settings.feeling-prefix")}
            description={`#${normalizePrefix(settings.feelingTagPrefix)}grateful`}
          >
            <SavedInput
              aria-label={t("journal.settings.feeling-prefix")}
              value={settings.feelingTagPrefix}
              onSave={(value) => save({ feelingTagPrefix: normalizePrefix(value) })}
              className="w-36"
            />
          </SettingListItem>
          <SettingListItem label={t("journal.settings.impact-prefix")} description={`#${normalizePrefix(settings.impactTagPrefix)}work`}>
            <SavedInput
              aria-label={t("journal.settings.impact-prefix")}
              value={settings.impactTagPrefix}
              onSave={(value) => save({ impactTagPrefix: normalizePrefix(value) })}
              className="w-36"
            />
          </SettingListItem>
          <SettingListItem
            label={t("journal.settings.activity-prefix")}
            description={`#${normalizePrefix(settings.activityTagPrefix)}work`}
          >
            <SavedInput
              aria-label={t("journal.settings.activity-prefix")}
              value={settings.activityTagPrefix}
              onSave={(value) => save({ activityTagPrefix: normalizePrefix(value) })}
              className="w-36"
            />
          </SettingListItem>
          <SettingListItem
            label={t("journal.settings.goal-prefix")}
            description={`#${normalizePrefix(settings.goalTagPrefix)}${tagSegment(settings.goals[0] ?? "") || "read"}`}
          >
            <SavedInput
              aria-label={t("journal.settings.goal-prefix")}
              value={settings.goalTagPrefix}
              onSave={(value) => save({ goalTagPrefix: normalizePrefix(value) })}
              className="w-36"
            />
          </SettingListItem>
          <SettingListItem
            label={t("journal.settings.weather-prefix")}
            description={`#${normalizePrefix(settings.weatherTagPrefix)}clear/37f`}
          >
            <SavedInput
              aria-label={t("journal.settings.weather-prefix")}
              value={settings.weatherTagPrefix}
              onSave={(value) => save({ weatherTagPrefix: normalizePrefix(value) })}
              className="w-36"
            />
          </SettingListItem>
        </SettingList>
      </SettingGroup>

      <SettingGroup title={t("journal.settings.impacts-title")} description={t("journal.settings.impacts-description")} showSeparator>
        <EditableList
          items={settings.impacts.map((impact) => impactName(impact.id))}
          label={t("journal.settings.impacts-title")}
          addLabel={t("journal.settings.add-impact")}
          render={(label, index) => {
            const id = settings.impacts[index]?.id ?? "";
            const Icon = (isBuiltInImpact(id) && IMPACT_ICONS[id]) || SparklesIcon;
            return (
              <span className="flex items-center gap-1.5">
                <Icon className="mu-icon-sm" aria-hidden="true" />
                {label}
                <span className="mu-caption text-mu-text-secondary">
                  #{normalizePrefix(settings.impactTagPrefix)}
                  {id}
                </span>
              </span>
            );
          }}
          onChange={(names) => save({ impacts: impactsFromNames(names, settings.impacts, impactName) })}
        />
      </SettingGroup>

      <SettingGroup title={t("journal.settings.activities-title")} description={t("journal.settings.activities-description")} showSeparator>
        <EditableList
          items={settings.activities.map((activity) => activity.label)}
          label={t("journal.settings.activities-title")}
          addLabel={t("journal.settings.add-activity")}
          render={(label, index) => (
            <span className="flex items-center gap-1.5">
              <ActivityIconView icon={settings.activities[index]?.icon ?? "star"} className="mu-icon-sm" />
              {label}
              <span className={cn("mu-caption text-mu-text-secondary")}>
                #{normalizePrefix(settings.activityTagPrefix)}
                {settings.activities[index]?.id}
              </span>
            </span>
          )}
          onChange={(labels) =>
            save({
              activities: labels
                .map(
                  (label) =>
                    settings.activities.find((activity) => activity.label === label) ?? {
                      id: tagSegment(label),
                      label,
                      icon: "star" as const,
                    },
                )
                .filter((activity) => activity.id),
            })
          }
        />
      </SettingGroup>

      <SettingGroup title={t("journal.settings.goals-title")} description={t("journal.settings.goals-description")} showSeparator>
        <EditableList
          items={settings.goals}
          label={t("journal.settings.goals-title")}
          addLabel={t("journal.settings.add-goal")}
          onChange={(goals) => save({ goals })}
        />
      </SettingGroup>

      <SettingGroup title={t("journal.settings.reminder-title")} description={t("journal.settings.reminder-description")} showSeparator>
        <p className="mu-body text-mu-text-secondary">
          {t("journal.settings.reminder-moved")}{" "}
          <Link to={`${ROUTES.SETTING}#${connectionHash("home-assistant")}`} className="mu-link">
            {t("journal.settings.reminder-open")}
          </Link>
        </p>
      </SettingGroup>
    </SettingSection>
  );
};

export default JournalSection;
