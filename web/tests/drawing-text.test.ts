import { beforeEach, describe, expect, it } from "vitest";
import { appendBlock, hasBlockFor, textBlock, upsertBlock } from "@/components/TextExtraction/memoBlock";
import {
  getDrawingReadProgress,
  getDrawingReads,
  MAX_WAITS,
  nextDrawingRead,
  queueDrawingRead,
  RETRY_MS,
  resetDrawingReads,
  settleDrawingRead,
  startDrawingReadRound,
} from "@/lib/drawingText";

const LIST = "drawing-20261126-101500.canvas.png";
const GAME = "drawing-20261117-090000.canvas.png";

describe("a drawing's text in its memo", () => {
  it("is found by the file's name, whatever language its heading is in", () => {
    const memo = appendBlock("#christmas", textBlock(`Text aus ${LIST}`, "Christmas Lists\nKim - Snowman"));
    expect(hasBlockFor(memo, LIST)).toBe(true);
    expect(hasBlockFor(memo, GAME)).toBe(false);
    expect(hasBlockFor("#christmas", LIST)).toBe(false);
    // A name with characters HTML escapes is matched as the block wrote it.
    expect(hasBlockFor(textBlock("Text from a<b&c.canvas.png", "x"), "a<b&c.canvas.png")).toBe(true);
  });

  it("is replaced in place when the drawing is read again, and added at the end otherwise", () => {
    const first = textBlock(`Text from ${LIST}`, "Kim - Snowman");
    const other = textBlock(`Text from ${GAME}`, "SEAN HAS A BIG HEAD");
    const memo = `${appendBlock("#christmas", first)}\nA line written afterwards.\n`;

    const again = upsertBlock(memo, LIST, textBlock(`Text from ${LIST}`, "Kim - Snowman, Nutcracker\n```\nfenced"));
    expect(again).toContain("Nutcracker");
    expect(again).not.toContain("Kim - Snowman\n```");
    expect(again.match(/<details>/g)).toHaveLength(1);
    expect(again.endsWith("A line written afterwards.\n")).toBe(true);
    // Read once more, the block with a longer fence is still found whole.
    expect(upsertBlock(again, LIST, first)).toBe(memo);

    const both = upsertBlock(memo, GAME, other);
    expect(both.match(/<details>/g)).toHaveLength(2);
    expect(both.endsWith(`${other}\n`)).toBe(true);
  });
});

describe("the drawings waiting to be read", () => {
  beforeEach(() => resetDrawingReads());

  it("lists each memo once, adding the drawings to read again", () => {
    queueDrawingRead("memos/a");
    queueDrawingRead("memos/b", ["attachments/1"]);
    queueDrawingRead("memos/b", ["attachments/1", "attachments/2"]);
    expect(getDrawingReads().map((item) => [item.memo, item.again])).toEqual([
      ["memos/a", []],
      ["memos/b", ["attachments/1", "attachments/2"]],
    ]);
    expect(JSON.parse(localStorage.getItem("memos-drawing-reads") ?? "[]")).toHaveLength(2);

    settleDrawingRead("memos/a", { kind: "done", read: 1, failed: 0 });
    expect(getDrawingReads().map((item) => item.memo)).toEqual(["memos/b"]);
    expect(getDrawingReadProgress()).toBeUndefined();
  });

  it("looks again later at a memo that isn't ready, behind the others, and gives up in the end", () => {
    queueDrawingRead("memos/queued");
    queueDrawingRead("memos/ready");
    settleDrawingRead("memos/queued", { kind: "wait" }, 1000);
    expect(nextDrawingRead(1000)?.memo).toBe("memos/ready");
    settleDrawingRead("memos/ready", { kind: "done", read: 0, failed: 0 }, 1000);
    expect(nextDrawingRead(1000 + RETRY_MS - 1)).toBeUndefined();
    expect(nextDrawingRead(1000 + RETRY_MS)).toMatchObject({ memo: "memos/queued", waits: 1 });

    for (let wait = 1; wait < MAX_WAITS; wait++) settleDrawingRead("memos/queued", { kind: "wait" });
    expect(getDrawingReads()).toEqual([]);
  });

  it("counts a round the owner asked for, and stops it at the hourly limit", () => {
    queueDrawingRead("memos/a");
    startDrawingReadRound(["memos/a", "memos/b", "memos/c"]);
    expect(getDrawingReads()).toHaveLength(3);
    expect(getDrawingReadProgress()).toMatchObject({ total: 3, done: 0, running: true });

    settleDrawingRead("memos/a", { kind: "done", read: 2, failed: 1 });
    expect(getDrawingReadProgress()).toMatchObject({ done: 1, read: 2, failed: 1, running: true, limited: false });
    settleDrawingRead("memos/b", { kind: "limited", read: 1 });
    expect(getDrawingReadProgress()).toMatchObject({ done: 2, read: 3, limited: true, running: false });
    expect(getDrawingReads()).toEqual([]);

    startDrawingReadRound([]);
    expect(getDrawingReadProgress()).toMatchObject({ total: 0, read: 0, running: false });
    startDrawingReadRound(["memos/c"]);
    settleDrawingRead("memos/c", { kind: "done", read: 0, failed: 0 });
    expect(getDrawingReadProgress()).toMatchObject({ total: 1, done: 1, running: false, limited: false });
  });
});
