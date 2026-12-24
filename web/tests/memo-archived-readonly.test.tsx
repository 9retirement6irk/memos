import { create } from "@bufbuild/protobuf";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useLayoutEffect } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { cacheService } from "@/components/MemoEditor/edit/services/cacheService";
import { transcriptionService } from "@/components/MemoEditor/edit/services/transcriptionService";
import type { EditSessionProps } from "@/components/MemoEditor/edit/types";
import { MemoEditor, preloadMemoEditing } from "@/components/MemoEditor/MemoEditor";
import type { AudioTranscription } from "@/components/MemoMetadata/Attachment/AttachmentListView";
import MemoView from "@/components/MemoView";
import MemoBody from "@/components/MemoView/components/MemoBody";
import { MemoViewContext, useMemoViewContext } from "@/components/MemoView/MemoViewContext";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { State } from "@/types/proto/api/common_pb";
import { MemoSchema, Visibility } from "@/types/proto/api/memo_service_pb";

const state = vi.hoisted(() => ({
  memo: undefined as ReturnType<typeof currentMemo> | undefined,
  onTaskToggle: undefined as ((content: string) => void) | undefined,
  pending: undefined as unknown,
  handlerReadonly: [] as boolean[],
  drawingCanEdit: undefined as boolean | undefined,
  // The fork's own edits from a memo's body: writing on a PDF's pages, and transcribing a recording.
  pdfCanEdit: undefined as boolean | undefined,
  transcription: undefined as AudioTranscription | undefined,
}));

function currentMemo(state: State.ARCHIVED | State.NORMAL = State.NORMAL) {
  return create(MemoSchema, {
    name: "memos/1",
    creator: "users/alice",
    content: "- [ ] Task",
    visibility: Visibility.PRIVATE,
    state,
  });
}

