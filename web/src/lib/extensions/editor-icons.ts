import type { IconName, Icons } from "@usememos/editor";

/**
 * Icons for the editor under a theme that draws its own (its manifest's `editorIcons`): the
 * formatting toolbar, its block and list menus, and the same items in the slash menu. Each is
 * an empty `.mbe-icon` naming its control in `data-theme-icon`; the theme's stylesheet draws
 * the picture. The editor reads icons once, so its host recreates it when the set changes.
 */
export const themeEditorIcons = (names: readonly string[], doc: Document = document): Icons =>
  Object.fromEntries(
    names.map((name) => {
      const icon = doc.createElement("span");
      icon.className = "mbe-icon";
      icon.dataset.themeIcon = name;
      icon.setAttribute("aria-hidden", "true");
      return [name as IconName, icon];
    }),
  );
