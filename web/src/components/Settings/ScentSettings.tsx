import { useQuery } from "@tanstack/react-query";
import { Button, Field, Input } from "@usememos/ui";
import { PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useJournalReminder, useJournalSettings, useSaveJournalSettings } from "@/hooks/useJournalQueries";
import { detectScents, listScentEntities } from "@/lib/journal/scents";
import { hasScents, type ScentSettings as Scents } from "@/lib/journal/settings";
import { showErrorToast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import SettingGroup from "./SettingGroup";

/** The most rooms a card shows; the server takes no more. */
const MAX_ROOMS = 16;

/** Scents with nothing left over: trimmed, and without rooms that name no entity. */
export const tidyScents = (scents: Scents): Scents => ({
  wearing: scents.wearing.trim(),
  fragrances: scents.fragrances.trim(),
  rooms: scents.rooms.map((room) => ({ entity: room.entity.trim(), label: room.label.trim() })).filter((room) => room.entity),
});

/**
 * Where the scent card reads from: the Home Assistant entity that holds what the user is wearing,
 * the list of their fragrances, and an entity for each room's scent. Once Home Assistant is
 * connected the entities are found by how they are named: on their own while nothing is chosen
 * yet, and again whenever asked. What is found only fills the form, for the user to check and
 * save. The card itself is added from a memo's ＋ menu.
 */
const ScentSettings = () => {
  const t = useTranslate();
  const listId = useId();
  const { settings, isLoaded } = useJournalSettings();
  const saveSettings = useSaveJournalSettings();
  const { data: reminder } = useJournalReminder();
  const connected = Boolean(reminder?.configured);
  const [form, setForm] = useState<Scents>(settings.scents);
  const [detecting, setDetecting] = useState(false);
  /** How the last search went: something found and filled in, or nothing that looks like a scent. */
  const [detected, setDetected] = useState<"found" | "none" | undefined>();
  const lookedOnce = useRef(false);

  useEffect(() => {
    if (isLoaded) setForm(settings.scents);
  }, [isLoaded, settings.scents]);

  const detect = async (quiet: boolean) => {
    setDetecting(true);
    try {
      const found = tidyScents(await detectScents());
      const any = hasScents(found) || Boolean(found.fragrances);
      if (any) setForm(found);
      // Looking unasked says nothing when there is nothing to say.
      setDetected(any ? "found" : quiet ? undefined : "none");
    } catch (failure) {
      if (!quiet) showErrorToast((failure as Error).message);
    } finally {
      setDetecting(false);
    }
  };

  // With Home Assistant connected and nothing chosen yet, look once without being asked.
  const untouched = isLoaded && connected && !hasScents(settings.scents) && !settings.scents.fragrances;
  // Once: the ref keeps a later render, or an emptied form, from looking again.
  useEffect(() => {
    if (!untouched || lookedOnce.current) return;
    lookedOnce.current = true;
    void detect(true);
  }, [untouched]);

  // What can be chosen, for the fields' suggestions. Typing an entity ID works without it.
  const { data: entities = [] } = useQuery({
    queryKey: ["journal", "scent-entities"],
    queryFn: listScentEntities,
    enabled: connected,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const changed = JSON.stringify(tidyScents(form)) !== JSON.stringify(tidyScents(settings.scents));
  const setRoom = (index: number, patch: Partial<Scents["rooms"][number]>) =>
    setForm((current) => ({ ...current, rooms: current.rooms.map((room, at) => (at === index ? { ...room, ...patch } : room)) }));

  return (
    <SettingGroup title={t("scents.settings.title")} description={t("scents.settings.description")} showSeparator>
      <form
        className="grid gap-4 rounded-mu-lg border border-mu-line p-4"
        aria-label={t("scents.settings.title")}
        onSubmit={(event) => {
          event.preventDefault();
          saveSettings.mutate({ ...settings, scents: tidyScents(form) }, { onError: (failure) => showErrorToast(failure.message) });
        }}
      >
        {!connected && <p className="mu-body text-mu-text-secondary">{t("scents.settings.needs-connection")}</p>}
        {connected && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="neutral" icon={<SearchIcon />} loading={detecting} onClick={() => void detect(false)}>
              {t("scents.settings.detect")}
            </Button>
            <span role="status" className="mu-body min-w-0 flex-1 text-mu-text-secondary">
              {detected === "found" ? t("scents.settings.detected") : detected === "none" ? t("scents.settings.detected-none") : ""}
            </span>
          </div>
        )}
        <datalist id={listId}>
          {entities.map((entity) => (
            <option key={entity.id} value={entity.id}>
              {entity.name}
            </option>
          ))}
        </datalist>
        <Field.Root name="scent-wearing">
          <Field.Label>{t("scents.settings.wearing")}</Field.Label>
          <Input
            list={listId}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="input_text.wearing_now"
            value={form.wearing}
            onChange={(event) => setForm({ ...form, wearing: event.target.value })}
          />
          <Field.Description>{t("scents.settings.wearing-help")}</Field.Description>
        </Field.Root>
        <Field.Root name="scent-fragrances">
          <Field.Label>{t("scents.settings.fragrances")}</Field.Label>
          <Input
            list={listId}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="todo.fragrances"
            value={form.fragrances}
            onChange={(event) => setForm({ ...form, fragrances: event.target.value })}
          />
          <Field.Description>{t("scents.settings.fragrances-help")}</Field.Description>
        </Field.Root>
        <fieldset className="grid gap-2">
          <legend className="mu-label mb-1.5">{t("scents.settings.rooms")}</legend>
          <p className="mu-body text-mu-text-secondary">{t("scents.settings.rooms-help")}</p>
          {form.rooms.map((room, index) => (
            // Rows have no identity of their own: the same entity may be typed twice while editing.
            <div key={index} className="flex flex-wrap items-center gap-2">
              <Input
                className="min-w-0 flex-[2_1_14rem]"
                list={listId}
                autoCapitalize="none"
                spellCheck={false}
                aria-label={`${t("scents.settings.rooms")} ${index + 1}`}
                placeholder="sensor.office_diffuser_active_fragrance"
                value={room.entity}
                onChange={(event) => setRoom(index, { entity: event.target.value })}
              />
              <Input
                className="min-w-0 flex-[1_1_8rem]"
                aria-label={`${t("scents.settings.room")} ${index + 1}`}
                placeholder={t("scents.settings.room")}
                value={room.label}
                onChange={(event) => setRoom(index, { label: event.target.value })}
              />
              <Button
                variant="ghost"
                aria-label={`${t("common.delete")} ${index + 1}`}
                icon={<XIcon />}
                onClick={() => setForm({ ...form, rooms: form.rooms.filter((_, at) => at !== index) })}
              />
            </div>
          ))}
          <div>
            <Button
              variant="neutral"
              icon={<PlusIcon />}
              disabled={form.rooms.length >= MAX_ROOMS}
              onClick={() => setForm({ ...form, rooms: [...form.rooms, { entity: "", label: "" }] })}
            >
              {t("scents.settings.add-room")}
            </Button>
          </div>
        </fieldset>
        <div className="flex justify-end">
          <Button variant="primary" type="submit" loading={saveSettings.isPending} disabled={!changed}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </SettingGroup>
  );
};

export default ScentSettings;
