import { Button, Field, Input } from "@usememos/ui";
import { useEffect, useState } from "react";
import { useMealieConnection, useUpdateMealieConnection } from "@/hooks/useMealieQueries";
import { showErrorToast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import { SettingList, SettingListItem } from "./SettingList";
import SettingSection from "./SettingSection";

/**
 * The signed-in user's own Mealie server, for recipe cards in any memo. The API token goes to
 * this server only: it checks the token against Mealie before saving and never sends it back.
 */
const MealieSection = () => {
  const t = useTranslate();
  const { data: connection } = useMealieConnection();
  const { save, remove } = useUpdateMealieConnection();
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const configured = Boolean(connection?.configured);

  useEffect(() => {
    if (connection?.url) setUrl(connection.url);
  }, [connection?.url]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    save.mutate(
      { url: url.trim(), token: token.trim() },
      {
        onSuccess: () => setToken(""),
        onError: (failure) => setError(failure.message),
      },
    );
  };

  const handleDisconnect = () => {
    remove.mutate(undefined, {
      onSuccess: () => {
        setUrl("");
        setToken("");
      },
      onError: (failure) => showErrorToast(failure.message),
    });
  };

  return (
    <SettingSection title={t("setting.mealie.label")} description={t("setting.mealie.description")}>
      <SettingList aria-label={t("setting.mealie.label")}>
        <SettingListItem
          label={
            configured ? t("setting.immich.status-connected", { url: connection?.url ?? "" }) : t("setting.immich.status-not-connected")
          }
        >
          {configured && (
            <Button variant="neutral" onClick={handleDisconnect} loading={remove.isPending}>
              {t("setting.immich.disconnect")}
            </Button>
          )}
        </SettingListItem>
      </SettingList>

      <form className="grid gap-4 rounded-mu-lg border border-mu-line p-4" onSubmit={handleSubmit} aria-label={t("setting.mealie.label")}>
        <Field.Root name="url" invalid={Boolean(error)}>
          <Field.Label>{t("setting.immich.server-url")}</Field.Label>
          <Input
            type="url"
            required
            autoComplete="off"
            placeholder="http://mealie.local:9925"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setError("");
            }}
          />
          <Field.Error match>{error}</Field.Error>
        </Field.Root>
        <Field.Root name="token">
          <Field.Label>{t("setting.mealie.token")}</Field.Label>
          <Input
            type="password"
            required={!configured}
            autoComplete="off"
            placeholder={configured ? t("setting.mealie.token-keep") : undefined}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <Field.Description>{t("setting.mealie.token-help")}</Field.Description>
        </Field.Root>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="primary" type="submit" loading={save.isPending}>
            {configured ? t("common.save") : t("setting.immich.connect")}
          </Button>
        </div>
      </form>
    </SettingSection>
  );
};

export default MealieSection;
