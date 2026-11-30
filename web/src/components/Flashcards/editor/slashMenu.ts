import {
  type Block,
  commands,
  createId,
  type Editor,
  type EditorState,
  type Extension,
  type Icon,
  inlineText,
  type Labels,
  paragraph,
  SLASH_ITEM_IDS,
  type SlashItemId,
  type SuggestionItem,
  suggestion,
} from "@usememos/editor";

/** What a slash item inserts, as the editor's `insertBlock` takes it (not exported by name). */
type BlockTypeSpec = Parameters<typeof commands.insertBlock>[1];

import { cardBlocks, deckHeaderBlock, type EditableCard, emptyCard, isDeckMarkdown } from "./cardModel";
import { requestCardFocus } from "./focus";

/**
 * The editor's own slash menu items, as @usememos/editor defines them: what each inserts and the
 * other words that find it. The editor has no way to add items to its menu, so the composer turns
 * it off and shows this copy with the flashcard items after it. tests/flashcard-editor.test.ts
 * fails when the editor's list changes, so a new item isn't missed.
 */
export const BUILT_IN_SLASH_ITEMS: ReadonlyArray<{ id: SlashItemId; aliases: string[]; spec: BlockTypeSpec }> = [
  { id: "text", aliases: ["paragraph", "plain"], spec: { type: "paragraph" } },
  { id: "heading1", aliases: ["h1", "title"], spec: { type: "heading", level: 1 } },
  { id: "heading2", aliases: ["h2", "subtitle"], spec: { type: "heading", level: 2 } },
  { id: "heading3", aliases: ["h3"], spec: { type: "heading", level: 3 } },
  { id: "heading4", aliases: ["h4"], spec: { type: "heading", level: 4 } },
  { id: "bulletList", aliases: ["ul", "unordered", "bullet"], spec: { type: "listItem", listType: "bullet" } },
  { id: "numberedList", aliases: ["ol", "ordered"], spec: { type: "listItem", listType: "ordered" } },
  { id: "todoList", aliases: ["task", "checkbox", "checklist"], spec: { type: "listItem", listType: "task" } },
  { id: "quote", aliases: ["blockquote", "citation"], spec: { type: "quote" } },
  {
    id: "callout",
    aliases: ["alert", "admonition", "note", "tip", "important", "warning", "caution"],
    spec: { type: "quote", callout: "note" },
  },
  { id: "details", aliases: ["toggle", "collapse", "collapsible", "summary", "spoiler", "fold"], spec: { type: "details" } },
  { id: "code", aliases: ["pre", "snippet", "fence"], spec: { type: "code" } },
  { id: "table", aliases: ["grid"], spec: { type: "table" } },
  { id: "divider", aliases: ["hr", "separator", "line", "rule"], spec: { type: "divider" } },
];

export type FlashcardItemId = "flashcard" | "question" | "deck";

export interface FlashcardSlashLabels {
  /** The heading over the flashcard items. */
  section: string;
  flashcard: string;
  question: string;
  deck: string;
  /** A new deck's title, selected so typing replaces it. */
  deckTitle: string;
}

const FLASHCARD_ALIASES: Record<FlashcardItemId, string[]> = {
  flashcard: ["card", "flashcards", "study", "anki"],
  question: ["quiz", "multiple choice", "choice", "mcq"],
  deck: ["flashcards", "cards", "study set"],
};

/** Lucide icons drawn as the editor draws its own (`mbe-icon`): copy, circle-help and layers. */
const FLASHCARD_ICON_PATHS: Record<FlashcardItemId, string[]> = {
  flashcard: [
    "M8 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z",
    "M4 16c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
  ],
  question: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"],
  deck: [
    "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
    "m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65",
    "m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65",
  ],
};

const flashcardIcon = (doc: Document, id: FlashcardItemId): Element => {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "mbe-icon");
  for (const [name, value] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    svg.setAttribute(name, value);
  for (const d of FLASHCARD_ICON_PATHS[id]) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
};

/** The editor's own icon for a built-in item, with the composer's replacements (Aero), when it can give one. */
const builtInIcon = (editor: Editor, id: SlashItemId): Icon | undefined =>
  (editor as unknown as { icon?: (name: string) => Icon }).icon?.(id);

/** The editor's matcher: every word of the query in the label or one of the other words. */
export const matchesQuery = (label: string, aliases: readonly string[], query: string): boolean => {
  const typed = query.trim().toLowerCase();
  if (!typed) return true;
  return [label, ...aliases]
    .map((word) => word.toLowerCase())
    .some((word) => word.includes(typed) || word.replace(/\s+/g, "").includes(typed.replace(/\s+/g, "")));
};

