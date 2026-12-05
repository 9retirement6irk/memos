import { ConnectError } from "@connectrpc/connect";
import { useCallback, useEffect, useRef, useState } from "react";
// The service alone, not the editing session's code: the memo view loads without it.
import { transcriptionService } from "@/components/MemoEditor/edit/services/transcriptionService";
import { memoServiceClient } from "@/connect";
import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { showErrorToast, toast } from "@/lib/toast";
import { appendTranscript } from "@/lib/transcript";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { useTranslate } from "@/utils/i18n";

/**
 * Transcribes a recording already attached to a memo and adds the text to the memo, without
 * opening the editor. The recording itself is left as it is. One at a time.
 */
export const useMemoTranscription = (memoName: string) => {
  const t = useTranslate();
  const { mutateAsync: updateMemo } = useUpdateMemo(memoName);
  const [transcribing, setTranscribing] = useState<string>();
  const request = useRef<AbortController | undefined>(undefined);

  useEffect(() => () => request.current?.abort(), []);

  const transcribe = useCallback(
    async (attachment: Attachment) => {
      if (request.current) return;
      const controller = new AbortController();
      request.current = controller;
      setTranscribing(attachment.name);
      try {
        const text = (await transcriptionService.transcribeAttachment(attachment, controller.signal)).trim();
        if (controller.signal.aborted) return;
        if (!text) {
          showErrorToast(t("editor.audio-recorder.transcribe-empty"));
          return;
        }
        // The memo as it is now, so what was written while the recording was read isn't lost.
        const memo = await memoServiceClient.getMemo({ name: memoName }, { signal: controller.signal });
        await updateMemo({
          update: { name: memoName, content: appendTranscript(memo.content, text) },
          updateMask: ["content", "update_time"],
        });
        toast.add({ title: t("editor.audio-recorder.transcribe-success"), type: "success" });
      } catch (error) {
        if (!controller.signal.aborted) {
          // Server errors explain themselves; download and network failures get the translated fallback.
          showErrorToast((error instanceof ConnectError && error.rawMessage) || t("editor.audio-recorder.transcribe-error"));
        }
      } finally {
        request.current = undefined;
        if (!controller.signal.aborted) setTranscribing(undefined);
      }
    },
    [memoName, t, updateMemo],
  );

  return { transcribe, transcribing };
};
