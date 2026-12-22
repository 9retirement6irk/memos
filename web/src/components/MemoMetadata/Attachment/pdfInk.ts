import type { FreedrawElement, Scene } from "@usememos/canvas";
import { inkSvg, pageElement, type SceneBox } from "@/lib/pdfMarkup";

/**
 * The writing on a PDF page as pictures the page's shape, to lay over it: in the memo, in the
 * viewer and in the PDF made with the writing on it.
 *
 * The engine's SVG draws every pen stroke as one smooth line, so a stroke made with one of
 * GZreader's tools (the pencil's graphite, the fountain pen, the marker, the highlighter) would
 * lose its look. Here those strokes are drawn as the drawing sheet draws them (DrawingSheet/
 * gzreader), and everything else from the SVG, in the drawing's order.
 *
 * - `ink`: the writing, see-through where nothing is written.
 * - `wash`: the highlighters' and the shader's strokes (GZreader's, and the drawing sheet's own
 *   highlighter), to be multiplied over the page and the ink, so what is under them stays as dark
 *   as it was, as on the sheet. Null when there are none.
 */
export interface InkPicture {
  width: number;
  height: number;
  ink: Blob | null;
  wash: Blob | null;
}

type Element = Scene["elements"][number];

/** A stroke of the sheet's own highlighter: the engine multiplies it over what is under it. */
const isHighlight = (element: Element): boolean => element.type === "freedraw" && (element as { highlight?: unknown }).highlight === true;

const toPng = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("no image"))), "image/png"));

const svgImage = async (svg: string): Promise<HTMLImageElement> => {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * The writing on the drawing's page (see `InkPicture`), its longest side at most `maxSide`
 * pixels, and no more than GZreader's two pixels to a drawing unit, where the pencil's grain is
 * one speck to a pixel. Null when the drawing isn't written on a page, or nothing is written.
 */
export const inkPicture = async (scene: Scene, maxSide: number): Promise<InkPicture | null> => {
  const page = pageElement(scene);
  if (!page) return null;
  const elements = scene.elements.filter((element) => element !== (page as unknown) && !(element as unknown as SceneBox).isDeleted);
  if (elements.length === 0) return null;

  const [{ drawGzStroke }, { gzToolOf, PIXELS_PER_UNIT, TOOL_STYLES }] = await Promise.all([
    import("@/components/DrawingSheet/gzreader"),
    import("@/components/DrawingSheet/gzreader/strokes"),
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
    // Drawing units on the page to the picture's pixels.
    context.setTransform(width / page.width, 0, 0, height / page.height, (-page.x * width) / page.width, (-page.y * height) / page.height);
    return { canvas, context, used: false };
  };
  const ink = layer();
  let wash: ReturnType<typeof layer> | undefined;

  // Elements the engine draws as it always does go through its SVG, a run at a time, between
  // GZreader's strokes, which keeps the drawing's order.
  let run = new Set<Element>();
  const flush = async () => {
    if (run.size === 0) return;
    const kept = run;
    run = new Set();
    const svg = await inkSvg(scene, (element) => kept.has(element));
    if (!svg) return;
    const image = await svgImage(svg);
    ink.context.save();
    ink.context.setTransform(1, 0, 0, 1, 0, 0);
    ink.context.drawImage(image, 0, 0, width, height);
    ink.context.restore();
    ink.used = true;
  };

  // The sheet's own highlights, kept out of the ink: an SVG drawn onto the ink has nothing under it to multiply.
  const highlights = new Set<Element>();
  for (const element of elements) {
    if (isHighlight(element)) {
      highlights.add(element);
      continue;
    }
    const tool = gzToolOf(element);
    if (!tool) {
      run.add(element);
      continue;
    }
    await flush();
    const target = "wash" in TOOL_STYLES[tool] ? (wash ??= layer()) : ink;
    const stroke = element as unknown as FreedrawElement & SceneBox & { opacity?: number };
    const { context } = target;
    // Placed as the engine places a stroke before it draws one.
    context.save();
    context.translate(stroke.x, stroke.y);
    if (stroke.angle) {
      context.translate(stroke.width / 2, stroke.height / 2);
      context.rotate(stroke.angle);
      context.translate(-stroke.width / 2, -stroke.height / 2);
    }
    context.globalAlpha *= Math.max(0, Math.min(100, stroke.opacity ?? 100)) / 100;
    if (drawGzStroke(context, stroke)) target.used = true;
    context.restore();
  }
  await flush();
  if (highlights.size > 0) {
    // As the engine draws them, in their colour at half strength; multiplied over the page with the rest of the wash.
    const svg = await inkSvg(scene, (element) => highlights.has(element));
    if (svg) {
      const image = await svgImage(svg);
      wash ??= layer();
      wash.context.save();
      wash.context.setTransform(1, 0, 0, 1, 0, 0);
      wash.context.drawImage(image, 0, 0, width, height);
      wash.context.restore();
      wash.used = true;
    }
  }

  if (!ink.used && !wash?.used) return null;
  return {
    width,
    height,
    ink: ink.used ? await toPng(ink.canvas) : null,
    wash: wash?.used ? await toPng(wash.canvas) : null,
  };
};
