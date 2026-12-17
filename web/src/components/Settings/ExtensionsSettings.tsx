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

/** One slot: what is in it, and the buttons to upload a zip over it or empty it. */
const ExtensionSlot = ({ kind, label, help }: SlotProps) => {
  const t = useTranslate();
  const installed = useExtensions()[kind];
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const name = installed ? `${installed.manifest.name} ${installed.manifest.version}` : "";

  const run = async (action: "upload" | "remove", work: () => Promise<void>, done: string) => {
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
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" data-extension-slot={kind}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="mu-label text-mu-text">{label}</span>
        <span className="mu-caption text-mu-text-secondary">{help}</span>
        <span className="mu-body truncate text-mu-text" data-extension-installed>
          {installed ? name : t("setting.extensions.none")}
        </span>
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
        {installed && (
          <Button
            variant="ghost"
            disabled={busy !== null}
            loading={busy === "remove"}
            onClick={() => void run("remove", () => removeExtension(kind), t("setting.extensions.removed", { name }))}
          >
            {t("setting.extensions.remove")}
          </Button>
        )}
        <Button disabled={busy !== null} loading={busy === "upload"} onClick={() => input.current?.click()}>
          {installed ? t("setting.extensions.replace") : t("setting.extensions.upload")}
        </Button>
      </div>
    </div>
  );
};

/**
 * The instance's extensions: one theme and one plugin, each uploaded as a zip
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
