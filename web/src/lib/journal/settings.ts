import { apiJSON } from "./api";
import { IMPACTS, isBuiltInImpact } from "./mood";
import { tagSegment } from "./tags";

/** The icons an activity can show; each is a Lucide icon, which the Aero themes draw as a Vista picture. */
export const ACTIVITY_ICONS = [
  "briefcase",
  "dumbbell",
  "users",
  "book-open",
  "music",
  "coffee",
  "plane",
  "gamepad",
  "palette",
  "utensils",
  "tree",
  "heart",
  "star",
] as const;
export type ActivityIcon = (typeof ACTIVITY_ICONS)[number];

export interface JournalActivity {
  /** The tag's last segment, like "work" for #did/work. */
  id: string;
  label: string;
  icon: ActivityIcon;
}

/** A cause offered under "What's having the biggest impact?". */
export interface JournalImpact {
  /** The tag's last segment, like "work" for #impact/work. */
  id: string;
  /** The user's own name for it. Without one, a built-in cause shows its name in the reader's language. */
  label?: string;
}

/**
 * The causes for a list of names, as the settings' list is edited: a name already in `current` is
 * that cause, and a new one is the built-in cause it names (so one taken off comes back by typing
 * its name) or one of the user's own, tagged with the name. `nameOf` is how a cause is shown.
 */
export const impactsFromNames = (
  names: readonly string[],
  current: readonly JournalImpact[],
  nameOf: (id: string) => string,
): JournalImpact[] => {
  const impacts: JournalImpact[] = [];
  for (const name of names) {
    const known = current.find((impact) => nameOf(impact.id) === name);
    const id = known?.id ?? tagSegment(name);
    if (!id || impacts.some((impact) => impact.id === id)) continue;
    impacts.push(known ?? (isBuiltInImpact(id) && nameOf(id) === name ? { id } : { id, label: name }));
  }
  return impacts;
};

/**
 * How the journal Space lists its entries, kept apart from the view Home and other Spaces use.
 * The same values as the timeline's view menu.
 */
export interface JournalView {
  /** The journal Space keeps this view; off, it shares the view used everywhere else. */
  own: boolean;
  /** 1 = list, 2 or 3 = at most that many columns, 0 = as many as fit. */
  maxColumns: 0 | 1 | 2 | 3;
  orderByTimeAsc: boolean;
  /** No longer read: compact mode is a choice for every memo list (Settings → Preferences → This device). Kept so saved settings read back unchanged. */
  compactMode: boolean;
  /** No longer read: full width is a choice for every memo list on this device (upstream moved it to Settings → Preferences → This device). Kept so saved settings read back unchanged. */
  fullWidth: boolean;
  timeBasis: "create_time" | "update_time";
}

export const DEFAULT_JOURNAL_VIEW: JournalView = {
  own: true,
  maxColumns: 1,
  orderByTimeAsc: false,
  compactMode: false,
  fullWidth: false,
  timeBasis: "create_time",
};

/** A Home Assistant entity whose value is the scent in one room, and what the card calls the room. */
export interface ScentRoom {
  /** Like "sensor.office_diffuser_active_fragrance". */
  entity: string;
  label: string;
}

/** Where the scent card reads from in the user's Home Assistant. Entity IDs; empty for none. */
export interface ScentSettings {
  /** The entity whose value is the fragrance worn now, like "input_text.wearing_now". */
  wearing: string;
  /** The to-do list with an item for each fragrance, like "todo.fragrances". */
  fragrances: string;
  rooms: ScentRoom[];
}

export const NO_SCENTS: ScentSettings = { wearing: "", fragrances: "", rooms: [] };

/** Whether anything is chosen for the scent card to show. */
export const hasScents = (scents: ScentSettings): boolean =>
  Boolean(scents.wearing.trim()) || scents.rooms.some((room) => room.entity.trim());

/**
 * How the user's journal works. The server keeps it as one document per user and
 * reads only `space`; everything else is the web app's. Entries never depend on it:
 * they are ordinary memos with their state of mind and activities written as tags.
 */
