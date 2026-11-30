import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

/** Where a link in a PDF goes: another page of it, a memo on this instance, or a web page. */
export type PdfLinkTarget = { kind: "page"; page: number } | { kind: "memo"; uid: string } | { kind: "url"; url: string };

export interface PdfLink {
  /** The link's area as fractions of the page, from its top left: left, top, width, height. */
  box: { left: number; top: number; width: number; height: number };
  target: PdfLinkTarget;
}

/** A memo's address on this instance (`/memos/<uid>`), as a share link or a copied address writes it. */
const MEMO_PATH = /^\/memos\/([A-Za-z0-9_-]+)\/?$/;

/**
 * What a link's web address opens: a memo of this instance in the app, else the page itself.
 * Only web and mail addresses are followed; anything else (javascript:, file:, …) is dropped.
 */
export const urlTarget = (raw: string, origin: string): PdfLinkTarget | null => {
  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "mailto:") return null;
  const memo = url.origin === origin ? MEMO_PATH.exec(url.pathname) : null;
  return memo ? { kind: "memo", uid: memo[1] } : { kind: "url", url: url.href };
};

interface LinkAnnotation {
  subtype?: string;
  rect?: number[];
  url?: string;
  unsafeUrl?: string;
  dest?: unknown;
}

/** The page number (from 1) an internal destination points at, or null. */
const destinationPage = async (pdf: PDFDocumentProxy, dest: unknown): Promise<number | null> => {
  const explicit = typeof dest === "string" ? await pdf.getDestination(dest).catch(() => null) : dest;
  if (!Array.isArray(explicit) || explicit.length === 0) return null;
  const ref = explicit[0];
  if (typeof ref === "number") return ref + 1;
  if (ref && typeof ref === "object") {
    const index = await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]).catch(() => null);
    return index === null ? null : index + 1;
  }
  return null;
};

/**
 * The links of one page: their areas, and where each goes. A link to a page past the end, or to
 * an address that isn't the web or mail, is left out.
 */
export const readPageLinks = async (pdf: PDFDocumentProxy, page: PDFPageProxy, origin: string): Promise<PdfLink[]> => {
  const viewport = page.getViewport({ scale: 1 });
  const annotations = (await page.getAnnotations({ intent: "display" })) as LinkAnnotation[];
  const links: PdfLink[] = [];
  for (const annotation of annotations) {
    if (annotation.subtype !== "Link" || !annotation.rect || annotation.rect.length !== 4) continue;
    let target: PdfLinkTarget | null = null;
    const address = annotation.url ?? annotation.unsafeUrl;
    if (address) target = urlTarget(address, origin);
    else if (annotation.dest !== undefined && annotation.dest !== null) {
      const number = await destinationPage(pdf, annotation.dest);
      if (number !== null && number >= 1 && number <= pdf.numPages) target = { kind: "page", page: number };
    }
    if (!target) continue;
    // The rectangle's corners, from the page's own space (origin bottom left, maybe rotated) to the view's.
    const [x1, y1] = viewport.convertToViewportPoint(annotation.rect[0], annotation.rect[1]) as number[];
    const [x2, y2] = viewport.convertToViewportPoint(annotation.rect[2], annotation.rect[3]) as number[];
    const left = Math.min(x1, x2) / viewport.width;
    const top = Math.min(y1, y2) / viewport.height;
    const width = Math.abs(x2 - x1) / viewport.width;
    const height = Math.abs(y2 - y1) / viewport.height;
    if (width <= 0 || height <= 0) continue;
    links.push({ box: { left, top, width, height }, target });
  }
  return links;
};