type SlashItem = SuggestionItem & ({ kind: "builtIn"; spec: BlockTypeSpec } | { kind: "flashcard"; card: FlashcardItemId });

/** Removes the typed "/query", as the editor's menu does, with the space before it when it ends the line. */
const withoutToken = (state: EditorState, range: { from: { blockId: string; offset: number }; to: { offset: number } }): EditorState => {
  const blockId = range.from.blockId;
  const block = state.doc.blocks.find((candidate) => candidate.id === blockId);
  const text = block && "content" in block && Array.isArray(block.content) ? inlineText(block.content) : "";
  const to = range.to.offset;
  const from = to === text.length && text[range.from.offset - 1] === " " ? range.from.offset - 1 : range.from.offset;
  return commands.deleteRange(state, { blockId, offset: from }, { blockId, offset: to });
};

const isEmptyParagraph = (block: Block | undefined) => block?.type === "paragraph" && inlineText(block.content) === "";

/**
 * Inserts a flashcard (or a deck's start) where "/flashcard" was typed: in place of an empty line,
 * else below it. A #flashcards tag comes first when the memo has none yet, and an empty line after,
 * so the caret stays out of the card, which then shows as the card editor with its question focused.
 */
export const insertFlashcard = (state: EditorState, item: FlashcardItemId, labels: FlashcardSlashLabels, tagged: boolean): EditorState => {
  const blocks = state.doc.blocks;
  const index = blocks.findIndex((block) => block.id === state.selection.focus.blockId);
  if (index < 0) return state;
  const card: EditableCard = emptyCard(item === "question");
  const cardPart = cardBlocks(card);
  const titleId = cardPart[0]?.id;
  const head: Block[] = [];
  if (item === "deck") {
    // A deck starts with its heading, which shows as the deck's editor with its title selected.
    const heading = deckHeaderBlock({ title: labels.deckTitle, subtitle: "", other: tagged ? "" : "#flashcards" }, createId());
    if (heading) {
      head.push(heading);
      requestCardFocus(heading.id, "deck-title");
    }
  } else {
    if (!tagged) head.push(paragraph([{ text: "#flashcards", marks: [] }]));
    if (titleId) requestCardFocus(titleId, "question");
  }
  const keep = isEmptyParagraph(blocks[index]) ? [] : [blocks[index]];
  // An empty line after the card keeps the caret out of it.
  return commands.replaceBlocks(state, { from: index, to: index }, [...keep, ...head, ...cardPart, paragraph()]);
};

/**
 * The composer's slash menu: the editor's own items, then New flashcard, Multiple-choice question
 * and New deck. Pass the editor `slashMenu={false}` beside it, or both menus would want the "/".
 */
export const memoSlashMenu = (labels: { editor: Partial<Labels>; flashcards: FlashcardSlashLabels }): Extension =>
  suggestion<SlashItem>({
    name: "memoSlash",
    trigger: ["/", "／"],
    allowSpaces: true,
    richOnly: true,
    className: "mbe-slash-menu",
    emptyLabel: labels.editor.noResults,
    label: labels.editor.commands,
    items: ({ query, editor }) => {
      const flashcards = labels.flashcards;
      const builtIns: SlashItem[] = BUILT_IN_SLASH_ITEMS.flatMap(({ id, aliases, spec }) => {
        const label = labels.editor[id] ?? id;
        return matchesQuery(label, aliases, query) ? [{ id, label, icon: builtInIcon(editor, id), kind: "builtIn" as const, spec }] : [];
      });
      const doc = editor.root.ownerDocument;
      const cards: SlashItem[] = (["flashcard", "question", "deck"] as const).flatMap((id) =>
        matchesQuery(flashcards[id], FLASHCARD_ALIASES[id], query)
          ? [
              {
                id: `flashcard:${id}`,
                label: flashcards[id],
                icon: flashcardIcon(doc, id),
                section: flashcards.section,
                kind: "flashcard" as const,
                card: id,
              },
            ]
          : [],
      );
      return [...builtIns, ...cards];
    },
    command: ({ editor, range, item }) => {
      if (item.kind === "builtIn") {
        editor.run((state) => commands.insertBlock(withoutToken(state, range), item.spec));
        return;
      }
      const tagged = isDeckMarkdown(editor.getMarkdown());
      editor.run((state) => insertFlashcard(withoutToken(state, range), item.card, labels.flashcards, tagged));
    },
  });

/** The editor's slash menu IDs this copy covers, for the test that keeps it in step with the editor. */
export const editorSlashItemIds = (): readonly string[] => SLASH_ITEM_IDS;
