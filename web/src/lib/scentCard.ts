import { type Measure, type CardOp as RecipeOp, wrapText } from "./recipeCard";

/** One row of a scent card: a scent, a line under it, and a time at the far edge. */
export interface ScentRow {
  name: string;
  /** Under the name: a fragrance's brand, or a room. */
  detail: string;
  /** At the row's end, like "6:07 PM"; empty for none. */
  time: string;
  /** The tile's fill when the scent has no picture, as "#rrggbb"; empty for the card's own. */
  color: string;
  /** Which of the pictures given to the drawing is this scent's; undefined for none. */
  picture?: number;
}

/** What a scent card says, already in the reader's language. */
export interface ScentCardText {
  /** Like "Scents". */
  heading: string;
  /** The day, like "Wed, Dec 2, 2026". */
  date: string;
  /** The sections with anything in them, in order: what was worn, then the house. */
  sections: { heading: string; rows: ScentRow[] }[];
}

export type ScentOp =
  | RecipeOp
  | { kind: "text-end"; text: string; x: number; y: number; font: string; color: string }
  | { kind: "tile"; x: number; y: number; size: number; color: string; letter: string; picture?: number };

export interface ScentCardLayout {
  width: number;
  height: number;
  ops: ScentOp[];
}

export const SCENT_CARD_WIDTH = 640;
const PAD = 32;
const INNER = SCENT_CARD_WIDTH - 2 * PAD;
const TILE = 64;
const GAP = 16;
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";
const INK = "#2b2418";
const SOFT = "#6b5d4a";
const RED = "#b5432f";
const PAPER = "#fffaf0";
const TILE_FILL = "#f3ead8";
const LINE = "#e3d6c3";

const FONTS = {
  heading: `700 15px ${SANS}`,
  date: `500 14px ${SANS}`,
  section: `700 12px ${SANS}`,
  name: `22px ${SERIF}`,
  detail: `14px ${SANS}`,
  time: `500 14px ${SANS}`,
};

/** The letter a tile shows when its scent has no picture. */
const initial = (name: string): string => [...name.trim()][0]?.toLocaleUpperCase() ?? "";

/**
 * Where everything on a scent card goes: the heading and the day over a red rule, as on the
 * recipe card, then each section's rows. A row is a square tile (the scent's picture, or its
 * colour and first letter), its name with a line under it, and its time at the far edge.
 */
export const layoutScentCard = (text: ScentCardText, measure: Measure): ScentCardLayout => {
  const ops: ScentOp[] = [];
  let y = 26;
  ops.push({ kind: "text", text: text.heading.toLocaleUpperCase(), x: PAD, y: y + 16, font: FONTS.heading, color: RED });
  ops.push({ kind: "text-end", text: text.date, x: PAD + INNER, y: y + 16, font: FONTS.date, color: SOFT });
  y += 28;
  ops.push({ kind: "rule", x: PAD, y, width: INNER, color: RED, thickness: 2 });
  y += 2;

  text.sections.forEach((section, index) => {
    if (index > 0) {
      y += 18;
      ops.push({ kind: "rule", x: PAD, y, width: INNER, color: LINE, thickness: 1 });
    }
    y += 20;
    ops.push({ kind: "text", text: section.heading.toLocaleUpperCase(), x: PAD, y: y + 12, font: FONTS.section, color: SOFT });
    y += 18;
    for (const row of section.rows) {
      y += 14;
      const timeWidth = row.time ? measure(row.time, FONTS.time) + GAP : 0;
      const textX = PAD + TILE + GAP;
      const textWidth = INNER - TILE - GAP - timeWidth;
      const nameLines = wrapText(row.name, FONTS.name, textWidth, measure).slice(0, 3);
      const detailLines = row.detail ? wrapText(row.detail, FONTS.detail, textWidth, measure).slice(0, 2) : [];
      const textHeight = nameLines.length * 28 + detailLines.length * 20;
      const rowHeight = Math.max(TILE, textHeight);
      ops.push({
        kind: "tile",
        x: PAD,
        y: y + (rowHeight - TILE) / 2,
        size: TILE,
        color: row.color || TILE_FILL,
        letter: initial(row.name),
        picture: row.picture,
      });
      let lineY = y + (rowHeight - textHeight) / 2;
      for (const line of nameLines) {
        ops.push({ kind: "text", text: line, x: textX, y: lineY + 21, font: FONTS.name, color: INK });
        lineY += 28;
      }
      for (const line of detailLines) {
        ops.push({ kind: "text", text: line, x: textX, y: lineY + 15, font: FONTS.detail, color: SOFT });
        lineY += 20;
      }
      if (row.time) {
        ops.push({ kind: "text-end", text: row.time, x: PAD + INNER, y: y + rowHeight / 2 + 5, font: FONTS.time, color: SOFT });
      }
      y += rowHeight;
    }
  });
  y += 28;
  return { width: SCENT_CARD_WIDTH, height: Math.ceil(y), ops };
};

