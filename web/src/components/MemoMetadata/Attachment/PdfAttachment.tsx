import { Button, buttonClasses, Skeleton } from "@usememos/ui";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileDownIcon,
  FileTextIcon,
  PencilLineIcon,
  ScanTextIcon,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchDrawingFile, readDrawing } from "@/components/DrawingSheet";
import { useReadText } from "@/components/TextExtraction";
import { type PdfLink, readPageLinks } from "@/lib/pdfLinks";
import { inkLinks, inkSvg, pdfMarkups, writtenPdfFilename } from "@/lib/pdfMarkup";
import { showErrorToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { getAttachmentUrl } from "@/utils/attachment";
import { useTranslate } from "@/utils/i18n";
import { DocumentRow } from "./AttachmentListView";
import { openPdf } from "./pdfDocument";

/** Writing on the PDF loads the drawing sheet and the canvas engine only when it's asked for. */
const PdfMarkup = lazy(() => import("./PdfMarkup"));

/** A US Letter page, until the real first page says otherwise. */
const DEFAULT_ASPECT_RATIO = 8.5 / 11;
/** Re-render only when the width changes by this much, not on every pixel of a resize. */
const WIDTH_STEP = 32;

type PdfState = { status: "idle" | "loading" | "error" } | { status: "ready"; pdf: PDFDocumentProxy };

/** Starts work only once the element is on or near the screen, so a long timeline opens no PDF it never shows. */
const useNearViewport = (ref: React.RefObject<HTMLElement | null>): boolean => {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (near || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, near]);
  return near;
};

const usePdf = (url: string, enabled: boolean): PdfState => {
  const [state, setState] = useState<PdfState>({ status: "idle" });
  useEffect(() => {
    if (!enabled) return;
    setState({ status: "loading" });
    const opened = openPdf(url);
    let active = true;
    opened.document.then(
      (pdf) => active && setState({ status: "ready", pdf }),
      () => active && setState({ status: "error" }),
    );
    return () => {
      active = false;
      opened.close();
    };
  }, [url, enabled]);
  return state;
};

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

/**
 * The writing saved on a page, as an image to lay over it (lib/pdfMarkup, `inkSvg`); none while
 * it loads, or for a page not written on.
 */
