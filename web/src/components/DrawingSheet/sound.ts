import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { fetchAttachmentFile } from "@/utils/attachment";
import { DRAWING_FILENAME_SUFFIX, isDrawingFilename } from "./drawing";

/*
 * A page's sound: a recording or sound effect a paint mode put on the page. It is saved as an
 * audio attachment beside the page's drawing, named after it: `drawing-20261218-213800.sound.webm`
 * goes with `drawing-20261218-213800.canvas.png`. The name is all that pairs them, and an edit saves
 * the drawing under a new name, so the sound is saved again with it, under the new name.
 */

const SOUND_INFIX = ".sound.";

/** Extensions for the audio types browsers record and play. */
const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/wave": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
};

const drawingStem = (drawingFilename: string): string => drawingFilename.slice(0, -DRAWING_FILENAME_SUFFIX.length);

/**
 * The extension for a sound of `type`. Another audio type, or a video container holding the
 * sound, keeps its subtype; anything else is `audio`.
 */
const soundExtension = (type: string): string => {
  const essence = type.split(";")[0].trim().toLowerCase();
  const known = AUDIO_EXTENSIONS[essence];
  if (known) return known;
  const subtype = /^(audio|video)\//.test(essence) ? essence.slice(essence.indexOf("/") + 1).replace(/^x-/, "") : "";
  return /^[a-z0-9]{1,8}$/.test(subtype) ? subtype : "audio";
};

/** A page's sound as the file it is saved in, named after the page's drawing. */
export const drawingSoundFile = (sound: Blob, drawingFilename: string): File =>
  new File([sound], `${drawingStem(drawingFilename)}${SOUND_INFIX}${soundExtension(sound.type)}`, { type: sound.type });

/** Whether `filename` names the sound of the drawing named `drawingFilename`. */
export const isDrawingSoundOf = (filename: string, drawingFilename: string): boolean => {
  if (!isDrawingFilename(drawingFilename)) return false;
  const prefix = `${drawingStem(drawingFilename)}${SOUND_INFIX}`.toLowerCase();
  const name = filename.toLowerCase();
  return name.startsWith(prefix) && /^[a-z0-9]+$/.test(name.slice(prefix.length));
};

/** The saved sound of the drawing named `drawingFilename` among a memo's attachments. */
export const findDrawingSound = (attachments: readonly Attachment[], drawingFilename: string): Attachment | undefined =>
  attachments.find((attachment) => !attachment.externalLink && isDrawingSoundOf(attachment.filename, drawingFilename));

/** Downloads a saved sound, to hand to the drawing sheet. */
export const fetchDrawingSound = async (attachment: Attachment, signal?: AbortSignal): Promise<Blob> =>
  (await fetchAttachmentFile(attachment, { signal })).blob();

/**
 * `name`, or, when one of `taken` has it, the same name numbered from 2. Pages saved together
 * are named by the same second, and two drawings with one name would share one sound.
 */
export const uniqueDrawingFilename = (name: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(name) || !isDrawingFilename(name)) return name;
  const stem = drawingStem(name);
  for (let number = 2; ; number++) {
    const candidate = `${stem}-${number}${DRAWING_FILENAME_SUFFIX}`;
    if (!taken.has(candidate)) return candidate;
  }
};
