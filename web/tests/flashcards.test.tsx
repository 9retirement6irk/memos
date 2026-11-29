import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FlashcardDeckView from "@/components/Flashcards/FlashcardDeckView";
import FlashcardQuiz, { quizTurns } from "@/components/Flashcards/FlashcardQuiz";
import { flashcardDeck, parseFlashcards, shuffled } from "@/lib/flashcards";

const mocks = vi.hoisted(() => ({
  user: undefined as { name: string } | undefined,
  textGeneration: false,
  fetchChoices: vi.fn(),
}));

vi.mock("@/utils/i18n", () => ({
  useTranslate: () => (key: string, values?: Record<string, string>) =>
    values
      ? `${key} ${Object.entries(values)
          .map(([name, value]) => `${name}=${value}`)
          .join(" ")}`
      : key,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => mocks.user }));
vi.mock("@/contexts/InstanceContext", () => ({
  useInstance: () => ({ profile: { aiFeatures: { tagSuggestions: mocks.textGeneration } } }),
}));
vi.mock("@/lib/flashcards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/flashcards")>()),
  fetchFlashcardChoices: mocks.fetchChoices,
}));

// A GZreader deck: folded sections, one nested, an unanswered one, and Q:/A: lines.
const DECK = `#flashcards
**Flashcards: Moby-Dick** · Loomings

<details>
<summary>Who tells the story?</summary>

Ishmael.

</details>

<details open>
<summary>What is a &lt;lay&gt;?</summary>

A sailor's share
of the voyage's profit.

<details>
<summary>Aside</summary>

Paid at the end.

</details>
</details>

<details>
<summary>Unanswered</summary>
</details>

Q: Who is the captain?
A: Ahab.
Q: Which ship?
A: The Pequod,
out of Nantucket.

Q: No answer here`;

const CARDS = [
  { question: "Who tells the story?", answer: "Ishmael." },
  { question: "Who is the captain?", answer: "Ahab." },
];

afterEach(() => {
  mocks.user = undefined;
  mocks.textGeneration = false;
  mocks.fetchChoices.mockReset();
  vi.restoreAllMocks();
});

describe("lib/flashcards", () => {
  it("reads the cards as the server does, and keeps the rest of the memo", () => {
    const { cards, rest } = parseFlashcards(DECK);
    expect(cards).toEqual([
      { question: "Who tells the story?", answer: "Ishmael." },
      {
        question: "What is a <lay>?",
        answer: "A sailor's share\nof the voyage's profit.\n\n<details>\n<summary>Aside</summary>\n\nPaid at the end.\n\n</details>",
      },
      { question: "Who is the captain?", answer: "Ahab." },
      { question: "Which ship?", answer: "The Pequod,\nout of Nantucket." },
    ]);
    expect(rest).toBe(
      "#flashcards\n**Flashcards: Moby-Dick** · Loomings\n\n<details>\n<summary>Unanswered</summary>\n</details>\n\nQ: No answer here",
    );
    expect(parseFlashcards(DECK.replace(/\n/g, "\r\n")).cards).toHaveLength(4);
  });

  it("makes a deck only of a #flashcards memo with cards", () => {
    expect(flashcardDeck(DECK, ["Flashcards"])?.cards).toHaveLength(4);
    expect(flashcardDeck(DECK, ["books"])).toBeNull();
    expect(flashcardDeck("#flashcards nothing yet", ["flashcards"])).toBeNull();
  });

  it("shuffles without losing or changing the items", () => {
    const items = [1, 2, 3, 4, 5];
    const out = shuffled(items, () => 0.5);
    expect([...out].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5]);
  });

  it("gives a choice card its answer among the options, and a hand-checked card none", () => {
    const [turn, other] = quizTurns(
      [
        { ...CARDS[0], wrong: ["Queequeg.", "Starbuck.", "Stubb."] },
        { ...CARDS[1], wrong: [] },
      ],
      () => 0,
    ).sort((a, b) => a.id - b.id);
    expect([...turn.options].sort()).toEqual(["Ishmael.", "Queequeg.", "Starbuck.", "Stubb."]);
    expect(other.options).toEqual([]);
  });
});

