import { InfoIcon, LightbulbIcon, type LucideIcon, MessageSquareWarningIcon, OctagonAlertIcon, TriangleAlertIcon } from "lucide-react";
import type { CalloutKind } from "@/lib/flashcards";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";

/** Each callout kind's icon and colour, as the memo's own callouts draw them (lib/memo-markdown). */
const KINDS: Record<CalloutKind, { icon: LucideIcon; color: string }> = {
  note: { icon: InfoIcon, color: "var(--mu-accent)" },
  tip: { icon: LightbulbIcon, color: "var(--mu-success)" },
  important: { icon: MessageSquareWarningIcon, color: "var(--mu-accent)" },
  warning: { icon: TriangleAlertIcon, color: "var(--mu-warning)" },
  caution: { icon: OctagonAlertIcon, color: "var(--mu-danger)" },
};

interface Props {
  note: string;
  kind?: CalloutKind;
  className?: string;
}

/**
 * A card's note drawn as a callout, the way the memo shows `> [!NOTE]`: a tinted panel with the
 * kind's icon. A note written as plain paragraphs, with no callout, looks like a NOTE.
 */
const FlashcardNote = ({ note, kind = "note", className }: Props) => {
  const t = useTranslate();
  const { icon: Icon, color } = KINDS[kind] ?? KINDS.note;
  return (
    // A span, so it can sit inside the deck's card, which is a button.
    <span
      data-flashcard-note={kind}
      className={cn("flex w-full gap-2.5 rounded-mu-md px-3 py-2.5 text-left mu-body text-mu-text", className)}
      style={{ backgroundColor: `color-mix(in srgb, ${color} 14%, var(--mu-surface))` }}
    >
      <Icon className="mt-1 mu-icon shrink-0" style={{ color }} aria-hidden="true" />
      <span className="sr-only">{t("flashcards.note")}: </span>
      <span className="min-w-0 flex-1 whitespace-pre-line break-words">{note}</span>
    </span>
  );
};

export default FlashcardNote;
