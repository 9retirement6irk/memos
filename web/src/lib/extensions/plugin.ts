import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { extensionFileUrl, type InstalledExtension, type PluginManifest } from "@/lib/extensions";

/**
 * What the app hands a plugin. A plugin must not bundle React: two copies cannot share
 * components. It takes React and the JSX runtime from here instead. The same object is at
 * `globalThis.__memosHost` before the script is loaded, for a bundle whose `react` import is
 * replaced by a shim that reads it.
 */
export interface PluginHost {
  /** Raised when what the app hands over or expects back changes incompatibly. */
  apiVersion: 1;
  React: typeof React;
  jsxRuntime: typeof jsxRuntime;
  /** The address of the plugin's own folder, ending in a slash. */
  baseUrl: string;
}

/** What a plugin's script gives back: the features it provides. */
export interface PluginExports {
  paintMode?: { Layer?: unknown };
}

/** The script's default export. */
type Activate = (host: PluginHost) => PluginExports | Promise<PluginExports>;

const loads = new Map<string, Promise<PluginExports>>();
/** Scripts are fetched one at a time, so each finds its own `host` at `globalThis.__memosHost` as it starts. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Loads the plugin's script once per upload and runs it. The script is an ES module on this
 * server, uploaded by an admin; it runs with the page's full rights, like the instance's
 * "additional script" setting.
 */
export const loadPlugin = (plugin: InstalledExtension<PluginManifest>): Promise<PluginExports> => {
  let load = loads.get(plugin.revision);
  if (!load) {
    const host: PluginHost = { apiVersion: 1, React, jsxRuntime, baseUrl: extensionFileUrl(plugin, "") };
    const run = async (): Promise<PluginExports> => {
      (globalThis as { __memosHost?: PluginHost }).__memosHost = host;
      const module = (await import(/* @vite-ignore */ extensionFileUrl(plugin, plugin.manifest.script))) as { default?: Activate };
      if (typeof module.default !== "function") throw new Error("The plugin's script has no default export to run.");
      return (await module.default(host)) ?? {};
    };
    load = queue.then(run, run);
    queue = load.catch(() => undefined);
    // A failed load is tried again the next time the feature is opened.
    load.catch(() => loads.delete(plugin.revision));
    loads.set(plugin.revision, load);
  }
  return load;
};