/** Black or white, whichever reads on the colour. */
const inkOn = (color: string): string => {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#5c4a33" : "#ffffff";
};

const roundedSquare = (context: CanvasRenderingContext2D, x: number, y: number, size: number, radius: number) => {
  context.beginPath();
  context.roundRect(x, y, size, size, radius);
};

/** Draws the day's scents as a PNG card. `pictures` are the scents' pictures, as the rows number them. */
export const drawScentCard = async (text: ScentCardText, pictures: (Blob | undefined)[], fileName: string): Promise<File | undefined> => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  const bitmaps = await Promise.all(
    pictures.map(async (picture) => {
      if (!picture) return undefined;
      try {
        return await createImageBitmap(picture);
      } catch {
        // A picture the browser can't read leaves the tile with its letter.
        return undefined;
      }
    }),
  );
  const layout = layoutScentCard(text, (line, font) => {
    context.font = font;
    return context.measureText(line).width;
  });
  const ratio = 2;
  canvas.width = layout.width * ratio;
  canvas.height = layout.height * ratio;
  context.scale(ratio, ratio);
  context.fillStyle = PAPER;
  context.fillRect(0, 0, layout.width, layout.height);
  context.textBaseline = "alphabetic";
  for (const op of layout.ops) {
    if (op.kind === "rule") {
      context.fillStyle = op.color;
      context.fillRect(op.x, op.y, op.width, op.thickness);
    } else if (op.kind === "text" || op.kind === "text-end") {
      context.font = op.font;
      context.fillStyle = op.color;
      context.textAlign = op.kind === "text-end" ? "right" : "left";
      context.fillText(op.text, op.x, op.y);
    } else if (op.kind === "tile") {
      const bitmap = op.picture === undefined ? undefined : bitmaps[op.picture];
      context.save();
      roundedSquare(context, op.x, op.y, op.size, 8);
      context.clip();
      context.fillStyle = bitmap ? "#ffffff" : op.color;
      context.fillRect(op.x, op.y, op.size, op.size);
      if (bitmap) {
        // The whole picture, not a crop: bottles are tall, and their labels matter.
        const scale = Math.min(op.size / bitmap.width, op.size / bitmap.height);
        const width = bitmap.width * scale;
        const height = bitmap.height * scale;
        context.drawImage(bitmap, op.x + (op.size - width) / 2, op.y + (op.size - height) / 2, width, height);
      } else if (op.letter) {
        context.font = `28px ${SERIF}`;
        context.fillStyle = inkOn(op.color);
        context.textAlign = "center";
        context.fillText(op.letter, op.x + op.size / 2, op.y + op.size / 2 + 10);
      }
      context.restore();
      roundedSquare(context, op.x + 0.5, op.y + 0.5, op.size - 1, 8);
      context.strokeStyle = LINE;
      context.lineWidth = 1;
      context.stroke();
    }
  }
  for (const bitmap of bitmaps) bitmap?.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new File([blob], fileName, { type: "image/png" }) : undefined;
};
