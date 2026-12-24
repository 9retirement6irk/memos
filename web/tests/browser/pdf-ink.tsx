import { create } from "@bufbuild/protobuf";
import { createScene, writeScenePng } from "@usememos/canvas";
import { degrees, PDFDocument } from "pdf-lib";
import { createRoot } from "react-dom/client";
import { openPdf } from "@/components/MemoMetadata/Attachment/pdfDocument";
import { PdfPage } from "@/components/MemoMetadata/Attachment/pdfPage";
import { buildWrittenPdf } from "@/components/MemoMetadata/Attachment/writtenPdf";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import "@/index.css";

// The crop is 200 by 120 when read upright. The black rectangle sits under the highlighter.
const pdf = await PDFDocument.create();
const page = pdf.addPage([150, 240]);
page.setCropBox(10, 20, 120, 200);
page.setRotation(degrees(90));
page.drawRectangle({ x: 55, y: 100, width: 10, height: 20 });
page.drawText("Original text", { x: 18, y: 200, size: 8 });
const url = URL.createObjectURL(new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" }));

// Deliberately offset the scene, and make the locked page magenta so any paper in the overlay is visible.
const scene = createScene();
const tile = document.createElement("canvas");
tile.width = tile.height = 10;
const file = (id: string, color: string) => {
  const ctx = tile.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 10, 10);
  scene.files[id] = { mimeType: "image/png", dataURL: tile.toDataURL(), created: 0 };
  return id;
};
const base = {
  angle: 0,
  strokeColor: "#ff0000",
  backgroundColor: "transparent",
  strokeWidth: 6,
  opacity: 100,
  isDeleted: false,
  groupIds: [],
  seed: 1,
  locked: false,
};
const stroke = (id: string, y: number) => ({
  ...base,
  id,
  type: "freedraw",
  x: 30,
  y: y - 15,
  width: 120,
  height: 0,
  points: [
    [0, 0, 0.5],
    [120, 0, 0.5],
  ],
  simulatePressure: false,
});
scene.elements.push(
  {
    ...base,
    id: "page",
    type: "image",
    x: 10,
    y: -15,
    width: 200,
    height: 120,
    locked: true,
    fileId: file("page", "#ff00ff"),
    scale: [1, 1],
  },
  stroke("pen", 20),
  { ...stroke("highlight", 50), highlight: true, strokeColor: "#ffff00" },
  // Only the GZreader hook draws this stroke solid at low opacity.
  { ...stroke("marker", 80), strokeColor: "#0000ff", customData: { gzTool: "marker" }, opacity: 10 },
  { ...base, id: "stamp", type: "image", x: 160, y: 55, width: 20, height: 20, fileId: file("stamp", "#00ff00"), scale: [1, 1] },
);
const markup = create(AttachmentSchema, {
  name: "attachments/notes",
  filename: "notes.pdf.p1.canvas.png",
  externalLink: URL.createObjectURL(await writeScenePng(tile, scene)),
});
const original = await openPdf(url).document;
const written = await buildWrittenPdf(url, new Map([[1, markup]]));
const exported = await openPdf(URL.createObjectURL(written)).document;
const text = await (await exported.getPage(1)).getTextContent();
createRoot(document.getElementById("root")!).render(
  <>
    <PdfPage label="Inline" pageNumber={1} pdf={original} markup={markup} onPage={() => {}} />
    <PdfPage label="Exported" pageNumber={1} pdf={exported} onPage={() => {}} />
    <output>{text.items.map((item) => ("str" in item ? item.str : "")).join("")}</output>
  </>,
);
