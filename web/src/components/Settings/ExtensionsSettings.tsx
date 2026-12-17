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
  /** What is under way: "upload", or the id of the one being removed. */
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
    void run("upload", () => uploadExtension(kind, file), t("setting.extensions.installed", { name: file.name }));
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
          <Button variant="neutral" disabled={busy !== null} loading={busy === "upload"} onClick={() => input.current?.click()}>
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
                <span className="mu-body truncate text-mu-text" data-extension-installed>
                  {name}
                </span>
                <Button
                  variant="ghost"
                  aria-label={`${t("setting.extensions.remove")}: ${name}`}
                  disabled={busy !== null}
                  loading={busy === extension.manifest.id}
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
