import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { type CanvasError, type CanvasHandle, drawingFileName, type ToolName, type ToolOptions } from "@usememos/canvas";
import { Canvas } from "@usememos/canvas/react";
import { AlertDialog, Button, Dialog, Field, Menu, Popover, Spinner, Switch, Toggle, ToggleGroup, Tooltip } from "@usememos/ui";
import {
  CircleIcon,
  EraserIcon,
  FilePlusIcon,
  HighlighterIcon,
  ImageIcon,
  ImagePlusIcon,
  ImagesIcon,
  MousePointer2Icon,
  MoveUpRightIcon,
  NotebookTextIcon,
  PaintbrushIcon,
  PencilIcon,
  Redo2Icon,
  ShapesIcon,
  SquareIcon,
  StickyNoteIcon,
  Trash2Icon,
  TypeIcon,
  Undo2Icon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "lucide-react";
import {
  type ClipboardEvent,
  type ComponentProps,
  type MouseEvent,
  type ReactElement,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import ImmichPickerDialog from "@/components/ImmichPicker/ImmichPickerDialog";
import { useExtensions } from "@/hooks/useExtensions";
import { useImmichConnection } from "@/hooks/useImmichQueries";
import useMediaQuery from "@/hooks/useMediaQuery";
import { showErrorToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { type Translations, useTranslate } from "@/utils/i18n";
import { primaryModifierGlyph } from "@/utils/platform";
import { DrawingDialogPopup, FloatingAction, FloatingBar, FloatingRow } from "./DrawingFrame";
import { DrawingActionError, type DrawingContent } from "./drawing";
import { PageTabs } from "./PageTabs";
import { linkAt, type SheetLink, TAP_SLOP } from "./pageLinks";
import { type DrawingPage, type DrawingPagesResult, newPageKey } from "./pages";
import { type PaintModeHandle, type PaintModeView, paintModes } from "./paintMode";
import { findPaperElement, loadPaper, PAPERS, type PaperId } from "./paper/papers";
import { uniqueDrawingFilename } from "./sound";
import { DRAWING_HIGHLIGHTS, DRAWING_HUES, DRAWING_NOTE_PAPERS, DRAWING_PAPER, useCanvasTheme } from "./useCanvasTheme";
import { useCanvasZoom, ZoomMenu } from "./ZoomMenu";
// GZreader's pencil, fountain pen, marker, highlighter and shader draw as on the Kindle, in the sheet and the viewer.
import "./gzreader";

interface Tool {
  name: ToolName;
  label: Translations;
  shortcut: string;
  icon: ReactElement;
}

const TOOLS: Tool[] = [
  { name: "select", label: "editor.drawing.tool-select", shortcut: "V", icon: <MousePointer2Icon /> },
  { name: "pen", label: "editor.drawing.tool-pen", shortcut: "P", icon: <PencilIcon /> },
  { name: "highlighter", label: "editor.drawing.tool-highlighter", shortcut: "M", icon: <HighlighterIcon /> },
  { name: "eraser", label: "editor.drawing.tool-eraser", shortcut: "E", icon: <EraserIcon /> },
  { name: "rectangle", label: "editor.drawing.tool-rectangle", shortcut: "R", icon: <SquareIcon /> },
  { name: "ellipse", label: "editor.drawing.tool-ellipse", shortcut: "O", icon: <CircleIcon /> },
  { name: "arrow", label: "editor.drawing.tool-arrow", shortcut: "A", icon: <MoveUpRightIcon /> },
  { name: "text", label: "editor.drawing.tool-text", shortcut: "T", icon: <TypeIcon /> },
  { name: "note", label: "editor.drawing.tool-note", shortcut: "N", icon: <StickyNoteIcon /> },
];
// One stable list, so the canvas does not reset its tools on every render.
const TOOL_NAMES = TOOLS.map((tool) => tool.name);
/**
 * On a phone these share one control, which opens them in a bar above it. Nine controls 44px
 * apart do not fit a 360px screen; with the shapes together the bar holds seven.
 */
const SHAPE_TOOLS: readonly ToolName[] = ["rectangle", "ellipse", "arrow", "note"];

/** A color choice; the key names it in `editor.drawing.color-<key>`. */
interface Swatch {
  key: "ink" | (typeof DRAWING_HUES)[number]["key"] | (typeof DRAWING_HIGHLIGHTS)[number]["key"];
  value: string;
}

/** The canvas shrinks any picture over 1440 px a side, and one over 80% of the view. */
const PAINT_TILE_LIMIT = 1440;

/** Screen px between photos added together, so none hides the one before it. */
const PHOTO_CASCADE = 32;

/** The ink a markup over a picture starts with, from the palette. */
const MARKUP_RED = "#e03131";

const WIDTHS: { value: number; label: Translations }[] = [
  { value: 1, label: "editor.drawing.width-thin" },
  { value: 2, label: "editor.drawing.width-medium" },
  { value: 4, label: "editor.drawing.width-thick" },
];

export interface DrawingSheetProps {
  /** `edit` reopens a saved drawing; it changes the sheet's name and the discard prompt. */
  mode: "new" | "edit";
  /**
   * The memo's drawings, one page each, in the memo's order. A page's content is a scene
   * read from its file or, for a file whose scene could not be read, a picture to draw on.
   */
  pages: DrawingPage[];
  /** The key of the page the sheet opens on. */
  initialPage: string;
  /** The primary action's label, when it is not Add (a new drawing) or Save (an edit): Save copy. */
  commitLabel?: Translations;
  /**
   * The finished drawings: each page that changed, and each added page drawn on, as a PNG with
   * its scene embedded, named `drawing-YYYYMMDD-HHMMSS.canvas.png` (pages saved in the same second
   * numbered from `-2`), with the sheet's page order.
   * A promise keeps Done busy until it settles; a rejection keeps the sheet open to retry.
   */
  onDone: (result: DrawingPagesResult) => void | Promise<void>;
  /**
   * The host keeps a sound with each page (`DrawingPage.loadSound`, `sound.ts`): a paint mode is
   * handed the page's sound and may change it, and Done brings each changed page's sound back
   * with its drawing. Without it a paint mode's sounds are not saved.
   */
  sounds?: boolean;
  onClose: () => void;
  /**
   * The tap targets on a page (a PDF's links, under writing on it), read when the page is first
   * shown. A tap or click on one follows it; a stylus, and any drag, still draws.
   */
  pageLinks?: (key: string) => Promise<readonly SheetLink[]>;
}

/**
 * A page's content: not read yet, being read, failed to read, ready (blank when `content` is absent), or
 * `newer`: a drawing saved in a later scene format than this build reads. That one is shown as the picture
 * it is and gets no canvas, so nothing can be drawn on it and Done never writes a file for it.
 */
type PageState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "newer"; picture: Blob }
  | { status: "ready"; content?: DrawingContent };

const pageStateOf = (content?: DrawingContent): PageState =>
  content?.newerFormat ? { status: "newer", picture: content.background } : { status: "ready", content };

const initialPageState = (page: DrawingPage): PageState | undefined => (page.content || !page.load ? pageStateOf(page.content) : undefined);

/**
 * The drawing sheet: the paper fills the drawing dialog, with the controls floating on it.
 * `@usememos/canvas` draws and edits the scene; everything around it (the controls, strings,
 * theme, discard prompt) is memos'. On a phone the tools float at the bottom, in thumb
 * reach, with each control 44 px apart and the shapes behind one control.
 *
 * Pages: the memo's drawings, one canvas each, switched by the page tabs. A page's content is
 * read when it is first shown, and its canvas stays mounted (hidden) after that, so its undo
 * history survives a switch. Done exports only the pages that changed.
 */
/** A page saved in a later scene format than this build reads: its picture, and why it can't be drawn on here. */
const NewerFormatPage = ({ picture, message }: { picture: Blob; message: string }) => {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(picture);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [picture]);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6">
      {url && <img src={url} alt="" className="min-h-0 max-w-full shrink object-contain" />}
      <span className="mu-body max-w-prose text-center text-mu-text-secondary">{message}</span>
    </div>
  );
};

