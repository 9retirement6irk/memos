import { create } from "@bufbuild/protobuf";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isInlinePdf } from "@/components/MemoMetadata/Attachment/attachmentHelpers";
import PdfAttachment from "@/components/MemoMetadata/Attachment/PdfAttachment";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { MemoSchema } from "@/types/proto/api/memo_service_pb";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  render: vi.fn(),
  links: vi.fn(),
  readDrawing: vi.fn(),
  inkPicture: vi.fn(),
  inkLinks: vi.fn(),
  buildWrittenPdf: vi.fn(),
}));

vi.mock("@/components/MemoMetadata/Attachment/writtenPdf", () => ({ buildWrittenPdf: mocks.buildWrittenPdf }));

vi.mock("@/components/DrawingSheet", () => ({
  fetchDrawingFile: vi.fn(async () => new Blob(["drawing"])),
  readDrawing: mocks.readDrawing,
}));
vi.mock("@/components/MemoMetadata/Attachment/PdfMarkup", () => ({
  default: ({ initialPage }: { initialPage: number }) => <div data-testid="pdf-markup">{initialPage}</div>,
}));
vi.mock("@/lib/pdfMarkup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pdfMarkup")>()),
  inkLinks: mocks.inkLinks,
}));
vi.mock("@/components/MemoMetadata/Attachment/pdfInk", () => ({ inkPicture: mocks.inkPicture }));

vi.mock("@/hooks/useMediaQuery", () => ({ default: () => true }));
vi.mock("@/lib/pdfLinks", () => ({ readPageLinks: mocks.links }));

vi.mock("@/components/MemoMetadata/Attachment/pdfDocument", () => ({ openPdf: mocks.open }));
vi.mock("@/utils/i18n", () => ({
  useTranslate: () => (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
}));

const fakePdf = (numPages: number) => ({
  numPages,
  getPage: vi.fn(async (pageNumber: number) => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
    render: (params: unknown) => {
      mocks.render(pageNumber, params);
      return { promise: Promise.resolve(), cancel: vi.fn() };
    },
  })),
});

const pdfAttachment = (overrides: Partial<{ type: string; externalLink: string }> = {}) =>
  create(AttachmentSchema, { name: "attachments/a1", filename: "quote.pdf", type: "application/pdf", size: 2048n, ...overrides });

