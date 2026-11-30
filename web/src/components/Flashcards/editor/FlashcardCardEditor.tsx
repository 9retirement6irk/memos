import type { Editor } from "@usememos/editor";
import { CheckIcon, InfoIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { type FocusEvent, type KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { addCardAfterCard, removeCard, writeCard } from "./cardActions";
import { cardMarkdown, type EditableCard, readCard } from "./cardModel";
import { type CardField, requestCardFocus, takeCardFocus } from "./focus";

interface Props {
  editor: Editor;
  /** The ID of the card's title block: the folded section's first block. */
  titleId: string;
}

/** The card as the editor holds it now, as Markdown, so React sees a stable value while it's unchanged. */
const readSnapshot = (editor: Editor, titleId: string): string => {
  const blocks = editor.state.doc.blocks;
  const card = readCard(
    blocks,
    blocks.findIndex((block) => block.id === titleId),
  );
  return card ? JSON.stringify(card) : "";
};

const field = "w-full resize-none border-0 bg-transparent p-0 outline-none placeholder:text-mu-text-secondary [field-sizing:content]";

/**
 * A flashcard in the composer, edited as a card: the question, then the answer or, for a
 * multiple-choice question, the right answer and the wrong ones, then an optional note. Each
 * change is written back to the memo as the folded section GZreader reads (cardModel), when a
 * field is left or an option changes. It lives in the editor's own element for the section's
 * title (cardView), outside the editable text, so typing here never reaches the editor.
 */
const FlashcardCardEditor = ({ editor, titleId }: Props) => {
  const t = useTranslate();
  const root = useRef<HTMLDivElement>(null);
  const snapshot = useSyncExternalStore(
    (notify) => editor.on("change", notify),
    () => readSnapshot(editor, titleId),
  );
  const saved = useRef<EditableCard | null>(null);
  saved.current = snapshot ? (JSON.parse(snapshot) as EditableCard) : null;
  const [draft, setDraft] = useState<EditableCard | null>(saved.current);
  const latest = useRef(draft);
  latest.current = draft;
  const [noteOpen, setNoteOpen] = useState(false);

  // The card as this editor last wrote it: the editor telling us about our own write changes nothing.
  const written = useRef("");
  // A change made elsewhere (undo, the Markdown view) shows here, unless a field is being edited.
  useEffect(() => {
    if (snapshot !== written.current && !root.current?.contains(document.activeElement)) setDraft(saved.current);
  }, [snapshot]);

  // Focus asked for by the slash menu, or kept across the editor drawing the card again.
  useEffect(() => {
    const wanted = takeCardFocus(titleId);
    if (!wanted) return;
    root.current?.querySelector<HTMLElement>(`[data-card-field="${wanted}"]`)?.focus();
  }, [titleId]);

  if (!draft) return null;

  const commit = (next: EditableCard = latest.current ?? draft) => {
    if (saved.current && cardMarkdown(next) === cardMarkdown(saved.current)) return;
    writeCard(editor, titleId, next);
    written.current = readSnapshot(editor, titleId);
  };
  const change = (patch: Partial<EditableCard>, save = false) => {
    const next = { ...(latest.current ?? draft), ...patch };
    latest.current = next;
    setDraft(next);
    if (save) commit(next);
  };
  // Focus moves at once, so typing that follows Enter lands in the next field, not this one.
  const focusField = (name: CardField) => root.current?.querySelector<HTMLElement>(`[data-card-field="${name}"]`)?.focus();

  // Leaving a field saves the card. If the editor then draws the card again (a new question), the
  // field taking the focus is asked for again once it has.
  const onBlur = (event: FocusEvent) => {
    const next = event.relatedTarget instanceof HTMLElement ? event.relatedTarget.closest<HTMLElement>("[data-card-field]") : null;
    const name = next && root.current?.contains(next) ? (next.dataset.cardField as CardField) : undefined;
    if (name) requestCardFocus(titleId, name);
    commit();
  };
  const nextOnEnter = (event: KeyboardEvent, name: CardField) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    focusField(name);
  };

  const options = draft.options;
  const setOption = (index: number, patch: Partial<{ text: string; right: boolean }>, save = false) =>
    change({ options: options?.map((option, i) => (i === index ? { ...option, ...patch } : option)) ?? null }, save);
  // Any number of answers can be right; the last right one stays right.
  const toggleRight = (index: number) => {
    if (!options) return;
    const next = options.map((option, i) => (i === index ? { ...option, right: !option.right } : option));
    if (next.some((option) => option.right)) change({ options: next }, true);
  };
  const addOption = () => {
    flushSync(() => change({ options: [...(options ?? []), { text: "", right: false }] }, true));
    focusField(`option:${options?.length ?? 0}`);
  };
  const removeOption = (index: number) => {
    const rest = options?.filter((_, i) => i !== index) ?? [];
    if (rest.length > 0 && !rest.some((option) => option.right)) rest[0] = { ...rest[0], right: true };
    change({ options: rest }, true);
  };
  const setType = (multipleChoice: boolean) => {
    if (multipleChoice === Boolean(options)) return;
    if (options) {
      change(
        {
          options: null,
          answer: options
            .filter((option) => option.right && option.text)
            .map((option) => option.text)
            .join(", "),
        },
        true,
      );
      return;
    }
    change(
      {
        options: [
          { text: draft.answer.split("\n")[0] ?? "", right: true },
          { text: "", right: false },
          { text: "", right: false },
        ],
        answer: "",
      },
      true,
    );
  };
  const showNote = draft.note !== "" || noteOpen;

  return (
    <div
      ref={root}
      data-flashcard-editor={options ? "question" : "card"}
      className="flex w-full flex-col gap-3 rounded-mu-md border border-mu-line bg-mu-surface px-4 py-3 text-left shadow-sm"
    >
      <div className="flex items-center gap-2">
        <div className="inline-flex rounded-mu-sm border border-mu-line p-0.5" role="group" aria-label={t("flashcards.editor.type")}>
          {([false, true] as const).map((multipleChoice) => (
            <button
              key={String(multipleChoice)}
              type="button"
              aria-pressed={Boolean(options) === multipleChoice}
              className={cn(
                "mu-focus rounded-mu-sm px-2.5 py-1 mu-caption",
                Boolean(options) === multipleChoice ? "bg-mu-primary text-white" : "text-mu-text-secondary hover:bg-mu-hover",
              )}
              onClick={() => setType(multipleChoice)}
            >
              {multipleChoice ? t("flashcards.editor.multiple-choice") : t("flashcards.editor.card")}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mu-focus ml-auto rounded-mu-sm p-1 text-mu-text-secondary hover:bg-mu-hover hover:text-mu-danger"
          aria-label={t("flashcards.editor.delete")}
          title={t("flashcards.editor.delete")}
          onClick={() => removeCard(editor, titleId)}
        >
          <Trash2Icon className="mu-icon-sm" aria-hidden="true" />
        </button>
      </div>

      <textarea
        data-card-field="question"
        rows={1}
        className={cn(field, "mu-title text-mu-text")}
        placeholder={t("flashcards.question")}
        aria-label={t("flashcards.question")}
        value={draft.question}
        onChange={(event) => change({ question: event.target.value.replace(/\n/g, " ") })}
        onBlur={onBlur}
        onKeyDown={(event) => nextOnEnter(event, options ? "option:0" : "answer")}
      />

      <div className="h-px w-full bg-mu-line" aria-hidden="true" />

      {options ? (
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1 mu-caption text-mu-text-secondary">{t("flashcards.editor.tick-right")}</legend>
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={option.right}
                aria-label={t("flashcards.editor.mark-right")}
                title={t("flashcards.editor.mark-right")}
                className={cn(
                  "mu-focus flex size-5 shrink-0 items-center justify-center rounded-mu-sm border",
                  option.right ? "border-mu-success bg-mu-success text-white" : "border-mu-line hover:bg-mu-hover",
                )}
                onClick={() => toggleRight(index)}
              >
                {option.right && <CheckIcon className="size-3.5" aria-hidden="true" />}
              </button>
              <input
                data-card-field={`option:${index}`}
                className={cn(
                  field,
                  "min-h-9 rounded-mu-sm border border-mu-line px-2.5 mu-body text-mu-text",
                  option.right && "border-mu-success bg-mu-success-soft",
                )}
                placeholder={option.right ? t("flashcards.editor.right-answer") : t("flashcards.editor.wrong-answer")}
                aria-label={option.right ? t("flashcards.editor.right-answer") : t("flashcards.editor.wrong-answer")}
                value={option.text}
                onChange={(event) => setOption(index, { text: event.target.value })}
                onBlur={onBlur}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (index === options.length - 1) addOption();
                    else focusField(`option:${index + 1}`);
                  } else if (event.key === "Backspace" && option.text === "" && options.length > 2) {
                    event.preventDefault();
                    removeOption(index);
                    focusField(`option:${Math.max(0, index - 1)}`);
                  }
                }}
              />
              <button
                type="button"
                className="mu-focus shrink-0 rounded-mu-sm p-1 text-mu-text-secondary hover:bg-mu-hover disabled:opacity-40"
                aria-label={t("flashcards.editor.remove-choice")}
                title={t("flashcards.editor.remove-choice")}
                disabled={options.length <= 2}
                onClick={() => removeOption(index)}
              >
                <XIcon className="mu-icon-sm" aria-hidden="true" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="mu-focus inline-flex w-fit items-center gap-1.5 rounded-mu-sm px-2 py-1 mu-caption text-mu-text-secondary hover:bg-mu-hover"
            onClick={addOption}
          >
            <PlusIcon className="mu-icon-sm" aria-hidden="true" />
            {t("flashcards.editor.add-choice")}
          </button>
        </fieldset>
      ) : (
        <textarea
          data-card-field="answer"
          rows={1}
          className={cn(field, "mu-body text-mu-text")}
          placeholder={t("flashcards.answer")}
          aria-label={t("flashcards.answer")}
          value={draft.answer}
          onChange={(event) => change({ answer: event.target.value })}
          onBlur={onBlur}
        />
      )}

      {showNote ? (
        <div
          className="flex gap-2.5 rounded-mu-md px-3 py-2.5"
          style={{ backgroundColor: "color-mix(in srgb, var(--mu-accent) 14%, var(--mu-surface))" }}
        >
          <InfoIcon className="mt-1 mu-icon shrink-0" style={{ color: "var(--mu-accent)" }} aria-hidden="true" />
          <textarea
            data-card-field="note"
            rows={1}
            className={cn(field, "mu-body text-mu-text")}
            placeholder={t("flashcards.editor.note-placeholder")}
            aria-label={t("flashcards.note")}
            value={draft.note}
            onChange={(event) => change({ note: event.target.value })}
            onBlur={(event) => {
              if (!draft.note) setNoteOpen(false);
              onBlur(event);
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          className="mu-focus inline-flex w-fit items-center gap-1.5 rounded-mu-sm px-2 py-1 mu-caption text-mu-text-secondary hover:bg-mu-hover"
          onClick={() => {
            flushSync(() => setNoteOpen(true));
            focusField("note");
          }}
        >
          <PlusIcon className="mu-icon-sm" aria-hidden="true" />
          {t("flashcards.editor.add-note")}
        </button>
      )}

      <div className="flex flex-wrap gap-1 border-t border-mu-line pt-2">
        <button
          type="button"
          className="mu-focus inline-flex items-center gap-1.5 rounded-mu-sm px-2 py-1 mu-caption text-mu-text-secondary hover:bg-mu-hover"
          onClick={() => addCardAfterCard(editor, titleId, false)}
        >
          <PlusIcon className="mu-icon-sm" aria-hidden="true" />
          {t("flashcards.editor.add-card")}
        </button>
        <button
          type="button"
          className="mu-focus inline-flex items-center gap-1.5 rounded-mu-sm px-2 py-1 mu-caption text-mu-text-secondary hover:bg-mu-hover"
          onClick={() => addCardAfterCard(editor, titleId, true)}
        >
          <PlusIcon className="mu-icon-sm" aria-hidden="true" />
          {t("flashcards.editor.add-question")}
        </button>
      </div>
    </div>
  );
};

export default FlashcardCardEditor;
