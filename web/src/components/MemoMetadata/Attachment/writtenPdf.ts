import { fetchDrawingFile, readDrawing } from "@/components/DrawingSheet";
import { pdfWithWriting } from "@/lib/pdfMarkup";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { type InkPicture, inkPicture } from "./pdfInk";

/** The longest side, in pixels, of the pictures each page's writing is laid on the PDF as. */
const INK_MAX_SIDE = 3000;

/**
 * The PDF at `url` with the writing saved on its pages laid over them (lib/pdfMarkup,
 * `pdfWithWriting`), made in the browser: nothing new is stored.
 */
export const buildWrittenPdf = async (url: string, markups: ReadonlyMap<number, Attachment>, signal?: AbortSignal): Promise<Blob> => {
  const response = await fetch(url, { credentials: "same-origin", signal });
  if (!response.ok) throw new Error(`failed to fetch the PDF: ${response.status}`);
  const original = await response.arrayBuffer();
  const writing = new Map<number, InkPicture>();
  for (const [page, markup] of markups) {
    const content = await readDrawing(await fetchDrawingFile(markup, { signal }));
    const picture = content.scene ? await inkPicture(content.scene, INK_MAX_SIDE) : null;
    if (picture) writing.set(page, picture);
  }
  return pdfWithWriting(original, writing);
};
