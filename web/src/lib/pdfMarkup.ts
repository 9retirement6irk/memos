import type { Scene } from "@usememos/canvas";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { type PdfLink, type PdfLinkTarget, urlTarget } from "./pdfLinks";

/**
 * Writing on a PDF: each page written on is a drawing (a PNG with its scene, like any other) on
 * the same memo, with the PDF's page as its locked background. Its name ties it to the PDF and
 * the page: `<the PDF's name>.p<page>.canvas.png`. In the memo the PDF shows each page with its
 * writing over it and its links still working; stock Memos shows the drawings as images.
 */
export const markupFilename = (pdfFilename: string, page: number): string => `${pdfFilename}.p${page}.canvas.png`;

const MARKUP_SUFFIX = /\.p([1-9][0-9]{0,4})\.canvas\.png$/i;

/** The page a drawing writes on, when it is the PDF's: its name is the PDF's, then the page. */
export const markupPage = (pdfFilename: string, filename: string): number | null => {
  const match = MARKUP_SUFFIX.exec(filename);
  if (!match || filename.slice(0, match.index) !== pdfFilename) return null;
  return Number(match[1]);
};

/** The drawings written on a PDF, by page, among a memo's attachments. */
export const pdfMarkups = (pdf: Attachment, attachments: readonly Attachment[]): Map<number, Attachment> => {
  const pages = new Map<number, Attachment>();
  for (const attachment of attachments) {
    if (attachment.externalLink || attachment.name === pdf.name) continue;
    const page = markupPage(pdf.filename, attachment.filename);
    if (page !== null && !pages.has(page)) pages.set(page, attachment);
  }
  return pages;
};

/** Whether an attachment is writing on one of the memo's PDFs, and so shows on the PDF, not as an image. */
export const isPdfMarkup = (attachment: Attachment, pdfs: readonly Attachment[]): boolean =>
  pdfs.some((pdf) => pdf.name !== attachment.name && !attachment.externalLink && markupPage(pdf.filename, attachment.filename) !== null);

/**
 * A memo's attachment names with a PDF's writing right after it, in page order: the drawings
 * named in `markups` move there, and any other order is kept.
 */
export const placeMarkups = (names: readonly string[], pdfName: string, markups: ReadonlyMap<number, string>): string[] => {
  const moving = new Set(markups.values());
  const rest = names.filter((name) => !moving.has(name));
  const ordered = [...markups].sort(([a], [b]) => a - b).map(([, name]) => name);
  const at = rest.indexOf(pdfName);
  if (at < 0) return [...rest, ...ordered];
  return [...rest.slice(0, at + 1), ...ordered, ...rest.slice(at + 1)];
};

export interface SceneBox {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  locked: boolean;
  isDeleted?: boolean;
  angle?: number;
}

/** The PDF page a drawing was written on: the locked picture at the bottom of its scene. */
export const pageElement = (scene: Scene): SceneBox | null => {
  const bottom = (scene.elements as unknown as SceneBox[]).find((element) => !element.isDeleted);
  return bottom && bottom.type === "image" && bottom.locked && !bottom.angle && bottom.width > 0 && bottom.height > 0 ? bottom : null;
};

/**
 * The writing on a PDF page, as an SVG to lay over the page: the drawing without its page and
 * its paper, framed to the page, so it lines up at any size. Writing past the page's edges is
 * cut off. With `keep`, only the elements it keeps. Null for a drawing that isn't written on a
 * page, or with nothing on it.
 */
export const inkSvg = async (scene: Scene, keep?: (element: Scene["elements"][number]) => boolean): Promise<string | null> => {
  const page = pageElement(scene);
  if (!page) return null;
  const { sceneToSvg } = await import("@usememos/canvas");
  const ink: Scene = {
    ...scene,
    elements: scene.elements.filter((element) => element !== (page as unknown) && (!keep || keep(element))),
  };
  if (!ink.elements.some((element) => !(element as SceneBox).isDeleted)) return null;
  const svg = sceneToSvg(ink, { padding: 0 });
  return (
    svg
      // The paper the export lays under the drawing.
      .replace(/^(<svg[^>]*>)<rect [^>]*\/>/, "$1")
      .replace(
        /^<svg[^>]*>/,
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${page.x} ${page.y} ${page.width} ${page.height}" preserveAspectRatio="none">`,
      )
  );
};

