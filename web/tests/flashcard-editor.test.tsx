import { act, fireEvent, render, screen } from "@testing-library/react";
import { Editor, parseMarkdown, SLASH_ITEM_IDS, serializeMarkdown } from "@usememos/editor";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cardMarkdown,
  cardTitles,
  deckHeaderMarkdown,
  emptyCard,
  isDeckMarkdown,
  readCard,
  readDeckHeader,
} from "@/components/Flashcards/editor/cardModel";
import { flashcardCards } from "@/components/Flashcards/editor/cardView";
import FlashcardCardEditor from "@/components/Flashcards/editor/FlashcardCardEditor";
import { takeCardFocus } from "@/components/Flashcards/editor/focus";
import { BUILT_IN_SLASH_ITEMS, insertFlashcard, matchesQuery } from "@/components/Flashcards/editor/slashMenu";
import { readChoices } from "@/lib/flashcards";
import { MEMO_MARKDOWN } from "@/lib/memo-ast";

vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));

const DECK = `#flashcards #wgu
**Flashcards: Crypto** · Part 1

<details>
<summary>Which IP protocol number indicates AH?</summary>

- [x] 51
- [ ] 50

> [!NOTE]
> AH = 51, ESP = 50.

</details>

<details>
<summary>Which cipher is used with WEP?</summary>

RC4

</details>`;

let editor: Editor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = "";
});

const create = (content: string) => {
  const element = document.createElement("div");
  document.body.appendChild(element);
  editor = new Editor({ element, content, markdown: MEMO_MARKDOWN, slashMenu: false, extensions: [flashcardCards()] });
  return editor;
};

const blocksOf = (markdown: string) => parseMarkdown(markdown, MEMO_MARKDOWN).blocks;

