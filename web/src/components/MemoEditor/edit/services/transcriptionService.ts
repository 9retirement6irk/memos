import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { aiServiceClient } from "@/connect";
import { toTranscriptionWav, wavFilename } from "@/lib/transcriptionWav";
import { TranscribeRequestSchema, TranscriptionAudioSchema } from "@/types/proto/api/ai_service_pb";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { fetchAttachmentFile } from "@/utils/attachment";

// Mirrors maxTranscriptionAudioSizeBytes in server/api/ai_service.go so an
// oversized attachment is rejected before it is downloaded, with the server's error.
const MAX_AUDIO_SIZE = 25 * 1024 * 1024;

const checkAudioSize = (size: number) => {
  if (size > MAX_AUDIO_SIZE) throw new ConnectError("audio file is too large; maximum size is 25 MiB", Code.InvalidArgument);
};

const transcribe = async (content: Uint8Array, filename: string, contentType: string, signal?: AbortSignal): Promise<string> => {
  signal?.throwIfAborted();
  // A browser recording goes as 16 kHz mono WAV, which every speech-to-text server reads;
  // one the browser can't decode, or too long to fit as WAV, goes as it is.
  const wav = await toTranscriptionWav(content, contentType, MAX_AUDIO_SIZE);
  signal?.throwIfAborted();
  if (wav) {
    content = wav;
    filename = wavFilename(filename);
    contentType = "audio/wav";
  }
  const response = await aiServiceClient.transcribe(
    create(TranscribeRequestSchema, {
      audio: create(TranscriptionAudioSchema, {
        source: {
          case: "content",
          value: content,
        },
        filename,
        contentType,
      }),
    }),
    { signal },
  );

  return response.text;
};

export const transcriptionService = {
  async transcribeAttachment(attachment: Attachment, signal?: AbortSignal): Promise<string> {
    checkAudioSize(Number(attachment.size));
    const response = await fetchAttachmentFile(attachment, { signal });
    checkAudioSize(Number(response.headers.get("Content-Length")));
    const content = new Uint8Array(await response.arrayBuffer());
    checkAudioSize(content.byteLength);
    return transcribe(content, attachment.filename, attachment.type, signal);
  },

  async transcribeFile(file: File, signal?: AbortSignal): Promise<string> {
    checkAudioSize(file.size);
    return transcribe(new Uint8Array(await file.arrayBuffer()), file.name, file.type, signal);
  },
};
