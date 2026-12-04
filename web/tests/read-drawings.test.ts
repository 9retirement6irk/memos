import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasBlockFor, textBlock } from "@/components/TextExtraction/memoBlock";
import { drawingsOf, type ReadDrawingsTools, readDrawingsOf } from "@/components/TextExtraction/readDrawings";
import type { DrawingRead } from "@/lib/drawingText";
import { JournalApiError } from "@/lib/journal/api";
import { type Attachment, AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { type Memo, MemoSchema } from "@/types/proto/api/memo_service_pb";

const file = (id: string, filename: string, type = "image/png"): Attachment =>
  create(AttachmentSchema, { name: `attachments/${id}`, filename, type, memo: "memos/list" });

const LIST = file("list", "drawing-20261126-101500.canvas.png");
const TREE = file("tree", "drawing-20261126-110000.canvas.png");
const PHOTO = file("photo", "IMG_0545.png");
const PDF = file("pdf", "form.pdf", "application/pdf");
const MARKUP = file("markup", "form.pdf.p1.canvas.png");

const memoWith = (content: string, ...attachments: Attachment[]): Memo => create(MemoSchema, { name: "memos/list", content, attachments });

const read = (again: string[] = []): DrawingRead => ({ memo: "memos/list", again, waits: 0, notBefore: 0 });

/** What each drawing "says", by attachment name; an Error is thrown in its place. */
const tools = (memo: Memo | undefined, says: Record<string, string | Error>) => {
  const state = { memo, saved: [] as string[], asked: [] as string[] };
  const made: ReadDrawingsTools = {
    isQueued: () => false,
    getMemo: async () => state.memo,
    saveContent: async (_name, content) => {
      state.saved.push(content);
      if (state.memo) state.memo = { ...state.memo, content };
    },
    prepare: async () => [{ kind: "image", image: { mediaType: "image/png", data: "AAAA" } }],
    extract: async (attachment) => {
      state.asked.push(attachment);
      const said = says[attachment];
      if (said instanceof Error) throw said;
      return { text: said ?? "", pages: [said ?? ""], truncated: false };
    },
    title: (filename) => `Text from ${filename}`,
  };
  return { state, made };
};

const signal = new AbortController().signal;

describe("reading a memo's drawings into it", () => {
  beforeEach(() => localStorage.clear());

  it("counts drawings only: not photos, and not the writing on a PDF's pages", () => {
    expect(drawingsOf([LIST, PHOTO, PDF, MARKUP, TREE]).map((attachment) => attachment.name)).toEqual([
      "attachments/list",
      "attachments/tree",
    ]);
  });

  it("adds each drawing's handwriting under the memo's text", async () => {
    const { state, made } = tools(memoWith("#christmas", LIST, PHOTO, TREE), {
      "attachments/list": "Christmas Lists\nKim - Snowman",
      "attachments/tree": "Star on top",
    });
    expect(await readDrawingsOf(read(), made, signal)).toEqual({ kind: "done", read: 2, failed: 0 });
    expect(state.asked).toEqual(["attachments/list", "attachments/tree"]);
    expect(state.saved).toHaveLength(1);
    expect(state.saved[0].startsWith("#christmas\n\n<details>")).toBe(true);
    expect(state.saved[0]).toContain("Kim - Snowman");
    expect(hasBlockFor(state.saved[0], TREE.filename)).toBe(true);

    // Read already: nothing is sent or saved again.
    expect(await readDrawingsOf(read(), made, signal)).toEqual({ kind: "done", read: 0, failed: 0 });
    expect(state.asked).toHaveLength(2);
    expect(state.saved).toHaveLength(1);
  });

  it("reads an edited drawing again and replaces its text", async () => {
    const before = `#christmas\n\n${textBlock(`Text from ${LIST.filename}`, "Kim - Snowman")}\n`;
    const { state, made } = tools(memoWith(before, LIST), { "attachments/list": "Kim - Snowman, Nutcracker" });
    expect(await readDrawingsOf(read(["attachments/list"]), made, signal)).toEqual({ kind: "done", read: 1, failed: 0 });
    expect(state.saved[0]).toContain("Nutcracker");
    expect(state.saved[0].match(/<details>/g)).toHaveLength(1);
  });

  it("keeps what was written in the memo while the drawing was being read", async () => {
    const { state, made } = tools(memoWith("first thoughts", LIST), { "attachments/list": "Kim - Snowman" });
    const extract = made.extract;
    made.extract = async (...args) => {
      if (state.memo) state.memo = { ...state.memo, content: "first thoughts, and more" };
      return extract(...args);
    };
    await readDrawingsOf(read(), made, signal);
    expect(state.saved[0].startsWith("first thoughts, and more\n\n<details>")).toBe(true);
  });

  it("remembers a drawing with no writing in it, so it isn't sent again", async () => {
    const { state, made } = tools(memoWith("", LIST), { "attachments/list": "  " });
    expect(await readDrawingsOf(read(), made, signal)).toEqual({ kind: "done", read: 0, failed: 0 });
    expect(state.saved).toEqual([]);
    await readDrawingsOf(read(), made, signal);
    expect(state.asked).toEqual(["attachments/list"]);
    // Once it is edited, it is read again.
    await readDrawingsOf(read(["attachments/list"]), made, signal);
    expect(state.asked).toHaveLength(2);
  });

  it("waits for a memo still in the outbox, and for the server when it can't be reached", async () => {
    const { state, made } = tools(memoWith("", LIST), { "attachments/list": new TypeError("Failed to fetch") });
    expect(await readDrawingsOf(read(), { ...made, isQueued: () => true }, signal)).toEqual({ kind: "wait" });
    expect(state.asked).toEqual([]);
    expect(await readDrawingsOf(read(), made, signal)).toEqual({ kind: "wait" });
    expect(state.saved).toEqual([]);
  });

  it("saves what it read before the hourly limit, and says the limit was reached", async () => {
    const { state, made } = tools(memoWith("", LIST, TREE), {
      "attachments/list": "Kim - Snowman",
      "attachments/tree": new JournalApiError("too many requests", 429),
    });
    expect(await readDrawingsOf(read(), made, signal)).toEqual({ kind: "limited", read: 1 });
    expect(state.saved).toHaveLength(1);
  });

  it("goes on to the next drawing when one can't be read, and passes over a memo that is gone", async () => {
    const { state, made } = tools(memoWith("", LIST, TREE), {
      "attachments/list": new JournalApiError("the AI refused", 502),
      "attachments/tree": "Star on top",
    });
    expect(await readDrawingsOf(read(), made, signal)).toEqual({ kind: "done", read: 1, failed: 1 });
    expect(state.saved[0]).toContain("Star on top");

    const gone = tools(undefined, {});
    expect(await readDrawingsOf(read(), gone.made, signal)).toEqual({ kind: "done", read: 0, failed: 0 });
    const save = vi.fn();
    expect(await readDrawingsOf(read(), { ...gone.made, saveContent: save }, signal)).toMatchObject({ kind: "done" });
    expect(save).not.toHaveBeenCalled();
  });
});