// The rest of the module as it is: the fork's memo body reaches components that use more of it.
vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => ({ name: "users/alice" }) }));
vi.mock("@/hooks/useCanManageMemo", () => ({ useCanManageMemo: () => true }));
vi.mock("@/hooks/useOutbox", () => ({ usePendingMemo: () => state.pending }));
vi.mock("@/hooks/useMemoQueries", () => ({
  useMemoByName: () => ({ data: state.memo }),
  useMemoRecord: () => undefined,
  useUpdateMemo: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/contexts/MemoBlurContext", () => ({ useMemoBlur: () => ({ hidden: false, toggle: vi.fn() }) }));
vi.mock("@/contexts/MentionResolutionContext", () => ({ useResolvedUser: () => undefined }));
vi.mock("@/components/ColumnGrid/ColumnGridContext", () => ({
  useColumnGridUntrapped: () => ({ setUntrappedKey: vi.fn(), clearUntrappedKey: vi.fn() }),
}));
vi.mock("@/components/PagedMemoList/MemoSelectionContext", () => ({
  SelectedMemoNamesContext: { Provider: ({ children }: { children: React.ReactNode }) => children },
  useMemoSelection: () => undefined,
}));
vi.mock("@/components/MemoView/hooks", () => ({
  useImagePreview: () => ({ previewState: { items: [], open: false, index: 0 }, openPreview: vi.fn(), setPreviewOpen: vi.fn() }),
  useMemoHandlers: (options: { readonly: boolean }) => {
    state.handlerReadonly.push(options.readonly);
    return { handleMemoContentClick: vi.fn(), handleMemoContentDoubleClick: vi.fn() };
  },
}));
vi.mock("@/components/MemoReactionListView", () => ({ MemoReactionListView: () => null }));
vi.mock("@/components/MemoMetadata", () => ({
  AttachmentGallery: ({ drawings }: { drawings?: { canEdit?: boolean } }) => {
    state.drawingCanEdit = drawings?.canEdit;
    return null;
  },
  MemoMetadataRows: ({ transcription }: { transcription?: AudioTranscription }) => {
    state.transcription = transcription;
    return null;
  },
  PdfAttachment: ({ canEdit }: { canEdit?: boolean }) => {
    state.pdfCanEdit = canEdit;
    return null;
  },
}));
// What the fork's memo body asks for besides: journal settings, where a tag leads, whether the
// instance transcribes recordings, and the transcription itself.
vi.mock("@/hooks/useJournalQueries", async (importOriginal) => {
  const { defaultJournalSettings } = await import("@/lib/journal/settings");
  const settings = defaultJournalSettings((id) => id);
  return { ...(await importOriginal<typeof import("@/hooks/useJournalQueries")>()), useJournalSettings: () => ({ settings }) };
});
vi.mock("@/components/MemoEditor/view/useTagNavigation", () => ({ useTagNavigation: () => vi.fn() }));
vi.mock("@/contexts/InstanceContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/contexts/InstanceContext")>()),
  useInstance: () => ({ profile: { aiFeatures: { transcription: true } } }),
}));
vi.mock("@/components/MemoEditor/view/MemoContentView", () => ({
  MemoContentView: ({ onTaskToggle }: { onTaskToggle?: (content: string) => void }) => {
    state.onTaskToggle = onTaskToggle;
    return <div data-testid="memo-content" />;
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({}) }));
vi.mock("@/components/MemoEditor/edit/EditSession", () => ({
  EditSession: ({ onFocusModeChange, onCancel }: EditSessionProps) => {
    useLayoutEffect(() => onFocusModeChange?.(false), [onFocusModeChange]);
    return (
      <button type="button" onClick={onCancel}>
        Cancel edit
      </button>
    );
  },
}));
vi.mock("@/components/MemoView/components", async () => ({
  MemoHeader: () => (useMemoViewContext().isEditing ? null : <div data-testid="memo-header" />),
  MemoBody: (await import("@/components/MemoView/components/MemoBody")).default,
  MemoCommentListView: () => null,
  MemoParentStripView: () => null,
  SyncFailureNotice: () => null,
}));

beforeAll(() => preloadMemoEditing());

describe("archived memos are read-only in the card body", () => {
  it("does not offer task toggles for an archived memo", () => {
    state.memo = currentMemo(State.ARCHIVED);
    render(<MemoEditor name={state.memo.name} />);
    expect(state.onTaskToggle).toBeUndefined();

    state.memo = currentMemo(State.NORMAL);
    render(<MemoEditor name={state.memo.name} />);
    expect(state.onTaskToggle).toEqual(expect.any(Function));
  });

  it("locks the body handlers and drawing edits for an archived memo", () => {
    const archived = currentMemo(State.ARCHIVED);
    state.handlerReadonly = [];
    state.drawingCanEdit = undefined;
    const context = {
      memo: archived,
      creator: undefined,
      currentUser: { name: "users/alice" } as never,
      parentPage: "/",
      cardWidth: 600,
      isArchived: true,
      readonly: false,
      pending: undefined,
      blur: { hidden: false, toggle: vi.fn() } as never,
      isEditing: false,
      openEditor: vi.fn(),
      closeEditor: vi.fn(),
      onEditorFocusModeChange: vi.fn(),
      openPreview: vi.fn(),
    };
    render(
      <MemoViewContext.Provider value={context}>
        <MemoBody />
      </MemoViewContext.Provider>,
    );
    expect(state.handlerReadonly.at(-1)).toBe(true);
    expect(state.drawingCanEdit).toBe(false);
  });

  it("locks the fork's own edits for an archived memo: writing on a PDF and transcribing a recording", () => {
    const pdf = create(AttachmentSchema, { name: "attachments/pdf1", filename: "plan.pdf", type: "application/pdf" });
    const bodyOf = (memoState: State.ARCHIVED | State.NORMAL) => {
      const memo = create(MemoSchema, { ...currentMemo(memoState), attachments: [pdf] });
      state.pdfCanEdit = undefined;
      state.transcription = undefined;
      const { unmount } = render(
        <MemoViewContext.Provider
          value={{
            memo,
            creator: undefined,
            currentUser: { name: "users/alice" } as never,
            parentPage: "/",
            cardWidth: 600,
            isArchived: memoState === State.ARCHIVED,
            readonly: false,
            pending: undefined,
            blur: { hidden: false, toggle: vi.fn() } as never,
            isEditing: false,
            openEditor: vi.fn(),
            closeEditor: vi.fn(),
            onEditorFocusModeChange: vi.fn(),
            openPreview: vi.fn(),
          }}
        >
          <MemoBody />
        </MemoViewContext.Provider>,
      );
      unmount();
    };

    bodyOf(State.ARCHIVED);
    expect(state.pdfCanEdit).toBe(false);
    expect(state.transcription).toBeUndefined();

    // Restored, its creator may write on the PDF and transcribe again.
    bodyOf(State.NORMAL);
    expect(state.pdfCanEdit).toBe(true);
    expect(state.transcription).toEqual(expect.objectContaining({ transcribe: expect.any(Function) }));
  });

  it("keeps an archived memo closed while a queued offline edit exists but still opens pending new memos", () => {
    const ref = createRef<{ openEditor: () => void }>();
    state.pending = { name: "memos/1" };
    const archived = currentMemo(State.ARCHIVED);
    state.memo = archived;
    render(
      <MemoryRouter>
        <MemoView ref={ref} memo={archived} />
      </MemoryRouter>,
    );
    act(() => ref.current?.openEditor());
    expect(screen.queryByRole("button", { name: "Cancel edit" })).toBeNull();
    expect(screen.getByTestId("memo-content")).toBeInTheDocument();

    state.pending = { name: "memos/new" };
    state.memo = currentMemo(State.NORMAL);
    render(
      <MemoryRouter>
        <MemoView ref={ref} memo={state.memo} />
      </MemoryRouter>,
    );
    act(() => ref.current?.openEditor());
    expect(screen.getByRole("button", { name: "Cancel edit" })).toBeInTheDocument();
    state.pending = undefined;
  });

  it("keeps the inline editor closed for an archived memo the user can manage", () => {
    const archived = currentMemo(State.ARCHIVED);
    state.memo = archived;
    const ref = createRef<{ openEditor: () => void }>();
    const { rerender } = render(
      <MemoryRouter>
        <MemoView ref={ref} memo={archived} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("memo-content")).toBeInTheDocument();
    act(() => ref.current?.openEditor());
    expect(screen.queryByRole("button", { name: "Cancel edit" })).toBeNull();
    expect(screen.getByTestId("memo-content")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <MemoView ref={ref} memo={currentMemo(State.NORMAL)} />
      </MemoryRouter>,
    );
    act(() => ref.current?.openEditor());
    expect(screen.getByRole("button", { name: "Cancel edit" })).toBeInTheDocument();
  });
});

it("keeps the original card until its editor has restored the draft", async () => {
  const draft = Promise.withResolvers<undefined>();
  vi.stubGlobal("indexedDB", {});
  const restore = vi.spyOn(cacheService, "restore").mockReturnValue(draft.promise);
  try {
    const ref = createRef<{ openEditor: () => void }>();
    state.memo = currentMemo();
    render(
      <MemoryRouter>
        <MemoView ref={ref} memo={state.memo} />
      </MemoryRouter>,
    );
    const header = screen.getByTestId("memo-header");
    const content = screen.getByTestId("memo-content");
    act(() => ref.current?.openEditor());
    act(() => ref.current?.openEditor());
    expect(restore).toHaveBeenCalledOnce();
    expect(screen.getByTestId("memo-header")).toBe(header);
    expect(screen.getByTestId("memo-content")).toBe(content);

    await act(async () => draft.resolve(undefined));
    const cancel = await screen.findByRole("button", { name: "Cancel edit" });
    expect(header).not.toBeInTheDocument();
    expect(content).not.toBeInTheDocument();
    fireEvent.click(cancel);
    expect(screen.getByTestId("memo-header")).toBeInTheDocument();
    expect(screen.getByTestId("memo-content")).toBeInTheDocument();
  } finally {
    restore.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("keeps a recording's transcription running when the card switches to editing", async () => {
  const request = Promise.withResolvers<string>();
  const read = vi.spyOn(transcriptionService, "transcribeAttachment").mockReturnValue(request.promise);
  try {
    const ref = createRef<{ openEditor: () => void }>();
    const audio = create(AttachmentSchema, { name: "attachments/voice", filename: "voice.webm", type: "audio/webm" });
    state.memo = create(MemoSchema, { ...currentMemo(), attachments: [audio] });
    const { unmount } = render(
      <MemoryRouter>
        <MemoView ref={ref} memo={state.memo} />
      </MemoryRouter>,
    );
    act(() => {
      state.transcription?.transcribe(audio);
    });
    expect(read).toHaveBeenCalledOnce();
    const signal = read.mock.calls[0][1];
    act(() => ref.current?.openEditor());
    const cancel = await screen.findByRole("button", { name: "Cancel edit" });
    expect(signal?.aborted).toBe(false);
    fireEvent.click(cancel);
    expect(state.transcription?.transcribing).toBe(audio.name);
    unmount();
    expect(signal?.aborted).toBe(true);
  } finally {
    request.resolve("");
    read.mockRestore();
  }
});
