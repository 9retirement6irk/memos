/**
 * `@usememos/canvas` fills every pen stroke as a smooth outline and has no way to draw one
 * differently, so the build adds one (see `canvasFreedrawHook` in `vite.config.mts`): where the
 * engine fills a pen stroke it first asks the function kept under this key on `globalThis`,
 * and fills the stroke itself only when that returns false or there is none. The engine's own
 * drawing, its PNG export included, goes through that one place.
 */
export const FREEDRAW_HOOK_KEY = "memos.canvas.drawFreedraw";

/** What the hook is given: the context, already moved to the stroke's place, and the stroke. Returns true when it drew it. */
export type FreedrawHook = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, element: unknown) => boolean;

/**
 * The engine's built file, with the place it fills a pen stroke asking the hook first.
 * The file is minified, so the place is found by its shape, whatever its names are in this
 * version (26.12.3):
 * `isFreedraw(el) ? (el.highlight && (ctx.globalAlpha *= half, ctx.globalCompositeOperation = …), ctx.fillStyle = el.strokeColor, ctx.fill(path(el)))`.
 * The engine's own highlighter is set up first and stays the engine's: the hook leaves a stroke
 * marked `highlight` alone (`gzToolOf`).
 * Returns null when it isn't there exactly once: the engine changed, and the build should say so.
 */
export const hookCanvasSource = (code: string): string | null => {
  const fill =
    /(\w+)\((\w+)\)\?\((\2\.highlight&&\((\w+)\.globalAlpha\*=\w+,\4\.globalCompositeOperation=[^()]*\),)\4\.fillStyle=\2\.strokeColor,\4\.fill\((\w+)\(\2\)\)\)/g;
  const found = [...code.matchAll(fill)];
  if (found.length !== 1) return null;
  const hook = `globalThis[Symbol.for(${JSON.stringify(FREEDRAW_HOOK_KEY)})]`;
  return code.replace(fill, `$1($2)?($3$4.fillStyle=$2.strokeColor,${hook}?.($4,$2)||$4.fill($5($2)))`);
};
