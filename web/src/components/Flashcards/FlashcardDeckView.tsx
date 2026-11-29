import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Button } from "@usememos/ui";
import { ChevronLeftIcon, ChevronRightIcon, GraduationCapIcon, RefreshCwIcon } from "lucide-react";
import { useMemo, useState } from "react";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useMemoComments } from "@/hooks/useMemoQueries";
import { type Flashcard, oftenMissed, parseQuizResult, type QuizResult } from "@/lib/flashcards";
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
 *
 * Signed in, it also reads your quiz results saved as comments on the deck: the last score, a line
 * of your recent scores, and a quiz on the cards you missed in two of your last five.
 */
const FlashcardDeckView = ({ memoName, cards, className }: Props) => {
  const t = useTranslate();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [quiz, setQuiz] = useState<{ only?: string[] }>();
  const currentUser = useCurrentUser();
  const { data: comments } = useMemoComments(memoName, { enabled: Boolean(currentUser), pageSize: 100 });
  // Your saved results on this deck, newest first.
  const results = useMemo(
    () =>
      (comments?.memos ?? [])
        .filter((comment) => comment.creator === currentUser?.name)
        .flatMap((comment): QuizResult[] => {
          const result = parseQuizResult(comment.content);
          return result ? [{ ...result, date: comment.createTime ? timestampDate(comment.createTime) : undefined }] : [];
        }),
    [comments, currentUser?.name],
  );
  const questions = useMemo(() => new Set(cards.map((card) => card.question)), [cards]);
  const trouble = useMemo(() => oftenMissed(results.slice(0, 5)).filter((question) => questions.has(question)), [results, questions]);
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
          {flipped && card.note && (
            <span
              data-flashcard-note=""
              className="max-w-full whitespace-pre-line break-words rounded-mu-md border border-mu-line bg-mu-well px-3 py-2 text-left mu-caption text-mu-text"
            >
              <span className="sr-only">{t("flashcards.note")}: </span>
              {card.note}
            </span>
          )}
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

      {results.length > 0 && <QuizHistory results={results} />}

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" icon={<GraduationCapIcon />} onClick={() => setQuiz({})}>
          {t("flashcards.quiz")}
        </Button>
        {trouble.length > 0 && (
          <Button variant="neutral" size="sm" onClick={() => setQuiz({ only: trouble })}>
            {t("flashcards.quiz-trouble", { count: String(trouble.length) })}
          </Button>
        )}
      </div>

      {quiz && (
        <FlashcardQuiz
          memoName={memoName}
          cards={cards}
          only={quiz.only}
          previous={results[0]}
          open
          onOpenChange={(open) => !open && setQuiz(undefined)}
        />
      )}
    </section>
  );
};

/** The last score, and a line of your recent scores (oldest at the left). */
const QuizHistory = ({ results }: { results: QuizResult[] }) => {
  const t = useTranslate();
  const last = results[0];
  const recent = results.slice(0, 8).reverse();
  const share = (result: QuizResult) => (result.total > 0 ? result.right / result.total : 0);
  const percent = new Intl.NumberFormat(undefined, { style: "percent" });
  const best = Math.max(...results.map(share));
  const date = last.date ? last.date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  const step = recent.length > 1 ? 112 / (recent.length - 1) : 0;
  const points = recent.map((result, i) => `${4 + i * step},${28 - share(result) * 24}`).join(" ");

  return (
    <div
      data-flashcard-history=""
      className="flex w-full max-w-xl items-center gap-3 rounded-mu-md border border-mu-line bg-mu-well px-3 py-2"
    >
      {recent.length > 1 && (
        <svg
          width="120"
          height="32"
          viewBox="0 0 120 32"
          className="shrink-0 text-mu-primary"
          role="img"
          aria-label={t("flashcards.history-chart", { scores: recent.map((result) => percent.format(share(result))).join(", ") })}
        >
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      )}
      <div className="flex min-w-0 flex-col">
        <span className="mu-label text-mu-text">
          {t("flashcards.last-quiz", { right: String(last.right), total: String(last.total), date })}
        </span>
        <span className="mu-caption text-mu-text-secondary">
          {t("flashcards.history", { count: String(results.length), best: percent.format(best) })}
        </span>
      </div>
    </div>
  );
};

export default FlashcardDeckView;
