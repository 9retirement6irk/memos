/**
 * Flashcard decks: memos tagged #flashcards, as GZreader writes them (one folded section per card,
 * its `<summary>` the question and the rest of the section the answer), or with "Q:" and "A:"
 * lines. The memo view draws such a memo as a deck of cards (components/Flashcards) and quizzes
 * on it. The Markdown is never changed: stock Memos shows the cards as folded sections.
 *
 * server/api/flashcards.go reads the cards the same way, for the quiz's wrong answers.
 */
import { apiJSON } from "./journal/api";

/** The tag that makes a memo a deck. */
export const FLASHCARD_TAG = "flashcards";

export interface Flashcard {
  question: string;
  /** The answer itself: what the quiz offers among its choices. */
  answer: string;
  /** What explains the answer, shown once it has been answered: a callout, else what follows the first paragraph. */
  note: string;
  /** The note's callout kind (note, tip, important, warning, caution); none when the note is plain paragraphs. */
  noteKind?: CalloutKind;
  /**
   * Wrong answers written into the card: its answer is a task list with the right answer ticked
   * (`- [x] 51`) and the wrong ones not (`- [ ] 50`). The quiz offers these instead of asking the AI.
   */
  choices?: string[];
  /**
   * Every right answer of a question with more than one (several items ticked): the quiz asks for
   * all of them. `answer` then lists them for reading.
   */
  answers?: string[];
}

export type CalloutKind = "note" | "tip" | "important" | "warning" | "caution";

export interface FlashcardDeck {
  cards: Flashcard[];
  /** The memo's text without its cards: its heading and anything else, shown above the deck. */
  rest: string;
}

const DETAILS_OPEN = /^\s*<details(\s[^>]*)?>\s*$/;
const DETAILS_CLOSE = /^\s*<\/details>\s*$/;
const SUMMARY = /^\s*<summary>(.*?)<\/summary>\s*$/;
const QUESTION = /^\s*Q:\s*(.*)$/;
const ANSWER = /^\s*A:\s*(.*)$/;

/** A GitHub-style callout's first line, as Memos draws one: `> [!NOTE]`, with an optional title after it. */
const CALLOUT_START = /^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][+-]?\s*(.*)$/i;
const QUOTED = /^\s*>\s?(.*)$/;

/**
 * A card's answer and its note. A callout in the answer (`> [!NOTE]`, or TIP, IMPORTANT, WARNING,
 * CAUTION) is the note and the rest the answer. Without one, the first paragraph is the answer and
 * what follows it the note. A callout or paragraph inside a section folded in the answer stays put.
 */
export const splitAnswer = (text: string): { answer: string; note: string; noteKind?: CalloutKind } => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  const notes: string[] = [];
  let kind: CalloutKind | undefined;
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const start = depth === 0 ? CALLOUT_START.exec(lines[i]) : null;
    if (start) {
      const body = start[2].trim() ? [start[2].trim()] : [];
      for (; i + 1 < lines.length && QUOTED.test(lines[i + 1]); i++) body.push(QUOTED.exec(lines[i + 1])?.[1] ?? "");
      const note = body.join("\n").trim();
      if (note) notes.push(note);
      kind ??= start[1].toLowerCase() as CalloutKind;
      continue;
    }
    if (DETAILS_OPEN.test(lines[i])) depth++;
    else if (DETAILS_CLOSE.test(lines[i])) depth = Math.max(0, depth - 1);
    kept.push(lines[i]);
  }
  const tidy = (part: string) => part.replace(/\n{3,}/g, "\n\n").trim();
  if (notes.length > 0) {
    const answer = tidy(kept.join("\n"));
    return answer ? { answer, note: notes.join("\n\n"), noteKind: kind } : { answer: notes.join("\n\n"), note: "" };
  }
  // No callout: the first paragraph, at the top level, is the answer.
  depth = 0;
  for (let i = 0; i < lines.length; i++) {
    if (DETAILS_OPEN.test(lines[i])) depth++;
    else if (DETAILS_CLOSE.test(lines[i])) depth = Math.max(0, depth - 1);
    else if (depth === 0 && lines[i].trim() === "" && lines.slice(0, i).some((line) => line.trim() !== "")) {
      return { answer: tidy(lines.slice(0, i).join("\n")), note: tidy(lines.slice(i + 1).join("\n")) };
    }
  }
  return { answer: tidy(text), note: "" };
};