/** Shown in place of a paint mode whose plugin could not be loaded: says so once and leaves the mode. */
const PaintModeFailed = ({ onFail }: { onFail: () => void }) => {
  const fail = useEffectEvent(onFail);
  useEffect(() => fail(), []);
  return null;
};

const DrawingSheet = ({
  mode,
  pages: initialPages,
  initialPage,
  commitLabel,
  onDone,
  onClose,
  pageLinks,
  sounds = false,
}: DrawingSheetProps) => {
  const t = useTranslate();
  const isWide = useMediaQuery("sm");
  // Small controls on a desktop; a phone keeps the 32px ones, 44px apart, for touch.
  const size = isWide ? "sm" : undefined;
  const { theme, ink, fontFamily } = useCanvasTheme();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tool, setTool] = useState<ToolName>("pen");
  // Canvas notices a pen on hover as well as contact. Remember it for the whole
  // sheet, including canvases that mount later (see gzreader/canvasHook.ts).
  const [penSeen, setPenSeen] = useState(false);
  const noticePen = (event: React.PointerEvent) => {
    if (!penSeen && event.pointerType === "pen") setPenSeen(true);
  };
  const [toolOptions, setToolOptions] = useState<Pick<ToolOptions, "finger">>({ finger: "auto" });
  const [hasSelection, setHasSelection] = useState(false);
  const [history, setHistory] = useState({ undo: false, redo: false });
  // Null follows the theme's ink, so a drawing started in one theme keeps reading in the other.
  // A sheet opened to mark up a picture starts in red, which shows on a photo.
  const [color, setColor] = useState<string | null>(() =>
    initialPages.find((page) => page.key === initialPage)?.content?.background ? MARKUP_RED : null,
  );
  // The highlighter and the sticky note keep colors of their own, apart from the pen's.
  const [highlight, setHighlight] = useState<string>(DRAWING_HIGHLIGHTS[0].value);
  const [noteColor, setNoteColor] = useState<string>(DRAWING_NOTE_PAPERS[0].value);
  const [width, setWidth] = useState(2);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [pages, setPages] = useState(initialPages);
  const [pageStates, setPageStates] = useState<Record<string, PageState | undefined>>(() =>
    Object.fromEntries(initialPages.map((page) => [page.key, initialPageState(page)])),
  );
  const [activeKey, setActiveKey] = useState(initialPage);
  // The paper chosen for each page in this sheet, so an added page can follow the page before it.
  const [paperOf, setPaperOf] = useState<Record<string, PaperId | undefined>>({});
  // Read synchronously by the handlers, which may run before the switch renders.
  const activeRef = useRef(initialPage);
  // Pages shown at least once: their canvases stay mounted.
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set([initialPage]));
  const canvases = useRef(new Map<string, CanvasHandle>());
  const loads = useRef(new Map<string, AbortController>());
  // Drawing on a page waits for its background picture, so no stroke can land before it and be marked saved with it.
  const [preparing, setPreparing] = useState<ReadonlySet<string>>(() => new Set());
  const isPreparing = preparing.has(activeKey);
  // A paint mode, when an extension provides one: a layer over the drawing, added to it as pictures when the mode ends.
  const { language } = useTranslation().i18n;
  // Re-renders when an admin installs or removes the plugin.
  useExtensions();
  const paints = paintModes(language);
  // The mode entered, while one is.
  const [paintId, setPaintId] = useState<string | null>(null);
  const paint = paints.find((mode) => mode.id === paintId) ?? null;
  const paintRef = useRef<PaintModeHandle | null>(null);
  const [painting, setPainting] = useState<PaintModeView | null>(null);
  const [paintSounds, setPaintSounds] = useState(true);
  const [isLeavingPaint, setIsLeavingPaint] = useState(false);
  // The page's sound the layer was given; undefined when there is none to save.
  const [paintSound, setPaintSound] = useState<Blob | null | undefined>(undefined);
  // The page's sound is being read before the mode opens.
  const [isEnteringPaint, setIsEnteringPaint] = useState(false);
  // With `sounds`: each page's sound as the host gave it, read when the page is first shown
  // (undefined when it could not be read), and as a paint mode left it, for the pages it changed.
  const soundReads = useRef(new Map<string, Promise<Blob | null | undefined>>());
  const soundsRead = useRef(new Map<string, Blob | null | undefined>());
  const changedSounds = useRef(new Map<string, Blob | null>());
  const soundRequests = useRef(new AbortController());
  // Photos from Immich, offered only to a user who has connected it in Settings.
  const { data: immichConnection } = useImmichConnection();
  const immichAvailable = Boolean(immichConnection?.configured);
  const [immichOpen, setImmichOpen] = useState(false);
  const paintCompact = !isWide || (painting !== null && painting.height < (paint?.fullHeight ?? 0));
  const title = t("editor.insert-menu.drawing");
  const actionLabel = commitLabel ?? (mode === "edit" ? "common.save" : "common.add");
  const currentColor = color ?? ink;
  const activeState = pageStates[activeKey];

  /** The canvas of the page on show. */
  const activeCanvas = () => canvases.current.get(activeRef.current);

  const { zoom, sync: syncZoom, schedule: scheduleZoom } = useCanvasZoom(activeCanvas);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);

  const syncHistory = () => {
    const canvas = activeCanvas();
    setHistory({ undo: Boolean(canvas?.canUndo()), redo: Boolean(canvas?.canRedo()) });
    syncZoom();
  };

  /** The tool and style chosen on another page carry over. The canvas has no selection here, so nothing is restyled. */
  const applyControls = (canvas: CanvasHandle) => {
    canvas.setTool(tool);
    canvas.setStyle({ ...(color ? { strokeColor: color } : {}), strokeWidth: width, highlightColor: highlight, noteColor });
  };

  // Runs once a page's canvas has mounted (see CanvasMounted): the tools are ready, and a
  // picture without a scene becomes the drawing's locked background.
  const setUpCanvas = (key: string, canvas: CanvasHandle, background?: Blob) => {
    canvases.current.set(key, canvas);
    applyControls(canvas);
    if (key === activeRef.current) syncHistory();
    if (!background) return;
    setPreparing((current) => new Set(current).add(key));
    canvas
      .insertImage(background, { background: true })
      .then(() => {
        // The picture is where the drawing starts: not a change to discard, and not a step Undo
        // can take back. Reloading the scene clears the history; markSaved alone would not.
        canvas.setScene(canvas.getScene());
        applyControls(canvas);
        canvas.markSaved();
        canvas.zoomToFit();
        if (key === activeRef.current) syncHistory();
      })
      .catch(() => showErrorToast(t("editor.drawing.image-failed")))
      .finally(() =>
        setPreparing((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        }),
      );
  };

  const loadPage = (page: DrawingPage) => {
    if (!page.load || loads.current.has(page.key)) return;
    const controller = new AbortController();
    loads.current.set(page.key, controller);
    setPageStates((current) => ({ ...current, [page.key]: { status: "loading" } }));
    page
      .load(controller.signal)
      .then((content) => {
        if (!controller.signal.aborted) setPageStates((current) => ({ ...current, [page.key]: pageStateOf(content) }));
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        showErrorToast(t("editor.drawing.open-failed"));
        setPageStates((current) => ({ ...current, [page.key]: { status: "failed" } }));
      })
      .finally(() => {
        if (loads.current.get(page.key) === controller) loads.current.delete(page.key);
      });
  };

  // The page on show is read when it is first shown.
  const activePage = pages.find((page) => page.key === activeKey);
  useEffect(() => {
    if (activePage && pageStates[activePage.key] === undefined) loadPage(activePage);
  });
  useEffect(() => {
    const pending = loads.current;
    const reads = soundReads.current;
    const soundRequest = new AbortController();
    soundRequests.current = soundRequest;
    return () => {
      for (const controller of pending.values()) controller.abort();
      soundRequest.abort();
      // A read cut short is read again if the sheet mounts again.
      reads.clear();
    };
  }, []);

  /** The page's sound as the host gave it, read once. Undefined when it could not be read, or the sheet keeps none. */
  const readSound = (key: string): Promise<Blob | null | undefined> => {
    if (!sounds) return Promise.resolve(undefined);
    let read = soundReads.current.get(key);
    if (!read) {
      const { signal } = soundRequests.current;
      const page = pages.find((item) => item.key === key);
      read = (page?.loadSound?.(signal) ?? Promise.resolve(null)).catch((error) => {
        if (!signal.aborted) console.error(error);
        return undefined;
      });
      soundReads.current.set(key, read);
      read.then((sound) => {
        if (soundReads.current.get(key) === read) soundsRead.current.set(key, sound);
      });
    }
    return read;
  };

  /** The page's sound now: as a paint mode left it, or as the host gave it. */
  const soundOf = (key: string): Promise<Blob | null | undefined> =>
    changedSounds.current.has(key) ? Promise.resolve(changedSounds.current.get(key)) : readSound(key);

  /** A paint mode left the page with a sound other than the one it had. */
  const soundChanged = (key: string) => changedSounds.current.has(key) && changedSounds.current.get(key) !== soundsRead.current.get(key);

  // A page's sound is read with the page, so the paint mode opens on it at once.
  useEffect(() => {
    if (sounds) void readSound(activeKey);
  });

  const showPage = (key: string) => {
    if (key === activeRef.current || painting) return;
    // Text still being typed stays on its page; a selection there must not take the next page's style.
    const leaving = activeCanvas();
    leaving?.commitText();
    leaving?.setSelection([]);
    setHasSelection(false);
    activeRef.current = key;
    setActiveKey(key);
    setVisited((current) => new Set(current).add(key));
    const next = canvases.current.get(key);
    if (next) {
      applyControls(next);
      next.focus();
    }
    syncHistory();
  };

  // A page's tap targets, read once when it is first shown.
  const [links, setLinks] = useState<Record<string, readonly SheetLink[] | undefined>>({});
  const readingLinks = useRef(new Set<string>());
  useEffect(() => {
    if (!pageLinks || readingLinks.current.has(activeKey)) return;
    readingLinks.current.add(activeKey);
    pageLinks(activeKey).then(
      (read) => setLinks((current) => ({ ...current, [activeKey]: read })),
      () => undefined,
    );
  }, [pageLinks, activeKey]);

  // A tap or click on a page's link follows it, before the canvas sees the press. A stylus still
  // writes, as on a Kindle Scribe, and a press that moves (a drag) does nothing.
  // The surface mounts with the dialog, after the sheet's first render.
  const [surfaceElement, setSurfaceElement] = useState<HTMLDivElement | null>(null);
  const pressedLink = useRef<{ link: SheetLink; id: number; x: number; y: number } | null>(null);
  const followLink = useEffectEvent((link: SheetLink) => {
    if ("pageKey" in link.target) {
      if (pages.some((page) => page.key === (link.target as { pageKey: string }).pageKey)) showPage(link.target.pageKey);
    } else {
      window.open(link.target.href, "_blank", "noopener,noreferrer");
    }
  });
  const linkUnder = useEffectEvent((event: PointerEvent): SheetLink | undefined => {
    const shown = surfaceRef.current?.querySelector<HTMLElement>("[data-drawing-page='shown']");
    const canvas = activeCanvas();
    const pageLinksShown = links[activeRef.current];
    if (!shown || !canvas || !pageLinksShown || painting) return undefined;
    const box = shown.getBoundingClientRect();
    return linkAt(canvas, pageLinksShown, event.clientX - box.left, event.clientY - box.top);
  });
  useEffect(() => {
    const surface = surfaceElement;
    if (!surface || !pageLinks) return;
    const down = (event: PointerEvent) => {
      if (event.pointerType === "pen" || event.button !== 0) return;
      const link = linkUnder(event);
      if (!link) return;
      event.stopPropagation();
      event.preventDefault();
      pressedLink.current = { link, id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent) => {
      const pressed = pressedLink.current;
      if (!pressed || pressed.id !== event.pointerId) return;
      pressedLink.current = null;
      event.stopPropagation();
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= TAP_SLOP) followLink(pressed.link);
    };
    const move = (event: PointerEvent) => {
      if (pressedLink.current?.id === event.pointerId) event.stopPropagation();
      // A link shows the hand, as in the memo.
      else if (event.pointerType === "mouse" && event.buttons === 0) surface.style.cursor = linkUnder(event) ? "pointer" : "";
    };
    const cancel = (event: PointerEvent) => {
      if (pressedLink.current?.id === event.pointerId) pressedLink.current = null;
    };
    surface.addEventListener("pointerdown", down, true);
    surface.addEventListener("pointerup", up, true);
    surface.addEventListener("pointermove", move, true);
    surface.addEventListener("pointercancel", cancel, true);
    return () => {
      surface.removeEventListener("pointerdown", down, true);
      surface.removeEventListener("pointerup", up, true);
      surface.removeEventListener("pointermove", move, true);
      surface.removeEventListener("pointercancel", cancel, true);
    };
  }, [pageLinks, surfaceElement]);

  // A new page goes right after the one on show, on the same paper, as in a notebook. The paper
  // goes in as the page's starting picture, so a page left blank is still dropped at Done.
  const addPage = () => {
    if (painting) return;
    const key = newPageKey();
    // Read now: the update runs after showPage below has made the new page the one on show.
    const after = activeRef.current;
    const paper = paperOf[after];
    setPages((current) => {
      const at = current.findIndex((page) => page.key === after);
      const next = [...current];
      next.splice(at + 1, 0, { key });
      return next;
    });
    if (paper) {
      setPaperOf((current) => ({ ...current, [key]: paper }));
      setPageStates((current) => ({ ...current, [key]: { status: "loading" } }));
      loadPaper(paper)
        .then((background) =>
          setPageStates((current) => ({ ...current, [key]: { status: "ready", content: { background, newerFormat: false } } })),
        )
        .catch(() => {
          showErrorToast(t("editor.drawing.image-failed"));
          setPageStates((current) => ({ ...current, [key]: { status: "ready" } }));
        });
    } else {
      setPageStates((current) => ({ ...current, [key]: { status: "ready" } }));
    }
    showPage(key);
  };

  /**
   * Puts a paper under the page on show, in place of the paper it has, or takes the paper away.
   * A picture the drawing was started over stays: only a paper is replaced.
   */
  const choosePaper = async (id: PaperId | null) => {
    const key = activeRef.current;
    const canvas = activeCanvas();
    if (!canvas || painting || preparing.has(key)) return;
    canvas.commitText();
    const wasEmpty = canvas.isEmpty();
    setPreparing((current) => new Set(current).add(key));
    try {
      // Fetched first, so a paper that fails to load leaves the page as it was.
      const blob = id ? await loadPaper(id) : undefined;
      const current = findPaperElement(canvas);
      if (current) {
        canvas.setLocked([current], false);
        canvas.setSelection([current]);
        canvas.deleteSelection();
      }
      if (blob) {
        await canvas.insertImage(blob, { background: true });
        canvas.setSelection([]);
        if (wasEmpty) canvas.zoomToFit();
      }
      // Selecting the old paper switched to the select tool.
      canvas.setTool(tool);
      setPaperOf((papers) => ({ ...papers, [key]: id ?? undefined }));
    } catch {
      showErrorToast(t("editor.drawing.image-failed"));
    } finally {
      setPreparing((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      syncHistory();
    }
  };

  const handleCanvasError = (error: CanvasError) => {
    if (error.operation === "insert-image" || error.operation === "load-image") showErrorToast(t("editor.drawing.image-failed"));
    else if (error.operation === "export-png") showErrorToast(t("editor.drawing.export-failed"));
    // A face of the UI font stack that cannot load (a local() alias, say) falls back to the
    // next one in the stack; nothing for the person to act on.
  };

  const chooseTool = (next: ToolName) => {
    setTool(next);
    activeCanvas()?.setTool(next);
  };

  const applyWidth = (strokeWidth: number) => {
    activeCanvas()?.setStyle({ strokeWidth });
    setWidth(strokeWidth);
  };

  // In a paint mode a picture goes onto the paint layer.
  const addPaintPictures = (files: File[]) => {
    paintRef.current
      ?.addPictures(files)
      .then((failed) => {
        if (failed > 0) showErrorToast(t("editor.drawing.image-failed"));
      })
      .catch(() => showErrorToast(t("editor.drawing.image-failed")));
  };

  const insertImages = (files: File[]) => {
    const images = files.filter((candidate) => candidate.type.startsWith("image/"));
    if (painting) {
      if (images.length > 0) addPaintPictures(images);
      return;
    }
    for (const file of files.filter((candidate) => candidate.type.startsWith("image/"))) {
      activeCanvas()
        ?.insertImage(file)
        .catch(() => showErrorToast(t("editor.drawing.image-failed")));
    }
  };

  /**
   * Adds the photos picked from Immich in the order they were picked. Several fan out from the
   * middle of the view, each a step down and to the right, and end up selected together, so
   * they can be moved as one or spread apart.
   */
  const insertPhotos = async (files: File[]) => {
    if (painting) {
      addPaintPictures(files);
      return;
    }
    const canvas = activeCanvas();
    const surface = surfaceRef.current;
    if (!canvas || !surface) return;
    const { zoom, scrollX, scrollY } = canvas.getViewport();
    const centerX = surface.clientWidth / 2 / zoom - scrollX;
    const centerY = surface.clientHeight / 2 / zoom - scrollY;
    const step = PHOTO_CASCADE / zoom;
    const ids: string[] = [];
    let failed = false;
    for (const [index, file] of files.entries()) {
      const offset = (index - (files.length - 1) / 2) * step;
      try {
        const id = await canvas.insertImage(file, files.length > 1 ? { at: [centerX + offset, centerY + offset] } : undefined);
        if (id) ids.push(id);
      } catch {
        failed = true;
      }
    }
    if (failed) showErrorToast(t("editor.drawing.image-failed"));
    if (ids.length > 1) canvas.setSelection(ids);
    syncHistory();
  };

  const enterPaint = async (id: string) => {
    if (!activeCanvas() || !surfaceRef.current || isPreparing || isEnteringPaint) return;
    // The layer opens with the page's sound, read when the page was first shown.
    const key = activeRef.current;
    setIsEnteringPaint(true);
    const sound = await soundOf(key).finally(() => setIsEnteringPaint(false));
    const canvas = activeCanvas();
    const surface = surfaceRef.current;
    // Another page was shown meanwhile.
    if (!canvas || !surface || activeRef.current !== key) return;
    // Text still being typed is part of the drawing, and handles are not part of the picture.
    canvas.commitText();
    canvas.setSelection([]);
    // One layer pixel is one drawing px; zoomed out, the layer would be larger than the screen.
    if (canvas.getViewport().zoom < 1) canvas.zoomTo(1);
    setPaintSound(sound);
    setPaintId(id);
    setPainting({ ...canvas.getViewport(), width: surface.clientWidth, height: surface.clientHeight });
  };

  /** Takes the page's sound back from the layer, noting it when the layer changed it. */
  const takePaintSound = async () => {
    const layer = paintRef.current;
    if (paintSound === undefined || !layer?.takeSound) return;
    const sound = await layer.takeSound();
    if (sound !== paintSound) changedSounds.current.set(activeRef.current, sound);
  };

  /**
   * Lifts the paint off its layer and adds it to the drawing, where it painted. The
   * canvas places a picture by its center, at its own pixel size unless it is over 80% of the
   * view, so the paint goes in as tiles small enough to keep their size, grouped as one.
   */
  const addPaintToDrawing = async () => {
    const canvas = activeCanvas();
    const layer = paintRef.current;
    if (!canvas || !layer || !painting) return;
    const maxSide = Math.max(64, Math.min(PAINT_TILE_LIMIT, Math.floor((0.8 * Math.min(painting.width, painting.height)) / painting.zoom)));
    const ids: string[] = [];
    // In the layer's order: each tile overlaps the ones before it, and must be drawn over them.
    for (const tile of await layer.takeTiles(maxSide)) {
      const id = await canvas.insertImage(tile.blob, {
        at: [tile.x + tile.width / 2 - painting.scrollX, tile.y + tile.height / 2 - painting.scrollY],
      });
      if (id) ids.push(id);
    }
    if (ids.length > 1) {
      canvas.setSelection(ids);
      canvas.groupSelection();
    }
  };

  const leavePaint = async () => {
    if (isLeavingPaint) return;
    setIsLeavingPaint(true);
    try {
      // The sound first: when it fails, no paint has gone into the drawing yet to go in twice.
      await takePaintSound();
      await addPaintToDrawing();
      setPainting(null);
      syncHistory();
    } catch (error) {
      console.error(error);
      // The mode stays open with the paint on it, to try again.
      showErrorToast(t("editor.drawing.image-failed"));
    } finally {
      setIsLeavingPaint(false);
    }
  };

  // The drawing surface inserts pasted pictures itself; a paste anywhere else on the sheet lands there too.
  const handlePaste = (event: ClipboardEvent) => {
    // In a paint mode the paint layer has the keys, and a pasted picture belongs to it wherever the paste lands.
    if (!painting && surfaceRef.current?.contains(event.target as Node)) return;
    insertImages(Array.from(event.clipboardData.files));
  };

  // Cancel, Escape and the system back gesture all ask first when any page has changes.
  const requestClose = () => {
    if (
      Array.from(canvases.current.values()).some((canvas) => canvas.isDirty()) ||
      paintRef.current?.hasPaint() ||
      Array.from(changedSounds.current.keys()).some(soundChanged)
    ) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  };

  const handleDone = async () => {
    if (isExporting || preparing.size > 0 || isLeavingPaint) return;
    // Text still being typed is part of its drawing.
    for (const canvas of canvases.current.values()) canvas.commitText();
    setIsExporting(true);
    try {
      // Paint still on the layer is part of the drawing, and the page's sound is the layer's.
      if (painting) {
        await takePaintSound();
        await addPaintToDrawing();
        setPainting(null);
      }
      // A page never shown, or shown and left as it was, keeps its file. An added page left blank
      // is dropped, unless it was given a sound.
      const changed = pages.flatMap((page) => {
        const canvas = canvases.current.get(page.key);
        return canvas && (canvas.isDirty() || soundChanged(page.key)) ? [{ key: page.key, canvas }] : [];
      });
      const files: DrawingPagesResult["files"] = [];
      const names = new Set<string>();
      for (const { key, canvas } of changed) {
        const blob = await canvas.exportPng();
        const name = uniqueDrawingFilename(drawingFileName(), names);
        names.add(name);
        const file = new File([blob], name, { type: "image/png" });
        // The drawing is saved under a new name, so its sound goes with it, changed or not.
        files.push(sounds ? { key, file, sound: await soundOf(key) } : { key, file });
      }
      await onDone({ order: pages.map((page) => page.key), files });
      // Only once Done went through: after a failed save, Cancel still asks before discarding.
      // The host may have closed the sheet already, and a canvas that has unmounted refuses the
      // call: nothing is left to mark, and the save did go through.
      for (const { key, canvas } of changed) {
        try {
          canvas.markSaved();
        } catch {
          // Unmounted with the sheet.
        }
        if (changedSounds.current.has(key)) {
          const sound = changedSounds.current.get(key) ?? null;
          soundsRead.current.set(key, sound);
          soundReads.current.set(key, Promise.resolve(sound));
          changedSounds.current.delete(key);
        }
      }
    } catch (error) {
      console.error(error);
      // The host names the part that failed (the memo update after an upload, say); otherwise it was the export.
      showErrorToast(t(error instanceof DrawingActionError ? error.label : "editor.drawing.export-failed"));
    } finally {
      setIsExporting(false);
    }
  };

  const toolToggle = (item: Tool, onChosen?: () => void) => (
    <Tooltip.Root key={item.name}>
      <Tooltip.Trigger
        render={
          <Toggle
            size={size}
            aria-label={t(item.label)}
            icon={item.icon}
            pressed={tool === item.name}
            onPressedChange={() => {
              chooseTool(item.name);
              onChosen?.();
            }}
          />
        }
      />
      <Tooltip.Popup shortcut={item.shortcut}>{t(item.label)}</Tooltip.Popup>
    </Tooltip.Root>
  );
  const shapeTools = TOOLS.filter((item) => SHAPE_TOOLS.includes(item.name));
  const activeShape = shapeTools.find((item) => item.name === tool);
  // The phone's one control for the shapes: it wears the shape in use, and opens the choice in
  // a bar of the same kind as the one it sits in.
  const shapesControl = (
    <PopoverPrimitive.Root key="shapes" open={shapesOpen} onOpenChange={setShapesOpen}>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <PopoverPrimitive.Trigger
              render={
                <Toggle
                  size={size}
                  aria-label={t("editor.drawing.tool-shapes")}
                  icon={activeShape?.icon ?? <ShapesIcon />}
                  pressed={Boolean(activeShape)}
                />
              }
            />
          }
        />
        <Tooltip.Popup>{t("editor.drawing.tool-shapes")}</Tooltip.Popup>
      </Tooltip.Root>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className="mu-positioner" side="top" sideOffset={10}>
          <PopoverPrimitive.Popup
            data-theme="light"
            aria-label={t("editor.drawing.tool-shapes")}
            className="mu-popup-motion flex items-center gap-3 rounded-mu-lg border border-mu-edge bg-mu-surface p-1"
          >
            {shapeTools.map((item) => toolToggle(item, () => setShapesOpen(false)))}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
  const toolRow = (
    <div role="group" aria-label={t("editor.drawing.tools")} className={cn("flex items-center", isWide ? "gap-0.5" : "gap-3")}>
      {isWide
        ? TOOLS.map((item) => toolToggle(item))
        : TOOLS.map((item) => (SHAPE_TOOLS.includes(item.name) ? (item.name === SHAPE_TOOLS[0] ? shapesControl : null) : toolToggle(item)))}
    </div>
  );

  // The color control follows the tool: ink for drawing, and the highlighter's and the note's own colors.
  const palette = tool === "highlighter" ? "highlight" : tool === "note" ? "note" : "ink";
  const swatches: readonly Swatch[] =
    palette === "highlight" ? DRAWING_HIGHLIGHTS : palette === "note" ? DRAWING_NOTE_PAPERS : [{ key: "ink", value: ink }, ...DRAWING_HUES];
  const activeColor = palette === "highlight" ? highlight : palette === "note" ? noteColor : currentColor;
  // A pale paper would vanish on the white bar, so its swatch gets a darker edge of the same hue.
  const swatchStyle = (value: string) => ({
    color: palette === "note" ? `color-mix(in oklch, ${value} 78%, black)` : value,
    fill: value,
  });
  // A press on a color control, Undo or Redo must not take the keyboard focus from text that is being typed:
  // an open note would close before its paper is set, and Undo would remove it instead of taking back typing.
  // The keyboard still reaches the controls.
  const keepTextOpen = (event: MouseEvent) => event.preventDefault();
  const focusForKeyboardOnly = (type: string) => type === "keyboard";
  const chooseColor = (swatch: Swatch) => {
    if (palette === "highlight") {
      activeCanvas()?.setStyle({ highlightColor: swatch.value });
      setHighlight(swatch.value);
    } else if (palette === "note") {
      activeCanvas()?.setStyle({ noteColor: swatch.value });
      setNoteColor(swatch.value);
    } else {
      activeCanvas()?.setStyle({ strokeColor: swatch.value });
      setColor(swatch.key === "ink" ? null : swatch.value);
    }
  };
  const styleControl = (
    <Popover.Root>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <Popover.Trigger
              render={
                <Button
                  variant="ghost"
                  size={size}
                  aria-label={t("editor.drawing.style")}
                  icon={<CircleIcon style={swatchStyle(activeColor)} />}
                  onMouseDown={keepTextOpen}
                />
              }
            />
          }
        />
        <Tooltip.Popup>{t("editor.drawing.style")}</Tooltip.Popup>
      </Tooltip.Root>
      <Popover.Popup
        side={isWide ? "bottom" : "top"}
        aria-label={t("editor.drawing.style")}
        initialFocus={focusForKeyboardOnly}
        finalFocus={focusForKeyboardOnly}
      >
        <div className="flex flex-col gap-2">
          <span className="mu-label-sm text-mu-text-secondary">{t("editor.drawing.color")}</span>
          <div
            role="group"
            aria-label={t("editor.drawing.color")}
            className={cn("grid justify-items-start", isWide ? "grid-cols-8 gap-0.5" : "grid-cols-4 gap-3")}
          >
            {swatches.map((swatch) => (
              <Tooltip.Root key={swatch.key}>
                <Tooltip.Trigger
                  render={
                    <Toggle
                      aria-label={t(`editor.drawing.color-${swatch.key}`)}
                      pressed={activeColor.toLowerCase() === swatch.value.toLowerCase()}
                      onPressedChange={() => chooseColor(swatch)}
                      onMouseDown={keepTextOpen}
                      icon={<CircleIcon style={swatchStyle(swatch.value)} />}
                    />
                  }
                />
                <Tooltip.Popup>{t(`editor.drawing.color-${swatch.key}`)}</Tooltip.Popup>
              </Tooltip.Root>
            ))}
          </div>
        </div>
        {/* A sticky note has no outline, so it has no width to choose. */}
        {palette !== "note" && (
          <div className="flex flex-col gap-2">
            <span className="mu-label-sm text-mu-text-secondary">{t("editor.drawing.width")}</span>
            <ToggleGroup
              fullWidth
              aria-label={t("editor.drawing.width")}
              value={[String(width)]}
              onValueChange={([next]) => next && applyWidth(Number(next))}
            >
              {WIDTHS.map((option) => (
                <Toggle key={option.value} value={String(option.value)}>
                  {t(option.label)}
                </Toggle>
              ))}
            </ToggleGroup>
          </div>
        )}
        {penSeen && (
          <Field.Root>
            <Field.Label className="min-h-11 items-center">
              <Switch
                checked={toolOptions.finger === "draw"}
                onCheckedChange={(checked) => setToolOptions({ finger: checked ? "draw" : "auto" })}
              />
              {t("editor.drawing.draw-with-finger")}
            </Field.Label>
          </Field.Root>
        )}
      </Popover.Popup>
    </Popover.Root>
  );

  const paperControl = (
    <Popover.Root>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <Popover.Trigger
              render={
                <Button
                  variant="ghost"
                  size={size}
                  aria-label={t("editor.drawing.paper")}
                  icon={<NotebookTextIcon />}
                  disabled={isPreparing || activeState?.status !== "ready"}
                />
              }
            />
          }
        />
        <Tooltip.Popup>{t("editor.drawing.paper")}</Tooltip.Popup>
      </Tooltip.Root>
      <Popover.Popup side={isWide ? "bottom" : "top"} aria-label={t("editor.drawing.paper")}>
        <PaperChoices
          chosen={() => {
            // The paper chosen here, or, on a drawing that already had one, a paper of unknown kind.
            if (paperOf[activeKey]) return paperOf[activeKey];
            const canvas = canvases.current.get(activeKey);
            return canvas && findPaperElement(canvas) ? undefined : "plain";
          }}
          disabled={isPreparing}
          onChoose={(id) => void choosePaper(id === "plain" ? null : id)}
        />
      </Popover.Popup>
    </Popover.Root>
  );

  const modifier = primaryModifierGlyph();
  const historyControls = (
    <>
      <IconAction
        size={size}
        label={t("editor.drawing.undo")}
        shortcut={`${modifier} Z`}
        icon={<Undo2Icon />}
        disabled={!history.undo}
        onMouseDown={keepTextOpen}
        onClick={() => {
          activeCanvas()?.undo();
          syncHistory();
        }}
      />
      <IconAction
        size={size}
        label={t("editor.drawing.redo")}
        shortcut={`⇧ ${modifier} Z`}
        icon={<Redo2Icon />}
        disabled={!history.redo}
        onMouseDown={keepTextOpen}
        onClick={() => {
          activeCanvas()?.redo();
          syncHistory();
        }}
      />
    </>
  );
  const deleteControl = (isWide || hasSelection) && (
    <IconAction
      size={size}
      label={t("editor.drawing.delete-selection")}
      icon={<Trash2Icon />}
      disabled={!hasSelection || isPreparing || isExporting || activeState?.status !== "ready"}
      onMouseDown={keepTextOpen}
      onClick={() => {
        activeCanvas()?.deleteSelection();
        syncHistory();
        if (!isWide) activeCanvas()?.focus();
      }}
    />
  );
  const imageControl = immichAvailable ? (
    // With Immich connected, the picture comes from this device or from there.
    <Menu.Root modal={false}>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <Menu.Trigger
              render={<Button variant="ghost" size={size} aria-label={t("editor.insert-menu.insert-image")} icon={<ImagePlusIcon />} />}
            />
          }
        />
        <Tooltip.Popup>{t("editor.insert-menu.insert-image")}</Tooltip.Popup>
      </Tooltip.Root>
      <Menu.Popup>
        <Menu.Item icon={<ImageIcon />} onClick={() => fileInputRef.current?.click()}>
          {t("editor.drawing.image-from-device")}
        </Menu.Item>
        <Menu.Item icon={<ImagesIcon />} onClick={() => setImmichOpen(true)}>
          {t("immich.insert")}
        </Menu.Item>
      </Menu.Popup>
    </Menu.Root>
  ) : (
    <IconAction
      size={size}
      label={t("editor.insert-menu.insert-image")}
      icon={<ImagePlusIcon />}
      onClick={() => fileInputRef.current?.click()}
    />
  );
  const viewControls = (
    <>
      {imageControl}
      {paperControl}
    </>
  );
  // A way into each plugin's paint mode.
  const paintEnter = paints.map((mode) => (
    <IconAction
      key={mode.id}
      size={size}
      label={mode.name}
      icon={
        mode.iconUrl ? (
          <span
            aria-hidden
            className="mu-icon block rounded-mu-sm bg-cover bg-center"
            style={{ backgroundImage: `url(${mode.iconUrl})` }}
          />
        ) : (
          <PaintbrushIcon />
        )
      }
      disabled={isPreparing || isEnteringPaint}
      onClick={() => enterPaint(mode.id)}
    />
  ));
  const paintControls = (
    <>
      {isWide ? (
        <Button
          variant="ghost"
          size={size}
          loading={isLeavingPaint}
          loadingLabel={t("editor.drawing.paint-mode-exit")}
          onClick={leavePaint}
        >
          {t("editor.drawing.paint-mode-exit")}
        </Button>
      ) : (
        // A phone's top row has no room for the words beside Cancel, the picture button and Done.
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Button
                variant="ghost"
                size={size}
                aria-label={t("editor.drawing.paint-mode-exit")}
                icon={<PencilIcon />}
                loading={isLeavingPaint}
                loadingLabel={t("editor.drawing.paint-mode-exit")}
                onClick={leavePaint}
              />
            }
          />
          <Tooltip.Popup>{t("editor.drawing.paint-mode-exit")}</Tooltip.Popup>
        </Tooltip.Root>
      )}
      {imageControl}
      {paint?.sounds && (
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Toggle
                size={size}
                aria-label={t("editor.drawing.paint-mode-sounds")}
                icon={paintSounds ? <Volume2Icon /> : <VolumeXIcon />}
                pressed={paintSounds}
                onPressedChange={setPaintSounds}
              />
            }
          />
          <Tooltip.Popup>{t("editor.drawing.paint-mode-sounds")}</Tooltip.Popup>
        </Tooltip.Root>
      )}
    </>
  );
  const cancelButton = <IconAction size={size} label={t("common.close")} icon={<XIcon />} disabled={isExporting} onClick={requestClose} />;
  const zoomMenu = (
    <ZoomMenu
      zoom={zoom}
      getCanvas={activeCanvas}
      onZoomed={syncZoom}
      size={size}
      disabled={activeState?.status !== "ready"}
      open={zoomMenuOpen}
      onOpenChange={setZoomMenuOpen}
    />
  );
  const doneButton = (
    <Button
      variant="primary"
      size={size}
      onClick={handleDone}
      disabled={preparing.size > 0}
      loading={isExporting}
      loadingLabel={t(actionLabel)}
    >
      {t(actionLabel)}
    </Button>
  );
  const pageTabs = (
    <PageTabs
      keys={pages.map((page) => page.key)}
      active={activeKey}
      onSelect={showPage}
      size={size}
      disabled={isExporting}
      className={isWide ? undefined : "gap-3"}
    >
      <IconAction size={size} label={t("editor.drawing.add-page")} icon={<FilePlusIcon />} disabled={isExporting} onClick={addPage} />
    </PageTabs>
  );

  return (
    <Dialog.Root
      open
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // The sheet closes only through requestClose, which asks first when there are changes.
        eventDetails.cancel();
        // Escape on the drawing surface leaves the current tool or selection; it belongs to the canvas.
        const escapeOnSurface = eventDetails.reason === "escape-key" && surfaceRef.current?.contains(eventDetails.event.target as Node);
        if (!escapeOnSurface) requestClose();
      }}
    >
      <DrawingDialogPopup label={title}>
        <div className="relative h-full w-full" style={{ background: theme.paper }} onPaste={handlePaste}>
          <Dialog.Title className="mu-visually-hidden">{title}</Dialog.Title>

          {/* Undo and redo follow every gesture and shortcut as it ends; onChange alone is debounced. */}
          <div
            ref={(element) => {
              surfaceRef.current = element;
              setSurfaceElement(element);
            }}
            className={cn("absolute inset-0", isPreparing && "pointer-events-none")}
            // While the zoom menu is open the paper holds still, so a click on it closes the menu without drawing.
            inert={zoomMenuOpen}
            aria-busy={isPreparing || activeState?.status === "loading" || undefined}
            data-drawing-pen-seen={penSeen ? "" : undefined}
            onPointerDownCapture={noticePen}
            onPointerMoveCapture={noticePen}
            onPointerUp={syncHistory}
            onPointerCancel={syncHistory}
            onPointerMove={scheduleZoom}
            onWheel={scheduleZoom}
            onKeyUp={syncHistory}
          >
            {pages.map((page, index) => {
              const state = pageStates[page.key];
              if (!visited.has(page.key) || state?.status !== "ready") return null;
              const shown = page.key === activeKey;
              // Hidden pages keep their size, so their view is where it was when they come back.
              return (
                <div
                  key={page.key}
                  className={cn("absolute inset-0", !shown && "invisible")}
                  inert={!shown}
                  data-drawing-page={shown ? "shown" : undefined}
                >
                  <PageCanvas
                    className="absolute inset-0"
                    autoFocus={page.key === initialPage}
                    ariaLabel={pages.length > 1 ? `${title}, ${t("editor.drawing.page", { number: index + 1 })}` : title}
                    initialScene={state.content?.scene}
                    theme={theme}
                    tools={TOOL_NAMES}
                    toolOptions={toolOptions}
                    fontFamily={fontFamily}
                    onSelectionChange={(ids) => {
                      if (page.key === activeRef.current) setHasSelection(ids.length > 0);
                    }}
                    onChange={syncHistory}
                    onToolChange={setTool}
                    onError={handleCanvasError}
                    onMounted={(canvas) => setUpCanvas(page.key, canvas, state.content?.background)}
                  />
                </div>
              );
            })}
            {activeState?.status === "loading" && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Spinner label={t("editor.blocks.loading")} />
              </div>
            )}
            {activeState?.status === "newer" && (
              <NewerFormatPage picture={activeState.picture} message={t("editor.drawing.newer-version")} />
            )}
            {activeState?.status === "failed" && activePage && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                <span className="mu-body text-mu-text-secondary">{t("editor.drawing.open-failed")}</span>
                <Button variant="neutral" size={size} onClick={() => loadPage(activePage)}>
                  {t("common.retry")}
                </Button>
              </div>
            )}
          </div>

          {painting && paint && (
            <ErrorBoundary
              fallback={
                <PaintModeFailed
                  onFail={() => {
                    showErrorToast(t("editor.drawing.paint-mode-failed"));
                    setPainting(null);
                  }}
                />
              }
            >
              <Suspense fallback={null}>
                <paint.Layer
                  ref={paintRef}
                  view={painting}
                  paper={theme.paper ?? DRAWING_PAPER}
                  muted={!paintSounds}
                  compact={paintCompact}
                  // Only the page on show is under the paint; hidden pages keep their canvases too.
                  backdropSources={() => Array.from(surfaceRef.current?.querySelectorAll("[data-drawing-page='shown'] canvas") ?? [])}
                  language={language}
                  sound={paintSound}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {painting ? (
            // Cancel and Done stay memos' own, past the mode's side controls when they are up. Cancel
            // gets a bar here: the mode's own background would swallow a bare ghost button.
            <FloatingRow edge="top" style={!paintCompact && paint?.sideWidth ? { left: paint.sideWidth } : undefined}>
              <FloatingBar>{cancelButton}</FloatingBar>
              <FloatingBar>{paintControls}</FloatingBar>
              <FloatingAction>{doneButton}</FloatingAction>
            </FloatingRow>
          ) : isWide ? (
            <FloatingRow edge="top">
              <FloatingAction>{cancelButton}</FloatingAction>
              <FloatingBar>
                {toolRow}
                <Divider />
                {styleControl}
                <Divider />
                {historyControls}
                {deleteControl}
                <Divider />
                {viewControls}
                {paints.length > 0 && (
                  <>
                    <Divider />
                    {paintEnter}
                  </>
                )}
              </FloatingBar>
              <FloatingAction>{doneButton}</FloatingAction>
            </FloatingRow>
          ) : null}
          {!painting && isWide && (
            <>
              <FloatingRow edge="bottom" className="justify-start">
                <FloatingAction>{zoomMenu}</FloatingAction>
              </FloatingRow>
              <FloatingRow edge="bottom">{pageTabs}</FloatingRow>
            </>
          )}
          {!painting && !isWide && (
            <>
              <FloatingRow edge="top">
                <FloatingAction>{cancelButton}</FloatingAction>
                <FloatingBar className="gap-3">
                  {historyControls}
                  {deleteControl}
                  {viewControls}
                </FloatingBar>
                <FloatingAction>{doneButton}</FloatingAction>
              </FloatingRow>
              {/* The tools in thumb reach. Under 380px the divider goes and the bar nears the
                  edges, so a 360px screen keeps 44px between targets. */}
              <FloatingRow edge="bottom" className="max-[380px]:inset-x-1.5">
                <FloatingBar className="gap-3">
                  {toolRow}
                  <Divider className="mx-0 max-[380px]:hidden" />
                  {styleControl}
                </FloatingBar>
              </FloatingRow>
              {/* The zoom, the pages and the way into a paint mode sit above the tools: neither phone bar has room for them. */}
              <FloatingRow edge="bottom" className="bottom-[calc(72px+env(safe-area-inset-bottom))] items-center justify-between">
                <FloatingAction>{zoomMenu}</FloatingAction>
                {pageTabs}
                {paints.length > 0 && <FloatingBar>{paintEnter}</FloatingBar>}
              </FloatingRow>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              insertImages(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
        </div>

        {immichAvailable && (
          <ImmichPickerDialog open={immichOpen} onOpenChange={setImmichOpen} size="preview" onPick={(files) => void insertPhotos(files)} />
        )}

        <AlertDialog.Root open={discardOpen} onOpenChange={setDiscardOpen}>
          <AlertDialog.Popup>
            <AlertDialog.Title>
              {t(mode === "edit" ? "editor.drawing.discard-edit-title" : "editor.drawing.discard-title")}
            </AlertDialog.Title>
            <AlertDialog.Description>
              {t(mode === "edit" ? "editor.drawing.discard-edit-description" : "editor.drawing.discard-description")}
            </AlertDialog.Description>
            <AlertDialog.Footer>
              <AlertDialog.Close render={<Button variant="ghost">{t("editor.drawing.keep-drawing")}</Button>} />
              <Button
                variant="danger"
                onClick={() => {
                  setDiscardOpen(false);
                  onClose();
                }}
              >
                {t("editor.drawing.discard")}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Popup>
        </AlertDialog.Root>
      </DrawingDialogPopup>
    </Dialog.Root>
  );
};

/**
 * Calls back once, after the canvas beside it has mounted. The canvas creates its engine in
 * a layout effect inside the dialog's portal, which mounts after the sheet's own effects;
 * a sibling's passive effect runs after every layout effect, so the handle is live by then.
 */
const CanvasMounted = ({ onMounted }: { onMounted: () => void }) => {
  const callback = useRef(onMounted);
  useEffect(() => {
    callback.current();
  }, []);
  return null;
};

/** One page's canvas, handed to the sheet once it has mounted. */
const PageCanvas = ({ onMounted, ...props }: ComponentProps<typeof Canvas> & { onMounted: (canvas: CanvasHandle) => void }) => {
  const ref = useRef<CanvasHandle | null>(null);
  return (
    <>
      <Canvas ref={ref} {...props} />
      <CanvasMounted onMounted={() => ref.current && onMounted(ref.current)} />
    </>
  );
};

/** An icon-only ghost Button named by its Tooltip, as every icon control in memos. */
/** The papers to choose from, read when the menu opens. */
const PaperChoices = ({
  chosen,
  disabled,
  onChoose,
}: {
  chosen: () => PaperId | "plain" | undefined;
  disabled: boolean;
  onChoose: (id: PaperId | "plain") => void;
}) => {
  const t = useTranslate();
  const current = chosen();
  return (
    <div role="group" aria-label={t("editor.drawing.paper")} className="grid grid-cols-3 gap-2" data-drawing-papers="">
      {[{ id: "plain" as const, url: undefined }, ...PAPERS].map((paper) => {
        const on = current === paper.id;
        return (
          <Popover.Close
            key={paper.id}
            render={
              <button
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => onChoose(paper.id)}
                className={cn(
                  "mu-focus flex w-20 flex-col items-center gap-1 rounded-mu-md border p-1.5",
                  on ? "border-mu-edge bg-mu-hover" : "border-transparent hover:bg-mu-hover",
                )}
              />
            }
          >
            <span
              aria-hidden
              className="block h-[78px] w-[60px] overflow-hidden rounded-mu-sm border border-mu-line"
              style={{ background: paper.url ? `${DRAWING_PAPER} url(${paper.url}) 0 0 / 200px auto no-repeat` : DRAWING_PAPER }}
            />
            <span className="mu-caption text-center">{t(`editor.drawing.paper-${paper.id}`)}</span>
          </Popover.Close>
        );
      })}
    </div>
  );
};

const IconAction = ({
  label,
  icon,
  size,
  shortcut,
  disabled,
  onMouseDown,
  onClick,
}: {
  label: string;
  icon: ReactElement;
  size?: "sm";
  shortcut?: string;
  disabled?: boolean;
  onMouseDown?: (event: MouseEvent) => void;
  onClick: () => void;
}) => (
  <Tooltip.Root>
    <Tooltip.Trigger
      render={
        <Button
          variant="ghost"
          size={size}
          aria-label={label}
          icon={icon}
          disabled={disabled}
          onMouseDown={onMouseDown}
          onClick={onClick}
        />
      }
    />
    <Tooltip.Popup shortcut={shortcut}>{label}</Tooltip.Popup>
  </Tooltip.Root>
);

const Divider = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn("mx-1 h-5 w-px shrink-0 bg-mu-line", className)} />
);

export default DrawingSheet;
