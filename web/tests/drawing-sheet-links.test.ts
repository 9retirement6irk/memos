import { describe, expect, it } from "vitest";
import { linkAt, type SheetLink } from "@/components/DrawingSheet/pageLinks";

const page = { type: "image", x: 0, y: 0, width: 1000, height: 2000, locked: true, isDeleted: false, angle: 0 };
const canvas = (zoom: number, scrollX = 0, scrollY = 0, elements: unknown[] = [page]) => ({
  getScene: () => ({ elements }) as never,
  getViewport: () => ({ zoom, scrollX, scrollY }),
});
const links: SheetLink[] = [
  { box: { left: 0.1, top: 0.1, width: 0.2, height: 0.05 }, target: { pageKey: "pdf-page:3" } },
  { box: { left: 0.5, top: 0.5, width: 0.1, height: 0.1 }, target: { href: "https://example.com" } },
];

describe("links on a page of the drawing sheet", () => {
  it("finds the link under a screen point, at the canvas's zoom and scroll", () => {
    // Zoom 0.5: the page's (150, 250) is at the screen's (75, 125).
    expect(linkAt(canvas(0.5), links, 75, 125)?.target).toEqual({ pageKey: "pdf-page:3" });
    // Scrolled by (-100, -200) at zoom 1: the page's (550, 1050) is at (450, 850).
    expect(linkAt(canvas(1, -100, -200), links, 450, 850)?.target).toEqual({ href: "https://example.com" });
    expect(linkAt(canvas(0.5), links, 5, 5)).toBeUndefined();
  });

  it("finds none on a page without a locked picture at the bottom", () => {
    expect(linkAt(canvas(0.5, 0, 0, [{ ...page, locked: false }]), links, 75, 125)).toBeUndefined();
    expect(linkAt(canvas(0.5, 0, 0, []), links, 75, 125)).toBeUndefined();
  });
});
