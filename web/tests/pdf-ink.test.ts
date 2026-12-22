import { createScene, type Scene } from "@usememos/canvas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inkPicture } from "@/components/MemoMetadata/Attachment/pdfInk";

const mocks = vi.hoisted(() => ({ inkSvg: vi.fn(), drawGzStroke: vi.fn() }));

vi.mock("@/lib/pdfMarkup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pdfMarkup")>()),
  inkSvg: mocks.inkSvg,
}));
vi.mock("@/components/DrawingSheet/gzreader", () => ({ drawGzStroke: mocks.drawGzStroke }));

const base = {
  angle: 0,
  strokeColor: "#1a1a1a",
  backgroundColor: "transparent",
  strokeWidth: 2,
  opacity: 100,
  isDeleted: false,
  groupIds: [],
  boundElements: [],
  seed: 1,
  locked: false,
};

const stroke = (id: string, x: number, gzTool?: string, extra: Record<string, unknown> = {}) => ({
  ...base,
  id,
  type: "freedraw",
  x,
  y: 50,
  width: 100,
  height: 20,
  points: [
    [0, 0, 0.5],
    [100, 20, 0.5],
  ],
  simulatePressure: false,
  ...(gzTool ? { customData: { gzTool } } : {}),
  ...extra,
});

/** The page, then a pen line, a pencil line, a deleted pencil line, another pen line and a highlight. */
const writtenPage = (): Scene => {
  const scene = createScene();
  scene.elements.push(
    { ...base, id: "page", type: "image", x: 10, y: 20, width: 1400, height: 1800, locked: true, fileId: "page", scale: [1, 1] },
    stroke("pen", 100),
    stroke("pencil", 200, "pencil", { angle: 0.5, opacity: 50 }),
    stroke("gone", 250, "pencil", { isDeleted: true }),
    stroke("pen2", 300),
    stroke("highlight", 400, "highlighter"),
  ) as never;
  return scene;
};

interface FakeContext {
  canvas: FakeCanvas;
  globalAlpha: number;
  calls: unknown[][];
}
interface FakeCanvas {
  width: number;
  height: number;
  context: FakeContext;
}

const canvases: FakeCanvas[] = [];

beforeEach(() => {
  canvases.length = 0;
  mocks.inkSvg.mockReset();
  mocks.inkSvg.mockResolvedValue("<svg/>");
  mocks.drawGzStroke.mockReset();
  mocks.drawGzStroke.mockReturnValue(true);
  URL.createObjectURL = vi.fn(() => "blob:svg");
  URL.revokeObjectURL = vi.fn();
  Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: () => Promise.resolve() });
  const create = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    if (tag !== "canvas") return create(tag);
    const canvas = { width: 0, height: 0 } as FakeCanvas & { getContext: () => FakeContext; toBlob: (done: (blob: Blob) => void) => void };
    const calls: unknown[][] = [];
    const record =
      (name: string) =>
      (...args: unknown[]) =>
        calls.push([name, ...args]);
    canvas.context = new Proxy({ canvas, globalAlpha: 1, calls } as FakeContext, {
      get: (target, key) => (key in target ? target[key as keyof FakeContext] : record(String(key))),
      set: (target, key, value) => {
        (target as unknown as Record<string, unknown>)[key as string] = value;
        return true;
      },
    });
    canvas.getContext = () => canvas.context;
    canvas.toBlob = (done) => done(new Blob([`png${canvases.indexOf(canvas)}`]));
    canvases.push(canvas);
    return canvas;
  }) as typeof document.createElement);
});

afterEach(() => vi.restoreAllMocks());

