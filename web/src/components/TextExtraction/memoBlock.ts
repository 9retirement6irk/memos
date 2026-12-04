const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Text read from a file, as a collapsed section of a memo: a `<details>` block titled with the file's name, the text
 * inside it as a plain code block. Stock Memos shows both. The code block keeps the text exactly as read, line breaks
 * included, and keeps a `#word` in it from becoming a tag; its fence is longer than any run of backticks in the text.
 */
export const textBlock = (summary: string, text: string): string => {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `<details>\n<summary>${escapeHtml(summary)}</summary>\n\n${fence}text\n${text.trim()}\n${fence}\n\n</details>`;
};

/** The memo's content with the block added at the end, after a blank line. */
export const appendBlock = (content: string, block: string): string => {
  const kept = content.trimEnd();
  return kept ? `${kept}\n\n${block}\n` : `${block}\n`;
};

/** A block made by `textBlock`: its opening, summary, fenced text and closing. */
const BLOCK = /<details>\n<summary>([^<\n]*)<\/summary>\n\n(`{3,})text\n[\s\S]*?\n\2\n\n<\/details>/g;

/** Where the block of the file named `filename` is in the content: its summary names the file, in any language. */
const blockOf = (content: string, filename: string): { start: number; end: number } | undefined => {
  const name = escapeHtml(filename);
  for (const match of content.matchAll(BLOCK)) {
    if (match[1].includes(name)) return { start: match.index, end: match.index + match[0].length };
  }
  return undefined;
};

/** Whether the memo already holds the text read from the file named `filename`. */
export const hasBlockFor = (content: string, filename: string): boolean => blockOf(content, filename) !== undefined;

/** The memo's content with the file's block put in place of its older one, or added at the end when it has none. */
export const upsertBlock = (content: string, filename: string, block: string): string => {
  const found = blockOf(content, filename);
  return found ? `${content.slice(0, found.start)}${block}${content.slice(found.end)}` : appendBlock(content, block);
};
