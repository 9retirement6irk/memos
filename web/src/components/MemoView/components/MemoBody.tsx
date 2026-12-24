import { useMemo } from "react";
import ClampedSection from "@/components/ClampedSection";
import FlashcardDeckView from "@/components/Flashcards/FlashcardDeckView";
import { JournalStatePanel } from "@/components/Journal/JournalStatePanel";
import { MemoEditor } from "@/components/MemoEditor/MemoEditor";
import { useTagNavigation } from "@/components/MemoEditor/view/useTagNavigation";
import { AttachmentGallery, MemoMetadataRows, PdfAttachment } from "@/components/MemoMetadata";
import { isInlinePdf, separateAttachments } from "@/components/MemoMetadata/Attachment/attachmentHelpers";
import { useInstance } from "@/contexts/InstanceContext";
import { useJournalSettings } from "@/hooks/useJournalQueries";
import { flashcardDeck } from "@/lib/flashcards";
import { journalState } from "@/lib/journal/state";
import { isPdfMarkup } from "@/lib/pdfMarkup";
import { filterInlineManagedAttachments } from "@/utils/managed-attachment";
import { isCreatorOrInstanceAdmin } from "@/utils/user";
import { MemoReactionListView } from "../../MemoReactionListView";
import { useMemoHandlers } from "../hooks";
import { useMemoTranscription } from "../hooks/useMemoTranscription";
import { useMemoViewContext } from "../MemoViewContext";
import type { MemoBodyProps } from "../types";
import { CreatorDisplay } from "./MemoHeader";
import SpoilerOverlay from "./SpoilerOverlay";
import "./MemoBody.css";

const MemoBody: React.FC<MemoBodyProps> = ({ compact, showCreator, editorOpen }) => {
  const { memo, creator, isEditing, closeEditor, onEditorFocusModeChange } = useMemoViewContext();
  // Keep the request alive while the editor replaces the reading view.
  const transcription = useMemoTranscription(memo.name);

  return (
    <>
      {!isEditing && <ReadingBody compact={compact} transcription={transcription} />}
      {editorOpen && (
        <div data-slot="memo-body" className="w-full empty:hidden">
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
      )}
    </>
  );
};

const ReadingBody = ({ compact, transcription }: { compact?: boolean; transcription: ReturnType<typeof useMemoTranscription> }) => {
  const { memo, currentUser, parentPage, blur, readonly, isArchived, openEditor, openPreview } = useMemoViewContext();

  // An archived memo is read-only until it is restored, even for its creator or an instance admin.
  const bodyReadonly = readonly || isArchived;

  const { handleMemoContentClick, handleMemoContentDoubleClick } = useMemoHandlers({
    readonly: bodyReadonly,
    openEditor,
    openPreview,
  });

  const hasText = memo.content.trim() !== "";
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
  const state = useMemo(() => journalState(memo.tags, journalSettings), [memo.tags, journalSettings]);
  const navigateToTag = useTagNavigation(parentPage);
  // A recording already on the memo can be transcribed into it, by whoever may edit the memo.
  const { profile } = useInstance();
  const canTranscribe = Boolean(profile.aiFeatures?.transcription) && !bodyReadonly && isCreatorOrInstanceAdmin(memo, currentUser);
  // A memo tagged #flashcards draws its cards as a deck, below the rest of its text.
  const deck = useMemo(() => flashcardDeck(memo.content, memo.tags), [memo.content, memo.tags]);

  return (
    <div data-slot="memo-stack" className="w-full flex flex-col items-start gap-2">
      <div data-slot="memo-body" inert={blur.hidden} className="w-full flex flex-col justify-start items-start gap-2">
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
              // The view's own attachments: on a share link's page their links carry the share token.
              attachments={memo.attachments}
              content={deck?.rest}
              onClick={handleMemoContentClick}
              onDoubleClick={handleMemoContentDoubleClick}
            />
          )}
          {deck && <FlashcardDeckView memoName={memo.name} cards={deck.cards} />}
          {state && <JournalStatePanel state={state} onTagClick={navigateToTag} />}
          <AttachmentGallery
            visual={visual}
            onImagePreview={openPreview}
            drawings={{ memo, canEdit: !bodyReadonly && isCreatorOrInstanceAdmin(memo, currentUser) }}
          />
          {pdfs.map((attachment) => (
            <PdfAttachment
              key={attachment.name}
              attachment={attachment}
              memoName={memo.name}
              memo={memo}
              canEdit={!bodyReadonly && isCreatorOrInstanceAdmin(memo, currentUser)}
            />
          ))}
          <MemoMetadataRows
            audio={audio}
            docs={otherDocs}
            relations={memo.relations}
            currentMemoName={memo.name}
            parentPage={parentPage}
            location={memo.location}
            transcription={canTranscribe ? transcription : undefined}
          />
          {blur.hidden && <SpoilerOverlay />}
        </ClampedSection>
      </div>

      {memo.reactions.length > 0 && <MemoReactionListView memo={memo} />}
    </div>
  );
};

export default MemoBody;
