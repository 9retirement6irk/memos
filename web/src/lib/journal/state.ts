/**
 * What a memo's journal tags say, gathered for the state of mind panel at the foot of a journal
 * entry (components/Journal/JournalStatePanel). The tags stay in the memo as written, so stock
 * Memos still shows and searches them; the panel only draws them differently.
 */
import { FEELINGS, type MindTagPrefixes, mindFromTags, moodFromTags, type StateOfMind } from "./mood";
import type { ActivityIcon, JournalActivity, JournalImpact } from "./settings";
import { normalizePrefix, tagSegment } from "./tags";
import { WEATHER_KINDS, type Weather, type WeatherKind } from "./weather";

export interface JournalTagSettings extends MindTagPrefixes {
  activityTagPrefix: string;
  activities: readonly JournalActivity[];
  /** The causes to pick from; one of the user's own is named by its label. */
  impacts?: readonly JournalImpact[];
  /** Before a goal that was met; its tag's last part is the goal's name as a tag. */
  goalTagPrefix?: string;
  /** The user's goals, for their names. */
  goals?: readonly string[];
  /** Before the weather: a sky, then the temperature with its unit, like "clear/37f". */
  weatherTagPrefix?: string;
}

/** One tag the panel draws: its value, and the tag as the memo wrote it, without "#", to filter by. */
export interface JournalTagItem {
  id: string;
  tag: string;
}

export interface JournalImpactItem extends JournalTagItem {
  /** The user's own name for the cause, when they gave it one. */
  label?: string;
}

export interface JournalActivityItem extends JournalTagItem {
  label: string;
  icon: ActivityIcon;
}

/** A goal the entry says was met. */
export interface JournalGoalItem extends JournalTagItem {
  label: string;
}

/** The entry's weather, from its tag. */
export interface JournalWeatherItem extends Weather {
  tag: string;
}

export interface JournalState {
  mind: StateOfMind;
  /** The tag that records the mood's step, to filter by. */
  moodTag?: string;
  feelings: JournalTagItem[];
  impacts: JournalImpactItem[];
  activities: JournalActivityItem[];
  /** The goals met, from tags. */
  goals: JournalGoalItem[];
  weather?: JournalWeatherItem;
  /** Every tag the panel stands for, lowercased, so the memo's line of them can be hidden. */
  shownTags: string[];
}

const after = (tag: string, prefix: string): string | undefined => {
  const normalized = normalizePrefix(prefix).toLowerCase();
  if (!normalized || !tag.toLowerCase().startsWith(normalized)) return undefined;
  const rest = tag.slice(normalized.length).toLowerCase();
  return rest && !rest.includes("/") ? rest : undefined;
};

/** The memo's journal tags as the panel shows them, or null when it has none the panel can draw. */
export const journalState = (tags: readonly string[], settings: JournalTagSettings): JournalState | null => {
  const mind = mindFromTags(tags, settings);
  const shown = new Set<string>();
  const items = (prefix: string, accept: (id: string) => boolean): JournalTagItem[] => {
    const found: JournalTagItem[] = [];
    for (const tag of tags) {
      const id = after(tag, prefix);
      if (!id || !accept(id) || found.some((item) => item.id === id)) continue;
      found.push({ id, tag });
      shown.add(tag.toLowerCase());
    }
    return found;
  };

  let moodTag: string | undefined;
  if (mind.valence) {
    for (const tag of tags) {
      const value = after(tag, settings.moodTagPrefix);
      if (!value) continue;
      // The step itself, an old face (#mood/good) or the kind (#mood/today, #mood/now).
      if (moodFromTags([tag], settings.moodTagPrefix)) {
        moodTag ??= tag;
        shown.add(tag.toLowerCase());
      } else if (value === "today" || value === "now") {
        shown.add(tag.toLowerCase());
      }
    }
  }
  const feelings = items(settings.feelingTagPrefix, (id) => id in FEELINGS);
  const impacts = items(settings.impactTagPrefix, () => true).map((item) => ({
    ...item,
    label: settings.impacts?.find((impact) => impact.id.toLowerCase() === item.id)?.label,
  }));
  const activities = items(settings.activityTagPrefix, () => true).map((item) => {
    const known = settings.activities.find((activity) => activity.id.toLowerCase() === item.id);
    return { ...item, label: known?.label ?? item.id, icon: known?.icon ?? ("star" as ActivityIcon) };
  });

  const goals = settings.goalTagPrefix
    ? items(settings.goalTagPrefix, () => true).map((item) => ({
        ...item,
        // The goal as the user wrote it; one since renamed or removed shows by its tag.
        label: settings.goals?.find((goal) => tagSegment(goal) === item.id) ?? item.id,
      }))
    : [];
  let weather: JournalWeatherItem | undefined;
  const weatherPrefix = normalizePrefix(settings.weatherTagPrefix ?? "").toLowerCase();
  for (const tag of weatherPrefix ? tags : []) {
    if (weather || !tag.toLowerCase().startsWith(weatherPrefix)) continue;
    const match = /^([a-z-]+)\/(-?\d{1,3})([fc])$/.exec(tag.slice(weatherPrefix.length).toLowerCase());
    if (!match || !(WEATHER_KINDS as readonly string[]).includes(match[1])) continue;
    weather = { tag, kind: match[1] as WeatherKind, temperature: Number(match[2]), unit: match[3] === "f" ? "fahrenheit" : "celsius" };
    shown.add(tag.toLowerCase());
  }

  if (!mind.valence && feelings.length === 0 && impacts.length === 0 && activities.length === 0 && goals.length === 0 && !weather)
    return null;
  return { mind, moodTag, feelings, impacts, activities, goals, weather, shownTags: [...shown] };
};
