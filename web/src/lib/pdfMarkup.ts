import type { Scene } from "@usememos/canvas";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";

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

interface SceneBox {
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
const pageElement = (scene: Scene): SceneBox | null => {
  const bottom = (scene.elements as unknown as SceneBox[]).find((element) => !element.isDeleted);
  return bottom && bottom.type === "image" && bottom.locked && !bottom.angle && bottom.width > 0 && bottom.height > 0 ? bottom : null;
};

/**
 * The writing on a PDF page, as an SVG to lay over the page: the drawing without its page and
 * its paper, framed to the page, so it lines up at any size. Writing past the page's edges is
 * cut off. Null for a drawing that isn't written on a page.
 */
export const inkSvg = async (scene: Scene): Promise<string | null> => {
  const page = pageElement(scene);
  if (!page) return null;
  const { sceneToSvg } = await import("@usememos/canvas");
  const ink: Scene = { ...scene, elements: scene.elements.filter((element) => element !== (page as unknown)) };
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

/** Where a link written on a page goes: a memo of this instance, or a web or mail address. */
export type InkLinkTarget = { kind: "memo"; uid: string } | { kind: "url"; url: string };

export interface InkLink {
  /** The text's area as fractions of the page, from its top left. */
  box: { left: number; top: number; width: number; height: number };
  target: InkLinkTarget;
}

const MEMO_PATH = /^\/memos\/([A-Za-z0-9_-]+)\/?$/;

/** A written link's target: only a whole web or mail address, or a memo's address on this instance. */
export const inkLinkTarget = (text: string, origin: string): InkLinkTarget | null => {
  const written = text.trim();
  if (!written || /\s/.test(written)) return null;
  let url: URL;
  try {
    url = written.startsWith("/memos/") ? new URL(written, origin) : new URL(written);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "mailto:") return null;
  const memo = url.origin === origin ? MEMO_PATH.exec(url.pathname) : null;
  return memo ? { kind: "memo", uid: memo[1] } : { kind: "url", url: url.href };
};

/**
 * The links written on a page: each text that is only a link (a memo's address on this
 * instance, or a web or mail address) is a tap target over its own area.
 */
export const inkLinks = (scene: Scene, origin: string): InkLink[] => {
  const page = pageElement(scene);
  if (!page) return [];
  const links: InkLink[] = [];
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
