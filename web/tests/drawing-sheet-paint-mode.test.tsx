import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { forwardRef, type Ref, useImperativeHandle } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import DrawingSheet from "@/components/DrawingSheet/DrawingSheet";
import type { PaintModeHandle, PaintModeLayerProps } from "@/components/DrawingSheet/paintMode";
import { installExtensions, samplePlugin } from "./helpers/extensions";

const calls: string[] = [];
let viewport = { zoom: 2, scrollX: 30, scrollY: -10 };
let nextId = 0;
const handle = {
  setTool: vi.fn(),
  setStyle: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  canUndo: vi.fn(() => false),
  canRedo: vi.fn(() => false),
  zoomToFit: vi.fn(),
  setScene: vi.fn(),
  getScene: vi.fn(() => ({ elements: [], files: {}, appState: {} })),
  zoomTo: vi.fn((zoom: number) => {
    viewport = { ...viewport, zoom };
  }),
  getViewport: vi.fn(() => viewport),
  setSelection: vi.fn((ids: string[]) => calls.push(`select ${ids.join(",")}`)),
  groupSelection: vi.fn(() => calls.push("group")),
  insertImage: vi.fn(async (_blob: Blob, options?: { at?: [number, number] }) => {
    calls.push(`insert ${options?.at?.join(",")}`);
    return `image${++nextId}`;
  }),
  markSaved: vi.fn(),
  isDirty: vi.fn(() => false),
  commitText: vi.fn(),
  exportPng: vi.fn(async () => {
    calls.push("exportPng");
    return new Blob(["png"], { type: "image/png" });
  }),
};

vi.mock("@usememos/canvas/react", () => ({
  Canvas: forwardRef((props: { ariaLabel?: string }, ref) => {
    useImperativeHandle(ref, () => handle, []);
    return <div role="img" aria-label={props.ariaLabel} tabIndex={0} />;
  }),
}));

// The layer itself needs a real canvas; the sheet only needs its handle and its props.
let layerProps: PaintModeLayerProps | null = null;
let tiles: Awaited<ReturnType<PaintModeHandle["takeTiles"]>> = [];
const takeTiles = vi.fn(async (_maxSide: number) => tiles);
const addPictures = vi.fn(async (_files: readonly File[]) => 0);
// The sound the layer leaves the page with; undefined keeps the one it was given.
let soundTaken: Blob | null | undefined;
const takeSound = vi.fn(async () => (soundTaken === undefined ? (layerProps?.sound ?? null) : soundTaken));
// The plugin's script is not fetched: the sheet gets this layer in its place.
const Layer = (props: PaintModeLayerProps & { ref?: Ref<PaintModeHandle> }) => {
  layerProps = props;
  useImperativeHandle(
    props.ref,
    () => ({ hasPaint: () => tiles.length > 0 || soundTaken !== undefined, takeTiles, addPictures, takeSound }),
    [],
  );
  return <div data-testid="paint-layer" />;
};
const loadPlugin = vi.fn(async () => ({ paintMode: { Layer } }));
vi.mock("@/lib/extensions/plugin", () => ({ loadPlugin: () => loadPlugin() }));

vi.mock("@/hooks/useImmichQueries", () => ({ useImmichConnection: () => ({ data: undefined }) }));
vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
  // jsdom lays nothing out; give the drawing surface a size.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 800 });
});

const paintPlugin = {
  ...samplePlugin,
  manifest: { ...samplePlugin.manifest, paintMode: { ...samplePlugin.manifest.paintMode, sounds: true } },
};

beforeEach(() => {
  installExtensions(paintPlugin);
  loadPlugin.mockClear();
  calls.length = 0;
  nextId = 0;
  layerProps = null;
  tiles = [];
  soundTaken = undefined;
  viewport = { zoom: 2, scrollX: 30, scrollY: -10 };
  takeTiles.mockClear();
  takeSound.mockClear();
  handle.isDirty.mockReturnValue(false);
});

const tile = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
  blob: new Blob(["tile"], { type: "image/png" }),
});

const enterPaint = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Paint" }));
  await screen.findByTestId("paint-layer");
};

describe("DrawingSheet without a plugin", () => {
  it("shows no way into a paint mode", () => {
    installExtensions();
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Paint" })).toBeNull();
    expect(screen.getByRole("button", { name: "editor.drawing.tool-pen" })).toBeInTheDocument();
  });
});

