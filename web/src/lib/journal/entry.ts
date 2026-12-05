/**
 * A journal entry is an ordinary memo. Its state of mind, activities, the goals it met and its
 * weather are tags on its last line, so stock Memos shows, searches and filters by them all.
 * (Entries from before goals and weather were tags hold a checklist and a weather line instead,
 * which show as the text they are.)
 */
import { type FeelingKind, type MindTagPrefixes, mindTags, type StateOfMind } from "./mood";
import { normalizePrefix, tagSegment } from "./tags";
import type { Weather } from "./weather";

export { moodFromTags } from "./mood";
export { normalizePrefix, tagSegment } from "./tags";

export interface EntryGoal {
  label: string;
  done: boolean;
}

export interface EntryParts extends MindTagPrefixes {
  /** Shown as a heading, like "Wednesday, November 11"; empty for none. */
  heading?: string;
  /** The prompt the user answered; empty for none. */
  prompt?: string;
  /** The text the user wrote, as Markdown. */
  body: string;
  /** The day's goals; the ones met are written, each as a tag like #goals/worked-out. */
  goals: EntryGoal[];
  /** Written before a met goal, like "goals/"; empty writes none. */
  goalTagPrefix: string;
  /** Written as a tag like #weather/clear/37f. */
  weather?: Weather;
  /** Written before the weather, like "weather/"; empty writes none. */
  weatherTagPrefix: string;
  mind?: StateOfMind;
  /** The kind a state of mind without one is written as. */
  mindKind: FeelingKind;
  activities: string[];
  activityTagPrefix: string;
}

/** Writes the entry as Markdown. */
export const composeEntry = (parts: EntryParts): string => {
  const blocks: string[] = [];
  if (parts.heading) blocks.push(`## ${parts.heading}`);
  if (parts.prompt && parts.body.trim()) blocks.push(`> ${parts.prompt}`);
  if (parts.body.trim()) blocks.push(parts.body.trim());
  const goalPrefix = normalizePrefix(parts.goalTagPrefix);
  const tags = [
    ...(parts.mind ? mindTags(parts.mind, parts.mindKind, parts) : []),
    ...parts.activities.map((id) => `#${normalizePrefix(parts.activityTagPrefix)}${id}`),
    ...(goalPrefix
      ? [...new Set(parts.goals.filter((goal) => goal.done).map((goal) => tagSegment(goal.label)))]
          .filter(Boolean)
          .map((id) => `#${goalPrefix}${id}`)
      : []),
    ...(parts.weather ? [weatherTag(parts.weather, parts.weatherTagPrefix)].filter(Boolean) : []),
  ];
  if (tags.length) blocks.push(tags.join(" "));
  return `${blocks.join("\n\n")}\n`;
};

/** The tag an entry's weather is written as, like "#weather/partly-cloudy/51f"; empty without a prefix. */
export const weatherTag = (weather: Weather, prefix: string): string => {
  const normalized = normalizePrefix(prefix);
  return normalized ? `#${normalized}${weather.kind}/${Math.round(weather.temperature)}${weather.unit === "fahrenheit" ? "f" : "c"}` : "";
};

/** The weather as people read it, like "51°F, partly cloudy". */
export const weatherLine = (temperature: number, unit: "fahrenheit" | "celsius", description: string) =>
  `${temperature}°${unit === "fahrenheit" ? "F" : "C"}, ${description}`;
