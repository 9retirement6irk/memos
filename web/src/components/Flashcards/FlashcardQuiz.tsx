import { Button, Dialog } from "@usememos/ui";
import { CheckIcon, LoaderCircleIcon, SparklesIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useInstance } from "@/contexts/InstanceContext";
import useCurrentUser from "@/hooks/useCurrentUser";
import { type Flashcard, fetchFlashcardChoices, type QuizCard, shuffled } from "@/lib/flashcards";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";

interface Props {
  memoName: string;
  cards: Flashcard[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** One turn of the quiz: a card, and its answers in the order shown (none: checked by hand). */
interface Turn {
  card: QuizCard;
  /** The card's place in the deck, which says whether it has been asked before. */
  id: number;
  options: string[];
}

type Choices = { status: "pending" } | { status: "ready"; cards: QuizCard[]; failed: boolean };

/** The turns for a quiz on `cards`, in a random order, each card's answers shuffled. */
export const quizTurns = (cards: readonly QuizCard[], random: () => number = Math.random): Turn[] =>
  shuffled(
    cards.map((card, id) => ({ card, id, options: card.wrong.length > 0 ? shuffled([card.answer, ...card.wrong], random) : [] })),
    random,
  );

/**
 * A quiz on a flashcard deck, one card at a time, like GZreader's on the Kindle.
 *
 * With text generation set up (Settings › AI), it is multiple choice: the server has the AI write
 * wrong answers for each card (lib/flashcards, `fetchFlashcardChoices`), shown with the right one
 * in a random order. Without it, or for a card whose answer is too long to choose from, you turn
 * the card over and say whether you knew it. A card you miss comes round once more before the end,
 * which counts how many you got right the first time. Nothing is saved.
 */
const FlashcardQuiz = ({ memoName, cards, open, onOpenChange }: Props) => {
  const t = useTranslate();
  const { profile } = useInstance();
  const currentUser = useCurrentUser();
  // The AI's wrong answers need a signed-in user and a text generation provider.
  const withChoices = Boolean(currentUser && profile.aiFeatures?.tagSuggestions);
  const [choices, setChoices] = useState<Choices>(() =>
    withChoices ? { status: "pending" } : { status: "ready", cards: cards.map((card) => ({ ...card, wrong: [] })), failed: false },
  );

  useEffect(() => {
    if (!open || !withChoices) return;
    const controller = new AbortController();
    const handBack = () => cards.map((card) => ({ ...card, wrong: [] }));
    fetchFlashcardChoices(memoName, controller.signal)
      .then((made) => setChoices({ status: "ready", cards: made.length > 0 ? made : handBack(), failed: made.length === 0 }))
      .catch(() => {
        if (!controller.signal.aborted) setChoices({ status: "ready", cards: handBack(), failed: true });
      });
    return () => controller.abort();
  }, [open, withChoices, memoName, cards]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Popup closeLabel={t("common.close")} style={{ "--mu-dialog-width": "34rem" } as React.CSSProperties}>
        <Dialog.Title>{t("flashcards.quiz")}</Dialog.Title>
        {choices.status === "pending" ? (
          <div className="flex min-h-48 items-center justify-center gap-2 mu-body text-mu-text-secondary" role="status">
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
            {t("flashcards.preparing")}
          </div>
        ) : (
          <QuizRun cards={choices.cards} failed={choices.failed} />
        )}
      </Dialog.Popup>
    </Dialog.Root>
  );
};

const QuizRun = ({ cards, failed }: { cards: QuizCard[]; failed: boolean }) => {
  const t = useTranslate();
  const [round, setRound] = useState(0);
  const firstTurns = useMemo(() => quizTurns(cards), [cards, round]);
  const [queue, setQueue] = useState<Turn[]>(firstTurns);
  const [position, setPosition] = useState(0);
  const [picked, setPicked] = useState<number>();
  const [revealed, setRevealed] = useState(false);
  const [asked, setAsked] = useState<ReadonlySet<number>>(new Set());
  const [right, setRight] = useState(0);
  const usesChoices = cards.some((card) => card.wrong.length > 0);

  useEffect(() => {
    setQueue(firstTurns);
    setPosition(0);
    setPicked(undefined);
    setRevealed(false);
    setAsked(new Set());
    setRight(0);
  }, [firstTurns]);

  if (position >= queue.length) {
    return (
      <div className="flex flex-col items-center gap-4 py-6 text-center">
        <p className="mu-body text-mu-text" role="status">
          {t("flashcards.done", { right: String(right), total: String(cards.length) })}
        </p>
        <Button variant="primary" onClick={() => setRound((value) => value + 1)}>
          {t("flashcards.restart")}
        </Button>
      </div>
    );
  }

  const turn = queue[position];
  const firstTime = !asked.has(turn.id);
  const answered = picked !== undefined || revealed;

  // A card answered: counted if it was its first time, and asked once more at the end if missed.
  const finish = (knew: boolean) => {
    if (firstTime && knew) setRight((value) => value + 1);
    setAsked((previous) => new Set(previous).add(turn.id));
    if (!knew && firstTime) setQueue((previous) => [...previous, turn]);
  };
  const next = () => {
    setPosition((value) => value + 1);
    setPicked(undefined);
    setRevealed(false);
  };
  const pick = (option: number) => {
    if (picked !== undefined) return;
    setPicked(option);
    finish(turn.options[option] === turn.card.answer);
  };

  return (
    <div data-slot="flashcard-quiz" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between mu-caption text-mu-text-secondary">
          <span>{t("flashcards.card-of", { current: String(position + 1), total: String(queue.length) })}</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-mu-well" aria-hidden="true">
          <div className="h-full rounded-full bg-mu-primary transition-all" style={{ width: `${(position / queue.length) * 100}%` }} />
        </div>
      </div>

      {failed && <p className="mu-caption text-mu-text-secondary">{t("flashcards.choices-failed")}</p>}

      <div data-flashcard="" className="flex min-h-32 flex-col gap-2 rounded-mu-md border border-mu-line bg-mu-surface px-5 py-4">
        <span className="mu-caption font-semibold uppercase tracking-wide text-mu-text-secondary">{t("flashcards.question")}</span>
        <p className="m-0 whitespace-pre-line break-words mu-title text-mu-text">{turn.card.question}</p>
        {turn.options.length === 0 && revealed && (
          <>
            <span className="mt-2 mu-caption font-semibold uppercase tracking-wide text-mu-text-secondary">{t("flashcards.answer")}</span>
            <p className="m-0 whitespace-pre-line break-words mu-body text-mu-text">{turn.card.answer}</p>
          </>
        )}
      </div>

      {turn.options.length > 0 ? (
        <>
          <div className="flex flex-col gap-2" role="group" aria-label={t("flashcards.choose")}>
            {turn.options.map((option, index) => {
              const isAnswer = option === turn.card.answer;
              const state = picked === undefined ? undefined : isAnswer ? "right" : picked === index ? "wrong" : undefined;
              return (
                <button
                  key={index}
                  type="button"
                  data-flashcard-option=""
                  data-state={state}
                  disabled={picked !== undefined}
                  onClick={() => pick(index)}
                  className={cn(
                    "mu-focus flex min-h-11 w-full items-center gap-2 rounded-mu-md border px-3 py-2 text-left mu-body text-mu-text",
                    state === "right" && "border-mu-success bg-mu-success-soft",
                    state === "wrong" && "border-mu-danger bg-mu-danger-soft",
                    !state && "border-mu-line bg-mu-surface enabled:cursor-pointer enabled:hover:bg-mu-hover",
                  )}
                >
                  <span className="min-w-0 flex-1 whitespace-pre-line break-words">{option}</span>
                  {state === "right" && <CheckIcon className="size-4 shrink-0 text-mu-success" aria-label={t("flashcards.right")} />}
                  {state === "wrong" && <XIcon className="size-4 shrink-0 text-mu-danger" aria-label={t("flashcards.wrong")} />}
                </button>
              );
            })}
          </div>
          {picked !== undefined && (
            <div className="flex items-center justify-between gap-3">
              <span
                className={cn("mu-label", turn.options[picked] === turn.card.answer ? "text-mu-success" : "text-mu-danger")}
                role="status"
              >
                {turn.options[picked] === turn.card.answer ? t("flashcards.right") : t("flashcards.wrong")}
              </span>
              <Button variant="primary" onClick={next} autoFocus>
                {t("flashcards.continue")}
              </Button>
            </div>
          )}
        </>
      ) : !revealed ? (
        <Button variant="primary" onClick={() => setRevealed(true)}>
          {t("flashcards.show-answer")}
        </Button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="neutral"
            onClick={() => {
              finish(false);
              next();
            }}
          >
            {t("flashcards.again")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              finish(true);
              next();
            }}
          >
            {t("flashcards.got-it")}
          </Button>
        </div>
      )}

      {usesChoices && !answered && (
        <p className="m-0 inline-flex items-center gap-1.5 mu-caption text-mu-text-secondary">
          <SparklesIcon className="size-3.5" aria-hidden="true" />
          {t("flashcards.ai-note")}
        </p>
      )}
    </div>
  );
};

export default FlashcardQuiz;
