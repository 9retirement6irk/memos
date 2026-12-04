import { Skeleton } from "@usememos/ui";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchDrawingFile, readDrawing } from "@/components/DrawingSheet";
import { type PdfLink, readPageLinks } from "@/lib/pdfLinks";
import { inkLinks } from "@/lib/pdfMarkup";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { useTranslate } from "@/utils/i18n";
import { inkPicture } from "./pdfInk";

/** A US Letter page, until the real first page says otherwise. */
const DEFAULT_ASPECT_RATIO = 8.5 / 11;
/** Re-render only when the width changes by this much, not on every pixel of a resize. */
const WIDTH_STEP = 32;

/** Draws one page into the canvas at the frame's width and the screen's pixel density. */
const usePageRender = (
  pdf: PDFDocumentProxy | undefined,
  pageNumber: number,
  frameRef: React.RefObject<HTMLDivElement | null>,
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
) => {
  const [aspectRatio, setAspectRatio] = useState(DEFAULT_ASPECT_RATIO);
  const [rendered, setRendered] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => setWidth(Math.max(WIDTH_STEP, Math.ceil(frame.clientWidth / WIDTH_STEP) * WIDTH_STEP));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frameRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!pdf || !canvas || width === 0) return;
    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | undefined;
    setRendered(false);
    pdf
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        setAspectRatio(base.width / base.height);
        const scale = (width * (window.devicePixelRatio || 1)) / base.width;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTask = page.render({ canvas, viewport });
        return renderTask.promise;
      })
      .then(
        () => !cancelled && setRendered(true),
        () => undefined, // A cancelled render rejects; a broken page keeps the placeholder.
      );
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, width, canvasRef]);

  return { aspectRatio, rendered };
};

/** The links on the page on show, once it has been read; none while it loads or if it can't be. */
const usePageLinks = (pdf: PDFDocumentProxy | undefined, pageNumber: number): PdfLink[] => {
  const [links, setLinks] = useState<PdfLink[]>([]);
  useEffect(() => {
    setLinks([]);
    if (!pdf) return;
    let cancelled = false;
    pdf
      .getPage(pageNumber)
      .then((page) => readPageLinks(pdf, page, window.location.origin))
      .then(
        (read) => !cancelled && setLinks(read),
        () => undefined,
      );
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber]);
  return links;
};

/** A link's area over the page: a page of the PDF, a memo of this instance, or a web page. */
const PdfLinkArea = ({ link, onPage }: { link: PdfLink; onPage: (page: number) => void }) => {
  const t = useTranslate();
  const { box, target } = link;
  const style = { left: `${box.left * 100}%`, top: `${box.top * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` };
  const className = "mu-focus absolute block cursor-pointer rounded-mu-sm hover:bg-mu-accent/15 focus-visible:bg-mu-accent/15";
  // The memo card handles clicks of its own (opening, editing); a link's click stays the link's.
  const stop = (event: React.MouseEvent) => event.stopPropagation();
  if (target.kind === "page") {
    const label = t("attachment-pdf.go-to-page", { page: target.page });
    return (
      <button
        type="button"
        data-pdf-link="page"
        className={className}
        style={style}
        aria-label={label}
        title={label}
        onClick={(event) => {
          stop(event);
          onPage(target.page);
        }}
      />
    );
  }
  if (target.kind === "memo") {
    const label = t("attachment-pdf.open-memo");
    return (
      <Link
        data-pdf-link="memo"
        to={`/memos/${target.uid}`}
        className={className}
        style={style}
        aria-label={label}
        title={label}
        onClick={stop}
      />
    );
  }
  const label = t("attachment-pdf.open-link", { url: target.url });
  return (
    <a
      data-pdf-link="url"
      href={target.url}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      style={style}
      aria-label={label}
      title={target.url}
      onClick={stop}
    />
  );
};

/** The longest side, in pixels, of the pictures of a page's writing laid over it on screen. */
const INK_MAX_SIDE = 2400;

interface InkUrls {
  ink?: string;
  wash?: string;
}

/**
 * The writing saved on a page, as pictures to lay over it (pdfInk, `inkPicture`), and the links
 * written on it; none while it loads, or for a page not written on.
 */
const useInk = (markup: Attachment | undefined): InkUrls & { links: PdfLink[] } => {
  const [urls, setUrls] = useState<InkUrls>({});
  const [links, setLinks] = useState<PdfLink[]>([]);
  useEffect(() => {
    setUrls({});
    setLinks([]);
    if (!markup) return;
    const controller = new AbortController();
    const made: string[] = [];
    const urlOf = (blob: Blob | null) => {
      if (!blob) return undefined;
      const url = URL.createObjectURL(blob);
      made.push(url);
      return url;
    };
    fetchDrawingFile(markup, { signal: controller.signal })
      .then(readDrawing)
      .then(async (content) => {
        if (!content.scene || controller.signal.aborted) return null;
        setLinks(inkLinks(content.scene, window.location.origin));
        return inkPicture(content.scene, INK_MAX_SIDE);
      })
      .then(
        (picture) => {
          if (!picture || controller.signal.aborted) return;
          setUrls({ ink: urlOf(picture.ink), wash: urlOf(picture.wash) });
        },
        () => undefined,
      );
    return () => {
      controller.abort();
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [markup]);
  return { ...urls, links };
};

interface PdfPageProps {
  pdf: PDFDocumentProxy | undefined;
  pageNumber: number;
  /** The writing saved on this page, laid over it. */
  markup?: Attachment;
  /** A link to another page of the PDF turns to it. */
  onPage: (page: number) => void;
  /** The page's name for a screen reader. */
  label: string;
  /** The room the page has, to fit in whole; without it, the page takes the full width. */
  fit?: { width: number; height: number };
  className?: string;
  /** Laid over the page, under its links: the memo's way into the viewer. */
  children?: ReactNode;
}

/**
 * One page of a PDF: drawn at its size on screen, with the writing saved on it over it and its
 * links working. The memo shows it the memo's width; the viewer fits it to the screen.
 */
export const PdfPage = ({ pdf, pageNumber, markup, onPage, label, fit, className, children }: PdfPageProps) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { aspectRatio, rendered } = usePageRender(pdf, pageNumber, frameRef, canvasRef);
  const links = usePageLinks(pdf, pageNumber);
  const ink = useInk(markup);
  const style: CSSProperties = fit
    ? { aspectRatio, width: Math.max(0, Math.floor(Math.min(fit.width, fit.height * aspectRatio))) }
    : { aspectRatio };
  return (
    <div
      ref={frameRef}
      data-pdf-page
      className={cn("relative shrink-0 overflow-hidden rounded-mu-md border border-mu-line bg-white", !fit && "w-full", className)}
      style={style}
    >
      <canvas ref={canvasRef} role="img" aria-label={label} className={cn("block size-full", !rendered && "invisible")} />
      {!rendered && <Skeleton className="absolute inset-0 rounded-none" />}
      {rendered && ink.ink && <img data-pdf-ink src={ink.ink} alt="" className="pointer-events-none absolute inset-0 size-full" />}
      {rendered && ink.wash && (
        // Multiplied over the page and the writing, as the sheet lays a highlight.
        <img data-pdf-wash src={ink.wash} alt="" className="pointer-events-none absolute inset-0 size-full mix-blend-multiply" />
      )}
      {children}
      {rendered &&
        // The PDF's own links, then the links written on the page, over the writing.
        [...links, ...ink.links].map((link, index) => <PdfLinkArea key={index} link={link} onPage={onPage} />)}
    </div>
  );
};
