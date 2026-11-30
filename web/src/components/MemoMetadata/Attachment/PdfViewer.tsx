import { Button, Dialog, Tooltip } from "@usememos/ui";
import { ChevronLeftIcon, ChevronRightIcon, PencilLineIcon, XIcon } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { lazy, type ReactElement, Suspense, useEffect, useState } from "react";
import { DrawingDialogPopup, FloatingBar, FloatingRow } from "@/components/DrawingSheet/DrawingFrame";
import useMediaQuery from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";
import { PdfPage } from "./pdfPage";

/** Writing on the PDF loads the drawing sheet and the canvas engine only when it's asked for. */
const PdfMarkup = lazy(() => import("./PdfMarkup"));

interface Props {
  pdf: PDFDocumentProxy;
  attachment: Attachment;
  /** The memo's attachments, where the writing on the PDF is kept; with `canEdit`, Edit writes on it. */
  memo?: Pick<Memo, "name" | "attachments">;
  /** The writing saved on the PDF, by page. */
  markups: ReadonlyMap<number, Attachment>;
  canEdit: boolean;
  /** The page on show in the memo, where the viewer opens. */
  initialPage: number;
  /** Closes the viewer, with the page it was on, for the memo to show. */
  onClose: (page: number) => void;
}

/**
 * A PDF opened from a memo, the way a drawing opens: in the same dialog, each page fitted to the
 * screen with the writing on it and its links working, a page at a time. For whoever may change
 * the memo, Edit opens the page on show in the drawing sheet to write on, and Save returns here.
 */
const PdfViewer = ({ pdf, attachment, memo, markups, canEdit, initialPage, onClose }: Props) => {
  const t = useTranslate();
  const isWide = useMediaQuery("sm");
  // Small controls on a desktop; a phone keeps the 32px ones for touch.
  const size = isWide ? "sm" : undefined;
  const pageCount = pdf.numPages;
  const [page, setPage] = useState(() => Math.min(Math.max(1, initialPage), pageCount));
  const [editing, setEditing] = useState(false);
  // The dialog mounts its content after this component, so the area is measured once it exists.
  const [area, setArea] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<{ width: number; height: number }>();

  useEffect(() => {
    if (!area) return;
    const measure = () => setRoom({ width: area.clientWidth, height: area.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [area]);

  const turn = (to: number) => setPage(Math.min(Math.max(1, to), pageCount));

  // The arrow keys turn pages wherever focus is, even on the body after a link turned the page
  // and took its focused area with it; not while the sheet is open, or a field has focus. Caught on
  // the way down, since the dialog keeps the keys pressed inside it from reaching the document.
  useEffect(() => {
    if (editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      const rtl = document.documentElement.dir === "rtl";
      const step = (by: number) => setPage((current) => Math.min(Math.max(1, current + by), pageCount));
      if (event.key === (rtl ? "ArrowRight" : "ArrowLeft") || event.key === "PageUp") step(-1);
      else if (event.key === (rtl ? "ArrowLeft" : "ArrowRight") || event.key === "PageDown") step(1);
      else if (event.key === "Home") setPage(1);
      else if (event.key === "End") setPage(pageCount);
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [editing, pageCount]);

  if (editing && memo) {
    return (
      <Suspense fallback={null}>
        <PdfMarkup pdf={pdf} attachment={attachment} memo={memo} initialPage={page} onClose={() => setEditing(false)} />
      </Suspense>
    );
  }

  const pageLabel = t("attachment-pdf.page-of", { current: page, total: pageCount });
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose(page);
      }}
    >
      <DrawingDialogPopup label={attachment.filename}>
        {/* Clicks in the dialog stay its own: React passes them up to the memo card around the PDF. */}
        <div
          data-pdf-viewer
          className="relative h-full w-full bg-mu-well"
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div
            ref={setArea}
            className="absolute inset-x-3 top-[calc(64px+env(safe-area-inset-top))] bottom-[calc(64px+env(safe-area-inset-bottom))] flex items-center justify-center"
          >
            {room && (
              <PdfPage
                pdf={pdf}
                pageNumber={page}
                markup={markups.get(page)}
                onPage={turn}
                label={`${attachment.filename}, ${pageLabel}`}
                fit={room}
                className="shadow-sm"
              />
            )}
          </div>
          <FloatingRow edge="top">
            <FloatingBar className={cn("min-w-0", isWide ? "pr-2" : "pr-3")}>
              <IconAction size={size} label={t("common.close")} icon={<XIcon />} onClick={() => onClose(page)} />
              <span className={cn("truncate text-mu-text", isWide ? "mu-label-sm" : "mu-label")} title={attachment.filename}>
                {attachment.filename}
              </span>
            </FloatingBar>
            {canEdit && memo && (
              <FloatingBar>
                {/* Flat inside the bar: the bar is the one bordered surface. */}
                <Button variant="ghost" size={size} icon={<PencilLineIcon />} onClick={() => setEditing(true)}>
                  {t("common.edit")}
                </Button>
              </FloatingBar>
            )}
          </FloatingRow>
          {pageCount > 1 && (
            <FloatingRow edge="bottom">
              <FloatingBar>
                <IconAction
                  size={size}
                  label={t("attachment-pdf.previous-page")}
                  icon={<ChevronLeftIcon className="rtl:rotate-180" />}
                  disabled={page <= 1}
                  onClick={() => turn(page - 1)}
                />
                <span className={cn("px-1 tabular-nums text-mu-text-secondary", isWide ? "mu-label-sm" : "mu-label")} aria-live="polite">
                  {pageLabel}
                </span>
                <IconAction
                  size={size}
                  label={t("attachment-pdf.next-page")}
                  icon={<ChevronRightIcon className="rtl:rotate-180" />}
                  disabled={page >= pageCount}
                  onClick={() => turn(page + 1)}
                />
              </FloatingBar>
            </FloatingRow>
          )}
        </div>
      </DrawingDialogPopup>
    </Dialog.Root>
  );
};

/** An icon-only ghost Button named by its Tooltip. */
const IconAction = ({
  label,
  icon,
  size,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactElement;
  size?: "sm";
  disabled?: boolean;
  onClick: () => void;
}) => (
  <Tooltip.Root>
    <Tooltip.Trigger render={<Button variant="ghost" size={size} aria-label={label} icon={icon} disabled={disabled} onClick={onClick} />} />
    <Tooltip.Popup>{label}</Tooltip.Popup>
  </Tooltip.Root>
);

export default PdfViewer;