/**
 * A written link's target: only a whole web or mail address, or a memo's address on this instance
 * (`/memos/<uid>`), by the PDF links' rules (lib/pdfLinks). A word that only looks like a path isn't one.
 */
export const inkLinkTarget = (text: string, origin: string): PdfLinkTarget | null => {
  const written = text.trim();
  if (!written || /\s/.test(written)) return null;
  if (!written.startsWith("/memos/") && !/^(https?:\/\/|mailto:)/i.test(written)) return null;
  return urlTarget(written, origin);
};

/**
 * The links written on a page: each text that is only a link (a memo's address on this
 * instance, or a web or mail address) is a tap target over its own area.
 */
export const inkLinks = (scene: Scene, origin: string): PdfLink[] => {
  const page = pageElement(scene);
  if (!page) return [];
  const links: PdfLink[] = [];
  for (const element of scene.elements as unknown as (SceneBox & { text?: string })[]) {
    if (element.isDeleted || element.type !== "text" || typeof element.text !== "string" || element.angle) continue;
    const target = inkLinkTarget(element.text, origin);
    if (!target) continue;
    links.push({
      box: {
        left: (element.x - page.x) / page.width,
        top: (element.y - page.y) / page.height,
        width: element.width / page.width,
        height: element.height / page.height,
      },
      target,
    });
  }
  return links;
};

/** A PDF page as a PNG, `width` pixels wide, to write on. */
export const renderPdfPage = async (pdf: PDFDocumentProxy, pageNumber: number, width = 1400): Promise<Blob> => {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  // A white sheet under the page, as a PDF viewer shows it.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport }).promise;
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), "image/png"));
};

/**
 * The PDF with the writing on it: each written page gets its writing laid over it as
 * transparent pictures (see `InkPicture` in MemoMetadata/Attachment/pdfInk), the size of the page
 * as shown (its crop box, turned by its rotation); a highlighter's wash is multiplied over the
 * page, so the text under it stays as dark as it was. The rest of the file is kept as it is, its
 * text, links and outline included. pdf-lib loads only when this runs.
 */
export const pdfWithWriting = async (
  original: ArrayBuffer,
  writing: ReadonlyMap<number, { ink: Blob | null; wash: Blob | null }>,
): Promise<Blob> => {
  const { BlendMode, PDFDocument, degrees } = await import("pdf-lib");
  const document = await PDFDocument.load(original, { ignoreEncryption: true });
  const pages = document.getPages();
  for (const [number, picture] of writing) {
    const page = pages[number - 1];
    if (!page) continue;
    const { x, y, width, height } = page.getCropBox();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const turned = rotation === 90 || rotation === 270;
    // The page as a reader shows it, which is how the writing was drawn.
    const shownWidth = turned ? height : width;
    const shownHeight = turned ? width : height;
    // pdf-lib turns a picture counterclockwise about its lower left corner; the reader then turns
    // the page clockwise by its rotation, which brings the writing back upright over the page.
    const placement =
      rotation === 90
        ? { x: x + width, y, rotate: degrees(90) }
        : rotation === 180
          ? { x: x + width, y: y + height, rotate: degrees(180) }
          : rotation === 270
            ? { x, y: y + height, rotate: degrees(270) }
            : { x, y, rotate: degrees(0) };
    for (const [layer, blendMode] of [
      [picture.ink, BlendMode.Normal],
      [picture.wash, BlendMode.Multiply],
    ] as const) {
      if (!layer) continue;
      const png = await document.embedPng(new Uint8Array(await layer.arrayBuffer()));
      page.drawImage(png, { ...placement, width: shownWidth, height: shownHeight, blendMode });
    }
  }
  const bytes = await document.save();
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
};

/** The name of the PDF with the writing on it: `plan (with writing).pdf`. */
export const writtenPdfFilename = (filename: string): string => {
  const dot = filename.toLowerCase().endsWith(".pdf") ? filename.length - 4 : filename.length;
  return `${filename.slice(0, dot)} (with writing).pdf`;
};
