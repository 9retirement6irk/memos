import { create } from "@bufbuild/protobuf";
import { Button, Dialog } from "@usememos/ui";
import { CheckIcon, LoaderCircleIcon, SparklesIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useInstance } from "@/contexts/InstanceContext";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useCreateMemo } from "@/hooks/useMemoQueries";
import {
  type Flashcard,
  fetchFlashcardChoices,
  formatQuizTime,
  type MissedCard,
  type QuizCard,
  type QuizResult,
  quizResultMarkdown,
  shuffled,
} from "@/lib/flashcards";
import { showErrorToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { MemoSchema, Visibility } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";
import FlashcardNote from "./FlashcardNote";

interface Props {
  memoName: string;
  /** The whole deck. */
  cards: Flashcard[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quiz only the cards with these questions (the ones you keep missing); the whole deck without. */
  only?: readonly string[];
  /** Your last saved result on the whole deck, to compare with. */
  previous?: QuizResult;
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
/** A card's right answers: all of them for a question with several, else its one answer. */
const rightAnswers = (card: QuizCard): string[] => (card.answers && card.answers.length > 1 ? card.answers : [card.answer]);

export const quizTurns = (cards: readonly QuizCard[], random: () => number = Math.random): Turn[] =>
  shuffled(
    cards.map((card, id) => ({ card, id, options: card.wrong.length > 0 ? shuffled([...rightAnswers(card), ...card.wrong], random) : [] })),
    random,
  );

/**
 * A quiz on a flashcard deck, one card at a time, like GZreader's on the Kindle.
 *
 * With text generation set up (Settings › AI), it is multiple choice: the server has the AI write
 * wrong answers for each card (lib/flashcards, `fetchFlashcardChoices`), shown with the right one
 * in a random order. Without it, or for a card whose answer is too long to choose from, you turn
 * the card over and say whether you knew it. A card you miss comes round once more before the end,
 * which shows how many you got right the first time, the cards you missed with their notes, and
 * lets you quiz just those or save the result on the deck as a private comment (lib/flashcards,
 * `quizResultMarkdown`). Only the answer is offered as a choice; the card's note shows once you
 * have answered, so the explanation never gives the right choice away.
 */
const FlashcardQuiz = ({ memoName, cards, open, onOpenChange, only, previous }: Props) => {
  const t = useTranslate();
  const { profile } = useInstance();
  const currentUser = useCurrentUser();
  // The AI's wrong answers need a signed-in user and a text generation provider.
  const withChoices = Boolean(currentUser && profile.aiFeatures?.tagSuggestions);
  const [choices, setChoices] = useState<Choices>(() =>
    withChoices
      ? { status: "pending" }
      : { status: "ready", cards: cards.map((card) => ({ ...card, wrong: card.choices ?? [] })), failed: false },
  );
  // The questions this run asks, or null for the whole deck; "Quiz the cards I missed" narrows it.
  const [subset, setSubset] = useState<ReadonlySet<string> | null>(() => (only ? new Set(only) : null));

  useEffect(() => {
    if (!open || !withChoices) return;
    const controller = new AbortController();
    // Cards with their own wrong answers keep them; the rest are checked by hand.
    const handBack = () => cards.map((card) => ({ ...card, wrong: card.choices ?? [] }));
    // The server sends each note's text; its callout kind, and any wrong answers written into
    // the card, come from the deck as read here.
    const local = new Map(cards.map((card) => [card.question, card]));
    fetchFlashcardChoices(memoName, controller.signal)
      .then((made) =>
        setChoices({
          status: "ready",
          cards:
            made.length > 0
              ? made.map((card) => {
                  const own = local.get(card.question);
                  return { ...card, noteKind: own?.noteKind, wrong: own?.choices?.length ? own.choices : card.wrong };
                })
              : handBack(),
          failed: made.length === 0,
        }),
      )
      .catch(() => {
        if (!controller.signal.aborted) setChoices({ status: "ready", cards: handBack(), failed: true });
      });
    return () => controller.abort();
  }, [open, withChoices, memoName, cards]);

  const asked = useMemo(
    () => (choices.status === "ready" ? (subset ? choices.cards.filter((card) => subset.has(card.question)) : choices.cards) : []),
    [choices, subset],
  );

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
          <QuizRun
            key={subset ? [...subset].join("\n") : ""}
            memoName={memoName}
            cards={asked.length > 0 ? asked : choices.cards}
            failed={choices.failed}
            // Only a quiz on the whole deck is saved and compared, so scores stay comparable.
            whole={subset === null || asked.length === 0}
            canSave={Boolean(currentUser)}
            previous={previous}
            onQuizMissed={(questions) => setSubset(new Set(questions))}
          />
        )}
      </Dialog.Popup>
    </Dialog.Root>
  );
};

interface RunProps {
  memoName: string;
  cards: QuizCard[];
  failed: boolean;
  whole: boolean;
  canSave: boolean;
  previous?: QuizResult;
  onQuizMissed: (questions: string[]) => void;
}

