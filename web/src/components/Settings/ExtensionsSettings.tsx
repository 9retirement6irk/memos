import { Button } from "@usememos/ui";
import { useRef, useState } from "react";
import { useExtensions } from "@/hooks/useExtensions";
import { type ExtensionKind, removeExtension, uploadExtension } from "@/lib/extensions";
import { showErrorToast, toast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import SettingGroup from "./SettingGroup";

interface SlotProps {
  kind: ExtensionKind;
  label: string;
  help: string;
}

/** One kind of extension: the ones installed, each with its Remove, and the button to upload another. */
const ExtensionSlot = ({ kind, label, help }: SlotProps) => {
  const t = useTranslate();
  const extensions = useExtensions();
  const installed = kind === "theme" ? extensions.themes : extensions.plugins;
  const input = useRef<HTMLInputElement>(null);
  /** The one a chosen file is an update of; none when the file is a new upload. */
  const updating = useRef<string | undefined>(undefined);
  /** What is under way: "upload", or the id of the one being updated or removed. */
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (action: string, work: () => Promise<void>, done: string) => {
    setBusy(action);
    try {
      await work();
      toast.add({ title: done, type: "success" });
    } catch (failure) {
      showErrorToast(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(null);
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const id = updating.current;
    void run(id ?? "upload", () => uploadExtension(kind, file, id), t("setting.extensions.installed", { name: file.name }));
  };

  /** Opens the file chooser, for a new upload or for an update of the one named. */
  const choose = (id?: string) => {
    updating.current = id;
    input.current?.click();
  };

  return (
    <div className="flex min-w-0 flex-col gap-2" data-extension-slot={kind}>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="mu-label text-mu-text">{label}</span>
          <span className="mu-caption text-mu-text-secondary">{help}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={input}
            type="file"
            accept=".zip,application/zip"
            hidden
            aria-label={`${label}: ${t("setting.extensions.upload")}`}
            onChange={(event) => {
              handleFile(event.target.files?.[0]);
              // The same file can be chosen again after a fix.
              event.target.value = "";
            }}
          />
          {/* A zip with the id of one already here takes its place; any other is added. */}
          <Button variant="neutral" disabled={busy !== null} loading={busy === "upload"} onClick={() => choose()}>
            {t("setting.extensions.upload")}
          </Button>
        </div>
      </div>
      {installed.length === 0 ? (
        <span className="mu-body text-mu-text-secondary" data-extension-installed>
          {t("setting.extensions.none")}
        </span>
      ) : (
        <ul className="flex min-w-0 flex-col gap-1">
          {installed.map((extension) => {
            const name = `${extension.manifest.name} ${extension.manifest.version}`;
            return (
              <li
                key={extension.manifest.id}
                className="flex min-w-0 items-center justify-between gap-2"
                data-extension={extension.manifest.id}
              >
                <span className="mu-body min-w-0 flex-1 truncate text-mu-text" data-extension-installed>
                  {name}
                </span>
                {/* A newer zip of this one. The server refuses another extension's zip here. */}
                <Button
                  variant="ghost"
                  className="shrink-0"
                  aria-label={`${t("setting.extensions.update")}: ${name}`}
                  disabled={busy !== null}
                  loading={busy === extension.manifest.id}
                  onClick={() => choose(extension.manifest.id)}
                >
                  {t("setting.extensions.update")}
                </Button>
                <Button
                  variant="ghost"
                  className="shrink-0"
                  aria-label={`${t("setting.extensions.remove")}: ${name}`}
                  disabled={busy !== null}
                  onClick={() =>
                    void run(
                      extension.manifest.id,
                      () => removeExtension(kind, extension.manifest.id),
                      t("setting.extensions.removed", { name }),
                    )
                  }
                >
                  {t("setting.extensions.remove")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

/**
 * The instance's extensions: themes and plugins, each uploaded as a zip
 * (docs/fork/extensions.md). The server keeps them with its data, outside the database, so
 * they stay through updates; see server/extensions.
 */
const ExtensionsSettings = () => {
  const t = useTranslate();
  return (
    <SettingGroup title={t("setting.extensions.title")} description={t("setting.extensions.description")} showSeparator>
      <div className="flex max-w-3xl flex-col gap-4">
        <ExtensionSlot kind="theme" label={t("setting.preference.theme")} help={t("setting.extensions.theme-help")} />
        <ExtensionSlot kind="plugin" label={t("setting.extensions.plugin")} help={t("setting.extensions.plugin-help")} />
      </div>
    </SettingGroup>
  );
};

export default ExtensionsSettings;
