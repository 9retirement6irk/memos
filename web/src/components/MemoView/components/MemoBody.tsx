import { Button } from "@usememos/ui";
import { EyeIcon } from "lucide-react";
import { useMemo } from "react";
import ClampedSection from "@/components/ClampedSection";
import FlashcardDeckView from "@/components/Flashcards/FlashcardDeckView";
import { JournalStatePanel } from "@/components/Journal/JournalStatePanel";
import { MemoEditor } from "@/components/MemoEditor/MemoEditor";
import { useTagNavigation } from "@/components/MemoEditor/view/useTagNavigation";
import { AttachmentGallery, MemoMetadataRows, PdfAttachment } from "@/components/MemoMetadata";
import { isInlinePdf, separateAttachments } from "@/components/MemoMetadata/Attachment/attachmentHelpers";
import { isReferenceRelation } from "@/components/MemoMetadata/Relation/relationHelpers";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useJournalSettings } from "@/hooks/useJournalQueries";
import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { flashcardDeck } from "@/lib/flashcards";
import { type EntryGoal, entryExtras, hiddenJournalLines, toggleGoal } from "@/lib/journal/extras";
import { emptyMind } from "@/lib/journal/mood";
import { type JournalState, journalState } from "@/lib/journal/state";
import { isPdfMarkup } from "@/lib/pdfMarkup";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { filterInlineManagedAttachments } from "@/utils/managed-attachment";
import { canManageMemo } from "@/utils/user";
import { MemoReactionListView } from "../../MemoReactionListView";
import { useMemoHandlers } from "../hooks";
import { useMemoViewContext } from "../MemoViewContext";
import type { MemoBodyProps } from "../types";
import { CreatorDisplay } from "./MemoHeader";

const BlurOverlay: React.FC<{ onClick?: () => void }> = ({ onClick }) => {
  const t = useTranslate();
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center">
      <Button type="button" variant="neutral" size="sm" onClick={onClick} icon={<EyeIcon />}>
        {t("memo.click-to-show-sensitive-content")}
      </Button>
    </div>
  );
};

