import { type Block, type Extension, inlineText } from "@usememos/editor";

/**
 * Whether a paragraph is nothing but tags from `shown` (lowercased, without "#"): the line of
 * journal tags a journal entry ends with, which the state of mind panel draws instead.
 */
export function isJournalTagLine(block: Block, shown: ReadonlySet<string>): boolean {
  if (block.type !== "paragraph" || shown.size === 0) return false;
  const words = inlineText(block.content).trim().split(/\s+/);
  return words[0] !== "" && words.every((word) => word.startsWith("#") && shown.has(word.slice(1).toLowerCase()));
}

/**
 * Whether a block is one of the lines the panel draws as a chip: `lines` holds "p:" and a
 * paragraph's whole text (the weather line), or "t:" and a checklist item's text (a daily goal).
 */
export function isJournalLine(block: Block, lines: ReadonlySet<string>): boolean {
  if (lines.size === 0) return false;
  if (block.type === "paragraph") return lines.has(`p:${inlineText(block.content).trim()}`);
  return block.type === "listItem" && block.listType === "task" && lines.has(`t:${inlineText(block.content).trim()}`);
}

/**
 * Hides a memo's line of journal tags where the state of mind panel stands for them. Only that
 * line: journal tags written among other words stay where they are. It hides the entry's weather
 * line and daily goals too, which the panel also draws (`getLines`). The memo's Markdown is not
 * changed. Both are read when the editor draws a block; `editor.refreshViews("journalTagLines")`
 * applies a change.
 */
export const journalTagLinesExtension = (
  getShown: () => ReadonlySet<string>,
  getLines: () => ReadonlySet<string> = () => new Set(),
): Extension => ({
  name: "journalTagLines",
  blockView: {
    match: (block) => isJournalTagLine(block, getShown()) || isJournalLine(block, getLines()),
    render: (_block, element) => {
      element.setAttribute("data-journal-tags", "");
      element.hidden = true;
    },
  },
});
