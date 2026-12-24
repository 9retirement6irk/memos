import { create } from "@bufbuild/protobuf";
import { createScene, type Scene } from "@usememos/canvas";
import { describe, expect, it } from "vitest";
import {
  inkLinks,
  inkLinkTarget,
  isPdfMarkup,
  markupFilename,
  markupPage,
  pageElement,
  pdfMarkups,
  placeMarkups,
  writtenPdfFilename,
} from "@/lib/pdfMarkup";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";

const attachment = (name: string, filename: string, externalLink = "") =>
  create(AttachmentSchema, { name, filename, type: filename.endsWith(".pdf") ? "application/pdf" : "image/png", externalLink });

const base = {
  angle: 0,
  strokeColor: "#d0312d",
  backgroundColor: "transparent",
  strokeWidth: 2,
  opacity: 100,
  isDeleted: false,
  groupIds: [],
  boundElements: [],
  seed: 1,
  locked: false,
};

/** A page written on: the PDF page locked at the bottom, a stroke, and two pieces of text. */
const writtenPage = (): Scene => {
  const scene = createScene();
  scene.files.page = { id: "page", mimeType: "image/png", dataURL: "data:image/png;base64,iVBORw0KGgo=", created: 0 };
  scene.elements.push(
    { ...base, id: "page", type: "image", x: 0, y: 0, width: 1400, height: 1867, locked: true, fileId: "page", scale: [1, 1] },
    {
      ...base,
      id: "ink",
      type: "freedraw",
      x: 140,
      y: 200,
      width: 100,
      height: 20,
      points: [
        [0, 0, 0.5],
        [100, 20, 0.5],
      ],
      simulatePressure: false,
    },
    {
      ...base,
      id: "memo",
      type: "text",
      x: 700,
      y: 933.5,
      width: 350,
      height: 40,
      text: "https://notes.example.com/memos/goals",
      fontSize: 20,
      fontFamily: "hand",
      textAlign: "left",
      autoWidth: true,
      containerId: null,
    },
    {
      ...base,
      id: "words",
      type: "text",
      x: 100,
      y: 100,
      width: 300,
      height: 40,
      text: "Call the bank",
      fontSize: 20,
      fontFamily: "hand",
      textAlign: "left",
      autoWidth: true,
      containerId: null,
    },
  );
  return scene;
};

describe("writing on a PDF", () => {
  it("names a page's writing after the PDF and the page, and reads it back", () => {
    expect(markupFilename("Monthly goals.pdf", 4)).toBe("Monthly goals.pdf.p4.canvas.png");
    expect(markupPage("Monthly goals.pdf", "Monthly goals.pdf.p4.canvas.png")).toBe(4);
    expect(markupPage("Monthly goals.pdf", "Other.pdf.p4.canvas.png")).toBeNull();
    expect(markupPage("Monthly goals.pdf", "Monthly goals.pdf.p0.canvas.png")).toBeNull();
    expect(markupPage("Monthly goals.pdf", "drawing-20261129-101500.canvas.png")).toBeNull();
  });

  it("finds a PDF's writing among the memo's attachments, and keeps it out of the images", () => {
    const pdf = attachment("attachments/pdf", "goals.pdf");
    const page4 = attachment("attachments/p4", "goals.pdf.p4.canvas.png");
    const linked = attachment("attachments/x", "goals.pdf.p2.canvas.png", "https://example.com/x.png");
    const drawing = attachment("attachments/d", "drawing-20261129-101500.canvas.png");
    expect([...pdfMarkups(pdf, [pdf, page4, linked, drawing])]).toEqual([[4, page4]]);
    expect(isPdfMarkup(page4, [pdf])).toBe(true);
    expect(isPdfMarkup(drawing, [pdf])).toBe(false);
    expect(isPdfMarkup(page4, [])).toBe(false);
  });

  it("puts a PDF's writing right after it, in page order", () => {
    const markups = new Map([
      [5, "p5"],
      [2, "p2"],
    ]);
    expect(placeMarkups(["a", "pdf", "p5", "b"], "pdf", markups)).toEqual(["a", "pdf", "p2", "p5", "b"]);
    expect(placeMarkups(["a"], "pdf", markups)).toEqual(["a", "p2", "p5"]);
  });

  it("uses only a locked, upright image beneath the writing as the page", () => {
    const scene = writtenPage();
    const page = scene.elements[0];
    expect(pageElement(scene)).toBe(page);
    expect(pageElement({ ...scene, elements: [{ ...page, locked: false }] })).toBeNull();
    expect(pageElement({ ...scene, elements: [{ ...page, angle: 1 }] })).toBeNull();
    expect(pageElement({ ...scene, elements: scene.elements.slice(1) })).toBeNull();
  });

  it("makes text that is only a link tappable, where it was written", () => {
    expect(inkLinks(writtenPage(), "https://notes.example.com")).toEqual([
      { box: { left: 0.5, top: 0.5, width: 0.25, height: 40 / 1867 }, target: { kind: "memo", uid: "goals" } },
    ]);
    expect(inkLinkTarget("https://example.com/plan", "https://notes.example.com")).toEqual({
      kind: "url",
      url: "https://example.com/plan",
    });
    expect(inkLinkTarget("/memos/abc", "https://notes.example.com")).toEqual({ kind: "memo", uid: "abc" });
    expect(inkLinkTarget("see https://example.com", "https://notes.example.com")).toBeNull();
    expect(inkLinkTarget("javascript:alert(1)", "https://notes.example.com")).toBeNull();
  });

  it("names the PDF with the writing on it after the original", () => {
    expect(writtenPdfFilename("Monthly goals.pdf")).toBe("Monthly goals (with writing).pdf");
    expect(writtenPdfFilename("PLAN.PDF")).toBe("PLAN (with writing).pdf");
    expect(writtenPdfFilename("notes")).toBe("notes (with writing).pdf");
  });
});