const QuizRun = ({ memoName, cards, failed, whole, canSave, previous, onQuizMissed }: RunProps) => {
  const t = useTranslate();
  const [round, setRound] = useState(0);
  const firstTurns = useMemo(() => quizTurns(cards), [cards, round]);
  const [queue, setQueue] = useState<Turn[]>(firstTurns);
  const [position, setPosition] = useState(0);
  const [picked, setPicked] = useState<number>();
  // A question with several right answers: the options ticked so far, then checked all at once.
  const [ticked, setTicked] = useState<number[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [asked, setAsked] = useState<ReadonlySet<number>>(new Set());
  const [right, setRight] = useState(0);
  const [missed, setMissed] = useState<MissedCard[]>([]);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [seconds, setSeconds] = useState<number>();
  // The note about AI shows only when some wrong answers came from it, not from the card itself.
  const usesChoices = cards.some((card) => card.wrong.length > 0 && !card.choices?.length);

  useEffect(() => {
    setQueue(firstTurns);
    setPosition(0);
    setPicked(undefined);
    setTicked([]);
    setRevealed(false);
    setAsked(new Set());
    setRight(0);
    setMissed([]);
    setStartedAt(Date.now());
    setSeconds(undefined);
  }, [firstTurns]);

  const done = position >= queue.length;
  useEffect(() => {
    if (done && seconds === undefined) setSeconds(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
  }, [done, seconds, startedAt]);

  if (done) {
    return (
      <QuizResults
        memoName={memoName}
        right={right}
        total={cards.length}
        seconds={seconds ?? 0}
        missed={missed}
        canSave={canSave && whole}
        previous={whole ? previous : undefined}
        onRestart={() => setRound((value) => value + 1)}
        onQuizMissed={() => onQuizMissed(missed.map((card) => card.question))}
      />
    );
  }

  const turn = queue[position];
  const firstTime = !asked.has(turn.id);
  const answered = picked !== undefined || revealed;

  // A card answered: counted if it was its first time, and asked once more at the end if missed.
  const finish = (knew: boolean, choice?: string) => {
    if (firstTime && knew) setRight((value) => value + 1);
    setAsked((previous) => new Set(previous).add(turn.id));
    if (!knew && firstTime) {
      setQueue((previous) => [...previous, turn]);
      setMissed((previous) => [
        ...previous,
        { question: turn.card.question, answer: turn.card.answer, note: turn.card.note, picked: choice },
      ]);
    }
  };
  const next = () => {
    setPosition((value) => value + 1);
    setPicked(undefined);
    setTicked([]);
    setRevealed(false);
  };
  const rights = rightAnswers(turn.card);
  const several = rights.length > 1;
  const pick = (option: number) => {
    if (picked !== undefined) return;
    if (several) {
      setTicked((previous) => (previous.includes(option) ? previous.filter((i) => i !== option) : [...previous, option]));
      return;
    }
    setPicked(option);
    finish(rights.includes(turn.options[option]), turn.options[option]);
  };
  // Several right answers are checked together: right only when exactly those are ticked.
  const check = () => {
    const chosen = ticked.map((i) => turn.options[i]);
    setPicked(-1);
    finish(chosen.length === rights.length && chosen.every((option) => rights.includes(option)), chosen.join(", "));
  };
  const gotIt =
    picked === undefined
      ? false
      : several
        ? ticked.length === rights.length && ticked.every((i) => rights.includes(turn.options[i]))
        : rights.includes(turn.options[picked]);
  const note = turn.card.note && answered && <FlashcardNote note={turn.card.note} kind={turn.card.noteKind} />;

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
          {several && (
            <p className="m-0 mu-caption text-mu-text-secondary">{t("flashcards.choose-all", { count: String(rights.length) })}</p>
          )}
          <div className="flex flex-col gap-2" role="group" aria-label={t("flashcards.choose")}>
            {turn.options.map((option, index) => {
              const isAnswer = rights.includes(option);
              const chosen = several ? ticked.includes(index) : picked === index;
              const state = picked === undefined ? undefined : isAnswer ? "right" : chosen ? "wrong" : undefined;
              return (
                <button
                  key={index}
                  type="button"
                  data-flashcard-option=""
                  data-state={state}
                  aria-pressed={several ? chosen : undefined}
                  disabled={picked !== undefined}
                  onClick={() => pick(index)}
                  className={cn(
                    "mu-focus flex min-h-11 w-full items-center gap-2 rounded-mu-md border px-3 py-2 text-left mu-body text-mu-text",
                    state === "right" && "border-mu-success bg-mu-success-soft",
                    state === "wrong" && "border-mu-danger bg-mu-danger-soft",
                    !state && chosen && "border-mu-primary bg-mu-hover",
                    !state && !chosen && "border-mu-line bg-mu-surface enabled:cursor-pointer enabled:hover:bg-mu-hover",
                  )}
                >
                  {several && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-mu-sm border",
                        chosen ? "border-mu-primary bg-mu-primary text-white" : "border-mu-line",
                      )}
                    >
                      {chosen && <CheckIcon className="size-3" />}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 whitespace-pre-line break-words">{option}</span>
                  {state === "right" && <CheckIcon className="size-4 shrink-0 text-mu-success" aria-label={t("flashcards.right")} />}
                  {state === "wrong" && <XIcon className="size-4 shrink-0 text-mu-danger" aria-label={t("flashcards.wrong")} />}
                </button>
              );
            })}
          </div>
          {note}
          {several && picked === undefined && (
            <Button variant="primary" className="self-end" disabled={ticked.length === 0} onClick={check}>
              {t("flashcards.check")}
            </Button>
          )}
          {picked !== undefined && (
            <div className="flex items-center justify-between gap-3">
              <span className={cn("mu-label", gotIt ? "text-mu-success" : "text-mu-danger")} role="status">
                {gotIt ? t("flashcards.right") : t("flashcards.wrong")}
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
        <>
          {note}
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
        </>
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

interface ResultsProps {
  memoName: string;
  right: number;
  total: number;
  seconds: number;
  missed: MissedCard[];
  canSave: boolean;
  previous?: QuizResult;
  onRestart: () => void;
  onQuizMissed: () => void;
}

/** The end of a quiz: the score on first tries, the cards missed with their notes, and what next. */
const QuizResults = ({ memoName, right, total, seconds, missed, canSave, previous, onRestart, onQuizMissed }: ResultsProps) => {
  const t = useTranslate();
  const createMemo = useCreateMemo();
  const [saved, setSaved] = useState(false);
  const share = total > 0 ? right / total : 0;
  const percent = new Intl.NumberFormat(undefined, { style: "percent" }).format(share);
  const circumference = 2 * Math.PI * 40;

  const save = () => {
    const content = quizResultMarkdown(
      { right, total, seconds, missed },
      { quiz: t("flashcards.quiz"), missed: t("flashcards.missed", { count: String(missed.length) }) },
    );
    createMemo.mutate(
      { memo: create(MemoSchema, { content, visibility: Visibility.PRIVATE }), parent: memoName },
      {
        onSuccess: () => setSaved(true),
        onError: () => showErrorToast(t("flashcards.save-failed")),
      },
    );
  };

  return (
    <div data-slot="flashcard-results" className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <svg width="88" height="88" viewBox="0 0 96 96" className="shrink-0" role="img" aria-label={percent}>
          <circle cx="48" cy="48" r="40" fill="none" strokeWidth="10" className="stroke-mu-well" />
          <circle
            cx="48"
            cy="48"
            r="40"
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${share * circumference} ${circumference}`}
            transform="rotate(-90 48 48)"
            className="stroke-mu-success"
          />
          <text x="48" y="54" textAnchor="middle" fontSize="18" fontWeight="600" className="fill-mu-text">
            {percent}
          </text>
        </svg>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0 mu-title text-mu-text" role="status">
            {t("flashcards.done", { right: String(right), total: String(total) })}
          </p>
          <span className="mu-caption text-mu-text-secondary">{formatQuizTime(seconds)}</span>
          {previous && (
            <span className="mu-caption text-mu-text-secondary">
              {t("flashcards.last-time", { right: String(previous.right), total: String(previous.total) })}
            </span>
          )}
        </div>
      </div>

      {missed.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="mu-caption font-semibold uppercase tracking-wide text-mu-text-secondary">
            {t("flashcards.missed", { count: String(missed.length) })}
          </span>
          <ul className="m-0 flex max-h-72 list-none flex-col overflow-y-auto p-0">
            {missed.map((card) => (
              <li key={card.question} data-flashcard-missed="" className="flex flex-col gap-1 border-t border-mu-line py-2.5">
                <span className="mu-label text-mu-text whitespace-pre-line break-words">{card.question}</span>
                <span className="mu-body break-words">
                  {card.picked && (
                    <>
                      <s className="text-mu-danger" aria-label={`${t("flashcards.your-answer")}: ${card.picked}`}>
                        {card.picked}
                      </s>
                      <span aria-hidden="true"> → </span>
                    </>
                  )}
                  <span className="font-medium text-mu-success">{card.answer}</span>
                </span>
                {card.note && <span className="mu-caption text-mu-text-secondary whitespace-pre-line break-words">{card.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {missed.length > 0 && (
          <Button variant="primary" onClick={onQuizMissed}>
            {t("flashcards.quiz-missed", { count: String(missed.length) })}
          </Button>
        )}
        <Button variant={missed.length > 0 ? "neutral" : "primary"} onClick={onRestart}>
          {t("flashcards.restart")}
        </Button>
        {canSave && (
          <Button
            variant="neutral"
            className="ml-auto"
            icon={saved ? <CheckIcon /> : undefined}
            disabled={saved || createMemo.isPending}
            onClick={save}
          >
            {saved ? t("flashcards.saved") : t("flashcards.save")}
          </Button>
        )}
      </div>
    </div>
  );
};

export default FlashcardQuiz;
