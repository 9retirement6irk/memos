import type { Editor } from "@usememos/editor";
import { LayersIcon, PlusIcon } from "lucide-react";
import { type FocusEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { addCardToDeck } from "./cardActions";
import { cardTitles, type DeckHeader, deckHeaderBlock, deckHeaderMarkdown, readDeckHeader } from "./cardModel";
import { type CardField, requestCardFocus, takeCardFocus } from "./focus";

interface Props {
  editor: Editor;
  /** The ID of the paragraph holding the deck's heading. */
  blockId: string;
}

const readSnapshot = (editor: Editor, blockId: string): string => {
  const blocks = editor.state.doc.blocks;
  const block = blocks.find((candidate) => candidate.id === blockId);
  const header = block ? readDeckHeader(block) : null;
  return header ? JSON.stringify({ header, count: cardTitles(blocks).length }) : "";
};

const field = "w-full border-0 bg-transparent p-0 outline-none placeholder:text-mu-text-secondary";

/**
 * A deck's heading in the composer, edited as fields: its title, the part or note after it, and
 * its tags, with the number of cards and buttons that add a card or a question at the end of the
 * deck. Written back as the heading line GZreader reads (`**Flashcards: Title** · Part`).
 */
const DeckHeaderEditor = ({ editor, blockId }: Props) => {
  const t = useTranslate();
  const root = useRef<HTMLDivElement>(null);
  const snapshot = useSyncExternalStore(
    (notify) => editor.on("change", notify),
    () => readSnapshot(editor, blockId),
  );
  const saved = snapshot ? (JSON.parse(snapshot) as { header: DeckHeader; count: number }) : null;
  const [draft, setDraft] = useState<DeckHeader | null>(saved?.header ?? null);
  const latest = useRef(draft);
  latest.current = draft;

  useEffect(() => {
    if (!root.current?.contains(document.activeElement)) setDraft(saved?.header ?? null);
  }, [snapshot]);

  useEffect(() => {
    const wanted = takeCardFocus(blockId);
    const input = wanted ? root.current?.querySelector<HTMLInputElement>(`[data-card-field="${wanted}"]`) : null;
    input?.focus();
    input?.select();
  }, [blockId]);

  if (!draft || !saved) return null;

  const commit = (event: FocusEvent) => {
    const next = latest.current;
    if (!next || deckHeaderMarkdown(next) === deckHeaderMarkdown(saved.header)) return;
    const target = event.relatedTarget instanceof HTMLElement ? event.relatedTarget.closest<HTMLElement>("[data-card-field]") : null;
    if (target && root.current?.contains(target)) requestCardFocus(blockId, target.dataset.cardField as CardField);
    editor.run((state) => {
      const index = state.doc.blocks.findIndex((block) => block.id === blockId);
      const block = index < 0 ? null : deckHeaderBlock(next, blockId);
      if (!block) return null;
      const blocks = [...state.doc.blocks];
      blocks[index] = block;
      return { ...state, doc: { ...state.doc, blocks } };
    });
  };
  const set = (patch: Partial<DeckHeader>) => setDraft((previous) => (previous ? { ...previous, ...patch } : previous));
  const titles = () => cardTitles(editor.state.doc.blocks);

  return (
    <div
      ref={root}
      data-flashcard-deck-editor=""
      className="flex w-full flex-col gap-2 rounded-mu-md border border-mu-line bg-mu-well px-4 py-3 text-left"
    >
      <span className="inline-flex items-center gap-1.5 mu-caption font-semibold uppercase tracking-wide text-mu-text-secondary">
        <LayersIcon className="mu-icon-sm" aria-hidden="true" />
        {t("flashcards.editor.deck")} · {t("flashcards.editor.card-count", { count: String(saved.count) })}
      </span>
      <input
        data-card-field="deck-title"
        className={cn(field, "mu-title text-mu-text")}
        placeholder={t("flashcards.editor.deck-title")}
        aria-label={t("flashcards.editor.deck-title-label")}
        value={draft.title}
        onChange={(event) => set({ title: event.target.value })}
        onBlur={commit}
      />
      <input
        data-card-field="deck-subtitle"
        className={cn(field, "mu-body text-mu-text-secondary")}
        placeholder={t("flashcards.editor.deck-subtitle")}
        aria-label={t("flashcards.editor.deck-subtitle")}
        value={draft.subtitle}
        onChange={(event) => set({ subtitle: event.target.value })}
        onBlur={commit}
      />
      <input
        data-card-field="deck-tags"
        className={cn(field, "mu-caption text-mu-text-secondary")}
        placeholder="#flashcards"
        aria-label={t("flashcards.editor.deck-tags")}
        value={draft.other}
        onChange={(event) => set({ other: event.target.value })}
        onBlur={commit}
      />
      <div className="flex flex-wrap gap-1 pt-1">
        <button
          type="button"
          className="mu-focus inline-flex items-center gap-1.5 rounded-mu-sm px-2 py-1 mu-caption text-mu-text-secondary hover:bg-mu-hover"
          onClick={() => addCardToDeck(editor, blockId, false, titles())}
        >
          <PlusIcon className="mu-icon-sm" aria-hidden="true" />
          {t("flashcards.editor.add-card")}
        </button>
        <button
          type="button"
          className="mu-focus inline-flex items-center gap-1.5 rounded-mu-sm px-2 py-1 mu-caption text-mu-text-secondary hover:bg-mu-hover"
          onClick={() => addCardToDeck(editor, blockId, true, titles())}
        >
          <PlusIcon className="mu-icon-sm" aria-hidden="true" />
          {t("flashcards.editor.add-question")}
        </button>
      </div>
    </div>
  );
};

export default DeckHeaderEditor;
