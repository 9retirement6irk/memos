import { useCallback, useEffect, useRef, useState } from "react";
import {
  type DrawingContent,
  type DrawingPage,
  type DrawingPagesResult,
  drawingSoundFile,
  fetchDrawingFile,
  fetchDrawingSound,
  isDrawingFilename,
  isDrawingSoundOf,
  isNewPageKey,
  newPageKey,
  placeNewPages,
  readDrawing,
} from "@/components/DrawingSheet";
import useCurrentUser from "@/hooks/useCurrentUser";
import { showErrorToast } from "@/lib/toast";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import type { User } from "@/types/proto/api/user_service_pb";
import { useTranslate } from "@/utils/i18n";
import { canManageAttachment } from "@/utils/user";
import { type EditorState, useEditorContext } from "../state";
import type { DrawingSource, LocalFile } from "../types/attachment";
import { effectiveOrder, localFileOrderKey, sortByOrder } from "../utils/attachmentOrder";

/**
 * Where a page's finished drawing goes: in place of the draft file it came from, or over
 * the saved attachment it came from. A saved drawing the user may not replace (someone else
 * uploaded it) stays, and the edit is added as a new attachment beside it.
 */
type PageTarget = { kind: "local"; localFile: LocalFile } | { kind: "attachment"; attachment: Attachment; canReplace: boolean };

export interface DrawingSession {
  /** A new session is a new sheet, so the canvas reads its pages again. */
  id: number;
  mode: "new" | "edit";
  /** The draft's drawings, one page each, in the draft's attachment order. */
  pages: DrawingPage[];
  initialPage: string;
}

interface DraftDrawing {
  /** The page's key: the draft file's preview URL, or the saved attachment's name. */
  key: string;
  target: PageTarget;
  /** The page's sound in the draft, saved beside its drawing under the drawing's name. */
  sound?: DraftSound;
}

/**
 * A drawing's sound in the draft: a new file (which may itself be waiting to upload over a saved
 * sound), or a saved attachment with nothing waiting to upload over it.
 */
type DraftSound = { kind: "local"; localFile: LocalFile } | { kind: "attachment"; attachment: Attachment };

/** The key a drawing holds in the draft's attachment order. */
const orderKeyOf = (target: PageTarget): string => (target.kind === "local" ? localFileOrderKey(target.localFile) : target.attachment.name);

/** The name a page's drawing has in the draft, which its sound is named after. */
const drawingNameOf = (target: PageTarget): string => (target.kind === "local" ? target.localFile.file.name : target.attachment.filename);

/** The sound saved with the drawing named `drawingName` in the draft. */
const draftSound = (state: EditorState, drawingName: string): DraftSound | undefined => {
  const local = state.localFiles.find((localFile) => isDrawingSoundOf(localFile.file.name, drawingName));
  if (local) return { kind: "local", localFile: local };
  // A saved file with an upload waiting to go over it is that upload's, under the upload's name.
  const replaced = new Set(state.localFiles.flatMap((localFile) => (localFile.replaces ? [localFile.replaces] : [])));
  const saved = state.metadata.attachments.find(
    (attachment) => !attachment.externalLink && !replaced.has(attachment.name) && isDrawingSoundOf(attachment.filename, drawingName),
  );
  return saved ? { kind: "attachment", attachment: saved } : undefined;
};

/** Reads a page's sound for the sheet: the draft file itself, or the saved file downloaded. */
const readDraftSound = async (sound: DraftSound | undefined, signal: AbortSignal): Promise<Blob | null> =>
  !sound ? null : sound.kind === "local" ? sound.localFile.file : fetchDrawingSound(sound.attachment, signal);

/**
 * The draft's drawings in its attachment order. A saved drawing with an edit waiting to
 * upload over it is that edit. A linked drawing is left out: its file lives elsewhere.
 */
