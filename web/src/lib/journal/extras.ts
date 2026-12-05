/**
 * The parts of a journal entry that are written as text rather than tags: its daily goals (a
 * checklist) and its weather line. The state of mind panel draws them as chips, and the memo's
 * own text hides those lines; the Markdown itself is never changed, except to tick a goal.
 */
import type { WeatherKind } from "./weather";

export const WEATHER_KINDS: readonly WeatherKind[] = [
  "clear",
  "mostly-clear",
  "partly-cloudy",
  "cloudy",
  "fog",
  "drizzle",
  "rain",
  "snow",
  "thunderstorm",
];

/** What an entry written in English calls each sky, so it is known in any language. */
const ENGLISH: Record<WeatherKind, string> = {
  clear: "clear",
  "mostly-clear": "mostly clear",
  "partly-cloudy": "partly cloudy",
  cloudy: "cloudy",
  fog: "foggy",
  drizzle: "drizzle",
  rain: "rain",
  snow: "snow",
  thunderstorm: "thunderstorms",
};

export interface EntryWeather {
  /** The line as written, like "37°F, clear". */
  text: string;
  kind: WeatherKind;
}

export interface EntryGoal {
  label: string;
  done: boolean;
  /** The line of the memo's text it is on, from 0. */
  line: number;
}

export interface EntryExtras {
  weather?: EntryWeather;
  goals: EntryGoal[];
}

const WEATHER = /^-?\d{1,3}°[FC], (\S.{0,60})$/;
const TASK = /^[-*+] \[([ xX])\] (.+)$/;
const FENCE = /^\s*(```|~~~)/;

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * The goals and weather a memo's text holds.
 *
 * - Weather is a line of its own that reads like the one an entry is given: a temperature, then
 *   one of the skies, as `describe` names them in the reader's language or in English.
 * - Goals are a checklist in which every item is one of the user's `goals`; a checklist with
 *   anything else in it is the writer's own and is left alone.
 */
export const entryExtras = (content: string, goals: readonly string[], describe: (kind: WeatherKind) => string): EntryExtras => {
  const lines = content.split("\n");
  const found: EntryExtras = { goals: [] };
  let fenced = false;
  let list: EntryGoal[] = [];
  let listIsGoals = true;
  const endList = () => {
    if (listIsGoals) found.goals.push(...list);
    list = [];
    listIsGoals = true;
  };
  lines.forEach((raw, line) => {
    if (FENCE.test(raw)) fenced = !fenced;
    const task = fenced ? null : TASK.exec(raw.trimEnd());
    if (!task) {
      endList();
      const weather = fenced || found.weather ? null : WEATHER.exec(raw.trim());
      const alone = (lines[line - 1] ?? "").trim() === "" && (lines[line + 1] ?? "").trim() === "";
      if (weather && alone) {
        const kind = WEATHER_KINDS.find((candidate) => same(describe(candidate), weather[1]) || same(ENGLISH[candidate], weather[1]));
        if (kind) found.weather = { text: raw.trim(), kind };
      }
      return;
    }
    const label = task[2].trim();
    if (goals.some((goal) => same(goal, label))) list.push({ label, done: task[1] !== " ", line });
    else listIsGoals = false;
  });
  endList();
  return found;
};

/** The memo's text with one goal ticked or unticked, or undefined when the text is no longer what the goal was read from. */
export const toggleGoal = (content: string, goal: EntryGoal): string | undefined => {
  const lines = content.split("\n");
  const task = TASK.exec((lines[goal.line] ?? "").trimEnd());
  if (!task || task[2].trim() !== goal.label) return undefined;
  lines[goal.line] = lines[goal.line].replace(/\[([ xX])\]/, task[1] === " " ? "[x]" : "[ ]");
  return lines.join("\n");
};

/** What the memo's text hides for the panel: the weather's paragraph and each goal's checklist item. See journalTagLines. */
export const hiddenJournalLines = (extras: EntryExtras): string[] => [
  ...(extras.weather ? [`p:${extras.weather.text}`] : []),
  ...extras.goals.map((goal) => `t:${goal.label}`),
];
