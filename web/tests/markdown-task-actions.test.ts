import { describe, expect, it } from "vitest";
import { checkAllTasks, repeatTaskToggles, uncheckAllTasks } from "@/utils/markdown-task-actions";

describe("checkAllTasks", () => {
  it("checks and unchecks a quoted checklist inside a list item", () => {
    const unchecked = "1. > - [ ] 确认";
    const checked = "1. > - [x] 确认";

    expect(checkAllTasks(unchecked)).toBe(checked);
    expect(uncheckAllTasks(checked)).toBe(unchecked);
  });

  it("checks every unchecked task while preserving source formatting", () => {
    const markdown = ["Intro", "- [ ] first", "* [x] second", "  + [ ] nested", "1. [ ] ordered", "Outro"].join("\n");

    expect(checkAllTasks(markdown)).toBe(["Intro", "- [x] first", "* [x] second", "  + [x] nested", "1. [x] ordered", "Outro"].join("\n"));
  });

  it("returns the original string when no checkbox markers need changing", () => {
    const markdown = ["Intro", "- [x] first", "Outro"].join("\n");

    expect(checkAllTasks(markdown)).toBe(markdown);
  });
});

describe("uncheckAllTasks", () => {
  it("unchecks every checked task while preserving source formatting", () => {
    const markdown = ["Intro", "- [x] first", "* [X] second", "  + [ ] nested", "1. [x] ordered", "Outro"].join("\n");

    expect(uncheckAllTasks(markdown)).toBe(
      ["Intro", "- [ ] first", "* [ ] second", "  + [ ] nested", "1. [ ] ordered", "Outro"].join("\n"),
    );
  });

  it("returns the original string when no checkbox markers need changing", () => {
    const markdown = ["Intro", "- [ ] first", "Outro"].join("\n");

    expect(uncheckAllTasks(markdown)).toBe(markdown);
  });

  it("ignores task-looking text inside fenced and inline code", () => {
    const markdown = ["```", "- [x] not a task", "```", "", "Inline `- [x] not a task` text", "", "- [x] real task"].join("\n");

    expect(uncheckAllTasks(markdown)).toBe(
      ["```", "- [x] not a task", "```", "", "Inline `- [x] not a task` text", "", "- [ ] real task"].join("\n"),
    );
  });

  it("changes the marker of tasks in quotes and of a task that opens a nested list", () => {
    const markdown = ["> - [x] quoted", ">   - [X] nested", "", "- - [x] inner", "", "> ```", "> - [x] code", "> ```"].join("\n");

    expect(uncheckAllTasks(markdown)).toBe(
      ["> - [ ] quoted", ">   - [ ] nested", "", "- - [ ] inner", "", "> ```", "> - [x] code", "> ```"].join("\n"),
    );
  });
});

