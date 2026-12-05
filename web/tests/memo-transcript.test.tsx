import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AudioAttachmentItem from "@/components/MemoMetadata/Attachment/AudioAttachmentItem";
import { appendTranscript } from "@/lib/transcript";

describe("appendTranscript", () => {
  it("adds the transcript after the memo's text", () => {
    expect(appendTranscript("Voice note\n", "  Buy milk on the way home. ")).toBe("Voice note\n\nBuy milk on the way home.\n");
    expect(appendTranscript("", "Buy milk.")).toBe("Buy milk.\n");
    expect(appendTranscript("Voice note", "  ")).toBe("Voice note");
  });

  it("keeps a journal entry's line of tags last", () => {
    expect(appendTranscript("Long day.\n\n#mood/pleasant #did/work\n", "It went well.")).toBe(
      "Long day.\n\nIt went well.\n\n#mood/pleasant #did/work\n",
    );
    expect(appendTranscript("#mood/pleasant\n", "It went well.")).toBe("It went well.\n\n#mood/pleasant\n");
    // Tags at the end of a sentence, or right under one, are part of the text.
    expect(appendTranscript("Long day #work", "It went well.")).toBe("Long day #work\n\nIt went well.\n");
    expect(appendTranscript("Long day.\n#work", "It went well.")).toBe("Long day.\n#work\n\nIt went well.\n");
  });
});

describe("a recording's player", () => {
  const open = () => fireEvent.click(screen.getByTitle("voice.webm"));

  it("offers to transcribe only when the memo can take the text", () => {
    const { rerender } = render(<AudioAttachmentItem filename="voice.webm" sourceUrl="/file/voice" mimeType="audio/webm" />);
    open();
    expect(screen.queryByRole("button", { name: "Transcribe" })).toBeNull();

    const onTranscribe = vi.fn();
    rerender(<AudioAttachmentItem filename="voice.webm" sourceUrl="/file/voice" mimeType="audio/webm" onTranscribe={onTranscribe} />);
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect(onTranscribe).toHaveBeenCalledTimes(1);
  });

  it("shows a recording being transcribed, and makes the others wait", () => {
    const onTranscribe = vi.fn();
    const { rerender } = render(
      <AudioAttachmentItem filename="voice.webm" sourceUrl="/file/voice" mimeType="audio/webm" onTranscribe={onTranscribe} transcribing />,
    );
    open();
    const busy = screen.getByRole("button", { name: "Transcribing..." });
    expect(busy).toHaveAttribute("aria-busy", "true");
    fireEvent.click(busy);

    rerender(
      <AudioAttachmentItem
        filename="voice.webm"
        sourceUrl="/file/voice"
        mimeType="audio/webm"
        onTranscribe={onTranscribe}
        transcribeDisabled
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect(onTranscribe).not.toHaveBeenCalled();
  });
});
