import { describe, expect, it } from "vitest";
import { entryExtras, hiddenJournalLines, toggleGoal } from "@/lib/journal/extras";
import type { WeatherKind } from "@/lib/journal/weather";

const german: Partial<Record<WeatherKind, string>> = { clear: "klar", rain: "Regen" };
const describeSky = (kind: WeatherKind) => german[kind] ?? `sky:${kind}`;
const GOALS = ["Worked Out", "Read"];

const ENTRY = [
  "## Tuesday",
  "",
  "> What would you do differently?",
  "",
  "- [ ] Worked Out",
  "- [x] Read",
  "",
  "37°F, clear",
  "",
  "#mood/pleasant",
].join("\n");

describe("entryExtras", () => {
  it("finds an entry's goals and weather", () => {
    const extras = entryExtras(ENTRY, GOALS, describeSky);
    expect(extras.goals).toEqual([
      { label: "Worked Out", done: false, line: 4 },
      { label: "Read", done: true, line: 5 },
    ]);
    // Written in English, read in German.
    expect(extras.weather).toEqual({ text: "37°F, clear", kind: "clear" });
    expect(hiddenJournalLines(extras)).toEqual(["p:37°F, clear", "t:Worked Out", "t:Read"]);
    expect(entryExtras("-4°C, Regen\n", [], describeSky).weather).toEqual({ text: "-4°C, Regen", kind: "rain" });
  });

  it("leaves the writer's own checklists and sentences alone", () => {
    // A checklist with anything but goals in it is not the entry's goals.
    expect(entryExtras("- [ ] Read\n- [ ] Buy milk\n", GOALS, describeSky).goals).toEqual([]);
    expect(entryExtras("- [ ] Read\n\n- [ ] Buy milk\n", GOALS, describeSky).goals).toHaveLength(1);
    expect(entryExtras("- [ ] read\n", GOALS, describeSky).goals).toEqual([{ label: "read", done: false, line: 0 }]);
    expect(entryExtras("- [ ] Read\n", [], describeSky).goals).toEqual([]);
    // Not a sky, not a line of its own, or inside a code block.
    expect(entryExtras("70°F, lovely\n", [], describeSky).weather).toBeUndefined();
    expect(entryExtras("It was\n37°F, clear\nall day\n", [], describeSky).weather).toBeUndefined();
    expect(entryExtras("```\n37°F, clear\n- [ ] Read\n```\n", GOALS, describeSky)).toEqual({ goals: [] });
  });
});

describe("toggleGoal", () => {
  it("ticks and unticks only that goal's line", () => {
    const [worked, read] = entryExtras(ENTRY, GOALS, describeSky).goals;
    const ticked = toggleGoal(ENTRY, worked);
    expect(ticked).toBe(ENTRY.replace("- [ ] Worked Out", "- [x] Worked Out"));
    expect(toggleGoal(ENTRY, read)).toBe(ENTRY.replace("- [x] Read", "- [ ] Read"));
  });

  it("does nothing when the text has changed under it", () => {
    const [worked] = entryExtras(ENTRY, GOALS, describeSky).goals;
    expect(toggleGoal(`New first line\n${ENTRY}`, worked)).toBeUndefined();
  });
});