const TASK_ITEM = /^\s*[-*+]\s+\[([ xX])\]\s+(.*\S)\s*$/;

/**
 * A multiple-choice card's right answers and wrong ones: an answer that is only a task list, with
 * at least one item ticked (a right answer) and at least one not. Anything else is an ordinary answer.
 */
export const readChoices = (answer: string): { answer: string; choices: string[]; answers?: string[] } | null => {
  const lines = answer.split("\n").filter((line) => line.trim() !== "");
  const items = lines.map((line) => TASK_ITEM.exec(line));
  if (lines.length < 2 || items.some((item) => !item)) return null;
  const right = items.filter((item) => item?.[1] !== " ").map((item) => item?.[2] ?? "");
  const wrong = items.filter((item) => item?.[1] === " ").map((item) => item?.[2] ?? "");
  if (right.length === 0 || wrong.length === 0) return null;
  return right.length === 1 ? { answer: right[0], choices: wrong } : { answer: right.join(", "), choices: wrong, answers: right };
};

/** A card from its question and the text of its answer, with the note and any written choices taken out. */
const makeCard = (question: string, text: string): Flashcard => {
  const split = splitAnswer(text);
  const choices = readChoices(split.answer);
  return choices ? { question, ...split, ...choices } : { question, ...split };
};