describe("the composer's slash menu", () => {
  it("copies every item of the editor's own menu, so a new one isn't missed", () => {
    // When @usememos/editor adds a slash item, add it to BUILT_IN_SLASH_ITEMS (Flashcards/editor/slashMenu).
    expect(BUILT_IN_SLASH_ITEMS.map((item) => item.id)).toEqual([...SLASH_ITEM_IDS]);
  });

  it("finds items by their label or other words, as the editor does", () => {
    expect(matchesQuery("Multiple-choice question", ["quiz"], "quiz")).toBe(true);
    expect(matchesQuery("Flashcard", [], "flash card")).toBe(true);
    expect(matchesQuery("Heading 1", ["h1"], "table")).toBe(false);
  });

  it("can draw a block again through the editor, which the card view relies on", () => {
    expect(typeof (Editor.prototype as unknown as { renderBlocksAgain?: unknown }).renderBlocksAgain).toBe("function");
  });

  const labels = { section: "Flashcards", flashcard: "Flashcard", question: "Question", deck: "Deck", deckTitle: "Untitled deck" };
  const stateOf = (markdown: string) => {
    const doc = parseMarkdown(markdown, MEMO_MARKDOWN);
    const last = doc.blocks[doc.blocks.length - 1];
    return { doc, selection: { anchor: { blockId: last.id, offset: 0 }, focus: { blockId: last.id, offset: 0 } }, storedMarks: null };
  };

  it("inserts a card with the #flashcards tag when the memo has none, and focuses its question", () => {
    const next = insertFlashcard(stateOf("Notes\n\n"), "flashcard", labels, false);
    const markdown = serializeMarkdown(next.doc, MEMO_MARKDOWN);
    expect(markdown).toContain("Notes\n\n#flashcards\n\n<details>\n<summary></summary>\n\n</details>");
    expect(takeCardFocus(cardTitles(next.doc.blocks)[0])).toBe("question");
  });

  it("inserts a multiple-choice question with a right answer and two wrong ones", () => {
    const next = insertFlashcard(stateOf("#flashcards\n\n"), "question", labels, true);
    expect(serializeMarkdown(next.doc, MEMO_MARKDOWN)).toContain("- [x]\n- [ ]\n- [ ]");
    expect(serializeMarkdown(next.doc, MEMO_MARKDOWN).match(/#flashcards/g)).toHaveLength(1);
  });

  it("starts a deck with its heading, focusing the title", () => {
    const next = insertFlashcard(stateOf("Draft"), "deck", labels, false);
    const markdown = serializeMarkdown(next.doc, MEMO_MARKDOWN);
    expect(markdown).toMatch(/^Draft\n\n#flashcards\n\*\*Flashcards: Untitled deck\*\*\n\n<details>/);
    expect(takeCardFocus(next.doc.blocks[1].id)).toBe("deck-title");
  });
});

describe("the card model", () => {
  it("reads a deck's cards and heading from the editor's blocks", () => {
    const blocks = blocksOf(DECK);
    expect(isDeckMarkdown(DECK)).toBe(true);
    expect(isDeckMarkdown("#flashcardsx")).toBe(false);
    const titles = cardTitles(blocks);
    expect(titles).toHaveLength(2);
    const first = readCard(
      blocks,
      blocks.findIndex((block) => block.id === titles[0]),
    );
    expect(first).toEqual({
      question: "Which IP protocol number indicates AH?",
      answer: "",
      options: [
        { text: "51", right: true },
        { text: "50", right: false },
      ],
      note: "AH = 51, ESP = 50.",
      noteKind: "note",
    });
    expect(
      readCard(
        blocks,
        blocks.findIndex((block) => block.id === titles[1]),
      ),
    ).toMatchObject({ answer: "RC4", options: null, note: "" });
    expect(readDeckHeader(blocks[0])).toEqual({ title: "Crypto", subtitle: "Part 1", other: "#flashcards #wgu" });
  });

  it("writes a card back as the Markdown GZreader reads", () => {
    expect(
      cardMarkdown({
        question: "Which are <block> ciphers?",
        answer: "",
        options: [
          { text: "AES", right: true },
          { text: "DES", right: true },
          { text: "RC4", right: false },
        ],
        note: "Both encrypt\nfixed-size blocks.",
        noteKind: "tip",
      }),
    ).toBe(
      "<details>\n<summary>Which are &lt;block&gt; ciphers?</summary>\n\n- [x] AES\n- [x] DES\n- [ ] RC4\n\n> [!TIP]\n> Both encrypt\n> fixed-size blocks.\n\n</details>",
    );
    expect(cardMarkdown(emptyCard())).toBe("<details>\n<summary></summary>\n\n</details>");
    expect(deckHeaderMarkdown({ title: "Crypto", subtitle: "", other: "#flashcards" })).toBe("#flashcards\n**Flashcards: Crypto**");
  });

  it("reads several ticked items as a question with several right answers", () => {
    expect(readChoices("- [x] AES\n- [x] DES\n- [ ] RC4")).toEqual({ answer: "AES, DES", choices: ["RC4"], answers: ["AES", "DES"] });
    expect(readChoices("- [x] 51\n- [ ] 50")).toEqual({ answer: "51", choices: ["50"] });
    expect(readChoices("- [x] 51\n- [x] 50")).toBeNull();
  });
});

describe("<FlashcardCardEditor />", () => {
  const titleOf = (instance: Editor, index: number) => cardTitles(instance.state.doc.blocks)[index];

  it("writes a changed question and answer back when the field is left", () => {
    const instance = create(DECK);
    render(<FlashcardCardEditor editor={instance} titleId={titleOf(instance, 1)} />);
    const question = screen.getByRole("textbox", { name: "flashcards.question" });
    fireEvent.change(question, { target: { value: "Which stream cipher did WEP use?" } });
    fireEvent.blur(question);
    const answer = screen.getByRole("textbox", { name: "flashcards.answer" });
    fireEvent.change(answer, { target: { value: "RC4\n\nA stream cipher." } });
    fireEvent.blur(answer);
    expect(instance.getMarkdown()).toContain(
      "<summary>Which stream cipher did WEP use?</summary>\n\nRC4\n\nA stream cipher.\n\n</details>",
    );
  });

  it("ticks more than one right answer, but never none", () => {
    const instance = create(DECK);
    render(<FlashcardCardEditor editor={instance} titleId={titleOf(instance, 0)} />);
    const ticks = screen.getAllByRole("checkbox", { name: "flashcards.editor.mark-right" });
    fireEvent.click(ticks[1]);
    expect(instance.getMarkdown()).toContain("- [x] 51\n- [x] 50");
    fireEvent.click(ticks[0]);
    fireEvent.click(screen.getAllByRole("checkbox", { name: "flashcards.editor.mark-right" })[1]);
    expect(instance.getMarkdown()).toContain("- [ ] 51\n- [x] 50");
  });

  it("switches between a flashcard and multiple choice, and adds a card after it", () => {
    const instance = create(DECK);
    render(<FlashcardCardEditor editor={instance} titleId={titleOf(instance, 1)} />);
    fireEvent.click(screen.getByRole("button", { name: "flashcards.editor.multiple-choice" }));
    expect(instance.getMarkdown()).toContain("<summary>Which cipher is used with WEP?</summary>\n\n- [x] RC4\n- [ ]\n- [ ]");
    fireEvent.click(screen.getByRole("button", { name: "flashcards.editor.card" }));
    expect(instance.getMarkdown()).toContain("<summary>Which cipher is used with WEP?</summary>\n\nRC4\n\n</details>");
    act(() => fireEvent.click(screen.getByRole("button", { name: "flashcards.editor.add-question" })));
    expect(cardTitles(instance.state.doc.blocks)).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "flashcards.editor.delete" }));
    expect(cardTitles(instance.state.doc.blocks)).toHaveLength(2);
    expect(instance.getMarkdown()).not.toContain("Which cipher is used with WEP?");
  });
});
