import { useEffect } from "react";
import { useActiveTheme } from "@/hooks/useActiveTheme";
import { extensionFileUrl } from "@/lib/extensions";

const absolute = (url: string): string => new URL(url, window.location.origin).href;

/** The web app manifest a theme with app icons installs: the instance's name with the theme's icons. */
export const buildThemeAppManifest = (name: string, color: string, icon192?: string, icon512?: string) => {
  const origin = window.location.origin;
  return {
    name,
    short_name: name,
    icons: [
      ...(icon192 ? [{ src: absolute(icon192), sizes: "192x192", type: "image/png", purpose: "any" }] : []),
      ...(icon512 ? [{ src: absolute(icon512), sizes: "512x512", type: "image/png", purpose: "any" }] : []),
    ],
    display: "standalone",
    scope: `${origin}/`,
    start_url: `${origin}/`,
    id: `${origin}/`,
    theme_color: color,
    background_color: color,
  };
};

const setAttribute = (element: Element | null, name: string, value: string | null) => {
  if (!element) return;
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
};

/**
 * While a theme whose manifest names app icons is on, the browser tab, the home-screen icon and
 * an installed app use them, under the instance's name (Settings → System → title). Another
 * theme puts back what was there. `logoUrl` is a dependency only so this runs again after App's own
 * favicon effect, which resets the tab icon when the instance profile changes.
 */
export const useThemeAppIcons = (title: string, logoUrl?: string) => {
  const theme = useActiveTheme();

  useEffect(() => {
    const icons = theme?.manifest.appIcons;
    if (!theme || !icons || !Object.values(icons).some(Boolean)) return;
    const url = (path?: string) => (path ? extensionFileUrl(theme, path) : undefined);
    const icon = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    const appleIcon = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
    const manifestLink = document.querySelector<HTMLLinkElement>("link[rel='manifest']");
    let appTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const createdAppTitle = !appTitle;
    if (!appTitle) {
      appTitle = document.createElement("meta");
      appTitle.name = "apple-mobile-web-app-title";
      document.head.appendChild(appTitle);
    }

    const previous = {
      icon: icon?.getAttribute("href") ?? null,
      iconType: icon?.getAttribute("type") ?? null,
      appleIcon: appleIcon?.getAttribute("href") ?? null,
      manifest: manifestLink?.getAttribute("href") ?? null,
      appTitle: appTitle.getAttribute("content"),
    };

    const color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content || "#ffffff";
    const favicon = url(icons.favicon);
    const appleTouchIcon = url(icons.appleTouchIcon);
    const installIcons = icons.icon192 || icons.icon512;
    const manifestUrl = installIcons
      ? URL.createObjectURL(
          new Blob([JSON.stringify(buildThemeAppManifest(title, color, url(icons.icon192), url(icons.icon512)))], {
            type: "application/manifest+json",
          }),
        )
      : undefined;
    if (favicon) {
      setAttribute(icon, "href", favicon);
      // Let the browser detect the picture's type.
      setAttribute(icon, "type", null);
    }
    if (appleTouchIcon) setAttribute(appleIcon, "href", appleTouchIcon);
    if (manifestUrl) setAttribute(manifestLink, "href", manifestUrl);
    appTitle.content = title;

    return () => {
      setAttribute(icon, "href", previous.icon);
      setAttribute(icon, "type", previous.iconType);
      setAttribute(appleIcon, "href", previous.appleIcon);
      setAttribute(manifestLink, "href", previous.manifest);
      if (createdAppTitle) appTitle?.remove();
      else setAttribute(appTitle, "content", previous.appTitle);
      if (manifestUrl) URL.revokeObjectURL(manifestUrl);
    };
  }, [theme, title, logoUrl]);
};