const useInk = (markup: Attachment | undefined): { url?: string; links: PdfLink[] } => {
  const [url, setUrl] = useState<string>();
  const [links, setLinks] = useState<PdfLink[]>([]);
  useEffect(() => {
    setUrl(undefined);
    setLinks([]);
    if (!markup) return;
    const controller = new AbortController();
    let made: string | undefined;
    fetchDrawingFile(markup, controller.signal)
      .then(readDrawing)
      .then(async (content) => {
        if (!content.scene || controller.signal.aborted) return null;
        setLinks(inkLinks(content.scene, window.location.origin));
        return inkSvg(content.scene);
      })
      .then(
        (svg) => {
          if (!svg || controller.signal.aborted) return;
          made = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
          setUrl(made);
        },
        () => undefined,
      );
    return () => {
      controller.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [markup]);
  return { url, links };
};

/**
 * A PDF attachment shown in the memo: its pages, one at a time, on a sheet the width of the
 * memo (up to a readable size), with the page count and controls underneath. It falls back to
 * the file row when the PDF can't be opened (damaged, encrypted, or not a PDF after all).
 *
 * The page's links work: one to another page of the PDF turns to it, one to a memo of this
 * instance opens it in the app, and one to a web or mail address opens it in a new tab.
 */
interface PdfAttachmentProps {
  attachment: Attachment;
  /** The memo the PDF belongs to; with `canEdit`, text read from it can be added to the memo. */
  memoName?: string;
  /** The memo's attachments, where the writing on the PDF is kept; with `canEdit`, the PDF can be written on. */
  memo?: Pick<Memo, "name" | "attachments">;
  canEdit?: boolean;
}

const PdfAttachment = ({ attachment, memoName, memo, canEdit = false }: PdfAttachmentProps) => {
  const t = useTranslate();
  const readText = useReadText(attachment, { memoName, canEdit });
  const url = getAttachmentUrl(attachment);
  const figureRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const near = useNearViewport(figureRef);
  const state = usePdf(url, near);
  const pdf = state.status === "ready" ? state.pdf : undefined;
  const pageCount = pdf?.numPages ?? 0;
  const [pageNumber, setPageNumber] = useState(1);
  const { aspectRatio, rendered } = usePageRender(pdf, pageNumber, frameRef, canvasRef);
  const links = usePageLinks(pdf, pageNumber);
  const markups = useMemo(() => (memo ? pdfMarkups(attachment, memo.attachments) : new Map<number, Attachment>()), [attachment, memo]);
  const ink = useInk(markups.get(pageNumber));
  const [writing, setWriting] = useState(false);
  const [building, setBuilding] = useState(false);
  // Open and Download give the PDF with the writing on it, made here when asked for.
  const shareWritten = async (how: "open" | "download") => {
    // A tab opened now, while the click counts as the user's, so no popup blocker stops it.
    const tab = how === "open" ? window.open("", "_blank") : null;
    setBuilding(true);
    try {
      const { buildWrittenPdf } = await import("./writtenPdf");
      const href = URL.createObjectURL(await buildWrittenPdf(url, markups));
      // Long enough for the tab or the download to read it.
      setTimeout(() => URL.revokeObjectURL(href), 60_000);
      if (tab) {
        tab.opener = null;
        tab.location.href = href;
        return;
      }
      const link = document.createElement("a");
      link.href = href;
      link.download = writtenPdfFilename(attachment.filename);
      link.click();
    } catch (error) {
      console.error(error);
      tab?.close();
      showErrorToast(t("attachment-pdf.with-writing-failed"));
    } finally {
      setBuilding(false);
    }
  };

  useEffect(() => {
    setPageNumber(1);
  }, [url]);

  if (state.status === "error") {
    return <DocumentRow attachment={attachment} />;
  }

  const pageLabel = pageCount > 0 ? t("attachment-pdf.page-of", { current: pageNumber, total: pageCount }) : undefined;

  return (
    <figure ref={figureRef} data-pdf-attachment className="m-0 flex w-full max-w-md flex-col gap-1">
      <div
        ref={frameRef}
        data-pdf-page
        className="relative w-full overflow-hidden rounded-mu-md border border-mu-line bg-white"
        style={{ aspectRatio }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={pageLabel ? `${attachment.filename}, ${pageLabel}` : attachment.filename}
          className={cn("block size-full", !rendered && "invisible")}
        />
        {!rendered && <Skeleton className="absolute inset-0 rounded-none" />}
        {rendered && ink.url && <img data-pdf-ink src={ink.url} alt="" className="pointer-events-none absolute inset-0 size-full" />}
        {rendered &&
          // The PDF's own links, then the links written on the page, over the writing.
          [...links, ...ink.links].map((link, index) => <PdfLinkArea key={index} link={link} onPage={setPageNumber} />)}
      </div>
      <figcaption className="mu-compact flex min-w-0 items-center gap-1">
        <FileTextIcon aria-hidden="true" className="mu-icon-sm shrink-0 text-mu-text-secondary" />
        <span className="min-w-0 flex-1 truncate mu-caption text-mu-text" title={attachment.filename}>
          {attachment.filename}
        </span>
        {pageLabel && <span className="shrink-0 mu-caption tabular-nums text-mu-text-secondary">{pageLabel}</span>}
        {pageCount > 1 && (
          <>
            <Button
              variant="ghost"
              size="xs"
              icon={<ChevronLeftIcon className="rtl:rotate-180" />}
              aria-label={t("attachment-pdf.previous-page")}
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((current) => Math.max(1, current - 1))}
            />
            <Button
              variant="ghost"
              size="xs"
              icon={<ChevronRightIcon className="rtl:rotate-180" />}
              aria-label={t("attachment-pdf.next-page")}
              disabled={pageNumber >= pageCount}
              onClick={() => setPageNumber((current) => Math.min(pageCount, current + 1))}
            />
          </>
        )}
        {canEdit && memo && pdf && (
          <Button
            variant="ghost"
            size="xs"
            icon={<PencilLineIcon />}
            title={t("attachment-pdf.write-on")}
            aria-label={t("attachment-pdf.write-on-name", { name: attachment.filename })}
            onClick={() => setWriting(true)}
          />
        )}
        {readText.available && (
          <Button
            variant="ghost"
            size="xs"
            icon={<ScanTextIcon />}
            title={t("text-extraction.read-text")}
            aria-label={t("text-extraction.read-text-name", { name: attachment.filename })}
            onClick={readText.open}
          />
        )}
        {markups.size > 0 ? (
          <>
            <Button
              variant="ghost"
              size="xs"
              icon={<ExternalLinkIcon />}
              disabled={building}
              title={t("attachment-pdf.open-with-writing", { name: attachment.filename })}
              aria-label={t("attachment-pdf.open-with-writing", { name: attachment.filename })}
              onClick={() => void shareWritten("open")}
            />
            <Button
              variant="ghost"
              size="xs"
              icon={<DownloadIcon />}
              disabled={building}
              title={t("attachment-pdf.download-with-writing", { name: attachment.filename })}
              aria-label={t("attachment-pdf.download-with-writing", { name: attachment.filename })}
              onClick={() => void shareWritten("download")}
            />
            <a
              href={url}
              download
              title={t("attachment-pdf.download-original", { name: attachment.filename })}
              aria-label={t("attachment-pdf.download-original", { name: attachment.filename })}
              className={buttonClasses({ variant: "ghost", size: "xs", iconOnly: true })}
            >
              <FileDownIcon className="mu-icon-sm" />
            </a>
          </>
        ) : (
          <>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              title={t("common.open-name", { name: attachment.filename })}
              aria-label={t("common.open-name", { name: attachment.filename })}
              className={buttonClasses({ variant: "ghost", size: "xs", iconOnly: true })}
            >
              <ExternalLinkIcon className="mu-icon-sm" />
            </a>
            <a
              href={url}
              download
              title={t("common.download")}
              aria-label={t("common.download-name", { name: attachment.filename })}
              className={buttonClasses({ variant: "ghost", size: "xs", iconOnly: true })}
            >
              <DownloadIcon className="mu-icon-sm" />
            </a>
          </>
        )}
      </figcaption>
      {readText.dialog}
      {writing && pdf && memo && (
        <Suspense fallback={null}>
          <PdfMarkup pdf={pdf} attachment={attachment} memo={memo} initialPage={pageNumber} onClose={() => setWriting(false)} />
        </Suspense>
      )}
    </figure>
  );
};

export default PdfAttachment;