describe("DrawingSheet in a plugin's paint mode", () => {
  it("loads the plugin's script only when the mode is entered", async () => {
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    expect(loadPlugin).not.toHaveBeenCalled();
    await enterPaint();
    expect(layerProps?.language).toBeTruthy();
  });

  it("has no sound switch for a mode that makes no sounds", async () => {
    // Another upload: a revision of its own.
    installExtensions({ ...samplePlugin, revision: "rev3" });
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();
    expect(screen.queryByRole("button", { name: "editor.drawing.paint-mode-sounds" })).toBeNull();
  });

  it("opens the paint layer over the view as it is, with the memos tools put away", async () => {
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();

    expect(layerProps?.view).toEqual({ zoom: 2, scrollX: 30, scrollY: -10, width: 1000, height: 800 });
    expect(layerProps?.compact).toBe(false);
    expect(handle.setSelection).toHaveBeenCalledWith([]);
    expect(screen.queryByRole("button", { name: "editor.drawing.tool-pen" })).toBeNull();
    // Cancel and Done stay, clear of the room the manifest asks for on the left; Cancel on a bar of its own.
    expect(screen.getByRole("button", { name: "common.close" }).closest<HTMLElement>("[style]")?.style.left).toBe("80px");
    expect(screen.getByRole("button", { name: /^common\.(add|save)$/ })).toBeInTheDocument();
  });

  it("puts a picture chosen in the mode on the paint layer, not on the drawing under it", async () => {
    const { container } = render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();
    expect(screen.getByRole("button", { name: "editor.insert-menu.insert-image" })).toBeInTheDocument();

    const photo = new File(["photo"], "photo.png", { type: "image/png" });
    const notes = new File(["notes"], "notes.txt", { type: "text/plain" });
    fireEvent.change(container.ownerDocument.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [photo, notes] },
    });

    await waitFor(() => expect(addPictures).toHaveBeenCalledWith([photo]));
    expect(handle.insertImage).not.toHaveBeenCalled();
  });

  it("zooms in to 1 first when the view is zoomed out, so a layer pixel is a drawing px", async () => {
    viewport = { zoom: 0.5, scrollX: 0, scrollY: 0 };
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();

    expect(handle.zoomTo).toHaveBeenCalledWith(1);
    expect(layerProps?.view.zoom).toBe(1);
  });

  it("adds the paint to the drawing where it was painted, as one group, on the way out", async () => {
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();
    tiles = [tile(100, 40, 200, 100), tile(300, 40, 200, 100)];

    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.paint-mode-exit" }));

    await waitFor(() => expect(screen.queryByTestId("paint-layer")).toBeNull());
    // Tiles no larger than 80% of the view in drawing px: 0.8 x 800 / 2.
    expect(takeTiles).toHaveBeenCalledWith(320);
    // Each tile goes in by its center, moved from layer px to drawing px by the view's scroll.
    expect(calls).toEqual(["select ", "insert 170,100", "insert 370,100", "select image1,image2", "group"]);
    expect(screen.getByRole("button", { name: "editor.drawing.tool-pen" })).toBeInTheDocument();
  });

  it("leaves nothing behind when nothing was painted", async () => {
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();

    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.paint-mode-exit" }));

    await waitFor(() => expect(screen.queryByTestId("paint-layer")).toBeNull());
    expect(handle.insertImage).not.toHaveBeenCalled();
    expect(handle.groupSelection).not.toHaveBeenCalled();
  });

  it("puts paint still on the layer into the drawing before Done exports it", async () => {
    // The paint makes the page a change to export.
    handle.isDirty.mockReturnValue(true);
    const onDone = vi.fn();
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={onDone} onClose={vi.fn()} />);
    await enterPaint();
    tiles = [tile(0, 0, 50, 50)];

    fireEvent.click(screen.getByRole("button", { name: /^common\.(add|save)$/ }));

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(["select ", "insert -5,35", "exportPng"]);
  });

  it("asks before discarding paint that is not in the drawing yet", async () => {
    const onClose = vi.fn();
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={onClose} />);
    await enterPaint();
    tiles = [tile(0, 0, 50, 50)];

    fireEvent.click(screen.getByRole("button", { name: "common.close" }));

    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText("editor.drawing.discard-title")).toBeInTheDocument();
  });

  it("mutes the layer from the sounds toggle", async () => {
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    await enterPaint();
    expect(layerProps?.muted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.paint-mode-sounds" }));

    await waitFor(() => expect(layerProps?.muted).toBe(true));
  });

  it("offers a way into each plugin's mode, and opens the one chosen", async () => {
    const second = {
      ...paintPlugin,
      revision: "rev7",
      manifest: { ...paintPlugin.manifest, id: "second", paintMode: { labels: { en: "Second" }, sideWidth: 30 } },
    };
    installExtensions(paintPlugin, second);
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Paint" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    await screen.findByTestId("paint-layer");
    // The second mode's own room on the left, and no sound switch: it makes no sounds.
    expect(screen.getByRole("button", { name: "common.close" }).closest<HTMLElement>("[style]")?.style.left).toBe("30px");
    expect(screen.queryByRole("button", { name: "editor.drawing.paint-mode-sounds" })).toBeNull();
  });
});

