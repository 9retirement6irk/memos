import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { create } from "@bufbuild/protobuf";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { insertSceneChunk, type Scene } from "@usememos/canvas";
import { forwardRef, type ReactNode, useImperativeHandle } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingSheetProps } from "@/components/DrawingSheet/DrawingSheet";
import DrawingViewer from "@/components/DrawingSheet/DrawingViewer";
import type { DrawingPage, DrawingPagesResult } from "@/components/DrawingSheet/pages";
import { drawingSoundFile, findDrawingSound, isDrawingSoundOf, uniqueDrawingFilename } from "@/components/DrawingSheet/sound";
import { useDrawing } from "@/components/MemoEditor/edit/hooks";
import { EditorProvider, useEditorContext } from "@/components/MemoEditor/edit/state";
import type { LocalFile } from "@/components/MemoEditor/edit/types/attachment";
import { type Attachment, AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { MemoSchema } from "@/types/proto/api/memo_service_pb";
import { User_Role, UserSchema } from "@/types/proto/api/user_service_pb";

const mocks = vi.hoisted(() => ({
  currentUser: undefined as unknown,
  sheet: undefined as DrawingSheetProps | undefined,
  uploadFile: vi.fn(),
  updateMemo: vi.fn(),
  getMemo: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({ default: () => mocks.currentUser }));
// The sheet is the paint mode's business, tested on its own; here it only hands over what Done would.
vi.mock("@/components/DrawingSheet/DrawingSheet", () => ({
  default: (props: DrawingSheetProps) => {
    mocks.sheet = props;
    return <div data-testid="sheet" />;
  },
}));
vi.mock("@usememos/canvas/react", () => ({
  Canvas: forwardRef((props: { ariaLabel?: string }, ref) => {
    useImperativeHandle(ref, () => ({ zoomToFit: vi.fn(), getViewport: () => ({ zoom: 1, scrollX: 0, scrollY: 0 }), zoomTo: vi.fn() }), []);
    return <div role="img" aria-label={props.ariaLabel} />;
  }),
}));
vi.mock("@/components/MemoEditor/edit/services/uploadService", () => ({ uploadService: { uploadFile: mocks.uploadFile } }));
vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutateAsync: mocks.updateMemo }) }));
vi.mock("@/connect", () => ({ memoServiceClient: { getMemo: mocks.getMemo } }));
vi.mock("@/hooks/useImmichQueries", () => ({ useImmichConnection: () => ({ data: undefined }) }));
vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));

const fixturePng = new Uint8Array(readFileSync(resolve(__dirname, "fixtures/canvas/v1.canvas.png")));
const scene = {
  type: "memos-canvas",
  version: 1,
  elements: [],
  files: {},
  appState: { viewBackgroundColor: "#ffffff", zoom: 1, scrollX: 0, scrollY: 0, handDrawn: false },
} as unknown as Scene;
const drawingBytes = async () => new Uint8Array(await insertSceneChunk(fixturePng, scene));

const artist = create(UserSchema, { name: "users/artist", role: User_Role.USER });
const drawing = create(AttachmentSchema, {
  name: "attachments/d1",
  creator: artist.name,
  filename: "drawing-20261106-101500.canvas.png",
  type: "image/png",
});
const savedSound = create(AttachmentSchema, {
  name: "attachments/s1",
  creator: artist.name,
  filename: "drawing-20261106-101500.sound.webm",
  type: "audio/webm",
});
const photo = create(AttachmentSchema, { name: "attachments/photo", creator: artist.name, filename: "photo.png", type: "image/png" });

const recorded = new Blob(["recorded"], { type: "audio/webm" });
const chosen = new Blob(["chosen"], { type: "audio/mp4" });
const signal = () => new AbortController().signal;
const pngFile = async (name: string) => new File([await drawingBytes()], name, { type: "image/png" });

/** The fetch the file routes answer: the saved sound's bytes for its address, a drawing for any other. */
const stubFiles = async () => {
  const bytes = await drawingBytes();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("/s1/") ? new Response("saved sound", { headers: { "Content-Type": "audio/webm" } }) : new Response(bytes),
    ),
  );
};

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
});