describe("inkPicture", () => {
  it("draws GZreader's strokes the sheet's way, everything else from the SVG, in the drawing's order", async () => {
    const scene = writtenPage();
    const picture = await inkPicture(scene, 1400);

    // Scaled so the longest side fits: 1800 units to 1400 pixels.
    expect(picture).toMatchObject({ width: 1089, height: 1400 });
    expect(picture?.ink).toBeInstanceOf(Blob);
    expect(picture?.wash).toBeInstanceOf(Blob);

    // The pen lines go through the SVG in two runs, either side of the pencil.
    const runs = mocks.inkSvg.mock.calls.map(([, keep]) =>
      scene.elements.filter((element) => (keep as (element: unknown) => boolean)(element)).map((element) => element.id),
    );
    expect(runs).toEqual([["pen"], ["pen2"]]);

    // The pencil on the ink, the highlight on the wash, and the deleted line nowhere.
    expect(mocks.drawGzStroke.mock.calls.map(([, element]) => (element as { id: string }).id)).toEqual(["pencil", "highlight"]);
    const [ink, wash] = canvases;
    expect(mocks.drawGzStroke.mock.calls[0][0]).toBe(ink.context);
    expect(mocks.drawGzStroke.mock.calls[1][0]).toBe(wash.context);

    // Drawing units to pixels, from the page's corner; each stroke placed as the engine places it.
    const scale = 1400 / 1800;
    const first = ink.context.calls[0];
    expect(first[0]).toBe("setTransform");
    expect(first[1]).toBeCloseTo(1089 / 1400);
    expect(first[4]).toBeCloseTo(scale);
    expect(first[6]).toBeCloseTo(-20 * scale);
    const order = ink.context.calls.map(([name]) => name);
    expect(order.indexOf("drawImage")).toBeLessThan(order.indexOf("rotate"));
    expect(order.lastIndexOf("drawImage")).toBeGreaterThan(order.indexOf("rotate"));
    expect(ink.context.calls).toContainEqual(["translate", 200, 50]);
    expect(ink.context.calls).toContainEqual(["rotate", 0.5]);
  });

  it("is two pixels to a drawing unit at most, with no wash when nothing is highlighted", async () => {
    const scene = createScene();
    scene.elements.push(
      { ...base, id: "page", type: "image", x: 0, y: 0, width: 100, height: 50, locked: true, fileId: "page", scale: [1, 1] },
      stroke("pencil", 10, "pencil"),
    ) as never;
    const picture = await inkPicture(scene, 3000);
    expect(picture).toMatchObject({ width: 200, height: 100, wash: null });
    expect(mocks.inkSvg).not.toHaveBeenCalled();
  });

  it("puts the sheet's own highlights on the wash, from the engine's SVG of them alone", async () => {
    const scene = createScene();
    scene.elements.push(
      { ...base, id: "page", type: "image", x: 0, y: 0, width: 100, height: 50, locked: true, fileId: "page", scale: [1, 1] },
      stroke("pen", 10),
      stroke("marked", 20, undefined, { highlight: true, strokeColor: "#ffd43b" }),
      stroke("pen2", 30),
      // Marked by both: the engine's mark decides.
      stroke("both", 40, "highlighter", { highlight: true }),
    ) as never;
    const picture = await inkPicture(scene, 3000);
    expect(picture?.ink).toBeInstanceOf(Blob);
    expect(picture?.wash).toBeInstanceOf(Blob);

    // The pen lines in one run, with no highlight among them; then the highlights by themselves.
    const runs = mocks.inkSvg.mock.calls.map(([, keep]) =>
      scene.elements.filter((element) => (keep as (element: unknown) => boolean)(element)).map((element) => element.id),
    );
    expect(runs).toEqual([
      ["pen", "pen2"],
      ["marked", "both"],
    ]);
    expect(mocks.drawGzStroke).not.toHaveBeenCalled();
    const [ink, wash] = canvases;
    expect(ink.context.calls.filter(([name]) => name === "drawImage")).toHaveLength(1);
    // Laid on the wash pixel for pixel, whatever the layer's own scale.
    const drawn = wash.context.calls.map(([name]) => name);
    expect(drawn.filter((name) => name === "drawImage")).toHaveLength(1);
    expect(wash.context.calls[drawn.indexOf("drawImage")].slice(2)).toEqual([0, 0, 200, 100]);
  });

  it("is null for a drawing not written on a page, or with nothing on it", async () => {
    expect(await inkPicture(createScene(), 1000)).toBeNull();
    const blank = createScene();
    blank.elements.push({
      ...base,
      id: "page",
      type: "image",
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      locked: true,
      fileId: "page",
      scale: [1, 1],
    } as never);
    expect(await inkPicture(blank, 1000)).toBeNull();
  });
});
