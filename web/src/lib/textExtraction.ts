import { apiJSON } from "./journal/api";

/** The model an Anthropic provider uses when none is set: it reads text well and is the cheapest and fastest. */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

/** The text extraction settings: which of the instance's AI providers reads the text, and with which model. */
export interface TextExtractionSettings {
  providerId: string;
  model: string;
  /** Whether a drawing's handwriting is read when it is saved, and added to its memo. */
  readDrawings: boolean;
}

const BASE = "/api/text-extraction";

export const getTextExtractionSettings = () => apiJSON<TextExtractionSettings>(`${BASE}/settings`);

export const saveTextExtractionChoice = (providerId: string, model: string, readDrawings: boolean) =>
  apiJSON<TextExtractionSettings>(`${BASE}/settings`, { method: "PUT", body: JSON.stringify({ providerId, model, readDrawings }) });

/** The most pictures one request may carry, and the largest picture, as the server allows. */
export const MAX_EXTRACT_IMAGES = 20;
export const MAX_EXTRACT_IMAGE_BYTES = 3_750_000;

/** One picture to read, base64-encoded. */
export interface ExtractImage {
  mediaType: string;
  data: string;
}

/** The text the AI read: all of it, and each picture's part when the answer could be split by picture. */
export interface ExtractResult {
  text: string;
  pages: string[];
  truncated: boolean;
}

/** What any signed-in user may know: whether text extraction is on, and whether drawings are read as they are saved. */
export interface TextExtractionStatus {
  enabled: boolean;
  readDrawings?: boolean;
}

export const getTextExtractionStatus = () => apiJSON<TextExtractionStatus>(`${BASE}/status`);

/** How the server's reading of one's own drawings stands. */
export interface DrawingsStatus {
  /** Whether one asked for the drawings from before reading was on. */
  older: boolean;
  /** How many drawings are still to be read. */
  pending: number;
}

export const getDrawingsStatus = () => apiJSON<DrawingsStatus>(`${BASE}/drawings`);

/** Has the server read one's drawings from before reading was on, a few at a time. */
export const readOlderDrawings = () => apiJSON<DrawingsStatus>(`${BASE}/drawings/older`, { method: "POST" });

/** Asks the chosen AI for the text in the pictures of one attachment, which the user must be able to read. */
export const extractText = (attachment: string, images: ExtractImage[], signal?: AbortSignal) =>
  apiJSON<ExtractResult>(`${BASE}/extract`, { method: "POST", body: JSON.stringify({ attachment, images }), signal });
