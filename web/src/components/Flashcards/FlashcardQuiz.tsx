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
  lastMissed,
  type MissedCard,
  oftenMissed,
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
  /** Your quiz results saved on the deck, newest first: where the cards you missed come from. */
  results?: readonly QuizResult[];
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
const FlashcardQuiz = ({ memoName, cards, open, onOpenChange, results = [] }: Props) => {
  const t = useTranslate();
  const { profile } = useInstance();
  const currentUser = useCurrentUser();
  // The AI's wrong answers need a signed-in user and a text generation provider.
  const withChoices = Boolean(currentUser && profile.aiFeatures?.tagSuggestions);
  // What the quiz asks: chosen in the setup, then the cards it asks with their choices.
  const [plan, setPlan] = useState<QuizPlan | null>(null);
  const [lastSetup, setLastSetup] = useState<QuizSetupChoice | null>(null);
  const [choices, setChoices] = useState<Choices>({ status: "pending" });
  // The cards this run asks: the plan's, or just the ones missed, from "Quiz the cards I missed".
  const [only, setOnly] = useState<ReadonlySet<string> | null>(null);

  useEffect(() => {
    if (!open || !plan) return;
    const wanted = new Set(plan.questions);
    const picked = cards.filter((card) => wanted.has(card.question));
    // Cards with their own wrong answers keep them; the rest are checked by hand.
    const handBack = () => picked.map((card) => ({ ...card, wrong: card.choices ?? [] }));
    if (!withChoices) {
      setChoices({ status: "ready", cards: handBack(), failed: false });
      return;
    }
    setChoices({ status: "pending" });
    const controller = new AbortController();
    // The server sends each note's text; its callout kind, and any wrong answers written into
    // the card, come from the deck as read here.
    const local = new Map(picked.map((card) => [card.question, card]));
    // Only the chosen cards go to the AI; the whole deck when every card was chosen.
    const questions = picked.length === cards.length ? undefined : picked.map((card) => card.question);
    fetchFlashcardChoices(memoName, controller.signal, questions)
      .then((made) => {
        const known = made.filter((card) => local.has(card.question));
        setChoices({
          status: "ready",
          cards:
            known.length > 0
              ? known.map((card) => {
                  const own = local.get(card.question);
                  return { ...card, noteKind: own?.noteKind, wrong: own?.choices?.length ? own.choices : card.wrong };
                })
              : handBack(),
          failed: known.length === 0,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setChoices({ status: "ready", cards: handBack(), failed: true });
      });
    return () => controller.abort();
  }, [open, plan, withChoices, memoName, cards]);

  const asked = useMemo(
    () => (choices.status === "ready" ? (only ? choices.cards.filter((card) => only.has(card.question)) : choices.cards) : []),
    [choices, only],
  );
  // Scores compare only between quizzes on the whole deck.
  const whole = Boolean(plan && plan.questions.length === cards.length && !only);
  const previous = results.find((result) => result.total === cards.length);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Popup closeLabel={t("common.close")} style={{ "--mu-dialog-width": "34rem" } as React.CSSProperties}>
        <Dialog.Title>{t("flashcards.quiz")}</Dialog.Title>
        {!plan ? (
          <QuizSetup
            cards={cards}
            results={results}
            initial={lastSetup}
            onStart={(choice, questions) => {
              setLastSetup(choice);
              setOnly(null);
              setPlan({ questions });
            }}
          />
        ) : choices.status === "pending" ? (
          <div className="flex min-h-48 items-center justify-center gap-2 mu-body text-mu-text-secondary" role="status">
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
            {t("flashcards.preparing")}
          </div>
        ) : (
          <QuizRun
            key={only ? [...only].join("\n") : plan.questions.join("\n")}
            memoName={memoName}
            cards={asked.length > 0 ? asked : choices.cards}
            failed={choices.failed}
            canSave={Boolean(currentUser)}
            previous={whole ? previous : undefined}
            onQuizMissed={(questions) => setOnly(new Set(questions))}
            onRestart={() => setPlan(null)}
          />
        )}
      </Dialog.Popup>
    </Dialog.Root>
  );
};

interface QuizPlan {
  questions: string[];
}

type QuizSource = "all" | "last" | "often";

/** What the setup asked for, kept for the next quiz in the same dialog. */
interface QuizSetupChoice {
  source: QuizSource;
  /** How many cards; 0 for all of them. */
  count: number;
}

const COUNTS = [10, 20, 50];

/** The cards a quiz may ask, by where they come from. */
export const quizPools = (cards: readonly Flashcard[], results: readonly QuizResult[]): Record<QuizSource, string[]> => {
  const inDeck = new Set(cards.map((card) => card.question));
  const keep = (questions: string[]) => questions.filter((question) => inDeck.has(question));
  return {
    all: cards.map((card) => card.question),
    last: keep(lastMissed(results)),
    often: keep(oftenMissed(results.slice(0, 5))),
  };
};

/**
 * The quiz's first step: which cards (all of them, the ones missed in the last saved quiz, or the
 * ones missed in two of the last five) and how many, picked at random from them.
 */
const QuizSetup = ({
  cards,
  results,
  initial,
  onStart,
}: {
  cards: readonly Flashcard[];
  results: readonly QuizResult[];
  initial: QuizSetupChoice | null;
  onStart: (choice: QuizSetupChoice, questions: string[]) => void;
}) => {
  const t = useTranslate();
  const pools = useMemo(() => quizPools(cards, results), [cards, results]);
  const firstSource: QuizSource = initial && pools[initial.source].length > 0 ? initial.source : "all";
  const [source, setSource] = useState<QuizSource>(firstSource);
  const pool = pools[source];
  const counts = COUNTS.filter((count) => count < pool.length);
  const [count, setCount] = useState<number>(() => initial?.count ?? (pools[firstSource].length > 20 ? 20 : 0));
  const size = count > 0 && count < pool.length ? count : pool.length;
  const sources: { id: QuizSource; label: string }[] = [
    { id: "all", label: t("flashcards.setup.all", { count: String(pools.all.length) }) },
    { id: "last", label: t("flashcards.setup.missed-last", { count: String(pools.last.length) }) },
    { id: "often", label: t("flashcards.setup.missed-often", { count: String(pools.often.length) }) },
  ];
  const choice = "mu-focus rounded-mu-md border px-3 py-2 text-left mu-body text-mu-text disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div data-slot="flashcard-quiz-setup" className="flex flex-col gap-4">
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 mu-label text-mu-text">{t("flashcards.setup.which")}</legend>
        {sources.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={source === id}
            disabled={pools[id].length === 0}
            className={cn(
              choice,
              source === id ? "border-mu-primary bg-mu-hover" : "border-mu-line bg-mu-surface enabled:hover:bg-mu-hover",
            )}
            onClick={() => setSource(id)}
          >
            {label}
          </button>
        ))}
        {results.length === 0 && <p className="m-0 mu-caption text-mu-text-secondary">{t("flashcards.setup.saved-hint")}</p>}
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 mu-label text-mu-text">{t("flashcards.setup.how-many")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {[...counts, 0].map((option) => {
            const selected = option === 0 ? size === pool.length : option === size;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                className={cn(
                  choice,
                  "min-w-14 text-center",
                  selected ? "border-mu-primary bg-mu-hover" : "border-mu-line bg-mu-surface hover:bg-mu-hover",
                )}
                onClick={() => setCount(option)}
              >
                {option === 0 ? t("flashcards.setup.all-count", { count: String(pool.length) }) : option}
              </button>
            );
          })}
        </div>
      </fieldset>

      <Button
        variant="primary"
        className="self-end"
        disabled={pool.length === 0}
        onClick={() => onStart({ source, count }, shuffled(pool).slice(0, size))}
      >
        {t("flashcards.setup.start", { count: String(size) })}
      </Button>
    </div>
  );
};

interface RunProps {
  memoName: string;
  cards: QuizCard[];
  failed: boolean;
  canSave: boolean;
  /** Your last saved result on the whole deck, when this quiz is on the whole deck too. */
  previous?: QuizResult;
  onQuizMissed: (questions: string[]) => void;
  /** Back to the setup, for another quiz. */
  onRestart: () => void;
}

const QuizRun = ({ memoName, cards, failed, canSave, previous, onQuizMissed, onRestart }: RunProps) => {
  const t = useTranslate();
  const firstTurns = useMemo(() => quizTurns(cards), [cards]);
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
        canSave={canSave}
        previous={previous}
        onRestart={onRestart}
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