beforeEach(async () => {
  mocks.currentUser = artist;
  mocks.sheet = undefined;
  mocks.uploadFile.mockReset();
  mocks.updateMemo.mockReset().mockResolvedValue(undefined);
  mocks.getMemo.mockReset();
  await stubFiles();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a drawing's sound file", () => {
  const name = "drawing-20261218-213800.canvas.png";

  it("is named after its drawing, with the extension of its type", () => {
    expect(drawingSoundFile(new Blob([], { type: "audio/webm;codecs=opus" }), name).name).toBe("drawing-20261218-213800.sound.webm");
    expect(drawingSoundFile(new Blob([], { type: "audio/mp4" }), name).name).toBe("drawing-20261218-213800.sound.m4a");
    expect(drawingSoundFile(new Blob([], { type: "audio/mpeg" }), name).name).toBe("drawing-20261218-213800.sound.mp3");
    expect(drawingSoundFile(new Blob([], { type: "audio/x-aiff" }), name).name).toBe("drawing-20261218-213800.sound.aiff");
    expect(drawingSoundFile(new Blob([]), name).name).toBe("drawing-20261218-213800.sound.audio");
    expect(drawingSoundFile(new Blob([], { type: "audio/mp4" }), name).type).toBe("audio/mp4");
  });

  it("goes with its own drawing only", () => {
    expect(isDrawingSoundOf("drawing-20261218-213800.sound.webm", name)).toBe(true);
    expect(isDrawingSoundOf("DRAWING-20261218-213800.SOUND.M4A", name)).toBe(true);
    expect(isDrawingSoundOf("drawing-20261218-213800-2.sound.webm", name)).toBe(false);
    expect(isDrawingSoundOf("drawing-20261218-213800.sound.webm", "drawing-20261218-213800-2.canvas.png")).toBe(false);
    expect(isDrawingSoundOf("drawing-20261218-213800.sound.tar.gz", name)).toBe(false);
    expect(isDrawingSoundOf("photo.sound.webm", "photo.png")).toBe(false);
  });

  it("is found among a memo's attachments, but not as a link to another site", () => {
    const linked = create(AttachmentSchema, { ...savedSound, name: "attachments/linked", externalLink: "https://example.com/a.webm" });
    expect(findDrawingSound([drawing, linked, savedSound], drawing.filename)).toBe(savedSound);
    expect(findDrawingSound([drawing, linked], drawing.filename)).toBeUndefined();
  });

  it("keeps drawings saved together apart by number", () => {
    const taken = new Set([name, "drawing-20261218-213800-2.canvas.png"]);
    expect(uniqueDrawingFilename(name, new Set())).toBe(name);
    expect(uniqueDrawingFilename(name, taken)).toBe("drawing-20261218-213800-3.canvas.png");
  });
});

const toLocalFile = (file: File): LocalFile => ({ file, previewUrl: `blob:${file.name}`, origin: "upload" });
const wrapper = ({ children }: { children: ReactNode }) => <EditorProvider>{children}</EditorProvider>;
const renderDrawing = () =>
  renderHook(
    () => {
      const editor = useEditorContext();
      return { drawing: useDrawing(toLocalFile), editor };
    },
    { wrapper },
  );
const pageDone = (key: string, file: File, sound: Blob | null | undefined): DrawingPagesResult => ({
  order: [key],
  files: [{ key, file, sound }],
});
const readSound = async (page: DrawingPage | undefined) => (await page?.loadSound?.(signal())) ?? null;
const named = (localFiles: readonly LocalFile[]) => localFiles.map((item) => [item.file.name, item.replaces]);

