import type { RecipeLine } from "./mealie";

/** What a recipe card says, already in the reader's language. */
export interface RecipeCardText {
  title: string;
  /** Short facts, like "Serves 4" and "Total 30 minutes", on one line under the title. */
  meta: string[];
  description?: string;
  sections: { heading: string; numbered: boolean; lines: RecipeLine[] }[];
  /** Ends a card cut short, like "The rest is in Mealie." */
  more: string;
  /** The small print at the foot: where the recipe lives. */
  footer: string;
}

/** Measures a line of text in a font, as a canvas does. */
export type Measure = (text: string, font: string) => number;

export type CardOp =
  | { kind: "photo"; x: number; y: number; width: number; height: number }
  | { kind: "text"; text: string; x: number; y: number; font: string; color: string }
  | { kind: "rule"; x: number; y: number; width: number; color: string; thickness: number };

export interface CardLayout {
  width: number;
  height: number;
  ops: CardOp[];
  /** Whether the recipe ran past the longest card and was cut short. */
  cut: boolean;
}

export const CARD_WIDTH = 640;
/** The longest card, in CSS pixels: about four phone screens. */
export const CARD_MAX_HEIGHT = 3600;
const PAD = 36;
const INNER = CARD_WIDTH - 2 * PAD;
const PHOTO_HEIGHT = 300;
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";
const INK = "#2b2418";
const SOFT = "#6b5d4a";
const RED = "#b5432f";

const FONTS = {
  title: `700 30px ${SERIF}`,
  meta: `500 14px ${SANS}`,
  description: `italic 16px ${SERIF}`,
  heading: `700 13px ${SANS}`,
  subheading: `600 15px ${SANS}`,
  body: `16px ${SANS}`,
  marker: `600 16px ${SANS}`,
  footer: `12px ${SANS}`,
};

/** Breaks text into lines no wider than `width`, at spaces, or anywhere in a word too long for one line. */
export const wrapText = (text: string, font: string, width: number, measure: Measure): string[] => {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, font) <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      // A word longer than the line (or text without spaces, as Chinese is written) breaks anywhere.
      let piece = "";
      for (const character of word) {
        if (piece && measure(piece + character, font) > width) {
          lines.push(piece);
          piece = "";
        }
        piece += character;
      }
      line = piece;
    }
    if (line) lines.push(line);
  }
  return lines;
};

/**
 * Where everything on a recipe card goes: the photo across the top, the title with a red rule
 * under it as on an index card, the short facts, then each section (ingredients with bullets,
 * steps with numbers), and the small print. A recipe longer than the longest card stops at a
 * whole line and says where the rest is.
 */
