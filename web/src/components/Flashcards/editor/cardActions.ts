import { type Block, commands, type Editor, type EditorState } from "@usememos/editor";
import { cardBlocks, type EditableCard, emptyCard, sectionEnd } from "./cardModel";
import { requestCardFocus } from "./focus";

const sameInline = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The card's section: its title's index and the index of its end, or null when it's gone. */
const sectionOf = (blocks: readonly Block[], titleId: string): { from: number; to: number } | null => {
  const from = blocks.findIndex((block) => block.id === titleId);
  const to = from < 0 ? -1 : sectionEnd(blocks, from);
  return to < 0 ? null : { from, to };
};

/** The new state, with the selection left where it was: the card editors work outside the text. */
const keepSelection = (state: EditorState, next: EditorState): EditorState => ({
  ...next,
  selection: state.selection,
  storedMarks: state.storedMarks,
});

/** Replaces the card's section with `card`. */
export const writeCard = (editor: Editor, titleId: string, card: EditableCard): void => {
  editor.run((state) => {
    const blocks = state.doc.blocks;
    const range = sectionOf(blocks, titleId);
    if (!range) return null;
    const fresh = cardBlocks(card, titleId);
    // An unchanged title keeps its block, so the editor keeps this card where it is rather than
    // drawing it again (and losing the field being edited).
    const title = blocks[range.from];
    if (fresh[0]?.type === "details" && title.type === "details" && sameInline(title.content, fresh[0].content)) fresh[0] = title;
    return keepSelection(state, commands.replaceBlocks(state, range, fresh));
  });
};

export const removeCard = (editor: Editor, titleId: string): void => {
  editor.run((state) => {
    const range = sectionOf(state.doc.blocks, titleId);
    return range ? commands.deleteBlocks(state, range) : null;
  });
};

/**
 * Adds an empty card (a multiple-choice question with `question`) after the block at `after`, and
 * asks for its question to be focused once the editor draws it. Returns the new card's title ID.
 */
export const addCardAfter = (state: EditorState, after: number, question: boolean): { state: EditorState; titleId: string } | null => {
  const blocks = state.doc.blocks;
  const anchor = blocks[after];
  if (!anchor) return null;
  const card = cardBlocks(emptyCard(question));
  const titleId = card[0]?.id;
  if (!titleId) return null;
  requestCardFocus(titleId, "question");
  return { state: commands.replaceBlocks(state, { from: after, to: after }, [anchor, ...card]), titleId };
};

/** Adds an empty card right after the card titled `titleId`. */
export const addCardAfterCard = (editor: Editor, titleId: string, question: boolean): void => {
  editor.run((state) => {
    const range = sectionOf(state.doc.blocks, titleId);
    const added = range ? addCardAfter(state, range.to, question) : null;
    return added ? keepSelection(state, added.state) : null;
  });
};

/** Adds an empty card after the deck's last card, or after the block `fallback` when it has none yet. */
export const addCardToDeck = (editor: Editor, fallback: string, question: boolean, titles: readonly string[]): void => {
  editor.run((state) => {
    const blocks = state.doc.blocks;
    const last = titles.length > 0 ? sectionOf(blocks, titles[titles.length - 1]) : null;
    const after = last ? last.to : blocks.findIndex((block) => block.id === fallback);
    const added = after >= 0 ? addCardAfter(state, after, question) : null;
    return added ? keepSelection(state, added.state) : null;
  });
};

export type { EditableCard };