describe("a page's sound in the memo editor", () => {
  it("adds a first sound right after its drawing, named after the drawing's new file", async () => {
    const { result } = renderDrawing();
    act(() => result.current.editor.dispatch(result.current.editor.actions.setMetadata({ attachments: [drawing, photo] })));
    act(() => result.current.drawing.openNew());
    const session = result.current.drawing.session;
    const added = session?.initialPage ?? "";
    expect(await readSound(session?.pages[0])).toBeNull();

    act(() =>
      result.current.drawing.done({
        order: [drawing.name, added],
        files: [
          { key: drawing.name, file: new File(["a"], "drawing-20261218-213800.canvas.png", { type: "image/png" }), sound: recorded },
          { key: added, file: new File(["b"], "drawing-20261218-213800-2.canvas.png", { type: "image/png" }), sound: chosen },
        ],
      }),
    );

    const state = result.current.editor.getState();
    expect(named(state.localFiles)).toEqual([
      ["drawing-20261218-213800.canvas.png", drawing.name],
      ["drawing-20261218-213800.sound.webm", undefined],
      ["drawing-20261218-213800-2.canvas.png", undefined],
      ["drawing-20261218-213800-2.sound.m4a", undefined],
    ]);
    expect(state.attachmentOrder).toEqual([
      drawing.name,
      "blob:drawing-20261218-213800.sound.webm",
      "blob:drawing-20261218-213800-2.canvas.png",
      "blob:drawing-20261218-213800-2.sound.m4a",
      photo.name,
    ]);
  });

  it("saves a changed sound over the saved one, and takes it out when the page has none", async () => {
    const { result } = renderDrawing();
    act(() => result.current.editor.dispatch(result.current.editor.actions.setMetadata({ attachments: [drawing, savedSound] })));

    await act(() => result.current.drawing.openExisting({ kind: "attachment", attachment: drawing }));
    const opened = result.current.drawing.session?.pages[0];
    const read = await readSound(opened);
    expect(await read?.text()).toBe("saved sound");

    const edited = await pngFile("drawing-20261218-213800.canvas.png");
    act(() => result.current.drawing.done(pageDone(drawing.name, edited, chosen)));
    let state = result.current.editor.getState();
    // Both wait to upload over the saved files, which keep their places.
    expect(named(state.localFiles)).toEqual([
      ["drawing-20261218-213800.canvas.png", drawing.name],
      ["drawing-20261218-213800.sound.m4a", savedSound.name],
    ]);
    expect(state.metadata.attachments).toEqual([drawing, savedSound]);

    // Opened again, the page's sound is the one waiting to upload.
    await act(() => result.current.drawing.openExisting({ kind: "local", localFile: state.localFiles[0] }));
    const reopened = result.current.drawing.session?.pages[0];
    expect(await (await readSound(reopened))?.text()).toBe("chosen");

    const editedAgain = await pngFile("drawing-20261218-214500.canvas.png");
    act(() => result.current.drawing.done(pageDone(state.localFiles[0].previewUrl, editedAgain, null)));
    state = result.current.editor.getState();
    expect(named(state.localFiles)).toEqual([["drawing-20261218-214500.canvas.png", drawing.name]]);
    expect(state.metadata.attachments).toEqual([drawing]);
  });

  it("swaps the sound of a drawing not saved yet, and drops it with no sound", async () => {
    const local = toLocalFile(await pngFile("drawing-1.canvas.png"));
    const localSound = toLocalFile(new File(["first"], "drawing-1.sound.webm", { type: "audio/webm" }));
    const { result } = renderDrawing();
    act(() => result.current.editor.dispatch(result.current.editor.actions.setLocalFiles([local, localSound])));

    await act(() => result.current.drawing.openExisting({ kind: "local", localFile: local }));
    expect(await readSound(result.current.drawing.session?.pages[0])).toBe(localSound.file);
    const edited = await pngFile("drawing-2.canvas.png");
    act(() => result.current.drawing.done(pageDone(local.previewUrl, edited, chosen)));
    expect(named(result.current.editor.getState().localFiles)).toEqual([
      ["drawing-2.canvas.png", undefined],
      ["drawing-2.sound.m4a", undefined],
    ]);

    const [swapped] = result.current.editor.getState().localFiles;
    await act(() => result.current.drawing.openExisting({ kind: "local", localFile: swapped }));
    const editedAgain = await pngFile("drawing-3.canvas.png");
    act(() => result.current.drawing.done(pageDone(swapped.previewUrl, editedAgain, null)));
    expect(named(result.current.editor.getState().localFiles)).toEqual([["drawing-3.canvas.png", undefined]]);
  });

  it("leaves someone else's sound in place and adds the page's new sound beside it", async () => {
    const othersSound = create(AttachmentSchema, { ...savedSound, creator: "users/other" });
    const { result } = renderDrawing();
    act(() => result.current.editor.dispatch(result.current.editor.actions.setMetadata({ attachments: [drawing, othersSound] })));

    await act(() => result.current.drawing.openExisting({ kind: "attachment", attachment: drawing }));
    const edited = await pngFile("drawing-20261218-213800.canvas.png");
    act(() => result.current.drawing.done(pageDone(drawing.name, edited, chosen)));

    const state = result.current.editor.getState();
    expect(state.metadata.attachments).toEqual([drawing, othersSound]);
    expect(named(state.localFiles)).toEqual([
      ["drawing-20261218-213800.canvas.png", drawing.name],
      ["drawing-20261218-213800.sound.m4a", undefined],
    ]);
  });

  it("gives an edit saved beside someone else's drawing a sound of its own", async () => {
    const othersDrawing = create(AttachmentSchema, { ...drawing, creator: "users/other" });
    const { result } = renderDrawing();
    act(() => result.current.editor.dispatch(result.current.editor.actions.setMetadata({ attachments: [othersDrawing, savedSound] })));

    await act(() => result.current.drawing.openExisting({ kind: "attachment", attachment: othersDrawing }));
    const read = await readSound(result.current.drawing.session?.pages[0]);
    const copy = await pngFile("drawing-20261218-213800.canvas.png");
    act(() => result.current.drawing.done(pageDone(othersDrawing.name, copy, read)));

    // The drawing and its sound stay as they were; the copy and a copy of its sound follow them.
    const state = result.current.editor.getState();
    expect(state.metadata.attachments).toEqual([othersDrawing, savedSound]);
    expect(named(state.localFiles)).toEqual([
      ["drawing-20261218-213800.canvas.png", undefined],
      ["drawing-20261218-213800.sound.webm", undefined],
    ]);
    expect(state.attachmentOrder).toEqual([
      othersDrawing.name,
      "blob:drawing-20261218-213800.canvas.png",
      "blob:drawing-20261218-213800.sound.webm",
      savedSound.name,
    ]);
  });

  it("leaves a sound the sheet could not read as it was", async () => {
    const { result } = renderDrawing();
    act(() => result.current.editor.dispatch(result.current.editor.actions.setMetadata({ attachments: [drawing, savedSound] })));

    await act(() => result.current.drawing.openExisting({ kind: "attachment", attachment: drawing }));
    const edited = await pngFile("drawing-20261218-213800.canvas.png");
    act(() => result.current.drawing.done(pageDone(drawing.name, edited, undefined)));

    const state = result.current.editor.getState();
    expect(state.metadata.attachments).toEqual([drawing, savedSound]);
    expect(named(state.localFiles)).toEqual([["drawing-20261218-213800.canvas.png", drawing.name]]);
  });
});

