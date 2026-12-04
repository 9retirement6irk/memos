import { isDrawingFilename } from "@/components/DrawingSheet/drawing";
import type { DrawingRead, DrawingReadOutcome } from "@/lib/drawingText";
import { JournalApiError } from "@/lib/journal/api";
import { isTransportFailure } from "@/lib/offline/reachability";
import { isPdfMarkup } from "@/lib/pdfMarkup";
import type { ExtractImage, ExtractResult } from "@/lib/textExtraction";
import { assembleText, type PreparedPage, picturesOf } from "@/lib/textExtractionPages";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { hasBlockFor, textBlock, upsertBlock } from "./memoBlock";

const EMPTY_KEY = "memos-drawings-without-text";
const MAX_REMEMBERED = 2000;

/** Drawings read before that held no text (pictures), so they aren't sent again each time older drawings are read. */
const withoutText = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(EMPTY_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.map(String) : [];
  } catch {
    return [];
  }
};

const rememberWithoutText = (attachment: string) => {
  try {
    localStorage.setItem(
      EMPTY_KEY,
      JSON.stringify([...withoutText().filter((name) => name !== attachment), attachment].slice(-MAX_REMEMBERED)),
    );
  } catch {
    // Without storage the drawing is simply read again next time.
  }
};

/** The server didn't answer: the memo service says so itself, and a plain `fetch` (the extraction route, the file) throws a TypeError. */
const noAnswer = (error: unknown): boolean => isTransportFailure(error) || error instanceof TypeError;

/** The memo's drawings: pictures with a scene, not the writing on a PDF's pages. */
export const drawingsOf = (attachments: readonly Attachment[]): Attachment[] => {
  const pdfs = attachments.filter((attachment) => attachment.type === "application/pdf");
  return attachments.filter(
    (attachment) =>
      attachment.type.startsWith("image/") &&
      !attachment.externalLink &&
      isDrawingFilename(attachment.filename) &&
      !isPdfMarkup(attachment, pdfs),
  );
};

/** What reading needs from the app, so the steps can be followed without it. */
export interface ReadDrawingsTools {
  /** Whether the memo is still waiting to be sent to the server. */
  isQueued: (memo: string) => boolean;
  /** The memo as the server has it now, or undefined when it is gone. */
  getMemo: (memo: string) => Promise<Memo | undefined>;
  saveContent: (memo: string, content: string) => Promise<unknown>;
  prepare: (attachment: Attachment, signal: AbortSignal) => Promise<PreparedPage[]>;
  extract: (attachment: string, images: ExtractImage[], signal: AbortSignal) => Promise<ExtractResult>;
  /** The heading of a drawing's text, in the reader's language. */
  title: (filename: string) => string;
}

/**
 * Reads the handwriting in one memo's drawings and puts each drawing's text in the memo, as "Read text" then "Add to
 * memo" does by hand: a collapsed block under the memo's own text, which stock Memos shows and search finds. A drawing
 * whose text the memo already holds is left alone unless it was just edited (`again`); then its block is replaced.
 */
export const readDrawingsOf = async (item: DrawingRead, tools: ReadDrawingsTools, signal: AbortSignal): Promise<DrawingReadOutcome> => {
  if (tools.isQueued(item.memo)) return { kind: "wait" };
  let memo: Memo | undefined;
  try {
    memo = await tools.getMemo(item.memo);
  } catch (error) {
    return noAnswer(error) ? { kind: "wait" } : { kind: "done", read: 0, failed: 1 };
  }
  if (!memo) return { kind: "done", read: 0, failed: 0 };

  const content = memo.content;
  const known = new Set(withoutText());
  const unread = drawingsOf(memo.attachments).filter(
    (drawing) => item.again.includes(drawing.name) || (!hasBlockFor(content, drawing.filename) && !known.has(drawing.name)),
  );
  const blocks: { filename: string; block: string }[] = [];
  let failed = 0;
  let stopped: "wait" | "limited" | undefined;
  for (const drawing of unread) {
    try {
      const pages = await tools.prepare(drawing, signal);
      const pictures = picturesOf(pages);
      const text = assembleText(pages, pictures.length > 0 ? await tools.extract(drawing.name, pictures, signal) : undefined).trim();
      if (text) blocks.push({ filename: drawing.filename, block: textBlock(tools.title(drawing.filename), text) });
      else rememberWithoutText(drawing.name);
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof JournalApiError && error.status === 429) stopped = "limited";
      else if (noAnswer(error)) stopped = "wait";
      else failed += 1;
      if (stopped) break;
    }
  }

  if (blocks.length > 0) {
    try {
      // The memo as it is now, so text written while the drawings were read isn't lost.
      const current = (await tools.getMemo(item.memo)) ?? memo;
      await tools.saveContent(
        item.memo,
        blocks.reduce((text, { filename, block }) => upsertBlock(text, filename, block), current.content),
      );
    } catch (error) {
      if (signal.aborted) throw error;
      if (noAnswer(error)) return { kind: "wait" };
      return { kind: "done", read: 0, failed: failed + blocks.length };
    }
  }
  if (stopped === "limited") return { kind: "limited", read: blocks.length };
  if (stopped === "wait") return { kind: "wait" };
  return { kind: "done", read: blocks.length, failed };
};
