import { Button } from "@usememos/ui";
import { ChevronLeftIcon, ChevronRightIcon, GraduationCapIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import type { Flashcard } from "@/lib/flashcards";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import FlashcardQuiz from "./FlashcardQuiz";

interface Props {
  memoName: string;
  cards: Flashcard[];
  className?: string;
}

/** Up to this many cards, the deck shows a dot per card; past it, only "Card 3 of 40". */
const MAX_DOTS = 12;

/**
 * A #flashcards memo's cards as a deck: one card at a time, tapped to turn it over, with arrows to
 * step through and a Quiz button. The memo's text keeps the cards as folded sections
 * (lib/flashcards), which the editor still shows when the memo is edited.
 */
const FlashcardDeckView = ({ memoName, cards, className }: Props) => {
  const t = useTranslate();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  // A deck edited to fewer cards keeps a card in view.
  const current = Math.min(index, cards.length - 1);
  const card = cards[current];
  const position = t("flashcards.card-of", { current: String(current + 1), total: String(cards.length) });

  const go = (next: number) => {
    setIndex((next + cards.length) % cards.length);
    setFlipped(false);
  };

  return (
    <section
      data-slot="flashcard-deck"
      aria-label={t("flashcards.deck")}
      className={cn("w-full flex flex-col gap-3", className)}
      // The deck's own taps don't open the memo or start editing it.
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <div className="relative w-full max-w-xl pb-2 pr-2">
        {/* The cards under this one, drawn as a stack. */}
        {cards.length > 1 && (
          <div
            aria-hidden="true"
            data-flashcard-under=""
            className="absolute inset-0 translate-x-2 translate-y-2 rotate-1 rounded-mu-md border border-mu-line bg-mu-surface"
          />
        )}
        <button
          type="button"
          data-flashcard=""
          data-flipped={flipped ? "" : undefined}
          aria-live="polite"
          aria-label={`${position}. ${flipped ? t("flashcards.answer") : t("flashcards.question")}`}
          onClick={() => setFlipped((value) => !value)}
          className="mu-focus relative flex min-h-44 w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-mu-md border border-mu-line bg-mu-surface px-5 py-6 text-center shadow-sm"
        >
          <span data-flashcard-side="" className="mu-caption font-semibold uppercase tracking-wide text-mu-text-secondary">
            {flipped ? t("flashcards.answer") : t("flashcards.question")}
          </span>
          <span className={cn("max-w-full whitespace-pre-line break-words text-mu-text", flipped ? "mu-body" : "mu-title")}>
            {flipped ? card.answer : card.question}
          </span>
          {!flipped && (
            <span className="inline-flex items-center gap-1.5 mu-caption text-mu-text-secondary">
              <RefreshCwIcon className="size-3.5" aria-hidden="true" />
              {t("flashcards.turn-over")}
            </span>
          )}
        </button>
      </div>

      <div className="flex w-full max-w-xl items-center justify-between gap-2">
        <Button
          variant="neutral"
          size="sm"
          icon={<ChevronLeftIcon />}
          aria-label={t("flashcards.previous")}
          disabled={cards.length < 2}
          onClick={() => go(current - 1)}
        />
        {cards.length <= MAX_DOTS ? (
          <div className="flex items-center gap-1.5" role="img" aria-label={position}>
            {cards.map((_, dot) => (
              <span
                key={dot}
                data-flashcard-dot=""
                data-current={dot === current ? "" : undefined}
                className={cn("size-2 rounded-full", dot === current ? "bg-mu-primary" : "bg-mu-well")}
              />
            ))}
          </div>
        ) : (
          <span className="mu-caption text-mu-text-secondary">{position}</span>
        )}
        <Button
          variant="neutral"
          size="sm"
          icon={<ChevronRightIcon />}
          aria-label={t("flashcards.next")}
          disabled={cards.length < 2}
          onClick={() => go(current + 1)}
        />
      </div>

      <div>
        <Button variant="primary" size="sm" icon={<GraduationCapIcon />} onClick={() => setQuizOpen(true)}>
          {t("flashcards.quiz")}
        </Button>
      </div>

      {quizOpen && <FlashcardQuiz memoName={memoName} cards={cards} open={quizOpen} onOpenChange={setQuizOpen} />}
    </section>
  );
};

export default FlashcardDeckView;
