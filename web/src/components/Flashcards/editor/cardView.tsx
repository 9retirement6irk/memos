import type { Editor, Extension } from "@usememos/editor";
import { createRoot } from "react-dom/client";
import { cardTitles, isDeckMarkdown, readDeckHeader, sectionEnd } from "./cardModel";
import DeckHeaderEditor from "./DeckHeaderEditor";
import FlashcardCardEditor from "./FlashcardCardEditor";

/**
 * The layer the card editors live in: beside the editor's editable root, not inside it. The
 * editor reads the page's selection as its own whenever it falls inside its root, so a text field
 * there would be taken for a caret in the card's section, and the section drawn over the card.
 * Each card sits over the placeholder the editor holds for it in the text (see `place`).
 */
const layerFor = (editor: Editor): HTMLElement | null => {
  const host = editor.root.parentElement;
  if (!host) return null;
  let layer = host.querySelector<HTMLElement>(":scope > [data-flashcard-layer]");
  if (!layer) {
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    layer = host.ownerDocument.createElement("div");
    layer.dataset.flashcardLayer = "";
    layer.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    host.appendChild(layer);
  }
  return layer;
};

/**
 * Keeps a card over its placeholder: the card takes the placeholder's place and width, and the
 * placeholder the card's height, so the text after it makes room. Checked every frame while the
 * card is shown, which is a few rectangle reads.
 */
const place = (placeholder: HTMLElement, card: HTMLElement, layer: HTMLElement): (() => void) => {
  let frame = 0;
  let last = "";
  const sync = () => {
    frame = requestAnimationFrame(sync);
    // While the caret is in the block, the editor shows it as text and takes the placeholder out.
    const shown = placeholder.isConnected && placeholder.offsetParent !== null;
    card.style.visibility = shown ? "" : "hidden";
    if (!shown) {
      last = "";
      return;
    }
    const box = placeholder.getBoundingClientRect();
    const origin = layer.getBoundingClientRect();
    const height = card.offsetHeight;
    const key = `${box.top - origin.top},${box.left - origin.left},${box.width},${height}`;
    if (key === last) return;
    last = key;
    card.style.transform = `translate(${box.left - origin.left}px, ${box.top - origin.top}px)`;
    card.style.width = `${box.width}px`;
    placeholder.style.height = `${height}px`;
  };
  sync();
  return () => cancelAnimationFrame(frame);
};

/** Draws blocks again through the editor's own (internal) redraw, so `match` is asked again. */
export const redraw = (editor: Editor, ids: string[]) => {
  const internal = editor as unknown as { renderBlocksAgain?: (ids: string[]) => void };
  if (ids.length > 0) internal.renderBlocksAgain?.(ids);
};

/** Collapses every card the selection isn't in, so a card shows as its editor rather than its blocks. */
const collapseCards = (editor: Editor, titles: ReadonlySet<string>) => {
  const blocks = editor.state.doc.blocks;
  const focus = blocks.findIndex((block) => block.id === editor.state.selection.focus.blockId);
  for (const id of titles) {
    const from = blocks.findIndex((block) => block.id === id);
    const to = from < 0 ? -1 : sectionEnd(blocks, from);
    if (to < 0 || (focus >= from && focus <= to)) continue;
    if (!editor.isSectionCollapsed(id)) editor.setSectionCollapsed(id, true);
  }
};

/**
 * Flashcards edited as cards in the composer. In a memo tagged #flashcards, each folded section at
 * the top level is a card, and the editor draws it as FlashcardCardEditor instead of as a section:
 * the question, the answer or choices, and the note, with no Markdown in sight. The section's own
 * blocks stay collapsed under it. Moving the caret into a card (with the arrow keys) shows the
 * section as the editor draws it, as for any block view.
 */
export const flashcardCards = (): Extension => {
  let current: Editor | null = null;
  // The cards of the document last read, worked out again only when the document changes.
  let readDoc: unknown = null;
  let titles: ReadonlySet<string> = new Set();
  // The paragraph holding the deck's heading (`**Flashcards: Title**`), before its first card.
  let header: string | null = null;
  const cardsOf = (editor: Editor): ReadonlySet<string> => {
    const doc = editor.state.doc;
    if (doc !== readDoc) {
      readDoc = doc;
      const deck = isDeckMarkdown(editor.getMarkdown());
      titles = new Set(deck ? cardTitles(doc.blocks) : []);
      const first = doc.blocks.findIndex((block) => titles.has(block.id));
      const before = first < 0 ? doc.blocks : doc.blocks.slice(0, first);
      header = deck ? (before.find((block) => readDeckHeader(block) !== null)?.id ?? null) : null;
    }
    return titles;
  };
  /** Everything drawn as an editor: the cards' titles and the deck's heading. */
  const hostedOf = (editor: Editor): ReadonlySet<string> => {
    const cards = cardsOf(editor);
    return header ? new Set([...cards, header]) : cards;
  };

  return {
    name: "flashcardCards",
    onCreate: ({ editor }) => {
      current = editor;
      let shown = hostedOf(editor);
      // The editor drew the document before this ran, when no section could be a card yet, and has
      // no public way to draw a block again whose view it never asked for. Its own redraw does it;
      // tests/flashcard-editor.test.ts fails if that goes away.
      redraw(editor, [...shown]);
      const update = () => {
        const next = hostedOf(editor);
        // A section that became a card, or stopped being one (the tag was added or removed), is drawn again.
        if (next.size !== shown.size || [...next].some((id) => !shown.has(id))) {
          const changed = [...next, ...shown].filter((id) => !(next.has(id) && shown.has(id)));
          shown = next;
          redraw(editor, changed);
        }
        collapseCards(editor, cardsOf(editor));
      };
      const offChange = editor.on("change", update);
      const offSelection = editor.on("selectionChange", update);
      return () => {
        offChange();
        offSelection();
        current = null;
      };
    },
    blockView: {
      match: (block) => current !== null && (block.type === "details" || block.type === "paragraph") && hostedOf(current).has(block.id),
      render: (block, element) => {
        const editor = current;
        if (!editor || !editor.isEditable) return false;
        const layer = layerFor(editor);
        if (!layer) return false;
        element.dataset.flashcardHost = "";
        // The editor draws a section's title as a row; the placeholder takes all of it.
        element.style.cssText = "display:block;flex:1 1 auto;width:100%;min-width:0;";
        const card = element.ownerDocument.createElement("div");
        card.dataset.flashcardCard = block.id;
        card.style.cssText = "position:absolute;top:0;left:0;pointer-events:auto;";
        layer.appendChild(card);
        const root = createRoot(card);
        root.render(
          block.type === "details" ? (
            <FlashcardCardEditor editor={editor} titleId={block.id} />
          ) : (
            <DeckHeaderEditor editor={editor} blockId={block.id} />
          ),
        );
        const stopPlacing = place(element, card, layer);
        // The section's own blocks fold away under the card.
        queueMicrotask(() => collapseCards(editor, cardsOf(editor)));
        return () => {
          stopPlacing();
          // Unmounting during the editor's own render is not allowed; the next task is.
          setTimeout(() => {
            root.unmount();
            card.remove();
          });
        };
      },
    },
  };
};
