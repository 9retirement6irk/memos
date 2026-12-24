import type { Scene } from "@usememos/canvas";
import { pageElement } from "@/lib/pdfMarkup";

/** Transparent page overlays shared by the memo, viewer and PDF download. */
export interface InkPicture {
  width: number;
  height: number;
  ink: Blob | null;
  /** Multiplied over the ink and page so that text under highlights stays dark. */
  wash: Blob | null;
}

const toPng = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("no image"))), "image/png"));

/**
 * Paint the original elements with the sheet's renderer. Its normal PNG export includes
 * opaque paper and fits the content. Here the locked PDF image defines the exact bounds
 * but is never painted, so the page underneath remains sharp and readable.
 */
export const inkPicture = async (scene: Scene, maxSide: number): Promise<InkPicture | null> => {
  const page = pageElement(scene);
  if (!page) return null;
  const elements = scene.elements.filter((element) => element !== page && !element.isDeleted);
  if (!elements.length) return null;

  const [{ drawCanvasElement, isImage }, { gzToolOf, PIXELS_PER_UNIT, TOOL_STYLES }] = await Promise.all([
    import("@usememos/canvas"),
    import("@/components/DrawingSheet/gzreader/strokes"),
    // Register the stroke hook even if no drawing sheet has opened yet.
    import("@/components/DrawingSheet/gzreader"),
  ]);
  const scale = Math.min(PIXELS_PER_UNIT, maxSide / Math.max(page.width, page.height));
  const width = Math.max(1, Math.round(page.width * scale));
  const height = Math.max(1, Math.round(page.height * scale));
  const layer = () => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.scale(width / page.width, height / page.height);
    context.translate(-page.x, -page.y);
    return context;
  };

  let ink: CanvasRenderingContext2D | undefined;
  let wash: CanvasRenderingContext2D | undefined;
  const images = new Map<string, HTMLImageElement>();
  for (const element of elements) {
    // Decode only pictures placed on top of the PDF, once per file. Never fetch a
    // remote URL from a drawing. Canvas draws a placeholder for unavailable images.
    if (isImage(element) && !images.has(element.fileId)) {
      const src = scene.files[element.fileId]?.dataURL;
      if (typeof src === "string" && src.startsWith("data:image/")) {
        const image = new Image();
        image.src = src;
        await image.decode().then(
          () => images.set(element.fileId, image),
          () => undefined,
        );
      }
    }
    const tool = gzToolOf(element);
    const highlight = (element.type === "freedraw" && element.highlight === true) || (tool && "wash" in TOOL_STYLES[tool]);
    const context = highlight ? (wash ??= layer()) : (ink ??= layer());
    drawCanvasElement(context, element, { images });
  }

  return {
    width,
    height,
    ink: ink ? await toPng(ink.canvas) : null,
    wash: wash ? await toPng(wash.canvas) : null,
  };
};
