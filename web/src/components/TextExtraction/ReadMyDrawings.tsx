import { Button } from "@usememos/ui";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useDrawingsStatus, useReadOlderDrawings, useTextExtractionStatus } from "@/hooks/useTextExtractionQueries";
import { showErrorToast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";
import { SettingListItem } from "../Settings/SettingList";

/**
 * A settings row, shown while an admin has "Read drawings as they're saved" on. The server reads new and changed
 * drawings by itself; this asks it to read one's drawings from before that was on as well, and shows how many still
 * wait. The server works through them a few at a time, whether or not this page stays open.
 */
const ReadMyDrawings = () => {
  const t = useTranslate();
  const user = useCurrentUser();
  const { readDrawings } = useTextExtractionStatus();
  const shown = readDrawings && Boolean(user);
  const { data: status } = useDrawingsStatus(shown);
  const readOlder = useReadOlderDrawings();

  if (!shown) return null;

  const pending = status?.pending ?? 0;
  const description =
    pending > 0
      ? t("text-extraction.drawings-pending", { count: pending })
      : status?.older
        ? t("text-extraction.drawings-done")
        : t("text-extraction.read-my-drawings-description");
  return (
    <SettingListItem label={t("text-extraction.read-my-drawings")} description={<span role="status">{description}</span>}>
      {status && !status.older && (
        <Button
          loading={readOlder.isPending}
          loadingLabel={t("text-extraction.read-my-drawings")}
          onClick={() => readOlder.mutate(undefined, { onError: (error) => showErrorToast(error.message || t("text-extraction.failed")) })}
        >
          {t("text-extraction.read-drawings-action")}
        </Button>
      )}
    </SettingListItem>
  );
};

export default ReadMyDrawings;
