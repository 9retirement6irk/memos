import { Button, Field, Input, Select, Switch } from "@usememos/ui";
import { useEffect, useMemo, useState } from "react";
import { useTextExtractionSettings, useUpdateTextExtraction } from "@/hooks/useTextExtractionQueries";
import { DEFAULT_CLAUDE_MODEL } from "@/lib/textExtraction";
import { showErrorToast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import SettingGroup from "./SettingGroup";

/** The model a Gemini provider uses for text extraction when none is set. */
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const OFF = "__off__";

/** One of the instance's AI providers that can read images: an Anthropic or a Gemini one. */
export interface ExtractionProvider {
  id: string;
  title: string;
  kind: "anthropic" | "gemini";
}

/**
 * Which of the instance's AI providers reads text out of images, drawings and scanned PDFs: an
 * Anthropic (Claude) or a Gemini one from the list above. The choice lives in a settings row of
 * the fork's own (server/textextraction), which stock Memos ignores.
 */
const TextExtractionSettings = ({ providers }: { providers: ExtractionProvider[] }) => {
  const t = useTranslate();
  const { data: settings } = useTextExtractionSettings();
  const { saveChoice } = useUpdateTextExtraction();

  const [providerId, setProviderId] = useState("");
  const [model, setModel] = useState("");
  const [readDrawings, setReadDrawings] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setProviderId(settings.providerId);
    setModel(settings.model);
    setReadDrawings(Boolean(settings.readDrawings));
  }, [settings]);

  const choiceChanged =
    Boolean(settings) &&
    (providerId !== settings?.providerId || model.trim() !== settings?.model || readDrawings !== Boolean(settings?.readDrawings));

  const providerOptions = useMemo(() => {
    const options = [
      { value: OFF, label: t("setting.text-extraction.off"), disabled: false },
      ...providers.map((provider) => ({ value: provider.id, label: provider.title || provider.id, disabled: false })),
    ];
    // A provider deleted since it was chosen still shows, so the choice can be changed away from it.
    if (providerId && !providers.some((provider) => provider.id === providerId)) {
      options.push({ value: providerId, label: providerId, disabled: true });
    }
    return options;
  }, [providers, providerId, t]);

  const kind = providers.find((provider) => provider.id === providerId)?.kind;
  const defaultModel = kind === "anthropic" ? DEFAULT_CLAUDE_MODEL : kind === "gemini" ? DEFAULT_GEMINI_MODEL : "";

  const handleSaveChoice = () => {
    saveChoice.mutate({ providerId, model: model.trim(), readDrawings }, { onError: (failure) => showErrorToast(failure.message) });
  };

  if (!settings) return null;

  return (
    <>
      <SettingGroup title={t("setting.text-extraction.title")} description={t("setting.text-extraction.description")} showSeparator>
        <div className="grid max-w-3xl grid-cols-1 gap-3">
          <Field.Root>
            <Field.Label>{t("setting.ai.transcription-provider")}</Field.Label>
            <Select.Root
              value={providerId || OFF}
              items={providerOptions}
              onValueChange={(value) => setProviderId(!value || value === OFF ? "" : String(value))}
            >
              <Select.Trigger className="w-full">
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {providerOptions.map((option) => (
                  <Select.Item key={option.value} value={option.value} disabled={option.disabled}>
                    {option.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
            <Field.Description>{t("setting.text-extraction.provider-help")}</Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>{t("setting.ai.transcription-model")}</Field.Label>
            <Input
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={defaultModel}
              disabled={!providerId}
              maxLength={256}
            />
            {defaultModel && <Field.Description>{t("setting.text-extraction.model-help", { model: defaultModel })}</Field.Description>}
          </Field.Root>
          <Field.Root>
            <div className="flex items-center justify-between gap-3">
              <Field.Label>{t("setting.text-extraction.read-drawings")}</Field.Label>
              <Switch
                aria-label={t("setting.text-extraction.read-drawings")}
                checked={readDrawings}
                disabled={!providerId}
                onCheckedChange={setReadDrawings}
              />
            </div>
            <Field.Description>{t("setting.text-extraction.read-drawings-help")}</Field.Description>
          </Field.Root>
        </div>
        {/* Save closes the form at its end, in line with the fields, as in the transcription and text generation forms above. */}
        <div className="flex max-w-3xl items-center justify-end">
          <Button variant="primary" disabled={!choiceChanged} loading={saveChoice.isPending} onClick={handleSaveChoice}>
            {t("common.save")}
          </Button>
        </div>
      </SettingGroup>
    </>
  );
};

export default TextExtractionSettings;