describe("a page's sound from the drawing viewer's Edit", () => {
  const memoWith = (attachments: Attachment[]) => create(MemoSchema, { name: "memos/m1", creator: artist.name, attachments });

  /** Opens Edit, reads the page's sound as the sheet would, and saves the page with `sound`. */
  const saveWith = async (attachments: Attachment[], sound: Blob | null) => {
    const memo = memoWith(attachments);
    mocks.getMemo.mockResolvedValue(memo);
    render(<DrawingViewer attachment={drawing} memo={memo} canEdit onClose={vi.fn()} onNoScene={vi.fn()} />);
    const edit = await screen.findByRole("button", { name: "common.edit" });
    await waitFor(() => expect(edit).toBeEnabled());
    fireEvent.click(edit);
    await screen.findByTestId("sheet");
    expect(mocks.sheet?.sounds).toBe(true);
    const read = await readSound(mocks.sheet?.pages[0]);
    const file = await pngFile("drawing-20261218-213800.canvas.png");
    await act(() => mocks.sheet?.onDone(pageDone(drawing.name, file, sound)) as Promise<void>);
    return read;
  };

  it("saves the page's sound over the one it had, under the drawing's new name", async () => {
    mocks.uploadFile.mockImplementation(async ({ replaces }: { replaces?: string }) =>
      replaces === savedSound.name ? savedSound : drawing,
    );

    const read = await saveWith([drawing, savedSound], chosen);

    expect(await read?.text()).toBe("saved sound");
    expect(mocks.uploadFile.mock.calls.map(([upload]) => [upload.file.name, upload.replaces])).toEqual([
      ["drawing-20261218-213800.canvas.png", drawing.name],
      ["drawing-20261218-213800.sound.m4a", savedSound.name],
    ]);
    // Both kept their places: only the memo's time changes.
    expect(mocks.updateMemo).toHaveBeenCalledWith({ update: { name: "memos/m1" }, updateMask: ["update_time"] });
  });

  it("adds a first sound right after the drawing", async () => {
    const added = create(AttachmentSchema, { name: "attachments/s2", filename: "drawing-20261218-213800.sound.m4a", type: "audio/mp4" });
    mocks.uploadFile.mockImplementation(async ({ replaces }: { replaces?: string }) => (replaces === drawing.name ? drawing : added));

    expect(await saveWith([drawing, photo], chosen)).toBeNull();

    expect(mocks.uploadFile.mock.calls.map(([upload]) => [upload.file.name, upload.replaces])).toEqual([
      ["drawing-20261218-213800.canvas.png", drawing.name],
      ["drawing-20261218-213800.sound.m4a", undefined],
    ]);
    const [{ update, updateMask }] = mocks.updateMemo.mock.calls[0];
    expect(updateMask).toEqual(["attachments"]);
    expect(update.attachments.map((item: Attachment) => item.name)).toEqual([drawing.name, added.name, photo.name]);
  });

  it("takes the sound out of the memo when the page has none", async () => {
    mocks.uploadFile.mockResolvedValue(drawing);

    await saveWith([drawing, savedSound, photo], null);

    expect(mocks.uploadFile).toHaveBeenCalledTimes(1);
    const [{ update }] = mocks.updateMemo.mock.calls[0];
    expect(update.attachments.map((item: Attachment) => item.name)).toEqual([drawing.name, photo.name]);
  });
});
