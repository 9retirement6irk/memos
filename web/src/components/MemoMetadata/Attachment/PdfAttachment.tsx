import { Button, buttonClasses, Menu } from "@usememos/ui";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  PencilLineIcon,
  ScanTextIcon,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useReadText } from "@/components/TextExtraction";
import { pdfMarkups, writtenPdfFilename } from "@/lib/pdfMarkup";
import { showErrorToast } from "@/lib/toast";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { getAttachmentUrl } from "@/utils/attachment";
import { useTranslate } from "@/utils/i18n";
import { DocumentRow } from "./AttachmentListView";
import { openPdf } from "./pdfDocument";
import { PdfPage } from "./pdfPage";

/** Writing on the PDF loads the drawing sheet and the canvas engine only when it's asked for. */
const PdfMarkup = lazy(() => import("./PdfMarkup"));
/** The full-screen viewer a page opens in, like a drawing's. */
const PdfViewer = lazy(() => import("./PdfViewer"));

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
  const near = useNearViewport(figureRef);
  const state = usePdf(url, near);
  const pdf = state.status === "ready" ? state.pdf : undefined;
  const pageCount = pdf?.numPages ?? 0;
  const [pageNumber, setPageNumber] = useState(1);
  const markups = useMemo(() => (memo ? pdfMarkups(attachment, memo.attachments) : new Map<number, Attachment>()), [attachment, memo]);
  const [writing, setWriting] = useState(false);
  const [viewing, setViewing] = useState(false);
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
  const downloadOriginal = () => {
    const link = document.createElement("a");
    link.href = url;
    link.download = attachment.filename;
    link.click();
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
      <PdfPage
        pdf={pdf}
        pageNumber={pageNumber}
        markup={markups.get(pageNumber)}
        onPage={setPageNumber}
        label={pageLabel ? `${attachment.filename}, ${pageLabel}` : attachment.filename}
      >
        {pdf && (
          // A click on the page, away from its links, opens it full screen, as a drawing opens.
          // The memo card's own clicks (opening it, editing it) stay off the page.
          <button
            type="button"
            data-pdf-open
            className="mu-focus absolute inset-0 cursor-zoom-in rounded-mu-md border border-transparent"
            aria-label={t("attachment-pdf.view-name", { name: attachment.filename })}
            onClick={(event) => {
              event.stopPropagation();
              setViewing(true);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        )}
      </PdfPage>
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
            {/* One Download, asking which: the PDF with the writing on it, or the file as uploaded. */}
            <Menu.Root>
              <Menu.Trigger
                render={
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<DownloadIcon />}
                    disabled={building}
                    title={t("common.download")}
                    aria-label={t("common.download-name", { name: attachment.filename })}
                  />
                }
              />
              <Menu.Popup align="end">
                <Menu.Item icon={<PencilLineIcon />} onClick={() => void shareWritten("download")}>
                  {t("attachment-pdf.download-with-writing")}
                </Menu.Item>
                <Menu.Item icon={<FileTextIcon />} onClick={downloadOriginal}>
                  {t("attachment-pdf.download-original")}
                </Menu.Item>
              </Menu.Popup>
            </Menu.Root>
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
      {viewing && pdf && (
        <Suspense fallback={null}>
          <PdfViewer
            pdf={pdf}
            attachment={attachment}
            memo={memo}
            markups={markups}
            canEdit={canEdit}
            initialPage={pageNumber}
            onClose={(page) => {
              setViewing(false);
              setPageNumber(page);
            }}
          />
        </Suspense>
      )}
      {writing && pdf && memo && (
        <Suspense fallback={null}>
          <PdfMarkup pdf={pdf} attachment={attachment} memo={memo} initialPage={pageNumber} onClose={() => setWriting(false)} />
        </Suspense>
      )}
    </figure>
  );
};

export default PdfAttachment;
