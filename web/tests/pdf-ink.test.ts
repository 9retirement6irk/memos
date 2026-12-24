import { createScene, type Scene } from "@usememos/canvas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inkPicture } from "@/components/MemoMetadata/Attachment/pdfInk";

const draw = vi.hoisted(() => vi.fn());
vi.mock("@usememos/canvas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@usememos/canvas")>()),
  drawCanvasElement: draw,
}));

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

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { canvas: this, scale: vi.fn(), translate: vi.fn() } as unknown as CanvasRenderingContext2D;
  });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["png"], { type: "image/png" })));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("inkPicture", () => {
  it("frames the ink to the locked page, preserving stroke order and the original GZreader data", async () => {
    const scene = writtenPage();
    const picture = await inkPicture(scene, 1400);
    expect(picture).toMatchObject({ width: 1089, height: 1400, ink: expect.any(Blob), wash: expect.any(Blob) });
    expect(draw.mock.calls.map(([, element]) => element.id)).toEqual(["pen", "pencil", "pen2", "highlight"]);
    const [ink, pencil, pen2, wash] = draw.mock.calls;
    expect(pencil[0]).toBe(ink[0]);
    expect(pencil[1]).toBe(scene.elements[2]);
    expect(pen2[0]).toBe(ink[0]);
    expect(wash[0]).not.toBe(ink[0]);
    for (const [ctx] of [ink, wash]) {
      expect(ctx.canvas).toMatchObject({ width: 1089, height: 1400 });
      expect(ctx.scale).toHaveBeenCalledWith(1089 / 1400, 1400 / 1800);
      expect(ctx.translate).toHaveBeenCalledWith(-10, -20);
    }
  });

  it("puts native highlights and GZreader washes together, even on a page with no other ink", async () => {
    const scene = writtenPage();
    scene.elements = [
      scene.elements[0],
      stroke("marked", 20, undefined, { highlight: true }),
      stroke("both", 40, "pencil", { highlight: true }),
      stroke("shade", 50, "shader"),
      stroke("highlight", 60, "highlighter"),
    ];
    const picture = await inkPicture(scene, 5000);
    expect(picture).toMatchObject({ width: 2800, height: 3600, ink: null, wash: expect.any(Blob) });
    expect(draw).toHaveBeenCalledTimes(4);
    expect(new Set(draw.mock.calls.map(([ctx]) => ctx)).size).toBe(1);
  });

  it("decodes only embedded annotation images once and never loads the locked page or remote files", async () => {
    const scene = writtenPage();
    const image = (fileId: string) => ({ ...scene.elements[0], id: fileId, locked: false, fileId });
    scene.files.page = { mimeType: "image/png", dataURL: "data:image/png;base64,cGFnZQ==", created: 0 };
    scene.files.stamp = { mimeType: "image/png", dataURL: "data:image/png;base64,c3RhbXA=", created: 0 };
    scene.files.remote = { mimeType: "image/png", dataURL: "https://example.com/image.png", created: 0 };
    scene.elements = [scene.elements[0], image("stamp"), { ...image("stamp"), id: "copy" }, image("remote")];
    const decode = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "Image",
      class {
        decode = decode;
      },
    );
    const picture = await inkPicture(scene, 1000);
    expect(picture?.wash).toBeNull();
    expect(decode).toHaveBeenCalledTimes(1);
    const { images } = draw.mock.calls[0][2];
    expect([...images.keys()]).toEqual(["stamp"]);
    expect(images.get("stamp").src).toBe(scene.files.stamp.dataURL);
  });

  it("skips drawings without a page and pages with only deleted ink", async () => {
    const scene = writtenPage();
    const [page, stroke] = scene.elements;
    expect(await inkPicture({ ...scene, elements: [stroke] }, 1000)).toBeNull();
    expect(await inkPicture({ ...scene, elements: [page, { ...stroke, isDeleted: true }] }, 1000)).toBeNull();
    expect(draw).not.toHaveBeenCalled();
  });
});
