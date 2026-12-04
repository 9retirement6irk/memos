import { create } from "@bufbuild/protobuf";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DrawingTextReader from "@/components/TextExtraction/DrawingTextReader";
import ReadMyDrawings from "@/components/TextExtraction/ReadMyDrawings";
import { getDrawingReads, queueDrawingRead, resetDrawingReads, settleDrawingRead } from "@/lib/drawingText";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { MemoSchema } from "@/types/proto/api/memo_service_pb";

const mocks = vi.hoisted(() => ({
  status: { enabled: true, readDrawings: true },
  user: { name: "users/will" } as { name: string } | undefined,
  getMemo: vi.fn(),
  updateMemo: vi.fn(),
  listAttachments: vi.fn(),
  pending: vi.fn(),
  extract: vi.fn(),
  prepare: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/utils/i18n", () => ({
  useTranslate: () => (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
}));
vi.mock("@/hooks/useTextExtractionQueries", () => ({ useTextExtractionStatus: () => mocks.status }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => mocks.user }));
vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutateAsync: mocks.updateMemo }) }));
vi.mock("@/connect", () => ({
  memoServiceClient: { getMemo: mocks.getMemo },
  attachmentServiceClient: { listAttachments: mocks.listAttachments },
}));
vi.mock("@/lib/offline/outbox", () => ({ getPendingMemo: mocks.pending }));
vi.mock("@/lib/textExtraction", () => ({ extractText: mocks.extract }));
vi.mock("@/lib/textExtractionPages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/textExtractionPages")>()),
  prepareImage: mocks.prepare,
}));
vi.mock("@/lib/toast", () => ({ showErrorToast: mocks.toast }));

const drawing = (id: string, memo: string) =>
  create(AttachmentSchema, { name: `attachments/${id}`, filename: `drawing-${id}.canvas.png`, type: "image/png", memo });

beforeEach(() => {
  localStorage.clear();
  resetDrawingReads();
  mocks.status = { enabled: true, readDrawings: true };
  mocks.user = { name: "users/will" };
  for (const mock of [mocks.getMemo, mocks.updateMemo, mocks.listAttachments, mocks.pending, mocks.extract, mocks.prepare, mocks.toast]) {
    mock.mockReset();
  }
  mocks.getMemo.mockImplementation(async ({ name }: { name: string }) =>
    create(MemoSchema, { name, content: "#christmas", attachments: [drawing("list", name)] }),
  );
  mocks.updateMemo.mockResolvedValue(undefined);
  mocks.prepare.mockResolvedValue([{ kind: "image", image: { mediaType: "image/png", data: "AAAA" } }]);
  mocks.extract.mockResolvedValue({ text: "Kim - Snowman", pages: ["Kim - Snowman"], truncated: false });
});

describe("DrawingTextReader", () => {
  it("reads a saved memo's drawing and adds the text to the memo", async () => {
    render(<DrawingTextReader />);
    act(() => queueDrawingRead("memos/list"));

    await waitFor(() => expect(mocks.updateMemo).toHaveBeenCalledTimes(1));
    const { update, updateMask } = mocks.updateMemo.mock.calls[0][0];
    expect(updateMask).toEqual(["content"]);
    expect(update.name).toBe("memos/list");
    expect(update.content).toContain('text-extraction.text-from {"name":"drawing-list.canvas.png"}');
    expect(update.content).toContain("Kim - Snowman");
    expect(mocks.extract).toHaveBeenCalledWith("attachments/list", expect.any(Array), expect.any(AbortSignal));
    await waitFor(() => expect(getDrawingReads()).toEqual([]));
  });

  it("leaves the list alone while reading drawings is off, or nobody is signed in", async () => {
    mocks.status = { enabled: true, readDrawings: false };
    const { rerender } = render(<DrawingTextReader />);
    act(() => queueDrawingRead("memos/list"));
    mocks.status = { enabled: true, readDrawings: true };
    mocks.user = undefined;
    rerender(<DrawingTextReader />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.getMemo).not.toHaveBeenCalled();
    expect(getDrawingReads()).toHaveLength(1);
  });

  it("keeps a memo that is still in the outbox for later", async () => {
    mocks.pending.mockReturnValue({ name: "memos/list" });
    render(<DrawingTextReader />);
    act(() => queueDrawingRead("memos/list"));
    await waitFor(() => expect(getDrawingReads()[0]?.waits).toBe(1));
    expect(mocks.getMemo).not.toHaveBeenCalled();
  });
});

describe("ReadMyDrawings", () => {
  it("isn't offered unless drawings are read as they're saved", () => {
    mocks.status = { enabled: true, readDrawings: false };
    const { container } = render(<ReadMyDrawings />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists the memos that hold one's drawings, across pages, and says how the reading went", async () => {
    mocks.listAttachments
      .mockResolvedValueOnce({
        attachments: [
          drawing("a", "memos/one"),
          drawing("b", "memos/one"),
          create(AttachmentSchema, { name: "attachments/p", filename: "photo.png", type: "image/png", memo: "memos/photo" }),
        ],
        nextPageToken: "next",
      })
      .mockResolvedValueOnce({ attachments: [drawing("c", "memos/two"), drawing("loose", "")], nextPageToken: "" });
    render(<ReadMyDrawings />);
    expect(screen.getByRole("status")).toHaveTextContent("text-extraction.read-my-drawings-description");

    fireEvent.click(screen.getByRole("button", { name: "text-extraction.read-drawings-action" }));
    await waitFor(() => expect(getDrawingReads().map((item) => item.memo)).toEqual(["memos/one", "memos/two"]));
    expect(mocks.listAttachments.mock.calls.map(([request]) => [request.filter, request.pageToken])).toEqual([
      ['creator == "users/will"', ""],
      ['creator == "users/will"', "next"],
    ]);
    expect(screen.getByRole("status")).toHaveTextContent('text-extraction.drawings-reading {"done":0,"total":2}');

    act(() => settleDrawingRead("memos/one", { kind: "done", read: 2, failed: 0 }));
    expect(screen.getByRole("status")).toHaveTextContent('text-extraction.drawings-reading {"done":1,"total":2}');
    act(() => settleDrawingRead("memos/two", { kind: "limited", read: 0 }));
    expect(screen.getByRole("status")).toHaveTextContent('text-extraction.drawings-limit {"count":2}');
  });

  it("says so when the list of drawings can't be fetched", async () => {
    mocks.listAttachments.mockRejectedValue(new Error("the server said no"));
    render(<ReadMyDrawings />);
    fireEvent.click(screen.getByRole("button", { name: "text-extraction.read-drawings-action" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith("the server said no"));
    expect(getDrawingReads()).toEqual([]);
  });
});