export interface JournalSettings {
  /** The Space journal entries go to and that opens in journaling mode, like "spaces/abc"; empty for none. */
  space: string;
  openInJournalMode: boolean;
  moodTagPrefix: string;
  /** Written before feeling words, like "felt/" for #felt/grateful. */
  feelingTagPrefix: string;
  /** Written before what's behind a feeling, like "impact/" for #impact/work. */
  impactTagPrefix: string;
  /** The causes to pick from, in order: built-in ones and the user's own. */
  impacts: JournalImpact[];
  /** No longer read once `impacts` is saved: the built-in causes left out, from before the list could be edited. */
  hiddenImpacts: string[];
  activityTagPrefix: string;
  activities: JournalActivity[];
  /** Written before a goal that was met, like "goals/" for #goals/worked-out. */
  goalTagPrefix: string;
  /** Written before an entry's weather, like "weather/" for #weather/clear/37f. */
  weatherTagPrefix: string;
  goals: string[];
  /** Where the weather is for when an entry has no location, like "Boston, MA". */
  defaultCity: string;
  temperatureUnit: "fahrenheit" | "celsius";
  addLocation: boolean;
  addWeather: boolean;
  useMomentDate: boolean;
  addRouteImage: boolean;
  showPrompt: boolean;
  showSuggestions: boolean;
  dateHeading: boolean;
  view: JournalView;
  scents: ScentSettings;
}

/** Fahrenheit where people use it, Celsius elsewhere. */
const defaultUnit = (): JournalSettings["temperatureUnit"] => {
  const region = (typeof navigator !== "undefined" ? navigator.language : "en-US").split("-")[1]?.toUpperCase();
  return region && ["US", "LR", "MM", "BS", "BZ", "KY", "PW"].includes(region) ? "fahrenheit" : "celsius";
};

/** The settings a user starts with. Activity labels come from `label`, so they start in the user's language. */
export const defaultJournalSettings = (label: (id: string) => string): JournalSettings => ({
  space: "",
  openInJournalMode: true,
  moodTagPrefix: "mood/",
  feelingTagPrefix: "felt/",
  impactTagPrefix: "impact/",
  impacts: IMPACTS.map((id) => ({ id })),
  hiddenImpacts: [],
  activityTagPrefix: "did/",
  activities: (
    [
      ["work", "briefcase"],
      ["exercise", "dumbbell"],
      ["family", "users"],
      ["reading", "book-open"],
      ["music", "music"],
      ["friends", "coffee"],
      ["travel", "plane"],
      ["gaming", "gamepad"],
      ["drawing", "palette"],
    ] as const
  ).map(([id, icon]) => ({ id, icon, label: label(id) })),
  goalTagPrefix: "goals/",
  weatherTagPrefix: "weather/",
  goals: [],
  defaultCity: "",
  temperatureUnit: defaultUnit(),
  addLocation: true,
  addWeather: true,
  useMomentDate: true,
  addRouteImage: true,
  showPrompt: true,
  showSuggestions: true,
  dateHeading: false,
  view: DEFAULT_JOURNAL_VIEW,
  scents: NO_SCENTS,
});

/** Fills what a stored document lacks (an older one, or none) from the defaults. */
export const withDefaults = (stored: Partial<JournalSettings>, defaults: JournalSettings): JournalSettings => {
  const merged: JournalSettings = {
    ...defaults,
    ...Object.fromEntries(Object.entries(stored).filter(([, value]) => value !== undefined && value !== null)),
  };
  const scents = typeof stored.scents === "object" && stored.scents ? stored.scents : NO_SCENTS;
  const hidden = Array.isArray(stored.hiddenImpacts) ? stored.hiddenImpacts : [];
  return {
    ...merged,
    // Settings saved before the causes could be edited name only the built-in ones left out.
    impacts: Array.isArray(stored.impacts)
      ? stored.impacts
          .filter((impact) => typeof impact?.id === "string" && impact.id)
          .map(({ id, label }) => (typeof label === "string" && label ? { id, label } : { id }))
      : IMPACTS.filter((id) => !hidden.includes(id)).map((id) => ({ id })),
    // A view saved by an older version may lack fields added since.
    view: { ...defaults.view, ...(typeof stored.view === "object" ? stored.view : {}) },
    scents: {
      wearing: typeof scents.wearing === "string" ? scents.wearing : "",
      fragrances: typeof scents.fragrances === "string" ? scents.fragrances : "",
      rooms: Array.isArray(scents.rooms)
        ? scents.rooms.filter((room) => typeof room?.entity === "string" && typeof room?.label === "string")
        : [],
    },
  };
};

export const getJournalSettings = () => apiJSON<Partial<JournalSettings>>("/api/journal/settings");

export const saveJournalSettings = (settings: JournalSettings) =>
  apiJSON<Partial<JournalSettings>>("/api/journal/settings", { method: "PUT", body: JSON.stringify(settings) });
