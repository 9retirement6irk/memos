import type { PDFDocumentProxy } from "pdfjs-dist";
import { useRef } from "react";
import {
  type DrawingPage,
  type DrawingPagesResult,
  DrawingSheet,
  fetchDrawingFile,
  isNewPageKey,
  readDrawing,
} from "@/components/DrawingSheet";
import { DrawingActionError } from "@/components/DrawingSheet/drawing";
import type { SheetLink } from "@/components/DrawingSheet/pageLinks";
import { uploadService } from "@/components/MemoEditor/edit/services/uploadService";
import { memoServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { readPageLinks } from "@/lib/pdfLinks";
import { markupFilename, pdfMarkups, placeMarkups, renderPdfPage } from "@/lib/pdfMarkup";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { State } from "@/types/proto/api/common_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { canManageAttachment, isCreatorOrInstanceAdmin } from "@/utils/user";

const PAGE_KEY = "pdf-page:";
const pageKey = (page: number) => `${PAGE_KEY}${page}`;
const keyPage = (key: string): number | null => (key.startsWith(PAGE_KEY) ? Number(key.slice(PAGE_KEY.length)) : null);

interface Props {
  pdf: PDFDocumentProxy;
  attachment: Attachment;
  memo: Pick<Memo, "name" | "attachments">;
  /** The page on show in the memo, where the sheet opens. */
  initialPage: number;
  onClose: () => void;
}

/**
 * Writing on a PDF: the drawing sheet with each of its pages as a page, the PDF's page locked
 * under it, and the writing already saved on a page loaded back. Save stores each page written
 * on as a drawing named for the PDF and the page (lib/pdfMarkup), over its earlier writing, and
 * puts the drawings right after the PDF. Pages added in the sheet are ordinary drawings, after them.
 */
const PdfMarkup = ({ pdf, attachment, memo, initialPage, onClose }: Props) => {
  const currentUser = useCurrentUser();
  const { mutateAsync: updateMemo } = useUpdateMemo(memo.name);
  // Files saved by a Save whose memo update failed, so a retry replaces them instead of adding more.
  const unlinked = useRef(new Map<string, Attachment>());
  const existing = pdfMarkups(attachment, memo.attachments);

  const pages: DrawingPage[] = Array.from({ length: pdf.numPages }, (_, index) => {
    const page = index + 1;
    const saved = existing.get(page);
    return {
      key: pageKey(page),
      load: async (signal) =>
        saved ? readDrawing(await fetchDrawingFile(saved, { signal })) : { background: await renderPdfPage(pdf, page), newerFormat: false },
    };
  });

  // The PDF's own links work in the sheet too: a page link turns to that page, anything else opens
  // in a new tab, so the writing in progress stays.
  const pageLinks = async (key: string): Promise<SheetLink[]> => {
    const page = keyPage(key);
    if (page === null) return [];
    const links = await readPageLinks(pdf, await pdf.getPage(page), window.location.origin);
    return links.map(({ box, target }) => ({
      box,
      target:
        target.kind === "page" ? { pageKey: pageKey(target.page) } : { href: target.kind === "memo" ? `/memos/${target.uid}` : target.url },
    }));
  };

  const save = async ({ order, files }: DrawingPagesResult) => {
    const current = await memoServiceClient.getMemo({ name: memo.name }).catch(() => {
      throw new DrawingActionError("editor.drawing.unavailable");
    });
    // An archived memo is read-only until it is restored, as for its drawings (DrawingViewer).
    if (
      current.state === State.ARCHIVED ||
      !isCreatorOrInstanceAdmin(current, currentUser) ||
      !current.attachments.some((item) => item.name === attachment.name)
    ) {
      throw new DrawingActionError("editor.drawing.unavailable");
    }
    const markups = pdfMarkups(attachment, current.attachments);
    const uploaded = new Map<string, Attachment>();
    const extra: Attachment[] = [];
    for (const { key, file } of files) {
      const page = keyPage(key);
      if (page === null || isNewPageKey(key)) {
        const saved = await uploadService.uploadFile({ file, previewUrl: "", replaces: unlinked.current.get(key)?.name });
        unlinked.current.set(key, saved);
        extra.push(saved);
        continue;
      }
      const named = new File([file], markupFilename(attachment.filename, page), { type: file.type });
      const over = markups.get(page);
      const replaces = over && canManageAttachment(over, currentUser) ? over.name : unlinked.current.get(key)?.name;
      const saved = await uploadService.uploadFile({ file: named, previewUrl: "", replaces });
      if (!over || saved.name !== over.name) unlinked.current.set(key, saved);
      uploaded.set(key, saved);
    }
    // The memo's attachments: the writing after the PDF in page order, then pages added in the sheet.
    const byPage = new Map<number, string>([...markups].map(([page, item]) => [page, item.name]));
    for (const [key, saved] of uploaded) {
      const page = keyPage(key);
      if (page !== null) byPage.set(page, saved.name);
    }
    const all = new Map([...current.attachments, ...uploaded.values(), ...extra].map((item) => [item.name, item]));
    const extraNames = order.flatMap((key) => extra.filter((item) => unlinked.current.get(key) === item).map((item) => item.name));
    const names = [
      ...placeMarkups(
        current.attachments.map((item) => item.name).filter((name) => !extraNames.includes(name)),
        attachment.name,
        byPage,
      ),
      ...extraNames,
    ];
    const attachments = [...new Set(names)].flatMap((name) => all.get(name) ?? []);
    try {
      await updateMemo({ update: { name: memo.name, attachments }, updateMask: ["attachments"] });
    } catch {
      throw new DrawingActionError("editor.drawing.bind-failed");
    }
    unlinked.current.clear();
    onClose();
  };

  return (
    <DrawingSheet
      mode={existing.size > 0 ? "edit" : "new"}
      pages={pages}
      initialPage={pageKey(Math.min(Math.max(1, initialPage), pdf.numPages))}
      onDone={save}
      onClose={onClose}
      pageLinks={pageLinks}
    />
  );
};

export default PdfMarkup;
