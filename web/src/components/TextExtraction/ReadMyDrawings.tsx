import { create } from "@bufbuild/protobuf";
import { Button } from "@usememos/ui";
import { useState, useSyncExternalStore } from "react";
import { attachmentServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useTextExtractionStatus } from "@/hooks/useTextExtractionQueries";
import { type DrawingReadProgress, getDrawingReadProgress, startDrawingReadRound, subscribeDrawingReads } from "@/lib/drawingText";
import { showErrorToast } from "@/lib/toast";
import { ListAttachmentsRequestSchema } from "@/types/proto/api/attachment_service_pb";
import { type Translations, useTranslate } from "@/utils/i18n";
import { SettingListItem } from "../Settings/SettingList";
import { drawingsOf } from "./readDrawings";

/** The memos of `creator` that hold a drawing, newest attachment first, each once. */
export const memosWithDrawings = async (creator: string): Promise<string[]> => {
  const memos = new Set<string>();
  let pageToken = "";
  do {
    const response = await attachmentServiceClient.listAttachments(
      create(ListAttachmentsRequestSchema, { pageSize: 1000, pageToken, filter: `creator == ${JSON.stringify(creator)}` }),
    );
    for (const drawing of drawingsOf(response.attachments)) {
      if (drawing.memo) memos.add(drawing.memo);
    }
    pageToken = response.nextPageToken;
  } while (pageToken);
  return [...memos];
};

/** How the round went, or is going, in a sentence. */
const describe = (progress: DrawingReadProgress): { key: Translations; values: Record<string, number> } => {
  if (progress.running) return { key: "text-extraction.drawings-reading", values: { done: progress.done, total: progress.total } };
  if (progress.limited) return { key: "text-extraction.drawings-limit", values: { count: progress.read } };
  if (progress.failed > 0) return { key: "text-extraction.drawings-failed", values: { count: progress.read, failed: progress.failed } };
  return { key: "text-extraction.drawings-read", values: { count: progress.read } };
};

/**
 * A settings row, shown while an admin has "Read drawings as they're saved" on: reads the handwriting in the
 * drawings of one's own older memos, which were saved before it was on. Drawings read already are skipped.
 */
const ReadMyDrawings = () => {
  const t = useTranslate();
  const user = useCurrentUser();
  const { readDrawings } = useTextExtractionStatus();
  const progress = useSyncExternalStore(subscribeDrawingReads, getDrawingReadProgress);
  const [looking, setLooking] = useState(false);

  if (!readDrawings || !user) return null;

  const handleRead = async () => {
    setLooking(true);
    try {
      startDrawingReadRound(await memosWithDrawings(user.name));
    } catch (error) {
      showErrorToast(error instanceof Error && error.message ? error.message : t("text-extraction.failed"));
    } finally {
      setLooking(false);
    }
  };

  const status = progress ? describe(progress) : undefined;
  return (
    <SettingListItem
      label={t("text-extraction.read-my-drawings")}
      description={<span role="status">{status ? t(status.key, status.values) : t("text-extraction.read-my-drawings-description")}</span>}
    >
      <Button loading={looking || Boolean(progress?.running)} loadingLabel={t("text-extraction.read-my-drawings")} onClick={handleRead}>
        {t("text-extraction.read-drawings-action")}
      </Button>
    </SettingListItem>
  );
};

export default ReadMyDrawings;
