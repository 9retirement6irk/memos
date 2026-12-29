import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CanvasProps } from "@usememos/canvas/react";
import { forwardRef, useImperativeHandle, useLayoutEffect } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import DrawingSheet from "@/components/DrawingSheet/DrawingSheet";

const calls: string[] = [];
const handle = {
  setTool: vi.fn(),
  setStyle: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  canUndo: vi.fn(() => false),
  canRedo: vi.fn(() => false),
  focus: vi.fn(),
  zoomToFit: vi.fn(),
  zoomTo: vi.fn(),
  setScene: vi.fn(),
  getScene: vi.fn(() => ({ elements: [], files: {}, appState: {} })),
  insertImage: vi.fn(async (_blob: Blob, _opts?: unknown) => "image1"),
  getViewport: vi.fn(() => ({ zoom: 1, scrollX: 0, scrollY: 0 })),
  setSelection: vi.fn(),
  deleteSelection: vi.fn(),
  markSaved: vi.fn(),
  isDirty: vi.fn(() => false),
  commitText: vi.fn(() => calls.push("commitText")),
  exportPng: vi.fn(async () => {
    calls.push("exportPng");
    return new Blob(["png"], { type: "image/png" });
  }),
};

// Like the real component, the handle is attached before the engine exists and throws
// until the component's own layout effect has created it.
let mounted = false;
let canvasProps: CanvasProps = {};
vi.mock("@usememos/canvas/react", () => ({
  Canvas: forwardRef((props: CanvasProps, ref) => {
    canvasProps = props;
    useImperativeHandle(
      ref,
      () =>
        new Proxy(handle, {
          get: (target, key) => {
            if (!mounted) throw new Error(`Canvas is not mounted (${String(key)})`);
            return target[key as keyof typeof target];
          },
        }),
      [],
    );
    useLayoutEffect(() => {
      mounted = true;
      return () => {
        mounted = false;
      };
    }, []);
    return <div role="img" aria-label={props.ariaLabel} tabIndex={0} />;
  }),
}));

const immich = vi.hoisted(() => ({
  connection: undefined as { configured: boolean; url: string } | undefined,
  pickerSize: undefined as string | undefined,
}));
const toast = vi.hoisted(() => ({ showErrorToast: vi.fn() }));
vi.mock("@/lib/toast", () => toast);
vi.mock("@/hooks/useImmichQueries", () => ({ useImmichConnection: () => ({ data: immich.connection }) }));
// The picker itself is tested on its own; here it hands back two photos.
vi.mock("@/components/ImmichPicker/ImmichPickerDialog", () => ({
  default: ({ open, onPick, size }: { open: boolean; onPick: (files: File[]) => void; size?: string }) => {
    immich.pickerSize = size;
    return open ? (
      <button
        type="button"
        onClick={() => onPick([new File(["a"], "IMG_1.jpg", { type: "image/jpeg" }), new File(["b"], "IMG_2.jpg", { type: "image/jpeg" })])}
      >
        pick two photos
      </button>
    ) : null;
  },
}));

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));

/** One blank page, as a new drawing opens. */
const blank = [{ key: "p1" }];

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
});

beforeEach(() => {
  toast.showErrorToast.mockReset();
  calls.length = 0;
  immich.connection = undefined;
  handle.insertImage.mockClear();
  handle.setSelection.mockClear();
  handle.deleteSelection.mockClear();
  handle.isDirty.mockReturnValue(false);
  handle.canUndo.mockReturnValue(false);
  handle.canRedo.mockReturnValue(false);
  handle.insertImage.mockResolvedValue("image1");
  handle.exportPng.mockImplementation(async () => {
    calls.push("exportPng");
    return new Blob(["png"], { type: "image/png" });
  });
  handle.commitText.mockImplementation(() => calls.push("commitText"));
});

