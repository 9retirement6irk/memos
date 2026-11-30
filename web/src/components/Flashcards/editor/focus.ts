/** A field of a card editor (the question, the answer, an option by its place, the note) or of the deck heading. */
export type CardField = "question" | "answer" | "note" | `option:${number}` | "deck-title" | "deck-subtitle" | "deck-tags";

/**
 * Where to put the focus when a card's editor mounts: a card just inserted from the slash menu
 * opens on its question, and a card whose view the editor drew again after a change keeps the
 * field that was being edited. Keyed by the ID of the card's title block.
 */
const pending = new Map<string, CardField>();

export const requestCardFocus = (titleId: string, field: CardField) => pending.set(titleId, field);

/** The field to focus for this card, once; undefined when none was asked for. */
export const takeCardFocus = (titleId: string): CardField | undefined => {
  const field = pending.get(titleId);
  pending.delete(titleId);
  return field;
};
