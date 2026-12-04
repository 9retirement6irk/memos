import { Button, Field, Input, Select, Switch } from "@usememos/ui";
import { RefreshCwIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useJournalReminder, useJournalSettings, useUpdateJournalReminder } from "@/hooks/useJournalQueries";
import { listNotifiers, sendTestReminder } from "@/lib/journal/reminder";
import { showErrorToast, toast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import ScentSettings from "./ScentSettings";
import SettingGroup from "./SettingGroup";
import SettingSection from "./SettingSection";

const DAYS = [0, 1, 2, 3, 4, 5, 6];

/** The streak reminder, sent by the user's own Home Assistant. `space` is the journal Space a tap on it opens. */
const ReminderForm = ({ space }: { space: string }) => {
  const t = useTranslate();
  const { data: reminder } = useJournalReminder();
  const { save, remove } = useUpdateJournalReminder();
  const configured = Boolean(reminder?.configured);
  const defaultOpenUrl = `${window.location.origin}/${space || ""}`;
  const [form, setForm] = useState({
    enabled: true,
    url: "",
    token: "",
    notifier: "",
    time: "20:30",
    days: DAYS,
    openUrl: defaultOpenUrl,
    onlyIfNotWritten: true,
    streakWarning: true,
  });
  const [notifiers, setNotifiers] = useState<string[]>([]);
  const [loadingNotifiers, setLoadingNotifiers] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!reminder?.configured) return;
    setForm((current) => ({ ...current, ...reminder, token: "" }));
    setNotifiers((current) => (current.includes(reminder.notifier) ? current : [reminder.notifier, ...current]));
  }, [reminder]);

  const update = (patch: Partial<typeof form>) => {
    setForm((current) => ({ ...current, ...patch }));
    setError("");
  };

  const loadNotifiers = async () => {
    setLoadingNotifiers(true);
    setError("");
    try {
      const list = await listNotifiers(form.url.trim(), form.token.trim());
      setNotifiers(list);
      if (!list.includes(form.notifier)) update({ notifier: list[0] ?? "" });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLoadingNotifiers(false);
    }
  };

  const dayNames = useMemo(() => {
    const format = new Intl.DateTimeFormat(navigator.language, { weekday: "short" });
    // 2026-11-01 is a Sunday.
    return DAYS.map((day) => format.format(new Date(2026, 10, 1 + day)));
  }, []);

  return (
    <SettingGroup title={t("journal.settings.reminder-title")} description={t("journal.settings.reminder-description")} showSeparator>
      <form
        className="grid gap-4 rounded-mu-lg border border-mu-line p-4"
        aria-label={t("journal.settings.reminder-title")}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(
            { ...form, url: form.url.trim(), token: form.token.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
            {
              onSuccess: () => {
                update({ token: "" });
                toast.add({ title: t("journal.settings.reminder-saved"), type: "success" });
              },
              onError: (failure) => setError(failure.message),
            },
          );
        }}
      >
        <Field.Root name="ha-enabled">
          <div className="flex items-center justify-between gap-3">
            <Field.Label>{t("journal.settings.reminder-enabled")}</Field.Label>
            <Switch
              aria-label={t("journal.settings.reminder-enabled")}
              checked={form.enabled}
              onCheckedChange={(enabled) => update({ enabled })}
            />
          </div>
        </Field.Root>
        <Field.Root name="ha-url" invalid={Boolean(error)}>
          <Field.Label>{t("journal.settings.ha-url")}</Field.Label>
          <Input
            type="url"
            required
            autoComplete="off"
            placeholder="http://192.168.1.20:8123"
            value={form.url}
            onChange={(event) => update({ url: event.target.value })}
          />
          <Field.Error match>{error}</Field.Error>
        </Field.Root>
        <Field.Root name="ha-token">
          <Field.Label>{t("journal.settings.ha-token")}</Field.Label>
          <Input
            type="password"
            required={!configured}
            autoComplete="off"
            placeholder={configured ? t("setting.immich.api-key-keep") : undefined}
            value={form.token}
            onChange={(event) => update({ token: event.target.value })}
          />
          <Field.Description>{t("journal.settings.ha-token-help")}</Field.Description>
        </Field.Root>
        <Field.Root name="ha-notifier">
          <Field.Label>{t("journal.settings.notifier")}</Field.Label>
          <div className="flex gap-2">
            <Select.Root
              value={form.notifier || null}
              items={notifiers.map((value) => ({ value, label: value }))}
              onValueChange={(value) => value && update({ notifier: value })}
            >
              <Select.Trigger className="min-w-0 flex-1" aria-label={t("journal.settings.notifier")}>
                <Select.Value placeholder={t("journal.settings.notifier-load")} />
              </Select.Trigger>
              <Select.Popup>
                {notifiers.map((value) => (
                  <Select.Item key={value} value={value}>
                    {value}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
            <Button
              variant="neutral"
              aria-label={t("journal.settings.notifier-load")}
              loading={loadingNotifiers}
              disabled={!form.url.trim() || (!form.token.trim() && !configured)}
              icon={<RefreshCwIcon />}
              onClick={loadNotifiers}
            />
          </div>
          <Field.Description>{t("journal.settings.notifier-help")}</Field.Description>
        </Field.Root>
        <Field.Root name="ha-time">
          <Field.Label>{t("journal.settings.reminder-time")}</Field.Label>
          <Input type="time" required value={form.time} onChange={(event) => update({ time: event.target.value })} className="w-fit" />
        </Field.Root>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mu-label mb-1.5">{t("journal.settings.reminder-days")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((day) => {
              const on = form.days.includes(day);
              return (
                <Button
                  key={day}
                  variant={on ? "primary" : "neutral"}
                  size="sm"
                  aria-pressed={on}
                  onClick={() => update({ days: on ? form.days.filter((d) => d !== day) : [...form.days, day].sort() })}
                >
                  {dayNames[day]}
                </Button>
              );
            })}
          </div>
        </fieldset>
        <Field.Root name="ha-open">
          <Field.Label>{t("journal.settings.open-url")}</Field.Label>
          <Input type="url" required value={form.openUrl} onChange={(event) => update({ openUrl: event.target.value })} />
          <Field.Description>{t("journal.settings.open-url-help")}</Field.Description>
        </Field.Root>
        <Field.Root name="ha-only">
          <div className="flex items-center justify-between gap-3">
            <Field.Label>{t("journal.settings.only-if-not-written")}</Field.Label>
            <Switch
              aria-label={t("journal.settings.only-if-not-written")}
              checked={form.onlyIfNotWritten}
              onCheckedChange={(onlyIfNotWritten) => update({ onlyIfNotWritten })}
            />
          </div>
        </Field.Root>
        <Field.Root name="ha-streak">
          <div className="flex items-center justify-between gap-3">
            <Field.Label>{t("journal.settings.streak-warning")}</Field.Label>
            <Switch
              aria-label={t("journal.settings.streak-warning")}
              checked={form.streakWarning}
              onCheckedChange={(streakWarning) => update({ streakWarning })}
            />
          </div>
        </Field.Root>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {configured && (
            <>
              <Button
                variant="neutral"
                loading={remove.isPending}
                onClick={() => remove.mutate(undefined, { onError: (failure) => showErrorToast(failure.message) })}
              >
                {t("common.delete")}
              </Button>
              <Button
                variant="neutral"
                loading={testing}
                onClick={async () => {
                  setTesting(true);
                  try {
                    await sendTestReminder();
                    toast.add({ title: t("journal.settings.test-sent"), type: "success" });
                  } catch (failure) {
                    showErrorToast((failure as Error).message);
                  } finally {
                    setTesting(false);
                  }
                }}
              >
                {t("journal.settings.test")}
              </Button>
            </>
          )}
          <Button variant="primary" type="submit" loading={save.isPending} disabled={!form.notifier || form.days.length === 0}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </SettingGroup>
  );
};

/**
 * The user's own Home Assistant: its address and access token, the journal's streak reminder it
 * sends, and where the scent card reads from. The token stays on the server.
 */
const HomeAssistantSection = () => {
  const t = useTranslate();
  const { settings } = useJournalSettings();
  return (
    <SettingSection title={t("setting.home-assistant.label")} description={t("setting.home-assistant.description")}>
      <ReminderForm space={settings.space} />
      {/* The scent card reads from the Home Assistant the reminder is sent through. */}
      <ScentSettings />
    </SettingSection>
  );
};

export default HomeAssistantSection;