describe("repeatTaskToggles", () => {
  it("ticks the same item in a text that changed around it", () => {
    expect(repeatTaskToggles("- [ ] milk\n- [ ] bread", "- [ ] milk\n- [x] bread", "Shop\n\n- [x] milk\n- [ ] bread\n- [ ] eggs")).toBe(
      "Shop\n\n- [x] milk\n- [x] bread\n- [ ] eggs",
    );
  });

  it("repeats two ticks made at once", () => {
    expect(repeatTaskToggles("- [ ] a\n- [x] b", "- [x] a\n- [ ] b", "- [ ] a\n- [x] b\n- [ ] c")).toBe("- [x] a\n- [ ] b\n- [ ] c");
  });

  it("tells items with the same text apart", () => {
    expect(repeatTaskToggles("- [ ] a\n- [ ] a", "- [ ] a\n- [x] a", "New\n\n- [x] a\n- [ ] a")).toBe("New\n\n- [x] a\n- [x] a");
  });

  it("ticks Monday's task when another device puts Tuesday first", () => {
    const monday = "## Monday\n\n- [ ] Run";
    const tuesday = "## Tuesday\n\n- [ ] Run";
    const before = [monday, tuesday].join("\n\n");
    const current = [tuesday, monday].join("\n\n");
    expect(repeatTaskToggles(before, before.replace("[ ]", "[x]"), current)).toBe([tuesday, "## Monday\n\n- [x] Run"].join("\n\n"));
  });

  it("uses parent headings when the same subsection occurs more than once", () => {
    const home = "# Home\n\n## Morning\n\n- [x] Read";
    const work = "# Work\n\n## Morning\n\n- [x] Read";
    const before = [home, work].join("\n\n");
    const current = [work, home].join("\n\n");
    expect(repeatTaskToggles(before, before.replace("[x]", "[ ]"), current)).toBe([work, home.replace("[x]", "[ ]")].join("\n\n"));
  });

  it("leaves ambiguous lists alone while still applying an unrelated tick", () => {
    const before = "Monday\n\n- [ ] Run\n\nTuesday\n\n- [ ] Run\n- [ ] Shop";
    const current = "Tuesday\n\n- [ ] Run\n- [ ] Shop\n\nMonday\n\n- [ ] Run";
    expect(repeatTaskToggles(before, before.replaceAll("[ ]", "[x]"), current)).toBe(current.replace("[ ] Shop", "[x] Shop"));
  });

  it("skips a duplicate whose original section was replaced", () => {
    const before = "# Monday\n\n- [ ] Run\n\n# Tuesday\n\n- [ ] Run";
    const current = before.replace("Monday", "Wednesday");
    expect(repeatTaskToggles(before, before.replace("[ ]", "[x]"), current)).toBe(current);
  });

  it("ignores a quoted heading between the section heading and the task", () => {
    const monday = "# Monday\n\n> # Tuesday\n\n- [ ] Run";
    const tuesday = "# Tuesday\n\n- [ ] Run";
    const before = [monday, tuesday].join("\n\n");
    const current = [tuesday, monday].join("\n\n");
    expect(repeatTaskToggles(before, before.replace("[ ]", "[x]"), current)).toBe([tuesday, monday.replace("[ ]", "[x]")].join("\n\n"));
  });

  it("leaves out a task that can no longer be told from one with the same text", () => {
    const newDay = "Tuesday\n\n- [ ] run\n\nMonday\n\n- [ ] run";
    expect(repeatTaskToggles("Monday\n\n- [ ] run", "Monday\n\n- [x] run", newDay)).toBe(newDay);
  });

  it("finds a task whose text the editor rewrote", () => {
    const before = "- [ ] see [doc][d]\n\n[d]: https://e.com";
    const after = "- [x] see [doc](https://e.com)\n\n[d]: https://e.com";
    expect(repeatTaskToggles(before, after, `${before}\n\nnew`)).toBe("- [x] see [doc][d]\n\n[d]: https://e.com\n\nnew");
  });

  it("changes nothing when the item is gone or already ticked", () => {
    expect(repeatTaskToggles("- [ ] a", "- [x] a", "Rewritten")).toBe("Rewritten");
    expect(repeatTaskToggles("- [ ] a", "- [x] a", "- [x] a\n- [ ] b")).toBe("- [x] a\n- [ ] b");
  });

  it("leaves a line in a code block that looks like the task alone", () => {
    const fence = "```\n- [ ] a\n```";
    expect(repeatTaskToggles("- [ ] a", "- [x] a", `${fence}\n\n- [ ] a`)).toBe(`${fence}\n\n- [x] a`);
    expect(repeatTaskToggles("- [ ] a", "- [x] a", fence)).toBe(fence);
  });

  it.each(["\r\n", "\r"])("finds the task in a text with other line endings: %j", (ending) => {
    expect(repeatTaskToggles("- [x] a\n- [ ] b", "- [x] a\n- [x] b", ["- [x] a", "- [ ] b", "- [ ] c"].join(ending))).toBe(
      ["- [x] a", "- [x] b", "- [ ] c"].join(ending),
    );
  });
});
