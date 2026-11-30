import { fetchDrawingFile, readDrawing } from "@/components/DrawingSheet";
import { inkSvg, pdfWithWriting } from "@/lib/pdfMarkup";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";

/**
 * The PDF at `url` with the writing saved on its pages laid over them (lib/pdfMarkup,
 * `pdfWithWriting`), made in the browser: nothing new is stored.
 */
export const buildWrittenPdf = async (url: string, markups: ReadonlyMap<number, Attachment>, signal?: AbortSignal): Promise<Blob> => {
  const response = await fetch(url, { credentials: "same-origin", signal });
  if (!response.ok) throw new Error(`failed to fetch the PDF: ${response.status}`);
  const original = await response.arrayBuffer();
  const writing = new Map<number, string>();
  for (const [page, markup] of markups) {
    const content = await readDrawing(await fetchDrawingFile(markup, signal));
    const svg = content.scene ? await inkSvg(content.scene) : null;
    if (svg) writing.set(page, svg);
  }
  return pdfWithWriting(original, writing);
};
