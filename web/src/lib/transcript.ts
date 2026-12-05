/** A line of nothing but tags, like the one a journal entry ends with. */
const TAG_LINE = /^(#\S+)(\s+#\S+)*$/;

/**
 * A memo's text with a recording's transcript added at its end, after a blank line. When the memo
 * ends with a line of tags, as a journal entry does, the transcript goes before it, so the tags
 * stay the last line.
 */
export const appendTranscript = (content: string, transcript: string): string => {
  const text = transcript.trim();
  const kept = content.trimEnd();
  if (!text) return content;
  if (!kept) return `${text}\n`;
  const lines = kept.split("\n");
  const last = lines[lines.length - 1].trim();
  if (TAG_LINE.test(last) && (lines.length === 1 || lines[lines.length - 2].trim() === "")) {
    const before = lines.slice(0, -1).join("\n").trimEnd();
    return before ? `${before}\n\n${text}\n\n${last}\n` : `${text}\n\n${last}\n`;
  }
  return `${kept}\n\n${text}\n`;
};