describe("DrawingSheet", () => {
  it("opens as a near-full dialog with its controls floating on the paper, light in every theme", () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByRole("dialog")).toHaveClass("w-[calc(100vw-48px)]", "h-[calc(100dvh-48px)]");
    for (const name of ["common.close", "editor.drawing.tool-pen", "editor.drawing.undo", "common.add", "editor.drawing.zoom 100%"]) {
      expect(screen.getByRole("button", { name }).closest("[data-theme]")).toHaveAttribute("data-theme", "light");
    }
    // One bordered surface per group: the tools share a bar, while Close, Add and the zoom stand alone.
    expect(screen.getByRole("button", { name: "editor.drawing.tool-pen" }).closest(".border-mu-edge")).not.toBeNull();
    for (const name of ["common.close", "common.add", "editor.drawing.zoom 100%"]) {
      expect(screen.getByRole("button", { name }).closest(".border-mu-edge")).toBeNull();
    }
  });

  it.each(["pointerDown", "pointerMove"] as const)("remembers the first pen %s across pages and switch changes", async (event) => {
    const props = { onDone: vi.fn(), onClose: vi.fn() };
    render(<DrawingSheet mode="edit" pages={blank} initialPage="p1" {...props} />);
    const surface = screen.getByRole("img");
    const style = screen.getByRole("button", { name: "editor.drawing.style" });
    const name = "editor.drawing.draw-with-finger";
    const initial = canvasProps.toolOptions;
    expect(initial?.finger).toBe("auto");

    fireEvent.pointerDown(surface, { pointerType: "touch" });
    fireEvent.pointerMove(surface, { pointerType: "mouse" });
    fireEvent.click(style);
    await screen.findByRole("group", { name: "editor.drawing.color" });
    expect(screen.queryByRole("switch", { name })).not.toBeInTheDocument();
    fireEvent.click(style);
    fireEvent[event](surface, { pointerType: "pen" });
    fireEvent.click(style);
    const toggle = await screen.findByRole("switch", { name });
    expect(toggle).not.toBeChecked();
    expect(canvasProps.toolOptions).toBe(initial);
    fireEvent.click(toggle);
    expect(canvasProps.toolOptions?.finger).toBe("draw");
    fireEvent.click(style);
    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.add-page" }));
    await waitFor(() => expect(screen.getAllByRole("img", { hidden: true })).toHaveLength(2));
    expect(canvasProps.toolOptions?.finger).toBe("draw");
    fireEvent.click(style);
    fireEvent.click(await screen.findByRole("switch", { name }));
    expect(canvasProps.toolOptions?.finger).toBe("auto");
    for (const page of screen.getAllByRole("img", { hidden: true })) {
      expect(page.closest("[data-drawing-pen-seen]")).not.toBeNull();
    }
  });

  it("deletes only the active page's selection and ignores a hidden page's events", async () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    const remove = screen.getByRole("button", { name: "editor.drawing.delete-selection" });
    expect(remove).toBeDisabled();
    const firstPage = canvasProps;
    act(() => firstPage.onSelectionChange?.(["picture"]));
    expect(remove).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.add-page" }));
    await waitFor(() => expect(screen.getAllByRole("img", { hidden: true })).toHaveLength(2));
    expect(remove).toBeDisabled();
    act(() => firstPage.onSelectionChange?.(["picture"]));
    expect(remove).toBeDisabled();
    act(() => canvasProps.onSelectionChange?.(["note"]));
    fireEvent.click(remove);
    expect(handle.deleteSelection).toHaveBeenCalledOnce();
    act(() => canvasProps.onSelectionChange?.([]));
    expect(remove).toBeDisabled();
  });

  it("holds Delete back while the drawing is being saved", async () => {
    const saving = Promise.withResolvers<void>();
    render(<DrawingSheet mode="edit" pages={blank} initialPage="p1" onDone={() => saving.promise} onClose={vi.fn()} />);
    act(() => canvasProps.onSelectionChange?.(["picture"]));
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    const remove = screen.getByRole("button", { name: "editor.drawing.delete-selection" });
    expect(remove).toBeDisabled();
    fireEvent.click(remove);
    expect(handle.deleteSelection).not.toHaveBeenCalled();
    saving.resolve();
    await waitFor(() => expect(remove).toBeEnabled());
  });

  it("keeps typed text, exports and hands back a named PNG on Done", async () => {
    handle.isDirty.mockReturnValue(true);
    const onDone = vi.fn();
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={onDone} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /^common\.(add|save)$/ }));

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(["commitText", "exportPng"]);
    const { order, files } = onDone.mock.calls[0][0] as { order: string[]; files: { key: string; file: File }[] };
    expect(order).toEqual(["p1"]);
    expect(files.map((item) => item.key)).toEqual(["p1"]);
    expect(files[0].file.type).toBe("image/png");
    expect(files[0].file.name).toMatch(/^drawing-\d{8}-\d{6}\.canvas\.png$/);
  });

  it("hands back no file for a page left as it was", async () => {
    const onDone = vi.fn();
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={onDone} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /^common\.(add|save)$/ }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ order: ["p1"], files: [] }));
    expect(calls).not.toContain("exportPng");
  });

  it("closes at once when nothing changed, and asks first when the drawing has changes", async () => {
    const onClose = vi.fn();
    const { unmount } = render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "common.close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    onClose.mockClear();
    handle.isDirty.mockReturnValue(true);
    render(<DrawingSheet mode="edit" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "common.close" }));
    expect(await screen.findByText("editor.drawing.discard-edit-title")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.discard" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("reports no failure when the host closes the sheet as Done goes through", async () => {
    // A canvas that has unmounted refuses markSaved; the save itself succeeded.
    handle.isDirty.mockReturnValue(true);
    handle.exportPng.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    handle.markSaved.mockImplementationOnce(() => {
      throw new Error("Canvas is not mounted (markSaved)");
    });
    const onDone = vi.fn();
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={onDone} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "common.add" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "common.add" })).toBeEnabled());
    expect(toast.showErrorToast).not.toHaveBeenCalled();
  });

  it("drives the canvas from the toolbar", async () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.tool-rectangle" }));
    expect(handle.setTool).toHaveBeenLastCalledWith("rectangle");
    expect(screen.getByRole("button", { name: "editor.drawing.tool-rectangle" })).toHaveAttribute("aria-pressed", "true");

    // The zoom percentage opens the zoom actions; none of them changes the drawing.
    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.zoom 100%" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "editor.drawing.zoom-to-fit" }));
    expect(handle.zoomToFit).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.zoom 100%" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "map.zoom-in" }));
    expect(handle.zoomTo).toHaveBeenLastCalledWith(1.2);
    expect(screen.getByRole("button", { name: "editor.drawing.undo" })).toBeDisabled();
  });

  it("enables Undo as soon as a stroke ends, without waiting for the debounced change", () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "editor.drawing.undo" })).toBeDisabled();

    handle.canUndo.mockReturnValue(true);
    fireEvent.pointerUp(screen.getByRole("img", { name: "editor.insert-menu.drawing" }));

    expect(screen.getByRole("button", { name: "editor.drawing.undo" })).toBeEnabled();
  });

  it("draws on the same paper with the same ink in the light and the dark theme", () => {
    const themes: unknown[] = [];
    for (const theme of ["light", "dark"]) {
      document.documentElement.dataset.theme = theme;
      const { unmount } = render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
      themes.push({ paper: canvasProps.theme?.paper, text: canvasProps.theme?.text });
      unmount();
    }
    delete document.documentElement.dataset.theme;

    expect(themes[0]).toEqual({ paper: "#fbfaf7", text: "#1a1a1a" });
    expect(themes[1]).toEqual(themes[0]);
  });

  it("opens the loaded scene in edit mode", () => {
    const scene = { type: "memos-canvas", version: 1, elements: [], files: {}, appState: {} };
    render(
      <DrawingSheet
        mode="edit"
        pages={[{ key: "p1", content: { scene: scene as never } }]}
        initialPage="p1"
        onDone={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(canvasProps.initialScene).toBe(scene);
  });

  it("holds drawing and Done until the background picture is in", async () => {
    let finishInsert: (id: string) => void = () => undefined;
    handle.insertImage.mockImplementation(() => new Promise((resolve) => (finishInsert = resolve)));
    const onDone = vi.fn();
    const background = new Blob(["png"], { type: "image/png" });
    render(
      <DrawingSheet
        mode="new"
        pages={[{ key: "p1", content: { background, newerFormat: false } }]}
        initialPage="p1"
        onDone={onDone}
        onClose={vi.fn()}
      />,
    );

    // The drawing surface holds the page's canvas.
    const surface = () => screen.getByRole("img").parentElement?.parentElement;
    const done = screen.getByRole("button", { name: /^common\.(add|save)$/ });
    await waitFor(() => expect(handle.insertImage).toHaveBeenCalled());
    expect(done).toBeDisabled();
    expect(surface()).toHaveAttribute("aria-busy", "true");

    finishInsert("image1");
    await waitFor(() => expect(done).toBeEnabled());
    expect(surface()).not.toHaveAttribute("aria-busy");
  });

  it("stays dirty when saving fails, so Cancel still asks before discarding", async () => {
    handle.isDirty.mockReturnValue(true);
    handle.exportPng.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    const onDone = vi.fn().mockRejectedValue(new Error("offline"));
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={onDone} onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: /^common\.(add|save)$/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /^common\.(add|save)$/ })).toBeEnabled());
    expect(handle.markSaved).not.toHaveBeenCalled();
  });

  it("opens a picture without a scene as a locked background", async () => {
    const picture = new Blob(["png"], { type: "image/png" });
    render(
      <DrawingSheet
        mode="new"
        pages={[{ key: "p1", content: { background: picture, newerFormat: false } }]}
        initialPage="p1"
        onDone={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(handle.insertImage).toHaveBeenCalledWith(picture, { background: true }));
    await waitFor(() => expect(handle.markSaved).toHaveBeenCalled());
  });

  it("inserts a picture from this device with one button when Immich isn't connected", () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);

    const insert = screen.getByRole("button", { name: "editor.insert-menu.insert-image" });
    expect(insert).not.toHaveAttribute("aria-haspopup");
    expect(screen.queryByText("pick two photos")).toBeNull();
  });

  it("adds photos picked from Immich at preview size, fanned out and selected together", async () => {
    immich.connection = { configured: true, url: "http://immich.example.com" };
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "editor.insert-menu.insert-image" }));
    expect(await screen.findByRole("menuitem", { name: "editor.drawing.image-from-device" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "immich.insert" }));
    expect(immich.pickerSize).toBe("preview");

    fireEvent.click(await screen.findByRole("button", { name: "pick two photos" }));
    await waitFor(() => expect(handle.setSelection).toHaveBeenCalledWith(["image1", "image1"]));
    const inserted = handle.insertImage.mock.calls.map(([file, opts]) => [(file as File).name, opts]);
    // jsdom lays nothing out, so the view's middle is 0, 0; the two photos sit a step either side of it.
    expect(inserted).toEqual([
      ["IMG_1.jpg", { at: [-16, -16] }],
      ["IMG_2.jpg", { at: [16, 16] }],
    ]);
  });

  it("offers the highlighter and the sticky note in the desktop bar", () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);

    for (const tool of ["highlighter", "note"]) {
      fireEvent.click(screen.getByRole("button", { name: `editor.drawing.tool-${tool}` }));
      expect(handle.setTool).toHaveBeenLastCalledWith(tool);
      expect(screen.getByRole("button", { name: `editor.drawing.tool-${tool}` })).toHaveAttribute("aria-pressed", "true");
    }
    // A desktop has room for every tool: nothing is grouped.
    expect(screen.queryByRole("button", { name: "editor.drawing.tool-shapes" })).not.toBeInTheDocument();
  });

  it("shows the highlighter's own colors, and a note's papers without a width", async () => {
    render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);
    // Choosing a tool is a press outside the popover, which closes it: open it again for each tool.
    const colorsFor = async (tool: string, color: string) => {
      fireEvent.click(screen.getByRole("button", { name: `editor.drawing.tool-${tool}` }));
      await waitFor(() => expect(screen.queryByRole("group", { name: "editor.drawing.color" })).not.toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "editor.drawing.style" }));
      return screen.findByRole("button", { name: `editor.drawing.color-${color}` });
    };

    expect(await colorsFor("highlighter", "yellow")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "editor.drawing.color-ink" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "editor.drawing.width" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "editor.drawing.color-pink" }));
    expect(handle.setStyle).toHaveBeenLastCalledWith({ highlightColor: "#f783ac" });

    fireEvent.click(await colorsFor("note", "green"));
    expect(handle.setStyle).toHaveBeenLastCalledWith({ noteColor: "#b2f2bb" });
    expect(screen.queryByRole("group", { name: "editor.drawing.width" })).not.toBeInTheDocument();

    // The pen keeps its ink: the other tools' colors never reach it.
    expect(await colorsFor("pen", "ink")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "editor.drawing.color-yellow" })).not.toBeInTheDocument();
  });

  it("puts the shapes and the note behind one control on a phone", async () => {
    const wide = window.matchMedia;
    window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    try {
      render(<DrawingSheet mode="new" pages={blank} initialPage="p1" onDone={vi.fn()} onClose={vi.fn()} />);

      // Seven controls: six in the tools group and the color.
      const tools = screen.getByRole("group", { name: "editor.drawing.tools" });
      expect(Array.from(tools.querySelectorAll("button"), (button) => button.getAttribute("aria-label"))).toEqual([
        "editor.drawing.tool-select",
        "editor.drawing.tool-pen",
        "editor.drawing.tool-highlighter",
        "editor.drawing.tool-eraser",
        "editor.drawing.tool-shapes",
        "editor.drawing.tool-text",
      ]);
      const shapes = screen.getByRole("button", { name: "editor.drawing.tool-shapes" });
      expect(shapes).toHaveAttribute("aria-pressed", "false");

      fireEvent.click(shapes);
      for (const tool of ["rectangle", "ellipse", "arrow"]) {
        expect(await screen.findByRole("button", { name: `editor.drawing.tool-${tool}` })).toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole("button", { name: "editor.drawing.tool-note" }));

      expect(handle.setTool).toHaveBeenLastCalledWith("note");
      await waitFor(() => expect(screen.queryByRole("button", { name: "editor.drawing.tool-note" })).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "editor.drawing.tool-shapes" })).toHaveAttribute("aria-pressed", "true");
    } finally {
      window.matchMedia = wide;
    }
  });
});
