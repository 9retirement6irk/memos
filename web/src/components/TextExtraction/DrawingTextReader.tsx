import { Code, ConnectError } from "@connectrpc/connect";
import { useEffect, useState, useSyncExternalStore } from "react";
import { memoServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { useTextExtractionStatus } from "@/hooks/useTextExtractionQueries";
import { type DrawingRead, getDrawingReads, RETRY_MS, settleDrawingRead, subscribeDrawingReads } from "@/lib/drawingText";
import { getPendingMemo } from "@/lib/offline/outbox";
import { extractText } from "@/lib/textExtraction";
import { prepareImage } from "@/lib/textExtractionPages";
import { getAttachmentUrl } from "@/utils/attachment";
import { useTranslate } from "@/utils/i18n";
import { readDrawingsOf } from "./readDrawings";

const getMemo = async (name: string) => {
  try {
    return await memoServiceClient.getMemo({ name });
  } catch (error) {
    if (error instanceof ConnectError && (error.code === Code.NotFound || error.code === Code.PermissionDenied)) return undefined;
    throw error;
  }
};

/** Reads one memo's drawings, then says how it went. */
const ReadOne = ({ item }: { item: DrawingRead }) => {
  const t = useTranslate();
  const { mutateAsync: updateMemo } = useUpdateMemo(item.memo);

  // One run per turn of the memo: a re-render must not start another.
  useEffect(() => {
    const controller = new AbortController();
    readDrawingsOf(
      item,
      {
        isQueued: (memo) => Boolean(getPendingMemo(memo)),
        getMemo,
        saveContent: (memo, content) => updateMemo({ update: { name: memo, content }, updateMask: ["content"] }),
        prepare: (attachment, signal) => prepareImage(getAttachmentUrl(attachment), signal),
        extract: extractText,
        title: (filename) => t("text-extraction.text-from", { name: filename }),
      },
      controller.signal,
    ).then(
      (outcome) => {
        if (!controller.signal.aborted) settleDrawingRead(item.memo, outcome);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Failed to read a memo's drawings", error);
        settleDrawingRead(item.memo, { kind: "done", read: 0, failed: 1 });
      },
    );
    return () => controller.abort();
  }, [item.memo]);

  return null;
};

/**
 * Works through the drawings waiting to be read (lib/drawingText), one memo at a time, while an admin has "Read
 * drawings as they're saved" on and someone is signed in. Rendered once, for the whole app; it shows nothing.
 */
const DrawingTextReader = () => {
  const { readDrawings } = useTextExtractionStatus();
  const user = useCurrentUser();
  const reads = useSyncExternalStore(subscribeDrawingReads, getDrawingReads);
  const [now, setNow] = useState(() => Date.now());
  const waiting = reads.length > 0;

  // A memo that wasn't ready is looked at again later, so the clock is checked while any waits.
  useEffect(() => {
    if (!waiting) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), RETRY_MS);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const item = reads.find((candidate) => candidate.notBefore <= now);
  if (!readDrawings || !user || !item) return null;
  return <ReadOne key={`${item.memo}:${item.waits}`} item={item} />;
};

export default DrawingTextReader;
