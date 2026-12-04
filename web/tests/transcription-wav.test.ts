import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav, needsWav, TRANSCRIPTION_SAMPLE_RATE, toTranscriptionWav, wavFilename, wavSize } from "@/lib/transcriptionWav";

/** A fake decoded recording: `channels` channels of the given samples. */
const decodedAudio = (channels: number[][], sampleRate = TRANSCRIPTION_SAMPLE_RATE) =>
  ({
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    getChannelData: (index: number) => Float32Array.from(channels[index]),
  }) as unknown as AudioBuffer;

const stubDecoder = (result: AudioBuffer | Error) => {
  const decodeAudioData = vi.fn(async (_buffer: ArrayBuffer) => {
    if (result instanceof Error) throw result;
    return result;
  });
  const contexts: number[][] = [];
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      constructor(channels: number, length: number, sampleRate: number) {
        contexts.push([channels, length, sampleRate]);
      }
      decodeAudioData = decodeAudioData;
    },
  );
  return { decodeAudioData, contexts };
};

afterEach(() => vi.unstubAllGlobals());

describe("recordings sent for transcription as WAV", () => {
  it("converts what browsers record, and leaves WAV and MP3 as they are", () => {
    for (const type of ["audio/webm", "audio/webm;codecs=opus", "audio/ogg; codecs=opus", "audio/mp4", "video/webm", ""]) {
      expect(needsWav(type), type).toBe(true);
    }
    for (const type of ["audio/wav", "audio/x-wav", "AUDIO/WAV", "audio/mpeg", "audio/mp3"]) {
      expect(needsWav(type), type).toBe(false);
    }
  });

  it("writes a 16-bit PCM mono WAV header and clamps samples", () => {
    const wav = encodeWav(Float32Array.from([0, 1, -1, 2]), 16_000);
    const view = new DataView(wav.buffer);
    const text = (offset: number) => String.fromCharCode(...wav.slice(offset, offset + 4));
    expect(wav.length).toBe(wavSize(4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767]);
  });

  it("decodes at 16 kHz and mixes the channels down to one", async () => {
    const { contexts, decodeAudioData } = stubDecoder(
      decodedAudio([
        [0.5, 0.5],
        [-0.5, 0.25],
      ]),
    );
    const content = new Uint8Array([1, 2, 3]);
    const wav = await toTranscriptionWav(content, "audio/webm;codecs=opus", 1024);

    expect(contexts[0][2]).toBe(TRANSCRIPTION_SAMPLE_RATE);
    // The decoder gets a copy: the original bytes stay usable if conversion fails.
    expect(decodeAudioData.mock.calls[0][0]).not.toBe(content.buffer);
    const view = new DataView((wav as Uint8Array).buffer);
    expect([view.getInt16(44, true), view.getInt16(46, true)]).toEqual([0, Math.round(0.375 * 0x7fff - 0.5)]);
  });

  it("sends the recording as it is when it is already WAV, can't be decoded, or would be too large as WAV", async () => {
    const { decodeAudioData } = stubDecoder(decodedAudio([new Array(100).fill(0)]));
    expect(await toTranscriptionWav(new Uint8Array([1]), "audio/wav", 1024)).toBeUndefined();
    expect(decodeAudioData).not.toHaveBeenCalled();
    expect(await toTranscriptionWav(new Uint8Array([1]), "audio/webm", wavSize(99))).toBeUndefined();

    stubDecoder(new Error("unsupported"));
    expect(await toTranscriptionWav(new Uint8Array([1]), "audio/mp4", 1024)).toBeUndefined();

    vi.stubGlobal("OfflineAudioContext", undefined);
    expect(await toTranscriptionWav(new Uint8Array([1]), "audio/webm", 1024)).toBeUndefined();
  });

  it("names a converted recording after the original, ending in .wav", () => {
    expect(wavFilename("voice-note.webm")).toBe("voice-note.wav");
    expect(wavFilename("recording")).toBe("recording.wav");
    expect(wavFilename("a.b.ogg")).toBe("a.b.wav");
    expect(wavFilename(".webm")).toBe("audio.wav");
  });
});
