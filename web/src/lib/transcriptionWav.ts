/**
 * Recordings as the audio every speech-to-text server reads: 16 kHz, mono, 16-bit WAV.
 *
 * Browsers record WebM (Chrome, Firefox's newer versions), Ogg (Firefox) or MP4 (Safari).
 * OpenAI and Speaches read all of them, but some servers read only WAV and MP3: OpenVINO
 * Model Server's Whisper refuses anything else. The browser can decode whatever it recorded,
 * so it converts here before sending. 16 kHz mono is what Whisper works at, so nothing it
 * would use is lost, and the file stays small: about 1.9 MB a minute.
 */

/** Whisper's own sample rate. */
export const TRANSCRIPTION_SAMPLE_RATE = 16_000;

/** WAV and MP3 are read everywhere, so they're sent as they are. */
const READ_EVERYWHERE = new Set(["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "audio/mpeg", "audio/mp3"]);

/** Whether audio of this type is converted before it is transcribed. */
export const needsWav = (contentType: string): boolean => !READ_EVERYWHERE.has(contentType.split(";")[0].trim().toLowerCase());

/** The size of a WAV of this many samples. */
export const wavSize = (samples: number): number => 44 + samples * 2;

/** Encodes mono samples (-1 to 1) as a 16-bit PCM WAV file. */
export const encodeWav = (samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(wavSize(samples.length));
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample frame
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return bytes;
};

/** Mixes a decoded recording's channels down to one. */
const mono = (audio: AudioBuffer): Float32Array => {
  if (audio.numberOfChannels === 1) return audio.getChannelData(0);
  const mixed = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel);
    for (let i = 0; i < data.length; i++) mixed[i] += data[i] / audio.numberOfChannels;
  }
  return mixed;
};

/**
 * The recording as a 16 kHz mono WAV, or undefined when it is already WAV or MP3, when the
 * browser can't decode it, or when the WAV would be larger than `maxBytes`. Then the recording
 * is sent as it is, as before.
 */
export const toTranscriptionWav = async (content: Uint8Array, contentType: string, maxBytes: number): Promise<Uint8Array | undefined> => {
  if (!needsWav(contentType) || typeof OfflineAudioContext === "undefined") return undefined;
  try {
    // A context at 16 kHz decodes straight to 16 kHz: decodeAudioData resamples to its rate.
    const context = new OfflineAudioContext(1, 1, TRANSCRIPTION_SAMPLE_RATE);
    // decodeAudioData takes (and detaches) a buffer of its own.
    const decoded = await context.decodeAudioData(content.slice().buffer);
    if (decoded.length === 0 || wavSize(decoded.length) > maxBytes) return undefined;
    return encodeWav(mono(decoded), decoded.sampleRate);
  } catch {
    return undefined;
  }
};

/** The file name a converted recording is sent with: its own, ending in .wav. */
export const wavFilename = (filename: string): string => `${filename.replace(/\.[^./\\]*$/, "") || "audio"}.wav`;
