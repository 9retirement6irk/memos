import { lineTable, visit } from "@usememos/editor";
import { parseMemoAst } from "@/lib/memo-ast";

interface SourceRange {
  start: number;
  end: number;
}

interface MarkdownEdit extends SourceRange {
  replacement: string;
}

interface ParsedTaskItem {
  checked: boolean;
  checkboxMarker: SourceRange;
  /** What follows the checkbox on its line. */
  text: string;
  section: string;
  listStart?: number;
}

// List and quote markers can alternate before a task, as in "1. > - [ ] task".
// The AST identifies task items. Match their source prefix to locate the box.
const TASK_LINE_REGEXP = /^([ \t]*(?:>[ \t]*|(?:[-*+]|\d{1,9}[.)])[ \t]+)+)\[([ xX])\]/;

function parseTaskItems(markdown: string): ParsedTaskItem[] {
  const lines = lineTable(markdown);
  const tasks: ParsedTaskItem[] = [];
  const headings: string[] = [];
  let section = "";

  visit(parseMemoAst(markdown), (node, ancestors) => {
    // A heading inside a quote or list must not change the surrounding memo's section.
    if (node.type === "heading" && ancestors.length === 1) {
      const line = node.source?.lines[0]?.line;
      if (line !== undefined) {
        headings.length = node.level;
        headings[node.level - 1] = markdown.slice(lines.starts[line - 1], lines.ends[line - 1]).trim();
        section = headings.join("\n");
      }
      return false;
    }
    if (node.type !== "listItem" || !node.task || !node.lines) {
      return;
    }

    const lineStart = lines.starts[node.lines.start - 1];
    const line = markdown.slice(lineStart, lines.ends[node.lines.start - 1]);
    const match = line.match(TASK_LINE_REGEXP);
    if (!match) {
      return;
    }

    const markerStart = lineStart + match[1].length + 1;
    const list = ancestors.at(-1);
    tasks.push({
      checked: node.checked,
      checkboxMarker: {
        start: markerStart,
        end: markerStart + 1,
      },
      text: line.slice(match[0].length),
      section,
      listStart: list?.type === "list" ? list.lines?.start : undefined,
    });
  });

  return tasks;
}

function applyMarkdownEdits(markdown: string, edits: MarkdownEdit[]): string {
  if (edits.length === 0) {
    return markdown;
  }

  const sortedEdits = [...edits].sort((a, b) => a.start - b.start);
  let previousEnd = 0;
  for (const edit of sortedEdits) {
    if (edit.start < 0 || edit.end < edit.start || edit.end > markdown.length || edit.start < previousEnd) {
      return markdown;
    }
    previousEnd = edit.end;
  }

  let nextMarkdown = markdown;
  for (let index = sortedEdits.length - 1; index >= 0; index--) {
    const edit = sortedEdits[index];
    nextMarkdown = `${nextMarkdown.slice(0, edit.start)}${edit.replacement}${nextMarkdown.slice(edit.end)}`;
  }
  return nextMarkdown;
}

function setAllTaskMarkers(markdown: string, checked: boolean): string {
  const marker = checked ? "x" : " ";
  const edits = parseTaskItems(markdown)
    .filter((task) => task.checked !== checked)
    .map<MarkdownEdit>((task) => ({
      start: task.checkboxMarker.start,
      end: task.checkboxMarker.end,
      replacement: marker,
    }));

  return applyMarkdownEdits(markdown, edits);
}

export function uncheckAllTasks(markdown: string): string {
  return setAllTaskMarkers(markdown, false);
}

export function checkAllTasks(markdown: string): string {
  return setAllTaskMarkers(markdown, true);
}

/** An occurrence number only distinguishes repeats within one list, never across sections. */
function findCurrentTask(ticked: ParsedTaskItem, before: ParsedTaskItem[], current: ParsedTaskItem[]): ParsedTaskItem | undefined {
  const sameText = (task: ParsedTaskItem) => task.text === ticked.text;
  const alike = before.filter(sameText);
  const targets = current.filter(sameText);
  if (targets.length !== alike.length) return undefined;
  if (alike.length === 1) return targets[0];

  const inSection = (task: ParsedTaskItem) => task.section === ticked.section;
  const original = alike.filter(inSection);
  const candidates = targets.filter(inSection);
  if (original.length !== candidates.length) return undefined;
  if (original.length === 1) return candidates[0];
  const oneList = (tasks: ParsedTaskItem[]) =>
    tasks[0].listStart !== undefined && tasks.every((task) => task.listStart === tasks[0].listStart);
  if (!oneList(original) || !oneList(candidates)) return undefined;
  return candidates[original.indexOf(ticked)];
}

/**
 * Repeats on `current` the ticks that turned `before` into `after`. A task is found by its
 * text, wherever it is now and whether or not it is ticked. One that is gone, or that no longer
 * can be told from others with the same text, is left out.
 */
export function repeatTaskToggles(before: string, after: string, current: string): string {
  if (current === before) return after;
  const beforeTasks = parseTaskItems(before);
  const currentTasks = parseTaskItems(current);
  const edits = parseTaskItems(after).flatMap<MarkdownEdit>(({ checked }, index) => {
    const ticked = beforeTasks[index];
    if (!ticked || ticked.checked === checked) return [];
    const target = findCurrentTask(ticked, beforeTasks, currentTasks);
    return target ? [{ ...target.checkboxMarker, replacement: checked ? "x" : " " }] : [];
  });
  return applyMarkdownEdits(current, edits);
}