export const layoutRecipeCard = (text: RecipeCardText, hasPhoto: boolean, measure: Measure): CardLayout => {
  const ops: CardOp[] = [];
  // Room under the last line for "the rest is in Mealie" and three lines of small print.
  const limit = CARD_MAX_HEIGHT - 150;
  let y = 0;
  let cut = false;
  const add = (lines: string[], x: number, font: string, color: string, lineHeight: number) => {
    for (const line of lines) {
      if (y + lineHeight > limit) {
        cut = true;
        return false;
      }
      ops.push({ kind: "text", text: line, x, y: y + lineHeight * 0.75, font, color });
      y += lineHeight;
    }
    return true;
  };

  if (hasPhoto) {
    ops.push({ kind: "photo", x: 0, y: 0, width: CARD_WIDTH, height: PHOTO_HEIGHT });
    y = PHOTO_HEIGHT;
  }
  y += 28;
  add(wrapText(text.title, FONTS.title, INNER, measure), PAD, FONTS.title, INK, 38);
  y += 6;
  ops.push({ kind: "rule", x: PAD, y, width: INNER, color: RED, thickness: 2 });
  y += 14;
  if (text.meta.length > 0) add(wrapText(text.meta.join("  ·  "), FONTS.meta, INNER, measure), PAD, FONTS.meta, SOFT, 22);
  if (text.description) {
    y += 6;
    add(wrapText(text.description, FONTS.description, INNER, measure), PAD, FONTS.description, SOFT, 24);
  }

  sections: for (const section of text.sections) {
    if (section.lines.length === 0) continue;
    y += 22;
    if (!add([section.heading.toLocaleUpperCase()], PAD, FONTS.heading, RED, 20)) break;
    ops.push({ kind: "rule", x: PAD, y: y + 2, width: INNER, color: "#e3d6c3", thickness: 1 });
    y += 10;
    let number = 0;
    for (const line of section.lines) {
      if (line.title) {
        y += 6;
        if (!add(wrapText(line.title, FONTS.subheading, INNER, measure), PAD, FONTS.subheading, INK, 24)) break sections;
      }
      if (!line.text) continue;
      number += 1;
      const indent = section.numbered ? 30 : 20;
      const wrapped = wrapText(line.text, FONTS.body, INNER - indent, measure);
      if (y + 24 > limit) {
        cut = true;
        break sections;
      }
      const marker = section.numbered ? `${number}.` : "•";
      ops.push({ kind: "text", text: marker, x: PAD, y: y + 18, font: section.numbered ? FONTS.marker : FONTS.body, color: RED });
      if (!add(wrapped, PAD + indent, FONTS.body, INK, 24)) break sections;
      y += section.numbered ? 8 : 3;
    }
  }

  if (cut) {
    y += 10;
    ops.push({ kind: "text", text: text.more, x: PAD, y: y + 18, font: FONTS.description, color: SOFT });
    y += 24;
  }
  y += 22;
  ops.push({ kind: "rule", x: PAD, y, width: INNER, color: "#e3d6c3", thickness: 1 });
  y += 8;
  for (const line of wrapText(text.footer, FONTS.footer, INNER, measure).slice(0, 3)) {
    ops.push({ kind: "text", text: line, x: PAD, y: y + 14, font: FONTS.footer, color: SOFT });
    y += 18;
  }
  y += 22;
  return { width: CARD_WIDTH, height: Math.ceil(y), ops, cut };
};

/** Draws the photo to fill its box, cropped from the middle, as `object-fit: cover` does. */
const drawCover = (context: CanvasRenderingContext2D, photo: ImageBitmap, box: { x: number; y: number; width: number; height: number }) => {
  const scale = Math.max(box.width / photo.width, box.height / photo.height);
  const sourceWidth = box.width / scale;
  const sourceHeight = box.height / scale;
  context.drawImage(
    photo,
    (photo.width - sourceWidth) / 2,
    (photo.height - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    box.x,
    box.y,
    box.width,
    box.height,
  );
};

/** Draws the recipe as a PNG card, with its photo when there is one. */
export const drawRecipeCard = async (text: RecipeCardText, photo: Blob | undefined, fileName: string): Promise<File | undefined> => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  let bitmap: ImageBitmap | undefined;
  if (photo) {
    try {
      bitmap = await createImageBitmap(photo);
    } catch {
      // A photo the browser can't read leaves the card without one.
    }
  }
  const layout = layoutRecipeCard(text, Boolean(bitmap), (line, font) => {
    context.font = font;
    return context.measureText(line).width;
  });
  const ratio = 2;
  canvas.width = layout.width * ratio;
  canvas.height = layout.height * ratio;
  context.scale(ratio, ratio);
  context.fillStyle = "#fffaf0";
  context.fillRect(0, 0, layout.width, layout.height);
  for (const op of layout.ops) {
    if (op.kind === "photo" && bitmap) {
      drawCover(context, bitmap, op);
    } else if (op.kind === "rule") {
      context.fillStyle = op.color;
      context.fillRect(op.x, op.y, op.width, op.thickness);
    } else if (op.kind === "text") {
      context.font = op.font;
      context.fillStyle = op.color;
      context.textBaseline = "alphabetic";
      context.fillText(op.text, op.x, op.y);
    }
  }
  bitmap?.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new File([blob], fileName, { type: "image/png" }) : undefined;
};
