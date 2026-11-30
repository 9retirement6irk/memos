import type { CanvasHandle } from "@usememos/canvas";

/**
 * A tap target on a page of the sheet, as a fraction of the page's locked picture (a PDF's link):
 * to another page of the sheet, or to an address that opens in a new tab.
 */
export interface SheetLink {
  box: { left: number; top: number; width: number; height: number };
  target: { pageKey: string } | { href: string };
}

interface PictureBox {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  locked: boolean;
  isDeleted?: boolean;
  angle?: number;
}

/** How far a press may move and still be a tap, in screen pixels. */
export const TAP_SLOP = 8;

/**
 * The link under a point of the page on show, `x` and `y` from the canvas's top left in screen
 * pixels: the scene point there, as a fraction of the page's locked picture (the bottom element).
 */
export const linkAt = (canvas: Pick<CanvasHandle, "getScene" | "getViewport">, links: readonly SheetLink[], x: number, y: number) => {
  if (links.length === 0) return undefined;
  const page = (canvas.getScene().elements as unknown as PictureBox[]).find((element) => !element.isDeleted);
  if (!page || page.type !== "image" || !page.locked || page.angle || page.width <= 0 || page.height <= 0) return undefined;
  const { scrollX, scrollY, zoom } = canvas.getViewport();
  // Screen = (scene + scroll) × zoom.
  const fx = (x / zoom - scrollX - page.x) / page.width;
  const fy = (y / zoom - scrollY - page.y) / page.height;
  return links.find(({ box }) => fx >= box.left && fx <= box.left + box.width && fy >= box.top && fy <= box.top + box.height);
};