const draftDrawings = (state: EditorState, currentUser: User | undefined): DraftDrawing[] => {
  const { attachments } = state.metadata;
  const edits = new Map(state.localFiles.flatMap((localFile) => (localFile.replaces ? [[localFile.replaces, localFile] as const] : [])));
  const saved = attachments.flatMap((attachment): DraftDrawing[] => {
    if (!isDrawingFilename(attachment.filename) || attachment.externalLink) return [];
    const edit = edits.get(attachment.name);
    return [
      edit
        ? { key: edit.previewUrl, target: { kind: "local", localFile: edit } }
        : { key: attachment.name, target: { kind: "attachment", attachment, canReplace: canManageAttachment(attachment, currentUser) } },
    ];
  });
  const fresh = state.localFiles
    .filter((localFile) => !localFile.replaces && isDrawingFilename(localFile.file.name))
    .map((localFile): DraftDrawing => ({ key: localFile.previewUrl, target: { kind: "local", localFile } }));
  const withSounds = [...saved, ...fresh].map((drawing) => ({ ...drawing, sound: draftSound(state, drawingNameOf(drawing.target)) }));
  return sortByOrder(
    withSounds,
    (drawing) => [orderKeyOf(drawing.target)],
    effectiveOrder(state.attachmentOrder, attachments, state.localFiles),
  );
};

/**
 * The drawing sheet's session in the editor: a new drawing from the ＋ menu, "Edit markup" on
 * a drawing's attachment row, or "Markup" on an ordinary image's row (the image becomes the
 * locked background of a new drawing, which joins the draft right after it). Either way the sheet shows every drawing in the draft as a
 * page, so a new drawing is a new page after them. Each page stays its own file: Done joins
 * the draft through the same LocalFile path as a picked image, so the memo's save uploads it.
 * An edited page takes the place of the drawing it came from: a local file is swapped in the
 * draft; a saved attachment stays, and the edit is a local file that replaces its content on
 * save (the attachment keeps its name, so links to it keep working). A new page lands in the
 * draft's order right after the page before it.
 *
 * A page's sound, which a paint mode may give it, is an audio file beside its drawing, named after
 * it (DrawingSheet/sound.ts). An edited page's sound follows its drawing under the drawing's new
 * name: swapped in the draft, uploaded over the saved sound, or added right after the drawing; a
 * page left without a sound drops the one it had.
 */