describe("<FlashcardDeckView />", () => {
  it("turns a card over and steps through the deck, round to the start", () => {
    render(<FlashcardDeckView memoName="memos/1" cards={CARDS} />);
    const card = () => screen.getByRole("button", { name: /flashcards\.card-of current=\d total=2\. flashcards\./ });

    expect(screen.getByText("Who tells the story?")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-flashcard-dot]")).toHaveLength(2);
    fireEvent.click(card());
    expect(screen.getByText("Ishmael.")).toBeInTheDocument();
    expect(card()).toHaveAttribute("data-flipped");

    fireEvent.click(screen.getByRole("button", { name: "flashcards.next" }));
    expect(screen.getByText("Who is the captain?")).toBeInTheDocument();
    expect(card()).not.toHaveAttribute("data-flipped");
    expect(document.querySelector("[data-flashcard-dot][data-current]")).toBe(document.querySelectorAll("[data-flashcard-dot]")[1]);

    fireEvent.click(screen.getByRole("button", { name: "flashcards.next" }));
    expect(screen.getByText("Who tells the story?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "flashcards.previous" }));
    expect(screen.getByText("Who is the captain?")).toBeInTheDocument();
  });

  it("counts a long deck instead of drawing dots", () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` }));
    render(<FlashcardDeckView memoName="memos/1" cards={many} />);
    expect(document.querySelectorAll("[data-flashcard-dot]")).toHaveLength(0);
    expect(screen.getByText("flashcards.card-of current=1 total=13")).toBeInTheDocument();
  });
});

describe("<FlashcardQuiz />", () => {
  it("asks multiple choice with the AI's wrong answers, and asks a missed card again", async () => {
    mocks.user = { name: "users/1" };
    mocks.textGeneration = true;
    mocks.fetchChoices.mockResolvedValue([
      { ...CARDS[0], wrong: ["Queequeg.", "Starbuck.", "Stubb."] },
      { ...CARDS[1], wrong: ["Flask.", "Fedallah.", "Bildad."] },
    ]);
    render(<FlashcardQuiz memoName="memos/1" cards={CARDS} open onOpenChange={vi.fn()} />);

    expect(screen.getByText("flashcards.preparing")).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll("[data-flashcard-option]")).toHaveLength(4));
    expect(mocks.fetchChoices).toHaveBeenCalledWith("memos/1", expect.any(AbortSignal));
    expect(screen.getByText("flashcards.ai-note")).toBeInTheDocument();

    const option = (text: string) => screen.getByRole("button", { name: (name) => name.startsWith(text) });
    const answerOf = () => (screen.queryByText("Who tells the story?") ? "Ishmael." : "Ahab.");
    const wrongOf = () => (screen.queryByText("Who tells the story?") ? "Queequeg." : "Flask.");

    // First card: wrong. Second: right. Then the first comes round again.
    fireEvent.click(option(wrongOf()));
    expect(option(wrongOf())).toHaveAttribute("data-state", "wrong");
    expect(option(answerOf())).toHaveAttribute("data-state", "right");
    expect(screen.getByRole("status")).toHaveTextContent("flashcards.wrong");
    const missed = answerOf();
    fireEvent.click(screen.getByRole("button", { name: "flashcards.continue" }));

    fireEvent.click(option(answerOf()));
    expect(screen.getByRole("status")).toHaveTextContent("flashcards.right");
    fireEvent.click(screen.getByRole("button", { name: "flashcards.continue" }));

    expect(screen.getByText("flashcards.card-of current=3 total=3")).toBeInTheDocument();
    expect(answerOf()).toBe(missed);
    fireEvent.click(option(answerOf()));
    fireEvent.click(screen.getByRole("button", { name: "flashcards.continue" }));

    expect(screen.getByText("flashcards.done right=1 total=2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "flashcards.restart" }));
    expect(document.querySelectorAll("[data-flashcard-option]")).toHaveLength(4);
  });

  it("checks by hand when text generation isn't set up", () => {
    render(<FlashcardQuiz memoName="memos/1" cards={CARDS} open onOpenChange={vi.fn()} />);
    expect(mocks.fetchChoices).not.toHaveBeenCalled();
    expect(screen.queryByText("flashcards.ai-note")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "flashcards.show-answer" }));
    fireEvent.click(screen.getByRole("button", { name: "flashcards.got-it" }));
    fireEvent.click(screen.getByRole("button", { name: "flashcards.show-answer" }));
    fireEvent.click(screen.getByRole("button", { name: "flashcards.again" }));
    // The missed card once more, then the count.
    fireEvent.click(screen.getByRole("button", { name: "flashcards.show-answer" }));
    fireEvent.click(screen.getByRole("button", { name: "flashcards.got-it" }));
    expect(screen.getByText("flashcards.done right=1 total=2")).toBeInTheDocument();
  });

  it("falls back to checking by hand when the AI fails", async () => {
    mocks.user = { name: "users/1" };
    mocks.textGeneration = true;
    mocks.fetchChoices.mockRejectedValue(new Error("unavailable"));
    render(<FlashcardQuiz memoName="memos/1" cards={CARDS} open onOpenChange={vi.fn()} />);
    expect(await screen.findByText("flashcards.choices-failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "flashcards.show-answer" })).toBeInTheDocument();
  });
});
