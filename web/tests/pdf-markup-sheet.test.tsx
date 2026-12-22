import { create } from "@bufbuild/protobuf";
import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PdfMarkup from "@/components/MemoMetadata/Attachment/PdfMarkup";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { State } from "@/types/proto/api/common_pb";
import { MemoSchema } from "@/types/proto/api/memo_service_pb";

const mocks = vi.hoisted(() => ({
  sheet: vi.fn(),
  upload: vi.fn(),
  getMemo: vi.fn(),
  updateMemo: vi.fn(),
  readDrawing: vi.fn(),
  renderPage: vi.fn(),
}));

vi.mock("@/components/DrawingSheet", () => ({
  DrawingSheet: (props: unknown) => {
    mocks.sheet(props);
    return null;
  },
  fetchDrawingFile: vi.fn(async () => new Blob(["saved"])),
  readDrawing: mocks.readDrawing,
  isNewPageKey: (key: string) => key.startsWith("drawing-page:new:"),
}));
vi.mock("@/components/MemoEditor/edit/services/uploadService", () => ({ uploadService: { uploadFile: mocks.upload } }));
vi.mock("@/connect", () => ({ memoServiceClient: { getMemo: mocks.getMemo } }));
vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutateAsync: mocks.updateMemo }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => ({ name: "users/1", role: 3 }) }));
vi.mock("@/lib/pdfMarkup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pdfMarkup")>()),
  renderPdfPage: mocks.renderPage,
}));

const attachment = (name: string, filename: string) => create(AttachmentSchema, { name, filename, creator: "users/1" });
const pdf = attachment("attachments/pdf", "goals.pdf");
const page2 = attachment("attachments/p2", "goals.pdf.p2.canvas.png");
const other = attachment("attachments/other", "photo.jpg");
const memo = create(MemoSchema, { name: "memos/1", creator: "users/1", attachments: [pdf, other, page2] });
const fakePdf = { numPages: 3 } as never;

type SheetProps = {
  mode: string;
  pages: { key: string; load: (signal: AbortSignal) => Promise<unknown> }[];
  initialPage: string;
  onDone: (result: { order: string[]; files: { key: string; file: File }[] }) => Promise<void>;
};
const sheet = () => mocks.sheet.mock.calls.at(-1)?.[0] as SheetProps;

describe("writing on a PDF in the drawing sheet", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.getMemo.mockResolvedValue(memo);
    mocks.readDrawing.mockResolvedValue({ scene: { elements: [] } });
    mocks.renderPage.mockResolvedValue(new Blob(["page"]));
  });

  it("opens each page of the PDF on the page on show, the saved writing loaded back", async () => {
    render(<PdfMarkup pdf={fakePdf} attachment={pdf} memo={memo} initialPage={2} onClose={vi.fn()} />);
    expect(sheet().mode).toBe("edit");
    expect(sheet().pages.map((page) => page.key)).toEqual(["pdf-page:1", "pdf-page:2", "pdf-page:3"]);
    expect(sheet().initialPage).toBe("pdf-page:2");
    expect(await sheet().pages[0].load(new AbortController().signal)).toEqual({ background: expect.any(Blob), newerFormat: false });
    expect(mocks.renderPage).toHaveBeenCalledWith(fakePdf, 1);
    expect(await sheet().pages[1].load(new AbortController().signal)).toEqual({ scene: { elements: [] } });
    expect(mocks.renderPage).toHaveBeenCalledTimes(1);
  });

  it("saves each page written on after the PDF, over its earlier writing", async () => {
    mocks.upload.mockImplementation(async ({ file, replaces }: { file: File; replaces?: string }) =>
      replaces ? attachment(replaces, file.name) : attachment(`attachments/new-${file.name}`, file.name),
    );
    const onClose = vi.fn();
    render(<PdfMarkup pdf={fakePdf} attachment={pdf} memo={memo} initialPage={1} onClose={onClose} />);
    await act(() =>
      sheet().onDone({
        order: ["pdf-page:1", "pdf-page:2", "pdf-page:3", "drawing-page:new:1"],
        files: [
          { key: "pdf-page:3", file: new File(["3"], "drawing-1.canvas.png", { type: "image/png" }) },
          { key: "pdf-page:2", file: new File(["2"], "drawing-2.canvas.png", { type: "image/png" }) },
          { key: "drawing-page:new:1", file: new File(["n"], "drawing-3.canvas.png", { type: "image/png" }) },
        ],
      }),
    );
    expect(mocks.upload).toHaveBeenCalledWith(
      expect.objectContaining({ file: expect.objectContaining({ name: "goals.pdf.p3.canvas.png" }) }),
    );
    expect(mocks.upload).toHaveBeenCalledWith(
      expect.objectContaining({ replaces: "attachments/p2", file: expect.objectContaining({ name: "goals.pdf.p2.canvas.png" }) }),
    );
    const saved = mocks.updateMemo.mock.calls[0][0];
    expect(saved.updateMask).toEqual(["attachments"]);
    expect(saved.update.attachments.map((item: { name: string }) => item.name)).toEqual([
      "attachments/pdf",
      "attachments/p2",
      "attachments/new-goals.pdf.p3.canvas.png",
      "attachments/other",
      "attachments/new-drawing-3.canvas.png",
    ]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("refuses to save once the server says the memo is archived", async () => {
    mocks.getMemo.mockResolvedValue(create(MemoSchema, { ...memo, state: State.ARCHIVED }));
    render(<PdfMarkup pdf={fakePdf} attachment={pdf} memo={memo} initialPage={1} onClose={vi.fn()} />);
    const written = { key: "pdf-page:1", file: new File(["1"], "drawing-1.canvas.png", { type: "image/png" }) };
    await expect(sheet().onDone({ order: ["pdf-page:1", "pdf-page:2", "pdf-page:3"], files: [written] })).rejects.toThrow(
      "editor.drawing.unavailable",
    );
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.updateMemo).not.toHaveBeenCalled();
  });

  it("refuses to save when the PDF has left the memo", async () => {
    mocks.getMemo.mockResolvedValue(create(MemoSchema, { name: "memos/1", creator: "users/1", attachments: [other] }));
    render(<PdfMarkup pdf={fakePdf} attachment={pdf} memo={memo} initialPage={1} onClose={vi.fn()} />);
    await expect(sheet().onDone({ order: [], files: [] })).rejects.toThrow("editor.drawing.unavailable");
    expect(mocks.updateMemo).not.toHaveBeenCalled();
  });
});
