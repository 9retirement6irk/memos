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
  answer: string;
}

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
      if (question && answer) cards.push({ question, answer });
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
      if (question[1].trim() && answer) cards.push({ question: question[1].trim(), answer });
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
export const fetchFlashcardChoices = async (memoName: string, signal?: AbortSignal): Promise<QuizCard[]> => {
  const response = await apiJSON<{ cards: QuizCard[] }>("/api/flashcards/choices", {
    method: "POST",
    body: JSON.stringify({ memo: memoName }),
    signal,
  });
  return (response.cards ?? []).map((card) => ({ ...card, wrong: Array.isArray(card.wrong) ? card.wrong : [] }));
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