const MemoBody: React.FC<MemoBodyProps> = ({ compact, showCreator }) => {
  const {
    memo,
    creator,
    parentPage,
    showBlurredContent,
    blurred,
    readonly,
    isEditing,
    openEditor,
    closeEditor,
    onEditorFocusModeChange,
    openPreview,
    toggleBlurVisibility,
  } = useMemoViewContext();

  const { handleMemoContentClick, handleMemoContentDoubleClick } = useMemoHandlers({ readonly, openEditor, openPreview });

  const referencedMemos = memo.relations.filter(isReferenceRelation);
  const hasText = memo.content.trim() !== "";
  const currentUser = useCurrentUser();
  // Memoized so AttachmentListView's own useMemo chain keeps its cache across body renders.
  const attachmentOnlyItems = useMemo(
    () => filterInlineManagedAttachments(memo.content, memo.attachments),
    [memo.content, memo.attachments],
  );
  const { visual: allVisual, audio, docs } = useMemo(() => separateAttachments(attachmentOnlyItems), [attachmentOnlyItems]);
  // PDFs this instance serves show their pages in the memo; other files stay rows.
  const pdfs = useMemo(() => docs.filter(isInlinePdf), [docs]);
  // Writing on a PDF shows over its pages, not again as images.
  const visual = useMemo(() => allVisual.filter((attachment) => !isPdfMarkup(attachment, pdfs)), [allVisual, pdfs]);
  const otherDocs = useMemo(() => docs.filter((attachment) => !isInlinePdf(attachment)), [docs]);
  // A journal entry's mood, feelings and activities show as a panel at its foot, in place of
  // the line of tags that records them.
  const { settings: journalSettings } = useJournalSettings();
  const t = useTranslate();
  const tagState = useMemo(() => journalState(memo.tags, journalSettings), [memo.tags, journalSettings]);
  // Its daily goals and weather are text, which the panel draws as chips and the text then hides.
  const extras = useMemo(
    () => entryExtras(memo.content, journalSettings.goals, (kind) => t(`journal.weather.${kind}` as never)),
    [memo.content, journalSettings.goals, t],
  );
  const hasExtras = Boolean(extras.weather) || extras.goals.length > 0;
  const journalLines = useMemo(() => hiddenJournalLines(extras), [extras]);
  const state: JournalState | null =
    tagState ?? (hasExtras ? { mind: emptyMind(), feelings: [], impacts: [], activities: [], goals: [], shownTags: [] } : null);
  const { mutate: updateMemo } = useUpdateMemo(memo.name);
  const handleGoalToggle = (goal: EntryGoal) => {
    const content = toggleGoal(memo.content, goal);
    if (content !== undefined) updateMemo({ update: { name: memo.name, content }, updateMask: ["content", "update_time"] });
  };
  const navigateToTag = useTagNavigation(parentPage);
  // A memo tagged #flashcards draws its cards as a deck, below the rest of its text.
  const deck = useMemo(() => flashcardDeck(memo.content, memo.tags), [memo.content, memo.tags]);

  // Editing takes the body's place inside the card's own frame: the session brings its
  // attachments, metadata and toolbar, so the read-only rows and reactions step aside.
  // Its timestamp row stands in for the header, leading with the creator when the
  // header would have shown one.
  if (isEditing) {
    return (
      <div data-slot="memo-body" className="w-full">
        <MemoEditor
          mode="edit"
          name={memo.name}
          frameless
          timestampLead={showCreator && creator ? <CreatorDisplay creator={creator} /> : undefined}
          autoFocus
          onConfirm={closeEditor}
          onCancel={closeEditor}
          onFocusModeChange={onEditorFocusModeChange}
        />
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col justify-start items-start gap-2">
      <div data-slot="memo-body" className="relative w-full">
        <div
          className={cn(
            "w-full flex flex-col justify-start items-start gap-2",
            blurred && !showBlurredContent && "blur-lg transition-all duration-200",
          )}
        >
          {/* Compact bounds the whole body — attachments included — behind one Show more.
              Reactions stay outside so they never hide under the fade. */}
          <ClampedSection enabled={Boolean(compact)}>
            {/* A memo of attachments alone has no text: an empty editor would still take a line and a gap. */}
            {hasText && (!deck || deck.rest !== "") && (
              <MemoEditor
                name={memo.name}
                parentPage={parentPage}
                compact={Boolean(compact)}
                journalTags={state?.shownTags}
                journalLines={journalLines}
                // The view's own attachments: on a share link's page their links carry the share token.
                attachments={memo.attachments}
                content={deck?.rest}
                onClick={handleMemoContentClick}
                onDoubleClick={handleMemoContentDoubleClick}
              />
            )}
            {deck && <FlashcardDeckView memoName={memo.name} cards={deck.cards} />}
            {state && (
              <JournalStatePanel
                state={state}
                goals={extras.goals}
                weather={extras.weather}
                onGoalToggle={!readonly && canManageMemo(memo, currentUser) ? handleGoalToggle : undefined}
                onTagClick={navigateToTag}
              />
            )}
            <AttachmentGallery
              visual={visual}
              onImagePreview={openPreview}
              drawings={{ memo, canEdit: !readonly && canManageMemo(memo, currentUser) }}
            />
            {pdfs.map((attachment) => (
              <PdfAttachment
                key={attachment.name}
                attachment={attachment}
                memoName={memo.name}
                memo={memo}
                canEdit={!readonly && canManageMemo(memo, currentUser)}
              />
            ))}
            <MemoMetadataRows
              audio={audio}
              docs={otherDocs}
              relations={referencedMemos}
              currentMemoName={memo.name}
              parentPage={parentPage}
              location={memo.location}
            />
          </ClampedSection>
        </div>

        {blurred && !showBlurredContent && <BlurOverlay onClick={toggleBlurVisibility} />}
      </div>

      <MemoReactionListView memo={memo} reactions={memo.reactions} />
    </div>
  );
};

export default MemoBody;