const unescapeHtml = (text: string): string =>
  text.replace(
    /&(lt|gt|quot|#39|apos|amp);/g,
    (_, entity: string) => ({ lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", amp: "&" })[entity] ?? "",
  );

/** The cards in a memo's Markdown, and its text without them. */
export const parseFlashcards = (content: string): FlashcardDeck => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const cards: Flashcard[] = [];
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const summary = DETAILS_OPEN.test(line) && i + 1 < lines.length ? SUMMARY.exec(lines[i + 1]) : null;
    if (summary) {
      // The answer runs to the </details> that closes this section; one folded inside it is part of it.
      let depth = 1;
      let end = lines.length;
      for (let j = i + 2; j < lines.length; j++) {
        if (DETAILS_OPEN.test(lines[j])) depth++;
        else if (DETAILS_CLOSE.test(lines[j]) && --depth === 0) {
          end = j;
          break;
        }
      }
      const question = unescapeHtml(summary[1]).trim();
      const answer = lines
        .slice(i + 2, end)
        .join("\n")
        .trim();
      if (question && answer) cards.push(makeCard(question, answer));
      else kept.push(...lines.slice(i, end + 1));
      i = end;
      continue;
    }
    const question = QUESTION.exec(line);
    const answerStart = question && i + 1 < lines.length ? ANSWER.exec(lines[i + 1]) : null;
    if (question && answerStart) {
      const parts = [answerStart[1]];
      let j = i + 2;
      for (; j < lines.length && lines[j].trim() !== "" && !QUESTION.test(lines[j]); j++) parts.push(lines[j]);
      const answer = parts.join("\n").trim();
      if (question[1].trim() && answer) cards.push(makeCard(question[1].trim(), answer));
      else kept.push(...lines.slice(i, j));
      i = j - 1;
      continue;
    }
    kept.push(line);
  }
  // Blank lines left where the cards were fold into one.
  const rest = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { cards, rest };
};

/** The memo as a deck when it is tagged #flashcards and has at least one card, else null. */
export const flashcardDeck = (content: string, tags: readonly string[]): FlashcardDeck | null => {
  if (!tags.some((tag) => tag.toLowerCase() === FLASHCARD_TAG)) return null;
  const deck = parseFlashcards(content);
  return deck.cards.length > 0 ? deck : null;
};

/** A card in a quiz: its question, right answer, and the AI's wrong answers (none: checked by hand). */
export interface QuizCard extends Flashcard {
  wrong: string[];
}

/** The deck's cards with wrong answers written by the instance's text generation provider (the fork's `/api/flashcards/choices`). */
export const fetchFlashcardChoices = async (memoName: string, signal?: AbortSignal, questions?: readonly string[]): Promise<QuizCard[]> => {
  const response = await apiJSON<{ cards: QuizCard[] }>("/api/flashcards/choices", {
    method: "POST",
    body: JSON.stringify(questions ? { memo: memoName, questions } : { memo: memoName }),
    signal,
  });
  return (response.cards ?? []).map((card) => ({ ...card, note: card.note ?? "", wrong: Array.isArray(card.wrong) ? card.wrong : [] }));
};

/** The items in a random order (Fisher–Yates), leaving the list as it was. */
export const shuffled = <T>(items: readonly T[], random: () => number = Math.random): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** A card the quiz asked and you missed the first time: what you picked, if it was multiple choice. */
export interface MissedCard extends Flashcard {
  picked?: string;
}

/** A quiz's result, as kept in a comment on the deck. */
export interface QuizResult {
  right: number;
  total: number;
  /** Seconds the quiz took. */
  seconds: number;
  /** The questions missed the first time. */
  missed: string[];
  /** When it was saved (the comment's time), when read back. */
  date?: Date;
}

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** "7:40": a quiz's length in minutes and seconds. */
export const formatQuizTime = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

/**
 * A quiz's result as the Markdown of a comment on the deck: a bold first line with the score
 * ("**Quiz · 46/59** (78%) · 7:40"), and the questions missed in a folded section, each with your
 * answer and the right one. Stock Memos shows it as an ordinary comment.
 */
export const quizResultMarkdown = (
  result: { right: number; total: number; seconds: number; missed: MissedCard[] },
  labels: { quiz: string; missed: string },
): string => {
  const percent = result.total > 0 ? Math.round((result.right / result.total) * 100) : 0;
  const lines = [`**${escapeHtml(labels.quiz)} · ${result.right}/${result.total}** (${percent}%) · ${formatQuizTime(result.seconds)}`];
  if (result.missed.length > 0) {
    lines.push("", "<details>", `<summary>${escapeHtml(labels.missed)}</summary>`, "");
    for (const card of result.missed) {
      lines.push(`- ${escapeHtml(card.question.replace(/\s+/g, " "))}`);
      const answer = escapeHtml(card.answer.replace(/\s+/g, " "));
      lines.push(`  ${card.picked ? `~~${escapeHtml(card.picked.replace(/\s+/g, " "))}~~ → ${answer}` : answer}`);
    }
    lines.push("", "</details>");
  }
  return lines.join("\n");
};

const RESULT_LINE = /^\*\*[^*\n]* · (\d+)\/(\d+)\*\* \(\d+%\) · (\d+):(\d{2})\s*$/;
const MISSED_LINE = /^- (.+)$/;

/** A comment's quiz result, if it is one (`quizResultMarkdown`), else null. */
export const parseQuizResult = (content: string): QuizResult | null => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const score = RESULT_LINE.exec(lines[0] ?? "");
  if (!score) return null;
  const missed = lines
    .slice(1)
    .map((line) => MISSED_LINE.exec(line)?.[1])
    .filter((question): question is string => Boolean(question))
    .map((question) => unescapeHtml(question).trim());
  return {
    right: Number(score[1]),
    total: Number(score[2]),
    seconds: Number(score[3]) * 60 + Number(score[4]),
    missed,
  };
};

/** The questions missed in the newest of the `results` given (newest first). */
export const lastMissed = (results: readonly QuizResult[]): string[] => [...new Set(results[0]?.missed ?? [])];

/** The questions missed in at least `times` of the `results` given (newest first), to quiz on again. */
export const oftenMissed = (results: readonly QuizResult[], times = 2): string[] => {
  const counts = new Map<string, number>();
  for (const result of results) for (const question of new Set(result.missed)) counts.set(question, (counts.get(question) ?? 0) + 1);
  return [...counts].filter(([, count]) => count >= times).map(([question]) => question);
};
