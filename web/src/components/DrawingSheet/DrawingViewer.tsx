import type { CanvasHandle } from "@usememos/canvas";
import { Canvas } from "@usememos/canvas/react";
import { Button, Dialog, Spinner, Tooltip } from "@usememos/ui";
import { DownloadIcon, PaletteIcon, ScanTextIcon, XIcon } from "lucide-react";
import { type ReactElement, useEffect, useEffectEvent, useRef, useState } from "react";
import { uploadService } from "@/components/MemoEditor/edit/services/uploadService";
import { useReadText } from "@/components/TextExtraction";
import { memoServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import useMediaQuery from "@/hooks/useMediaQuery";
import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { showErrorToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { State } from "@/types/proto/api/common_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { getAttachmentUrl } from "@/utils/attachment";
import { useTranslate } from "@/utils/i18n";
import { canManageAttachment, isCreatorOrInstanceAdmin } from "@/utils/user";
import { DrawingDialogPopup, FloatingAction, FloatingBar, FloatingRow } from "./DrawingFrame";
import DrawingSheet from "./DrawingSheet";
import {
  DRAWING_FILENAME_SUFFIX,
  DrawingActionError,
  type DrawingContent,
  fetchDrawingFile,
  isDrawingFilename,
  readDrawing,
  sceneContent,
} from "./drawing";
import { PageTabs } from "./PageTabs";
import { type DrawingPage, type DrawingPagesResult, isNewPageKey, placeNewPages } from "./pages";
import { drawingSoundFile, fetchDrawingSound, findDrawingSound } from "./sound";
import { useCanvasTheme } from "./useCanvasTheme";
import { useCanvasZoom, ZoomMenu } from "./ZoomMenu";
// GZreader's pencil, fountain pen, marker, highlighter and shader draw as on the Kindle, in the sheet and the viewer.
import "./gzreader";

export interface DrawingViewerProps {
  attachment: Attachment;
  /** The memo the drawing belongs to; with `canEdit`, Edit saves the drawing back to it. */
  memo: Pick<Memo, "name" | "attachments">;
  /** Whether the viewer may change the memo: its author or an admin. */
  canEdit: boolean;
  /**
   * Opened on an ordinary image to mark it up: the sheet opens at once with the image as a
   * locked background, and Save copy adds the markup to the memo right after the image.
   */
  annotate?: boolean;
  onClose: () => void;
  /** The file carries no readable scene: show it as the plain image it is. */
  onNoScene: () => void;
}

/** The memo's drawings, the pages of the viewer: images named like drawings, stored on this server. */
const memoDrawings = (attachments: readonly Attachment[]): Attachment[] =>
  attachments.filter((attachment) => isDrawingFilename(attachment.filename) && !attachment.externalLink);

/** A page's content in the viewer: being read, read (a scene, or a picture without one), or failed. */
type PageView = { status: "loading" } | { status: "failed" } | { status: "ready"; content: DrawingContent; version: number };

/**
 * A drawing opened from a memo: the canvas in its read-only mode (pan, zoom, copy), with
 * Zoom to fit and, for whoever may change the memo, Edit. The memo's other drawings are its
 * pages, under page tabs. Edit turns the viewer into the drawing sheet on the same pages;
 * Done replaces each changed drawing's file under the same name, adds each new page right
 * after the page before it, stamps the memo's update time and returns to viewing. An edit of
 * someone else's drawing is added to the memo beside it. A page's sound (`sound.ts`) goes with its
 * drawing: saved over the sound it had under the drawing's new name, added right after a new
 * drawing, or, when the page has none any more, taken out of the memo.
 *
 * With `annotate`, the viewer is the way into marking up an ordinary image: there is nothing
 * to view first, so it opens the sheet on that image alone and closes with it.
 */
const DrawingViewer = ({ attachment: initialAttachment, memo, canEdit, annotate = false, onClose, onNoScene }: DrawingViewerProps) => {
  const t = useTranslate();
  const currentUser = useCurrentUser();
  const isWide = useMediaQuery("sm");
  // Small controls on a desktop; a phone keeps the 32px ones for touch.
  const size = isWide ? "sm" : undefined;
  const { theme, fontFamily } = useCanvasTheme();
  const { mutateAsync: updateMemo } = useUpdateMemo(memo.name);
  const canvasRef = useRef<CanvasHandle>(null);
  const { zoom, sync: syncZoom, schedule: scheduleZoom } = useCanvasZoom(() => canvasRef.current);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [activeName, setActiveName] = useState(initialAttachment.name);
  const [views, setViews] = useState<Record<string, PageView | undefined>>({});
  const [isEditing, setIsEditing] = useState(false);
  // Files saved by an edit whose memo update failed: the user's own, so a retry replaces them
  // instead of uploading more. Keyed by the sheet's page.
  const unlinkedUploads = useRef(new Map<string, Attachment>());
  const loads = useRef(new Map<string, AbortController>());
  // Pages whose file holds no scene: their edit is drawn over the picture, so it joins the memo beside it.
  const pictures = useRef(new Set<string>());
  // Each drawing as it was read, to tell at Save whether its file changed elsewhere meanwhile;
  // one that did is never overwritten: its edit is saved as a copy beside it.
  const baselines = useRef(new Map<string, string>());
  const copies = useRef(new Set<string>());
  const [savesCopy, setSavesCopy] = useState(false);
  // Each page's sound as the sheet read it: what an edit of the page saves over or takes out.
  const readSounds = useRef(new Map<string, Attachment | null>());
  // Sounds saved by an edit whose memo update failed, by page, replaced by a retry like the drawings.
  const unlinkedSounds = useRef(new Map<string, Attachment>());
  const remember = (key: string, content: DrawingContent) => {
    if (content.scene) baselines.current.set(key, sceneContent(content.scene));
  };
  // The pages report through the host's committed callbacks.
  const showNoScene = useEffectEvent(onNoScene);
  // A drawing from a later scene format still shows as a picture; only someone who could edit it needs to hear why.
  const showNewerFormat = useEffectEvent(() => {
    if (canEdit) showErrorToast(t("editor.drawing.newer-version"));
    if (annotate) onClose();
    else onNoScene();
  });
  const failToOpen = useEffectEvent(() => {
    showErrorToast(t("editor.drawing.open-failed"));
    onClose();
  });

  const listed = memoDrawings(memo.attachments);
  // The drawing opened stays a page even before the memo lists it.
  // An image being marked up is the sheet's only page: the memo's drawings are not its pages.
  const pages = annotate
    ? [initialAttachment]
    : listed.some((item) => item.name === initialAttachment.name)
      ? listed
      : [initialAttachment, ...listed];
  const active = pages.find((item) => item.name === activeName) ?? initialAttachment;
  const activeView = views[active.name];
  const readText = useReadText(active, { memoName: memo.name, canEdit });

  const loadPage = useEffectEvent((attachment: Attachment) => {
    if (loads.current.has(attachment.name)) return;
    const controller = new AbortController();
    loads.current.set(attachment.name, controller);
    setViews((current) => ({ ...current, [attachment.name]: { status: "loading" } }));
    fetchDrawingFile(attachment, { signal: controller.signal })
      .then(readDrawing)
      .then((content) => {
        if (controller.signal.aborted) return;
        // The drawing opened from the memo in a later scene format is the plain image it is, and whoever could edit it hears why.
        if (content.newerFormat && attachment.name === initialAttachment.name) showNewerFormat();
        // The drawing opened from the memo without a scene is the plain image it is.
        else if (!content.scene && attachment.name === initialAttachment.name && !annotate) showNoScene();
        else {
          // An image to mark up goes straight to the sheet, as a picture to draw on.
          if (!content.scene && annotate) setIsEditing(true);
          if (!content.scene) pictures.current.add(attachment.name);
          // Another page saved in a later format stays a picture among the pages, and is never drawn on.
          if (content.newerFormat && canEdit) showErrorToast(t("editor.drawing.newer-version"));
          remember(attachment.name, content);
          setViews((current) => ({ ...current, [attachment.name]: { status: "ready", content, version: 0 } }));
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        if (attachment.name === initialAttachment.name) failToOpen();
        else {
          showErrorToast(t("editor.drawing.open-failed"));
          setViews((current) => ({ ...current, [attachment.name]: { status: "failed" } }));
        }
      })
      .finally(() => {
        if (loads.current.get(attachment.name) === controller) loads.current.delete(attachment.name);
      });
  });

  // A page is read when it is first shown.
  useEffect(() => {
    if (activeView === undefined) loadPage(active);
  }, [active, activeView]);
  useEffect(() => {
    const pending = loads.current;
    return () => {
      for (const controller of pending.values()) controller.abort();
    };
  }, []);

  /** Uploads one finished page: over its own file, or as a new file (a new page, or a copy of someone else's drawing). */
  const uploadPage = async (key: string, file: File, over?: Attachment): Promise<{ saved: Attachment; isNew: boolean }> => {
    if (over && canManageAttachment(over, currentUser) && !copies.current.has(key)) {
      // Never over a drawing that changed since it was read here: another tab or person saved it.
      const original = await readDrawing(await fetchDrawingFile(over, { cache: "no-store" }));
      if (!original.scene || sceneContent(original.scene) !== baselines.current.get(key)) {
        copies.current.add(key);
        setSavesCopy(true);
        throw new DrawingActionError("editor.drawing.changed-save-copy");
      }
      const saved = await uploadService.uploadFile({ file, previewUrl: "", replaces: over.name });
      // The file now holds this edit, so a retry after a later failure compares against it.
      remember(key, await readDrawing(file));
      return { saved, isNew: false };
    }
    const saved = await uploadService.uploadFile({ file, previewUrl: "", replaces: unlinkedUploads.current.get(key)?.name });
    unlinkedUploads.current.set(key, saved);
    return { saved, isNew: true };
  };

  // Done in the sheet: each changed page replaces its drawing's file. A drawing someone else
  // uploaded stays, since only they or an admin may replace or remove it, and its edit joins
  // the memo beside it; a new page joins the memo after the page before it.
  const saveEdit = async ({ order, files }: DrawingPagesResult) => {
    // The memo as it is now, not as it was opened: another tab may have changed its attachments.
    const current = await memoServiceClient.getMemo({ name: memo.name }).catch(() => {
      throw new DrawingActionError("editor.drawing.unavailable");
    });
    const sourceGone = annotate && !current.attachments.some((item) => item.name === initialAttachment.name);
    // An archived memo is read-only until it is restored, whatever this page showed when the edit began.
    if (!canEdit || current.state === State.ARCHIVED || !isCreatorOrInstanceAdmin(current, currentUser) || sourceGone)
      throw new DrawingActionError("editor.drawing.unavailable");
    const byName = new Map(current.attachments.map((item) => [item.name, item]));
    const saved = new Map<string, Attachment>();
    // Each new file, by the page it belongs after (itself, for a new page): its drawing, and its sound.
    const added = new Map<string, Attachment>();
    const addedSounds = new Map<string, Attachment>();
    // Sounds the pages no longer have: they leave the memo.
    const removed = new Set<string>();
    for (const { key, file, sound } of files) {
      const over =
        isNewPageKey(key) || pictures.current.has(key)
          ? undefined
          : (byName.get(key) ?? (key === initialAttachment.name ? initialAttachment : undefined));
      const result = await uploadPage(key, file, over);
      if (result.isNew) added.set(key, result.saved);
      else saved.set(result.saved.name, result.saved);

      // The page's sound goes with its drawing, named after the drawing's new file; a drawing left
      // beside the edit keeps its own. A sound the sheet could not read is left as it was.
      if (sound === undefined) continue;
      const read = readSounds.current.get(key);
      const previous = !result.isNew && read ? byName.get(read.name) : undefined;
      if (previous && canManageAttachment(previous, currentUser)) {
        if (sound) {
          const replaced = await uploadService.uploadFile({
            file: drawingSoundFile(sound, file.name),
            previewUrl: "",
            replaces: previous.name,
          });
          saved.set(replaced.name, replaced);
        } else {
          removed.add(previous.name);
        }
      } else if (sound) {
        const uploaded = await uploadService.uploadFile({
          file: drawingSoundFile(sound, file.name),
          previewUrl: "",
          replaces: unlinkedSounds.current.get(key)?.name,
        });
        unlinkedSounds.current.set(key, uploaded);
        addedSounds.set(key, uploaded);
      }
    }
    if (added.size > 0 || addedSounds.size > 0 || removed.size > 0) {
      const pageNames = order.flatMap((key) => {
        const own = isNewPageKey(key) ? [] : [key];
        return [...own, ...[added.get(key), addedSounds.get(key)].flatMap((item) => (item ? [item.name] : []))];
      });
      const newFiles = [...added.values(), ...addedSounds.values()];
      const addedNames = new Set(newFiles.map((item) => item.name));
      const all = new Map([...current.attachments, ...newFiles, ...saved.values()].map((item) => [item.name, item]));
      const names = placeNewPages(
        current.attachments.map((item) => item.name).filter((name) => !removed.has(name)),
        pageNames,
        (name) => addedNames.has(name),
      );
      // Whole attachments, not names: the optimistic update shows them until the memo reloads.
      const attachments = names.flatMap((name) => all.get(name) ?? []);
      // The files are uploaded by now; a failure here says so, and a retry reuses them.
      try {
        await updateMemo({ update: { name: memo.name, attachments }, updateMask: ["attachments"] });
      } catch {
        throw new DrawingActionError("editor.drawing.bind-failed");
      }
    } else if (files.length > 0) {
      try {
        await updateMemo({ update: { name: memo.name }, updateMask: ["update_time"] });
      } catch {
        throw new DrawingActionError("editor.drawing.saved-needs-update");
      }
    }
    unlinkedUploads.current.clear();
    unlinkedSounds.current.clear();
    // The changed pages show their new drawings; added pages are read when they are first shown.
    const changed = await Promise.all(
      files.flatMap(({ key, file }) =>
        isNewPageKey(key) || added.has(key) ? [] : [readDrawing(file).then((content) => [key, content] as const)],
      ),
    );
    setViews((current) => {
      const next = { ...current };
      for (const [key, content] of changed) {
        const previous = current[key];
        next[key] = { status: "ready", content, version: (previous?.status === "ready" ? previous.version : 0) + 1 };
      }
      return next;
    });
    if (annotate) onClose();
    else setIsEditing(false);
  };

  // A page's canvas mounts with its own view; the percentage follows it.
  const shownScene = activeView?.status === "ready" ? `${active.name}:${activeView.version}` : undefined;
  useEffect(() => {
    if (shownScene && !isEditing) scheduleZoom();
  }, [shownScene, isEditing]);

  if (isEditing && activeView?.status === "ready") {
    const sheetPages: DrawingPage[] = pages.map((item) => {
      const view = views[item.name];
      // The page's sound in the memo, saved beside its drawing under its name.
      const loadSound = async (signal: AbortSignal) => {
        const sound = findDrawingSound(memo.attachments, item.filename) ?? null;
        readSounds.current.set(item.name, sound);
        return sound ? fetchDrawingSound(sound, signal) : null;
      };
      return view?.status === "ready"
        ? { key: item.name, content: view.content, loadSound }
        : {
            key: item.name,
            load: async (signal) => {
              const content = await readDrawing(await fetchDrawingFile(item, { signal }));
              if (!content.scene) pictures.current.add(item.name);
              remember(item.name, content);
              return content;
            },
            loadSound,
          };
    });
    return (
      <DrawingSheet
        mode={annotate ? "new" : "edit"}
        pages={sheetPages}
        initialPage={active.name}
        commitLabel={annotate || savesCopy ? "editor.drawing.save-copy" : undefined}
        onDone={saveEdit}
        onClose={annotate ? onClose : () => setIsEditing(false)}
        sounds
      />
    );
  }

  const title = t("editor.insert-menu.drawing");
  const scene = activeView?.status === "ready" ? activeView.content.scene : undefined;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawingDialogPopup label={title}>
        <div className="relative h-full w-full" style={{ background: theme.paper }}>
          {activeView?.status === "ready" && scene ? (
            // No autofocus: a viewer should not draw a focus ring around the page as it opens.
            // A new key per page and per saved edit: the read-only canvas opens its scene once.
            <div
              className="absolute inset-0"
              // While the zoom menu is open the paper holds still, so a click on it closes the menu without panning.
              inert={zoomMenuOpen}
              onPointerUp={syncZoom}
              onPointerCancel={syncZoom}
              onPointerMove={scheduleZoom}
              onWheel={scheduleZoom}
              onKeyUp={syncZoom}
            >
              <Canvas
                key={`${active.name}:${activeView.version}`}
                ref={canvasRef}
                className="absolute inset-0"
                readOnly
                ariaLabel={pages.length > 1 ? `${title}, ${t("editor.drawing.page", { number: pages.indexOf(active) + 1 })}` : title}
                initialScene={scene}
                theme={theme}
                fontFamily={fontFamily}
              />
            </div>
          ) : activeView?.status === "ready" ? (
            // A page whose file holds no scene is the plain image it is.
            <img
              src={getAttachmentUrl(active)}
              alt={active.filename}
              className="absolute inset-0 m-auto max-h-full max-w-full object-contain"
            />
          ) : activeView?.status === "failed" ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="mu-body text-mu-text-secondary">{t("editor.drawing.open-failed")}</span>
            </div>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner label={t("editor.blocks.loading")} />
            </div>
          )}
          <FloatingRow edge="top">
            {/* The caption matches the bar's button text: 13px beside small controls, 14px on a phone.
                Not a Dialog.Title, whose heading type is 16px; the popup's aria-label names the dialog. */}
            <FloatingBar className={isWide ? "pr-2" : "pr-3"}>
              <IconAction size={size} label={t("common.close")} icon={<XIcon />} onClick={onClose} />
              <span className={cn("truncate text-mu-text", isWide ? "mu-label-sm" : "mu-label")}>{title}</span>
            </FloatingBar>
            <FloatingBar>
              {/* The page on screen, as the picture it is saved as: for anyone who can see it. */}
              <IconAction size={size} label={t("common.download")} icon={<DownloadIcon />} onClick={() => downloadPage(active)} />
              {/* The text written on the page on screen. */}
              {readText.available && (
                <IconAction size={size} label={t("text-extraction.read-text")} icon={<ScanTextIcon />} onClick={readText.open} />
              )}
              {/* Flat inside the bar: the bar is the one bordered surface. */}
              {canEdit && (
                <Button variant="ghost" size={size} icon={<PaletteIcon />} disabled={!scene} onClick={() => setIsEditing(true)}>
                  {t("common.edit")}
                </Button>
              )}
            </FloatingBar>
          </FloatingRow>
          {/* The zoom keeps the place it has in the sheet: bottom left, clear of where a phone's tools go. */}
          <FloatingRow edge="bottom" className="justify-start max-sm:bottom-[calc(72px+env(safe-area-inset-bottom))]">
            <FloatingAction>
              <ZoomMenu
                zoom={zoom}
                getCanvas={() => canvasRef.current}
                onZoomed={syncZoom}
                size={size}
                disabled={!scene}
                open={zoomMenuOpen}
                onOpenChange={setZoomMenuOpen}
              />
            </FloatingAction>
          </FloatingRow>
          {pages.length > 1 && (
            <FloatingRow edge="bottom">
              <PageTabs
                keys={pages.map((item) => item.name)}
                active={active.name}
                onSelect={setActiveName}
                size={size}
                className={isWide ? undefined : "gap-3"}
              />
            </FloatingRow>
          )}
        </div>
      </DrawingDialogPopup>
      {readText.dialog}
    </Dialog.Root>
  );
};

/**
 * The name a drawing downloads as: its file's name without the ".canvas" that marks a drawing,
 * so "Drawing.canvas.png" saves as "Drawing.png". Any other picture keeps its name.
 */
export const downloadName = (filename: string): string =>
  filename.toLowerCase().endsWith(DRAWING_FILENAME_SUFFIX) ? `${filename.slice(0, -DRAWING_FILENAME_SUFFIX.length)}.png` : filename;

/**
 * Saves a page as the PNG it is stored as: the drawing as it looks, which any image viewer opens.
 */
const downloadPage = (attachment: Attachment) => {
  const link = document.createElement("a");
  link.href = getAttachmentUrl(attachment);
  link.download = downloadName(attachment.filename);
  link.rel = "noopener";
  link.click();
};

/** An icon-only ghost Button named by its Tooltip. */
const IconAction = ({ label, icon, size, onClick }: { label: string; icon: ReactElement; size?: "sm"; onClick: () => void }) => (
  <Tooltip.Root>
    <Tooltip.Trigger render={<Button variant="ghost" size={size} aria-label={label} icon={icon} onClick={onClick} />} />
    <Tooltip.Popup>{label}</Tooltip.Popup>
  </Tooltip.Root>
);

export default DrawingViewer;