describe("DrawingSheet keeping each page's sound", () => {
  const recorded = new Blob(["recorded"], { type: "audio/webm" });
  const chosen = new Blob(["chosen"], { type: "audio/mp4" });
  const done = () => fireEvent.click(screen.getByRole("button", { name: /^common\.(add|save)$/ }));
  const leave = async () => {
    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.paint-mode-exit" }));
    await waitFor(() => expect(screen.queryByTestId("paint-layer")).toBeNull());
  };

  it("hands the layer the page's sound, and brings a new one back with the page at Done", async () => {
    const onDone = vi.fn();
    const loadSound = vi.fn(async () => recorded);
    render(<DrawingSheet mode="edit" pages={[{ key: "p1", loadSound }]} initialPage="p1" onDone={onDone} onClose={vi.fn()} sounds />);
    await enterPaint();
    expect(layerProps?.sound).toBe(recorded);

    soundTaken = chosen;
    done();

    // A new sound is a change to the page, though nothing was drawn on it.
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const [{ files }] = onDone.mock.calls[0];
    expect(files).toEqual([{ key: "p1", file: expect.any(File), sound: chosen }]);
    expect(files[0].file.name).toMatch(/^drawing-\d{8}-\d{6}\.canvas\.png$/);
    expect(loadSound).toHaveBeenCalledTimes(1);
  });

  it("saves nothing for a sound the layer left as it was", async () => {
    const onDone = vi.fn();
    render(
      <DrawingSheet
        mode="edit"
        pages={[{ key: "p1", loadSound: async () => recorded }]}
        initialPage="p1"
        onDone={onDone}
        onClose={vi.fn()}
        sounds
      />,
    );
    await enterPaint();
    await leave();
    expect(takeSound).toHaveBeenCalledTimes(1);

    done();

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone.mock.calls[0][0].files).toEqual([]);
  });

  it("brings an edited page's sound along, for the drawing's new name", async () => {
    handle.isDirty.mockReturnValue(true);
    const onDone = vi.fn();
    render(
      <DrawingSheet
        mode="edit"
        pages={[{ key: "p1", loadSound: async () => recorded }]}
        initialPage="p1"
        onDone={onDone}
        onClose={vi.fn()}
        sounds
      />,
    );

    done();

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone.mock.calls[0][0].files).toEqual([{ key: "p1", file: expect.any(File), sound: recorded }]);
  });

  it("asks before discarding a sound that is not saved yet", async () => {
    const onClose = vi.fn();
    render(<DrawingSheet mode="edit" pages={[{ key: "p1" }]} initialPage="p1" onDone={vi.fn()} onClose={onClose} sounds />);
    await enterPaint();
    // A page without a sound is given none to change.
    expect(layerProps?.sound).toBeNull();
    soundTaken = chosen;
    await leave();

    fireEvent.click(screen.getByRole("button", { name: "common.close" }));

    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText("editor.drawing.discard-edit-title")).toBeInTheDocument();
  });

  it("leaves a sound it could not read as it was", async () => {
    handle.isDirty.mockReturnValue(true);
    const onDone = vi.fn();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <DrawingSheet
        mode="edit"
        pages={[{ key: "p1", loadSound: async () => Promise.reject(new Error("offline")) }]}
        initialPage="p1"
        onDone={onDone}
        onClose={vi.fn()}
        sounds
      />,
    );
    await enterPaint();
    // The layer is told there is no sound to keep, and is not asked for one.
    expect(layerProps?.sound).toBeUndefined();
    await leave();
    expect(takeSound).not.toHaveBeenCalled();

    done();

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone.mock.calls[0][0].files).toEqual([{ key: "p1", file: expect.any(File), sound: undefined }]);
    expect("sound" in onDone.mock.calls[0][0].files[0]).toBe(true);
    error.mockRestore();
  });

  it("keeps no sound for a host that keeps none", async () => {
    handle.isDirty.mockReturnValue(true);
    const onDone = vi.fn();
    render(<DrawingSheet mode="new" pages={[{ key: "p1" }]} initialPage="p1" onDone={onDone} onClose={vi.fn()} />);
    await enterPaint();
    expect(layerProps?.sound).toBeUndefined();
    await leave();
    expect(takeSound).not.toHaveBeenCalled();

    done();

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect("sound" in onDone.mock.calls[0][0].files[0]).toBe(false);
  });
});