describe("PdfAttachment", () => {
  beforeEach(() => {
    mocks.open.mockReset();
    mocks.render.mockReset();
    mocks.readDrawing.mockReset();
    mocks.inkPicture.mockReset();
    mocks.inkLinks.mockReset();
    mocks.buildWrittenPdf.mockReset();
    mocks.links.mockReset();
    mocks.links.mockResolvedValue([]);
  });

  it("shows the writing saved on a page over it, with the links written there, and opens the sheet to write", async () => {
    const ink = new Blob(["ink"]);
    const wash = new Blob(["wash"]);
    URL.createObjectURL = vi.fn((blob: Blob) => (blob === ink ? "blob:ink" : "blob:wash"));
    URL.revokeObjectURL = vi.fn();
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(3)), close: vi.fn() });
    mocks.readDrawing.mockResolvedValue({ scene: { elements: [] } });
    mocks.inkPicture.mockResolvedValue({ width: 2, height: 2, ink, wash });
    mocks.inkLinks.mockReturnValue([{ box: { left: 0.5, top: 0.5, width: 0.2, height: 0.05 }, target: { kind: "memo", uid: "goals" } }]);
    const pdf = pdfAttachment();
    const memo = create(MemoSchema, {
      name: "memos/1",
      attachments: [pdf, create(AttachmentSchema, { name: "attachments/p1", filename: "quote.pdf.p1.canvas.png", type: "image/png" })],
    });
    render(
      <MemoryRouter>
        <PdfAttachment attachment={pdf} memoName="memos/1" memo={memo} canEdit />
      </MemoryRouter>,
    );

    await waitFor(() => expect(document.querySelector("[data-pdf-ink]")).toHaveAttribute("src", "blob:ink"));
    // A highlighter's wash is multiplied over the page, as on the sheet.
    expect(document.querySelector("[data-pdf-wash]")).toHaveAttribute("src", "blob:wash");
    expect(document.querySelector("[data-pdf-wash]")).toHaveClass("mix-blend-multiply");
    expect(screen.getByRole("link", { name: "attachment-pdf.open-memo" })).toHaveAttribute("href", "/memos/goals");
    fireEvent.click(screen.getByRole("button", { name: 'attachment-pdf.write-on-name {"name":"quote.pdf"}' }));
    expect(await screen.findByTestId("pdf-markup")).toHaveTextContent("1");

    // Page 2 has no writing.
    fireEvent.click(screen.getByRole("button", { name: "attachment-pdf.next-page" }));
    await waitFor(() => expect(document.querySelector("[data-pdf-ink]")).toBeNull());
  });

  it("opens a page full screen on a click, where Edit writes on the page on show", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(3)), close: vi.fn() });
    const pdf = pdfAttachment();
    const memo = create(MemoSchema, { name: "memos/1", attachments: [pdf] });
    const onCard = vi.fn();
    render(
      <MemoryRouter>
        <div onClick={onCard} onDoubleClick={onCard}>
          <PdfAttachment attachment={pdf} memoName="memos/1" memo={memo} canEdit />
        </div>
      </MemoryRouter>,
    );

    const view = await screen.findByRole("button", { name: 'attachment-pdf.view-name {"name":"quote.pdf"}' });
    fireEvent.click(screen.getByRole("button", { name: "attachment-pdf.next-page" }));
    onCard.mockClear();
    fireEvent.doubleClick(view);
    fireEvent.click(view);
    expect(onCard).not.toHaveBeenCalled();

    const viewer = await waitFor(() => {
      const element = document.querySelector<HTMLElement>("[data-pdf-viewer]");
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    // The viewer opens on the memo's page, from the PDF already open.
    expect(within(viewer).getByText('attachment-pdf.page-of {"current":2,"total":3}')).toBeInTheDocument();
    expect(within(viewer).getByText("quote.pdf")).toBeInTheDocument();
    expect(mocks.open).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    expect(within(viewer).getByText('attachment-pdf.page-of {"current":3,"total":3}')).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole("button", { name: "attachment-pdf.previous-page" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "common.edit" }));
    expect(await screen.findByTestId("pdf-markup")).toHaveTextContent("2");
  });

  it("closes the viewer on the page it was on, and offers Edit only to whoever may change the memo", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(3)), close: vi.fn() });
    const pdf = pdfAttachment();
    render(
      <MemoryRouter>
        <PdfAttachment attachment={pdf} memoName="memos/1" memo={create(MemoSchema, { name: "memos/1", attachments: [pdf] })} />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: 'attachment-pdf.view-name {"name":"quote.pdf"}' }));
    const viewer = await waitFor(() => document.querySelector<HTMLElement>("[data-pdf-viewer]") ?? Promise.reject(new Error("no viewer")));
    expect(within(viewer).queryByRole("button", { name: "common.edit" })).toBeNull();
    fireEvent.keyDown(viewer, { key: "End" });
    fireEvent.click(within(viewer).getByRole("button", { name: "common.close" }));
    await waitFor(() => expect(document.querySelector("[data-pdf-viewer]")).toBeNull());
    expect(screen.getByText('attachment-pdf.page-of {"current":3,"total":3}')).toBeInTheDocument();
  });

  it("opens and downloads the PDF with the writing on it, with the original in the Download menu", async () => {
    URL.createObjectURL = vi.fn(() => "blob:written");
    URL.revokeObjectURL = vi.fn();
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(2)), close: vi.fn() });
    mocks.readDrawing.mockResolvedValue({ scene: { elements: [] } });
    mocks.inkPicture.mockResolvedValue(null);
    mocks.inkLinks.mockReturnValue([]);
    mocks.buildWrittenPdf.mockResolvedValue(new Blob(["%PDF"]));
    const pdf = pdfAttachment();
    const page2 = create(AttachmentSchema, { name: "attachments/p2", filename: "quote.pdf.p2.canvas.png", type: "image/png" });
    render(<PdfAttachment attachment={pdf} memoName="memos/1" memo={create(MemoSchema, { name: "memos/1", attachments: [pdf, page2] })} />);

    // One Download, asking which.
    const download = await screen.findByRole("button", { name: 'common.download-name {"name":"quote.pdf"}' });
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    fireEvent.click(download);
    fireEvent.click(await screen.findByRole("menuitem", { name: "attachment-pdf.download-original" }));
    await waitFor(() => expect(clicked).toHaveBeenCalledTimes(1));
    const original = clicked.mock.contexts[0] as HTMLAnchorElement;
    expect(original.href).toMatch(/\/file\/attachments\/a1\/quote\.pdf$/);
    expect(original.download).toBe("quote.pdf");
    expect(mocks.buildWrittenPdf).not.toHaveBeenCalled();

    fireEvent.click(download);
    fireEvent.click(await screen.findByRole("menuitem", { name: "attachment-pdf.download-with-writing" }));
    await waitFor(() => expect(clicked).toHaveBeenCalledTimes(2));
    const [url, markups] = mocks.buildWrittenPdf.mock.calls[0];
    expect(url).toMatch(/\/file\/attachments\/a1\/quote\.pdf$/);
    expect([...(markups as Map<number, unknown>).keys()]).toEqual([2]);
    expect((clicked.mock.contexts[1] as HTMLAnchorElement).download).toBe("quote (with writing).pdf");

    const tab = { location: { href: "" }, opener: {}, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as never);
    fireEvent.click(screen.getByRole("button", { name: 'attachment-pdf.open-with-writing {"name":"quote.pdf"}' }));
    await waitFor(() => expect(tab.location.href).toBe("blob:written"));
    expect(tab.opener).toBeNull();
    clicked.mockRestore();
  });

  it("offers writing only to whoever may change the memo", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(1)), close: vi.fn() });
    const pdf = pdfAttachment();
    render(<PdfAttachment attachment={pdf} memoName="memos/1" memo={create(MemoSchema, { name: "memos/1", attachments: [pdf] })} />);
    await waitFor(() => expect(mocks.render).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /attachment-pdf\.write-on/ })).toBeNull();
  });

  it("makes the page's links work: to a page, a memo, and a web page", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(3)), close: vi.fn() });
    const box = { left: 0.1, top: 0.2, width: 0.3, height: 0.05 };
    mocks.links.mockImplementation(async (_pdf: unknown, page: unknown) =>
      page
        ? [
            { box, target: { kind: "page", page: 3 } },
            { box, target: { kind: "memo", uid: "goals" } },
            { box, target: { kind: "url", url: "https://example.com/planner" } },
          ]
        : [],
    );
    const onCard = vi.fn();
    render(
      <MemoryRouter>
        <div onClick={onCard}>
          <PdfAttachment attachment={pdfAttachment()} />
        </div>
      </MemoryRouter>,
    );

    const toPage = await screen.findByRole("button", { name: 'attachment-pdf.go-to-page {"page":3}' });
    expect(toPage).toHaveStyle({ left: "10%", top: "20%", width: "30%", height: "5%" });
    expect(screen.getByRole("link", { name: "attachment-pdf.open-memo" })).toHaveAttribute("href", "/memos/goals");
    const web = screen.getByRole("link", { name: 'attachment-pdf.open-link {"url":"https://example.com/planner"}' });
    expect(web).toHaveAttribute("target", "_blank");
    expect(web).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.click(toPage);
    await waitFor(() => expect(mocks.render).toHaveBeenCalledWith(3, expect.anything()));
    expect(screen.getByText('attachment-pdf.page-of {"current":3,"total":3}')).toBeInTheDocument();
    expect(onCard).not.toHaveBeenCalled();
  });

  it("opens the file from this instance and draws its first page", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(3)), close: vi.fn() });
    render(<PdfAttachment attachment={pdfAttachment()} />);

    expect(mocks.open).toHaveBeenCalledWith(`${window.location.origin}/file/attachments/a1/quote.pdf`);
    await waitFor(() => expect(mocks.render).toHaveBeenCalledWith(1, expect.anything()));
    expect(screen.getByRole("img", { name: /quote\.pdf, attachment-pdf\.page-of/ })).toBeInTheDocument();
    expect(screen.getByText('attachment-pdf.page-of {"current":1,"total":3}')).toBeInTheDocument();
  });

  it("pages forward and back, stopping at the ends", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(2)), close: vi.fn() });
    render(<PdfAttachment attachment={pdfAttachment()} />);

    const previous = await screen.findByRole("button", { name: "attachment-pdf.previous-page" });
    const next = screen.getByRole("button", { name: "attachment-pdf.next-page" });
    expect(previous).toBeDisabled();

    fireEvent.click(next);
    await waitFor(() => expect(mocks.render).toHaveBeenCalledWith(2, expect.anything()));
    expect(screen.getByText('attachment-pdf.page-of {"current":2,"total":2}')).toBeInTheDocument();
    expect(next).toBeDisabled();
  });

  it("shows no pager for a one-page PDF", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(1)), close: vi.fn() });
    render(<PdfAttachment attachment={pdfAttachment()} />);
    await screen.findByText('attachment-pdf.page-of {"current":1,"total":1}');
    expect(screen.queryByRole("button", { name: "attachment-pdf.next-page" })).toBeNull();
  });

  it("falls back to the file row when the PDF can't be opened", async () => {
    mocks.open.mockReturnValue({ document: Promise.reject(new Error("encrypted")), close: vi.fn() });
    const { container } = render(<PdfAttachment attachment={pdfAttachment()} />);
    await waitFor(() => expect(container.querySelector("[data-pdf-attachment]")).toBeNull());
    expect(screen.getByTitle(/common\.open-name/)).toHaveTextContent("quote.pdf");
  });

  it("closes the PDF when the memo goes away", async () => {
    const close = vi.fn();
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(1)), close });
    const { unmount } = render(<PdfAttachment attachment={pdfAttachment()} />);
    unmount();
    expect(close).toHaveBeenCalled();
  });

  it("keeps download and open-in-new-tab links", async () => {
    mocks.open.mockReturnValue({ document: Promise.resolve(fakePdf(1)), close: vi.fn() });
    render(<PdfAttachment attachment={pdfAttachment()} />);
    expect(screen.getByRole("link", { name: /common\.download-name/ })).toHaveAttribute("download");
    expect(screen.getByRole("link", { name: /common\.open-name/ })).toHaveAttribute("target", "_blank");
  });
});

describe("isInlinePdf", () => {
  it("shows PDFs this instance serves inline", () => {
    expect(isInlinePdf(pdfAttachment())).toBe(true);
  });

  it("keeps other files and PDFs on other sites as rows", () => {
    expect(isInlinePdf(pdfAttachment({ type: "text/plain" }))).toBe(false);
    expect(isInlinePdf(pdfAttachment({ externalLink: "https://example.com/quote.pdf" }))).toBe(false);
  });
});