export const useDrawing = (toLocalFile: (file: File) => LocalFile) => {
  const t = useTranslate();
  const currentUser = useCurrentUser();
  const { actions, dispatch, getState } = useEditorContext();
  const [session, setSession] = useState<DrawingSession>();
  // The row whose drawing is being downloaded and read.
  const [opening, setOpening] = useState<string>();
  const request = useRef<AbortController | undefined>(undefined);
  const nextId = useRef(0);
  // The session's pages that came from the draft, and those whose file held no scene: their
  // edit is drawn over the picture, so it joins the draft beside the original.
  const targets = useRef(new Map<string, PageTarget>());
  const pictures = useRef(new Set<string>());

  useEffect(() => () => request.current?.abort(), []);

  const toPage = useCallback(({ key, target, sound }: DraftDrawing, content?: DrawingContent): DrawingPage => {
    const read = async (signal: AbortSignal) => {
      const file = target.kind === "local" ? target.localFile.file : await fetchDrawingFile(target.attachment, { signal });
      const result = await readDrawing(file);
      if (!result.scene) pictures.current.add(key);
      return result;
    };
    const loadSound = (signal: AbortSignal) => readDraftSound(sound, signal);
    return content ? { key, content, loadSound } : { key, load: read, loadSound };
  }, []);

  /** Opens the sheet on the draft's drawings, with `initial` as the page on show. */
  const openSheet = useCallback(
    (mode: DrawingSession["mode"], drawings: DraftDrawing[], initial: DrawingPage) => {
      targets.current = new Map(drawings.map((drawing) => [drawing.key, drawing.target]));
      pictures.current = new Set(initial.content && !initial.content.scene ? [initial.key] : []);
      const pages = drawings.map((drawing) => (drawing.key === initial.key ? initial : toPage(drawing)));
      setSession({
        id: ++nextId.current,
        mode,
        pages: pages.some((page) => page.key === initial.key) ? pages : [...pages, initial],
        initialPage: initial.key,
      });
    },
    [toPage],
  );

  const openNew = useCallback(() => {
    // A drawing still downloading must not replace the new sheet when it arrives.
    request.current?.abort();
    request.current = undefined;
    setOpening(undefined);
    openSheet("new", draftDrawings(getState(), currentUser), { key: newPageKey() });
  }, [currentUser, getState, openSheet]);

  const openExisting = useCallback(
    async (source: DrawingSource) => {
      if (request.current) return;
      const controller = new AbortController();
      request.current = controller;
      const sourceId = source.kind === "local" ? source.localFile.previewUrl : source.attachment.name;
      setOpening(sourceId);
      try {
        const file =
          source.kind === "local" ? source.localFile.file : await fetchDrawingFile(source.attachment, { signal: controller.signal });
        const content = await readDrawing(file);
        if (controller.signal.aborted) return;
        // A drawing saved in a later format than this build reads is not handed over as a flat copy to draw on.
        if (content.newerFormat) {
          showErrorToast(t("editor.drawing.newer-version"));
          return;
        }
        const drawings = draftDrawings(getState(), currentUser);
        // A drawing the draft no longer lists (removed while it downloaded) still opens, as a page of its own.
        const opened: DraftDrawing = drawings.find((drawing) => drawing.key === sourceId) ?? {
          key: sourceId,
          target:
            source.kind === "local"
              ? { kind: "local", localFile: source.localFile }
              : { kind: "attachment", attachment: source.attachment, canReplace: canManageAttachment(source.attachment, currentUser) },
          sound: draftSound(getState(), source.kind === "local" ? source.localFile.file.name : source.attachment.filename),
        };
        const isDrawing = isDrawingFilename(source.kind === "local" ? source.localFile.file.name : source.attachment.filename);
        // An ordinary image opened to mark up is the sheet's only page: it is not one of the draft's drawings.
        const all = drawings.some((drawing) => drawing.key === sourceId) ? drawings : isDrawing ? [...drawings, opened] : [opened];
        // No scene inside: draw on the picture as a new drawing and leave the original alone.
        openSheet(content.scene ? "edit" : "new", all, toPage(opened, content));
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error(error);
        showErrorToast(t("editor.drawing.open-failed"));
      } finally {
        if (request.current === controller) request.current = undefined;
        if (!controller.signal.aborted) setOpening(undefined);
      }
    },
    [currentUser, getState, openSheet, t, toPage],
  );

  const close = useCallback(() => setSession(undefined), []);

  const done = useCallback(
    ({ order: pageOrder, files }: DrawingPagesResult) => {
      if (files.length > 0) {
        const state = getState();
        let localFiles = [...state.localFiles];
        // The order keys that changed: a swapped draft file is a new preview URL.
        const renamed = new Map<string, string>();
        // Files that join the draft as new attachments, by the page they belong after: its drawing, then its sound.
        const added = new Map<string, string[]>();
        const addAfter = (key: string, previewUrl: string) => added.set(key, [...(added.get(key) ?? []), previewUrl]);
        // Saved sounds a page no longer has: they leave the memo with the save.
        const removed = new Set<string>();
        for (const { key, file, sound } of files) {
          const localFile = toLocalFile(file);
          const target = targets.current.get(key);
          // A draft file removed from the draft while its page was open has no place to go back to.
          const gone = target?.kind === "local" && !localFiles.some((item) => item.previewUrl === target.localFile.previewUrl);
          // The edit takes the drawing's place, and the sound that went with the drawing.
          let inPlace = true;
          if (!target || gone || isNewPageKey(key) || pictures.current.has(key)) {
            // A new page, a drawing over a picture, or an edit whose draft file is gone: a new file.
            localFiles.push(localFile);
            addAfter(key, localFile.previewUrl);
            inPlace = false;
          } else if (target.kind === "local") {
            // A file that is itself an edit of a saved drawing stays one, and keeps that drawing's place.
            const previous = target.localFile;
            localFiles = localFiles.map((item) =>
              item.previewUrl === previous.previewUrl ? { ...localFile, replaces: item.replaces } : item,
            );
            if (!previous.replaces) renamed.set(previous.previewUrl, localFile.previewUrl);
          } else if (target.canReplace) {
            // The saved drawing keeps its place; its edit uploads over it when the memo is saved.
            localFiles = [
              ...localFiles.filter((item) => item.replaces !== target.attachment.name),
              { ...localFile, replaces: target.attachment.name },
            ];
          } else {
            // An edit of a drawing the user may not replace (someone else uploaded it, and only
            // they or an admin may remove it): the edit joins the memo beside it.
            localFiles.push(localFile);
            addAfter(key, localFile.previewUrl);
            inPlace = false;
          }

          // The page's sound goes with its drawing, named after the drawing's new file. A sound
          // the sheet could not read is left as it was.
          if (sound === undefined) continue;
          const soundFile = sound ? toLocalFile(drawingSoundFile(sound, file.name)) : undefined;
          // A drawing left beside the edit keeps its own sound.
          const previous = inPlace && target ? draftSound(state, drawingNameOf(target)) : undefined;
          if (previous?.kind === "local") {
            const old = previous.localFile;
            if (soundFile) {
              // Swapped in place, still uploading over the saved sound it was to replace, if any.
              localFiles = localFiles.map((item) =>
                item.previewUrl === old.previewUrl ? { ...soundFile, replaces: item.replaces } : item,
              );
              if (!old.replaces) renamed.set(old.previewUrl, soundFile.previewUrl);
            } else {
              localFiles = localFiles.filter((item) => item.previewUrl !== old.previewUrl);
              if (old.replaces) removed.add(old.replaces);
            }
          } else if (previous?.kind === "attachment" && canManageAttachment(previous.attachment, currentUser)) {
            // The saved sound keeps its place and uploads the new one over it, or leaves the memo.
            if (soundFile) localFiles.push({ ...soundFile, replaces: previous.attachment.name });
            else removed.add(previous.attachment.name);
          } else if (soundFile) {
            // A first sound, or a sound only someone else may change: a new file after the drawing.
            localFiles.push(soundFile);
            addAfter(key, soundFile.previewUrl);
          }
        }
        dispatch(actions.setLocalFiles(localFiles));
        if (removed.size > 0) {
          dispatch(actions.setMetadata({ attachments: state.metadata.attachments.filter((attachment) => !removed.has(attachment.name)) }));
        }

        if (added.size > 0 || (renamed.size > 0 && state.attachmentOrder.length > 0)) {
          // The sheet's pages as order keys, each added file right after the page it belongs to.
          const pageKeys = pageOrder.flatMap((key) => {
            const target = targets.current.get(key);
            const own = target && !isNewPageKey(key) ? [renamed.get(orderKeyOf(target)) ?? orderKeyOf(target)] : [];
            return [...own, ...(added.get(key) ?? [])];
          });
          const addedKeys = new Set(Array.from(added.values()).flat());
          const current = effectiveOrder(state.attachmentOrder, state.metadata.attachments, state.localFiles).map(
            (key) => renamed.get(key) ?? key,
          );
          dispatch(actions.setAttachmentOrder(placeNewPages(current, pageKeys, (key) => addedKeys.has(key))));
        }
      }
      setSession(undefined);
    },
    [actions, currentUser, dispatch, getState, toLocalFile],
  );

  return { session, opening, openNew, openExisting, close, done };
};
