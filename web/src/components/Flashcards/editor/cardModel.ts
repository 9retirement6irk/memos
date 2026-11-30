import { type Block, type DetailsBlock, inlineText, parseMarkdown, serializeMarkdown } from "@usememos/editor";
import { type CalloutKind, FLASHCARD_TAG, splitAnswer } from "@/lib/flashcards";
import { MEMO_MARKDOWN, MEMO_SYNTAX } from "@/lib/memo-ast";

/**
 * A flashcard as the composer edits it: one folded section in a #flashcards memo, its title the
 * question. The answer is either text or, for a multiple-choice question, a task list whose ticked
 * item is the right answer. A callout after it is the note. lib/flashcards reads the same Markdown
 * for the deck and the quiz; stock Memos shows it as a folded section.
 */
export interface EditableCard {
  question: string;
  /** The answer as Markdown, when the card isn't multiple choice. */
  answer: string;
  /** The choices of a multiple-choice question, in order; null for a plain card. */
  options: CardOption[] | null;
  note: string;
  noteKind: CalloutKind;
}

export interface CardOption {
  text: string;
  right: boolean;
}

const PARSE_OPTIONS = { ...MEMO_MARKDOWN, syntax: MEMO_SYNTAX };
// An empty item is saved as "- [ ]", with no space after it.
const TASK_ITEM = /^\s*[-*+]\s+\[([ xX])\](?:\s+(.*))?$/;
const TAG = new RegExp(`(^|\\s)#${FLASHCARD_TAG}(?=$|[\\s/.,;:!?)])`, "i");

/** Whether the Markdown is a deck: it carries the #flashcards tag. */
export const isDeckMarkdown = (markdown: string): boolean => TAG.test(markdown);

/** The index of the block that closes the section titled at `title`, or -1 when it isn't closed. */
export const sectionEnd = (blocks: readonly Block[], title: number): number => {
  if (title < 0) return -1;
  let depth = 0;
  for (let i = title; i < blocks.length; i++) {
    const type = blocks[i].type;
    if (type === "details") depth++;
    else if (type === "detailsEnd" && --depth === 0) return i;
  }
  return -1;
};

/** The titles of the sections at the top level of the document: in a deck, each is a card. */
export const cardTitles = (blocks: readonly Block[]): string[] => {
  const titles: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].type !== "details") continue;
    const end = sectionEnd(blocks, i);
    if (end < 0) break;
    titles.push(blocks[i].id);
    i = end;
  }
  return titles;
};

/** The card whose section is titled by `blocks[title]`, read from the blocks the editor holds. */
export const readCard = (blocks: readonly Block[], title: number): EditableCard | null => {
  const end = sectionEnd(blocks, title);
  const head = blocks[title];
  if (end < 0 || head?.type !== "details") return null;
  const body = serializeMarkdown({ blocks: blocks.slice(title + 1, end) }, MEMO_MARKDOWN).trim();
  const kind = /^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/im.exec(body)?.[1]?.toLowerCase() as CalloutKind | undefined;
  const { answer, note } = splitAnswer(body);
  const lines = answer.split("\n").filter((line) => line.trim() !== "");
  const items = lines.map((line) => TASK_ITEM.exec(line));
  const options =
    lines.length > 0 && items.every(Boolean) ? items.map((item) => ({ text: item?.[2]?.trim() ?? "", right: item?.[1] !== " " })) : null;
  return {
    question: inlineText((head as DetailsBlock).content)
      .replace(/\s+/g, " ")
      .trim(),
    answer: options ? "" : answer,
    options,
    note,
    noteKind: kind ?? "note",
  };
};

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A card as the Markdown GZreader writes, with any choices as a task list and the note as a callout. */
export const cardMarkdown = (card: EditableCard): string => {
  const parts = ["<details>", `<summary>${escapeHtml(oneLine(card.question))}</summary>`, ""];
  if (card.options) {
    for (const option of card.options) parts.push(`- [${option.right ? "x" : " "}] ${oneLine(option.text)}`);
    parts.push("");
  } else if (card.answer.trim()) {
    parts.push(card.answer.trim(), "");
  }
  if (card.note.trim()) {
    parts.push(
      `> [!${card.noteKind.toUpperCase()}]`,
      ...card.note
        .trim()
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">")),
      "",
    );
  }
  parts.push("</details>");
  return parts.join("\n");
};

/** The blocks of `card`, with its title keeping the ID `titleId`, so the editor keeps the card's view. */
export const cardBlocks = (card: EditableCard, titleId?: string): Block[] => {
  const blocks = [...parseMarkdown(cardMarkdown(card), PARSE_OPTIONS).blocks];
  if (titleId && blocks[0]?.type === "details") blocks[0] = { ...blocks[0], id: titleId };
  return blocks;
};

/** An empty card, or an empty multiple-choice question with a right answer and two wrong ones to fill in. */
export const emptyCard = (question = false): EditableCard => ({
  question: "",
  answer: "",
  options: question
    ? [
        { text: "", right: true },
        { text: "", right: false },
        { text: "", right: false },
      ]
    : null,
  note: "",
  noteKind: "note",
});

/** A deck's heading, as GZreader writes it: `**Flashcards: Title** · Part`, after a line of tags. */
export interface DeckHeader {
  title: string;
  /** What follows the title after " · ", such as a part or a card count. */
  subtitle: string;
  /** The heading's other lines, such as the tags, kept as written. */
  other: string;
}

const DECK_TITLE_LINE = /^\*\*Flashcards:\s*(.*?)\*\*\s*(?:·\s*(.*))?$/;

/** The deck heading a paragraph holds, or null when it has no `**Flashcards: …**` line. */
export const readDeckHeader = (block: Block): DeckHeader | null => {
  if (block.type !== "paragraph") return null;
  const lines = serializeMarkdown({ blocks: [block] }, MEMO_MARKDOWN)
    .trim()
    .split("\n");
  const index = lines.findIndex((line) => DECK_TITLE_LINE.test(line.trim()));
  if (index < 0) return null;
  const match = DECK_TITLE_LINE.exec(lines[index].trim());
  return {
    title: match?.[1]?.trim() ?? "",
    subtitle: match?.[2]?.trim() ?? "",
    other: lines.filter((_, i) => i !== index).join("\n"),
  };
};

/** The heading's paragraph as Markdown: its other lines (the tags), then the title line. */
export const deckHeaderMarkdown = (header: DeckHeader): string => {
  const title = `**Flashcards: ${oneLine(header.title) || "…"}**${oneLine(header.subtitle) ? ` · ${oneLine(header.subtitle)}` : ""}`;
  return header.other.trim() ? `${header.other.trim()}\n${title}` : title;
};

/** The heading's paragraph block, keeping the ID `id`. */
export const deckHeaderBlock = (header: DeckHeader, id: string): Block | null => {
  const block = parseMarkdown(deckHeaderMarkdown(header), PARSE_OPTIONS).blocks[0];
  return block?.type === "paragraph" ? { ...block, id } : null;
};
