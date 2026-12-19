import { type ComponentType, lazy, type Ref } from "react";
import { extensionFileUrl, getExtensions } from "@/lib/extensions";
import { loadPlugin } from "@/lib/extensions/plugin";

/**
 * A paint mode is a layer an extension lays over the drawing: it paints in its own way with its
 * own tools, and when the mode ends its paint is added to the drawing as pictures. The sheet owns
 * entering and leaving, Cancel and Done, and inserting pictures; the extension owns everything
 * drawn on the layer, its strings and its sounds.
 *
 * No paint mode is built in. `paintModes()` hands the sheet the ones the installed plugins
 * (lib/extensions) provide: a plugin's manifest describes its button under `paintMode`, and its
 * script, loaded when the mode is first entered, gives the layer. With none the sheet shows no way in.
 */

/** Where the drawing's view stood when the mode was entered; one layer px is one drawing px. */
export interface PaintModeView {
  zoom: number;
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
}

/** A piece of the layer's paint, in layer px from the view's top-left corner. */
export interface PaintModeTile {
  blob: Blob;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PaintModeHandle {
  /** The layer holds something leaving would add to the page: paint, or a sound it changed. */
  hasPaint: () => boolean;
  /** The paint as picture tiles no larger than `maxSide`, in the order they must be drawn. */
  takeTiles: (maxSide: number) => Promise<PaintModeTile[]>;
  /** Brings pictures onto the layer. Resolves to how many could not be read. */
  addPictures: (files: readonly File[]) => Promise<number>;
  /**
   * The page's sound as the layer leaves it: the very `sound` it was given while nothing changed
   * it, another sound, or null for none. Asked only of a layer given a `sound`; a layer without
   * it leaves the page's sound as it was.
   */
  takeSound?: () => Promise<Blob | null>;
}

export interface PaintModeLayerProps {
  ref?: Ref<PaintModeHandle>;
  view: PaintModeView;
  /** The paper's colour under the drawing. */
  paper: string;
  /** The sheet's sound switch is off. Always false for a mode that has no sounds. */
  muted: boolean;
  /** There is room for one panel of controls only, as on a phone. */
  compact: boolean;
  /** The drawing's canvases on show, for tools that read what is under the paint. */
  backdropSources: () => HTMLCanvasElement[];
  /** The interface language, for the extension's own strings. */
  language: string;
  /**
   * The page's sound, which plays with its drawing: a recording or sound effect, or null for none.
   * Undefined when the host keeps no sounds with its drawings, or this one could not be read: a
   * sound the layer makes is then not saved.
   */
  sound?: Blob | null;
}

export interface PaintMode {
  /** The id of the plugin that provides it. */
  id: string;
  /** The mode's name, as its button is labelled. */
  name: string;
  /** A small picture for its button. */
  iconUrl?: string;
  /** Px the full controls take on the left, which the sheet's top row then stays clear of. */
  sideWidth?: number;
  /** Below this height the full controls do not fit and the layer is asked to be compact. */
  fullHeight?: number;
  /** The mode makes sounds: the sheet shows a switch for them. */
  sounds?: boolean;
  Layer: ComponentType<PaintModeLayerProps>;
}

const layers = new Map<string, ComponentType<PaintModeLayerProps>>();
let listed: { key: string; modes: PaintMode[] } = { key: "", modes: [] };

/**
 * The paint modes the installed plugins provide, in the order the plugins were installed, each
 * with its name in `language`. The same array until a plugin or the language changes.
 */
export const paintModes = (language = "en"): PaintMode[] => {
  const plugins = getExtensions().plugins.filter((plugin) => plugin.manifest.paintMode);
  const key = `${language} ${plugins.map((plugin) => plugin.revision).join(" ")}`;
  if (listed.key === key) return listed.modes;
  const modes = plugins.flatMap((plugin) => {
    const described = plugin.manifest.paintMode;
    if (!described) return [];
    let Layer = layers.get(plugin.revision);
    if (!Layer) {
      Layer = lazy(async () => {
        const layer = (await loadPlugin(plugin)).paintMode?.Layer;
        if (typeof layer !== "function" && typeof layer !== "object") throw new Error("The plugin provides no paint mode layer.");
        return { default: layer as ComponentType<PaintModeLayerProps> };
      });
      layers.set(plugin.revision, Layer);
    }
    const { labels } = described;
    return [
      {
        id: plugin.manifest.id,
        name: labels[language] ?? labels[language.split("-")[0]] ?? labels.en ?? plugin.manifest.name,
        iconUrl: described.icon ? extensionFileUrl(plugin, described.icon) : undefined,
        sideWidth: described.sideWidth,
        fullHeight: described.fullHeight,
        sounds: described.sounds,
        Layer,
      },
    ];
  });
  listed = { key, modes };
  return modes;
};
