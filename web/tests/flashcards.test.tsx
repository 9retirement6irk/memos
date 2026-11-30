import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FlashcardDeckView from "@/components/Flashcards/FlashcardDeckView";
import FlashcardQuiz, { quizTurns } from "@/components/Flashcards/FlashcardQuiz";
import { flashcardDeck, oftenMissed, parseFlashcards, parseQuizResult, quizResultMarkdown, shuffled, splitAnswer } from "@/lib/flashcards";

const mocks = vi.hoisted(() => ({
  user: undefined as { name: string } | undefined,
  textGeneration: false,
  fetchChoices: vi.fn(),
  createMemo: vi.fn(),
  comments: [] as Array<{ creator: string; content: string }>,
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
vi.mock("@/hooks/useMemoQueries", () => ({
  useCreateMemo: () => ({ mutate: mocks.createMemo, isPending: false }),
  useMemoComments: () => ({ data: { memos: mocks.comments } }),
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
  { question: "Who tells the story?", answer: "Ishmael.", note: "He signs on in chapter one." },
  { question: "Who is the captain?", answer: "Ahab.", note: "" },
];

/** Starts the quiz from its setup with what it offers first: every card. */
const start = (count = 2) => fireEvent.click(screen.getByRole("button", { name: `flashcards.setup.start count=${count}` }));

afterEach(() => {
  mocks.user = undefined;
  mocks.textGeneration = false;
  mocks.fetchChoices.mockReset();
  mocks.createMemo.mockReset();
  mocks.comments = [];
  vi.restoreAllMocks();
});

describe("lib/flashcards", () => {
  it("reads the cards as the server does, and keeps the rest of the memo", () => {
    const { cards, rest } = parseFlashcards(DECK);
    expect(cards).toEqual([
      { question: "Who tells the story?", answer: "Ishmael.", note: "" },
      {
        question: "What is a <lay>?",
        answer: "A sailor's share\nof the voyage's profit.",
        note: "<details>\n<summary>Aside</summary>\n\nPaid at the end.\n\n</details>",
      },
      { question: "Who is the captain?", answer: "Ahab.", note: "" },
      { question: "Which ship?", answer: "The Pequod,\nout of Nantucket.", note: "" },
    ]);
    expect(rest).toBe(
      "#flashcards\n**Flashcards: Moby-Dick** · Loomings\n\n<details>\n<summary>Unanswered</summary>\n</details>\n\nQ: No answer here",
    );
    expect(parseFlashcards(DECK.replace(/\n/g, "\r\n")).cards).toHaveLength(4);
  });

  it("takes a callout as the card's note, else what follows the first paragraph", () => {
    expect(splitAnswer("51\n\n> [!NOTE]\n> AH = 51, ESP = 50.")).toEqual({ answer: "51", note: "AH = 51, ESP = 50.", noteKind: "note" });
    expect(splitAnswer("First\n\nsecond\n\n> [!tip] Remember\n> both")).toEqual({
      answer: "First\n\nsecond",
      note: "Remember\nboth",
      noteKind: "tip",
    });
    expect(splitAnswer("> [!NOTE]\n> only a note")).toEqual({ answer: "only a note", note: "" });
    expect(splitAnswer("Ishmael.\n\nThe narrator.\n\nAnd more.")).toEqual({ answer: "Ishmael.", note: "The narrator.\n\nAnd more." });
    const folded = "<details>\n<summary>x</summary>\n\n> [!NOTE]\n> inside\n\n</details>";
    expect(splitAnswer(folded)).toEqual({ answer: folded, note: "" });
    expect(parseFlashcards("<details>\n<summary>AH?</summary>\n\n51\n\n> [!NOTE]\n> ESP = 50.\n\n</details>").cards).toEqual([
      { question: "AH?", answer: "51", note: "ESP = 50.", noteKind: "note" },
    ]);
  });

  it("writes a result as a comment and reads it back", () => {
    const markdown = quizResultMarkdown(
      {
        right: 46,
        total: 59,
        seconds: 460,
        missed: [{ question: "Which <AH> number?", answer: "51", note: "", picked: "50" }],
      },
      { quiz: "Quiz", missed: "Missed 1" },
    );
    expect(markdown.split("\n")[0]).toBe("**Quiz · 46/59** (78%) · 7:40");
    expect(markdown).toContain("- Which &lt;AH&gt; number?\n  ~~50~~ → 51");
    expect(parseQuizResult(markdown)).toEqual({ right: 46, total: 59, seconds: 460, missed: ["Which <AH> number?"] });
    expect(parseQuizResult("Great deck!")).toBeNull();
    const result = (missed: string[]) => ({ right: 0, total: 3, seconds: 1, missed });
    expect(oftenMissed([result(["a", "b"]), result(["a"]), result(["c"])])).toEqual(["a"]);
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

  it("shows a card's note on its back", () => {
    render(<FlashcardDeckView memoName="memos/1" cards={CARDS} />);
    expect(screen.queryByText("He signs on in chapter one.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /flashcards\.question/ }));
    expect(screen.getByText("He signs on in chapter one.")).toBeInTheDocument();
    expect(document.querySelector("[data-flashcard-note]")).toHaveAttribute("data-flashcard-note", "note");
  });

  it("shows your saved results and offers the cards you missed in the quiz's setup", () => {
    mocks.user = { name: "users/1" };
    const saved = (right: number, missed: string[]) =>
      quizResultMarkdown(
        { right, total: 2, seconds: 30, missed: missed.map((question) => ({ question, answer: "", note: "" })) },
        { quiz: "Quiz", missed: "Missed" },
      );
    mocks.comments = [
      { creator: "users/1", content: saved(1, ["Who is the captain?"]) },
      { creator: "users/1", content: saved(0, ["Who is the captain?", "Who tells the story?"]) },
      { creator: "users/2", content: saved(2, []) },
      { creator: "users/1", content: "Nice deck" },
    ];
    render(<FlashcardDeckView memoName="memos/1" cards={CARDS} />);
    expect(screen.getByText(/flashcards\.last-quiz right=1 total=2/)).toBeInTheDocument();
    expect(screen.getByText(/flashcards\.history count=2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "flashcards.quiz" }));
    expect(screen.getByRole("button", { name: "flashcards.setup.missed-last count=1" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "flashcards.setup.missed-often count=1" }));
    start(1);
    expect(screen.getByText("flashcards.card-of current=1 total=1")).toBeInTheDocument();
    expect(screen.getAllByText("Who is the captain?").length).toBeGreaterThan(0);
  });

  it("quizzes on some of the cards, chosen at random, and asks the AI only about those", async () => {
    mocks.user = { name: "users/1" };
    mocks.textGeneration = true;
    mocks.fetchChoices.mockResolvedValue([]);
    const many = Array.from({ length: 30 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}`, note: "" }));
    render(<FlashcardQuiz memoName="memos/1" cards={many} open onOpenChange={vi.fn()} />);
    // More than 20 cards starts at 20; 10 and all 30 are offered too.
    expect(screen.getByRole("button", { name: "20" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "flashcards.setup.missed-last count=0" })).toBeDisabled();
    expect(screen.getByText("flashcards.setup.saved-hint")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    start(10);
    const questions = mocks.fetchChoices.mock.calls[0][2] as string[];
    expect(questions).toHaveLength(10);
    expect(new Set(questions).size).toBe(10);
    await waitFor(() => expect(screen.getByText("flashcards.card-of current=1 total=10")).toBeInTheDocument());
  });

  it("counts a long deck instead of drawing dots", () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}`, note: "" }));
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
    expect(mocks.fetchChoices).not.toHaveBeenCalled();
    start();

    expect(screen.getByText("flashcards.preparing")).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll("[data-flashcard-option]")).toHaveLength(4));
    expect(mocks.fetchChoices).toHaveBeenCalledWith("memos/1", expect.any(AbortSignal), undefined);
    expect(screen.getByText("flashcards.ai-note")).toBeInTheDocument();

    const option = (text: string) => screen.getByRole("button", { name: (name) => name.startsWith(text) });
    const answerOf = () => (screen.queryByText("Who tells the story?") ? "Ishmael." : "Ahab.");
    const wrongOf = () => (screen.queryByText("Who tells the story?") ? "Queequeg." : "Flask.");

    // First card: wrong. Second: right. Then the first comes round again.
    expect(screen.queryByText("He signs on in chapter one.")).not.toBeInTheDocument();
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
    // The missed card, with what you picked and the right answer.
    const missedItem = document.querySelector("[data-flashcard-missed]");
    expect(missedItem).toHaveTextContent(missed);
    expect(missedItem?.querySelector("s")).toHaveTextContent(missed === "Ishmael." ? "Queequeg." : "Flask.");

    fireEvent.click(screen.getByRole("button", { name: "flashcards.save" }));
    expect(mocks.createMemo).toHaveBeenCalledWith(
      expect.objectContaining({
        parent: "memos/1",
        memo: expect.objectContaining({ content: expect.stringMatching(/^\*\*flashcards\.quiz · 1\/2\*\* \(50%\)/) }),
      }),
      expect.anything(),
    );

    fireEvent.click(screen.getByRole("button", { name: "flashcards.quiz-missed count=1" }));
    expect(screen.getByText("flashcards.card-of current=1 total=1")).toBeInTheDocument();
    fireEvent.click(option(answerOf()));
    fireEvent.click(screen.getByRole("button", { name: "flashcards.continue" }));
    expect(screen.getByText("flashcards.done right=1 total=1")).toBeInTheDocument();
    // A quiz on the missed cards can be saved too, so the next "missed last time" is what's still wrong.
    expect(screen.getByRole("button", { name: "flashcards.save" })).toBeInTheDocument();
    // Quiz again goes back to the setup.
    fireEvent.click(screen.getByRole("button", { name: "flashcards.restart" }));
    expect(screen.getByRole("button", { name: "flashcards.setup.start count=2" })).toBeInTheDocument();
  });

  it("checks by hand when text generation isn't set up", () => {
    render(<FlashcardQuiz memoName="memos/1" cards={CARDS} open onOpenChange={vi.fn()} />);
    start();
    expect(mocks.fetchChoices).not.toHaveBeenCalled();
    expect(screen.queryByText("flashcards.ai-note")).not.toBeInTheDocument();

    const answerOne = () => {
      fireEvent.click(screen.getByRole("button", { name: "flashcards.show-answer" }));
      // The first card's note shows with its answer.
      if (screen.queryByText("Who tells the story?")) expect(screen.getByText("He signs on in chapter one.")).toBeInTheDocument();
    };
    answerOne();
    fireEvent.click(screen.getByRole("button", { name: "flashcards.got-it" }));
    answerOne();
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
    start();
    expect(await screen.findByText("flashcards.choices-failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "flashcards.show-answer" })).toBeInTheDocument();
  });

  it("asks for every right answer of a question with several, from the card's own choices", () => {
    const cards = [{ question: "Which are block ciphers?", answer: "AES, DES", answers: ["AES", "DES"], choices: ["RC4"], note: "" }];
    render(<FlashcardQuiz memoName="memos/1" cards={cards} open onOpenChange={vi.fn()} />);
    start(1);
    expect(mocks.fetchChoices).not.toHaveBeenCalled();
    expect(screen.getByText("flashcards.choose-all count=2")).toBeInTheDocument();
    expect(screen.queryByText("flashcards.ai-note")).not.toBeInTheDocument();
    const check = screen.getByRole("button", { name: "flashcards.check" });
    expect(check).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^AES/ }));
    fireEvent.click(screen.getByRole("button", { name: /^DES/ }));
    expect(screen.getByRole("button", { name: /^DES/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(check);
    expect(screen.getByRole("status")).toHaveTextContent("flashcards.right");
    expect(screen.getByRole("button", { name: /^RC4/ })).not.toHaveAttribute("data-state");
    fireEvent.click(screen.getByRole("button", { name: "flashcards.continue" }));
    expect(screen.getByText("flashcards.done right=1 total=1")).toBeInTheDocument();
  });
});
