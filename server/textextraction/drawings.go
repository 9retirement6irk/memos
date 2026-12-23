package textextraction

import (
	"cmp"
	"context"
	"encoding/json"
	"hash/fnv"
	"log/slog"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/pkg/errors"

	"github.com/usememos/memos/core/memopayload"
	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

// Drawings are read on the server, so it doesn't matter what saved one: the
// browser, GZreader on a Kindle, or anything else that talks to the API. While
// an admin has "Read drawings as they're saved" on, RunDrawings looks each
// minute at the drawings that were saved since it last looked: the store says
// which attachments were created or changed (NoteAttachment). One that is new
// or whose file changed is read once it has been left alone for a few minutes,
// and its text goes into its memo as the drawing's section, in place of the
// section it had. While nothing is saved and nothing waits, the job does
// nothing. Every drawing is looked at once when the server starts, when
// reading is turned on and when someone asks for their older drawings.
//
// What has been read is kept per user (store.UserRecordDrawingText), by
// attachment and the version of its file. Replacing a drawing's file keeps its
// attachment and its updated time, and putting a memo's attachments in order
// changes that time, so the version is made from where the file is stored and
// its size.

const (
	drawingSuffix = ".canvas.png"
	// drawingScanEvery is how often the changed drawings are looked at.
	drawingScanEvery = time.Minute
	// drawingQuiet is how long a drawing is left alone after it was last seen
	// to change, so one being worked on page by page is read once.
	drawingQuiet = 3 * time.Minute
	// drawingRetryAfter is how long a failed reading waits, times the tries so far.
	drawingRetryAfter = 10 * time.Minute
	// maxDrawingTries is how often one version of a drawing is tried.
	maxDrawingTries = 3
	// maxReadsPerScan keeps one scan short; the hourly limit bounds each user.
	maxReadsPerScan = 3
	// maxDrawingTextRunes bounds what one drawing adds to its memo.
	maxDrawingTextRunes = 20000
)

// pdfMarkup matches the writing on a PDF's page, "<name>.pdf.p<page>.canvas.png":
// it belongs to the PDF, which has its own text, and is not read.
var pdfMarkup = regexp.MustCompile(`(?i)\.pdf\.p[1-9][0-9]{0,4}\.canvas\.png$`)

// drawingEntry is what is known of one drawing.
type drawingEntry struct {
	// Filename is the name to look for in the memo. The editor gives the
	// same attachment a new name on each save, so keep this one until the
	// new reading has replaced the old section.
	Filename string `json:"f,omitempty"`
	// Version is the file that was read, or, with Unread, the file the
	// drawing had when it was first seen.
	Version string `json:"v,omitempty"`
	// Unread marks a drawing from before reading was on: it is read only when
	// its owner asks for their older drawings.
	Unread bool `json:"u,omitempty"`
	// Waiting is a newer file that is still to be read, first seen (or last
	// tried) at Since, and tried Tries times.
	Waiting string `json:"p,omitempty"`
	Since   int64  `json:"t,omitempty"`
	Tries   int    `json:"n,omitempty"`
}

// drawingRecord is one user's record.
type drawingRecord struct {
	// Older is set when the user asked for their older drawings to be read.
	Older    bool                     `json:"older,omitempty"`
	Drawings map[string]*drawingEntry `json:"drawings,omitempty"`
}

// DrawingsResponse tells a user how the reading of their drawings stands.
type DrawingsResponse struct {
	// Older is whether they asked for their older drawings to be read.
	Older bool `json:"older"`
	// Pending is how many of their drawings are still to be read.
	Pending int `json:"pending"`
}

func isDrawing(attachment *store.Attachment) bool {
	return attachment.MemoID != nil && attachment.Type == "image/png" &&
		strings.HasSuffix(strings.ToLower(attachment.Filename), drawingSuffix) && !pdfMarkup.MatchString(attachment.Filename)
}

// drawingVersion names the file an attachment holds now.
func drawingVersion(attachment *store.Attachment) string {
	hash := fnv.New64a()
	_, _ = hash.Write([]byte(attachment.Reference + "|" + strconv.FormatInt(attachment.Size, 10)))
	return strconv.FormatUint(hash.Sum64(), 36)
}

// wanted reports whether the entry's drawing is still to be read.
func (e *drawingEntry) wanted(older bool) bool {
	if e.Waiting != "" {
		return e.Tries < maxDrawingTries
	}
	return e.Unread && older
}

// ready reports whether the drawing's turn has come.
func (e *drawingEntry) ready(older bool, now int64) bool {
	if !e.wanted(older) {
		return false
	}
	if e.Waiting == "" {
		return true
	}
	wait := drawingQuiet
	if e.Tries > 0 {
		wait = time.Duration(e.Tries) * drawingRetryAfter
	}
	return now >= e.Since+int64(wait/time.Second)
}

// note brings the user's record up to date with these drawings of theirs. A
// drawing from before since is taken as it is; a newer or changed one waits
// to be read. When the drawings are all the user has (complete), the ones
// that are gone are forgotten.
func (r *drawingRecord) note(drawings []*store.Attachment, since, now int64, complete bool) {
	seen := make(map[string]*drawingEntry, max(len(drawings), len(r.Drawings)))
	if !complete {
		maps.Copy(seen, r.Drawings)
	}
	for _, drawing := range drawings {
		version := drawingVersion(drawing)
		entry := r.Drawings[drawing.UID]
		switch {
		case entry == nil && drawing.CreatedTs < since:
			entry = &drawingEntry{Version: version, Unread: true}
		case entry == nil:
			entry = &drawingEntry{Waiting: version, Since: now}
		case entry.Version == version:
			// Back to the file that was read, or never changed.
			entry.Waiting, entry.Since, entry.Tries = "", 0, 0
		case entry.Waiting != version:
			entry.Waiting, entry.Since, entry.Tries = version, now, 0
		default:
		}
		// Seed new drawings and records saved before we kept filenames.
		if entry.Filename == "" {
			entry.Filename = drawing.Filename
		}
		seen[drawing.UID] = entry
	}
	r.Drawings = seen
}

func (r *drawingRecord) pending() int {
	count := 0
	for _, entry := range r.Drawings {
		if entry.wanted(r.Older) {
			count++
		}
	}
	return count
}

func (s *Service) clock() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

// RunDrawings reads drawings until ctx ends.
func (s *Service) RunDrawings(ctx context.Context) {
	ticker := time.NewTicker(drawingScanEvery)
	defer ticker.Stop()
	for {
		if err := s.ReadDueDrawings(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("failed to read drawings", slog.String("error", err.Error()))
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// NoteAttachment marks an attachment as created or changed, to be looked at
// by the next scan.
func (s *Service) NoteAttachment(attachmentID int32) {
	s.changedMu.Lock()
	defer s.changedMu.Unlock()
	if s.changed == nil {
		s.changed = map[int32]struct{}{}
	}
	s.changed[attachmentID] = struct{}{}
}

// lookAtAllDrawings has the next scan look at every drawing.
func (s *Service) lookAtAllDrawings() {
	s.changedMu.Lock()
	defer s.changedMu.Unlock()
	s.rescan = true
}

// takeChanged returns what the next scan is to look at, and clears it:
// everything, or the attachments with these IDs.
func (s *Service) takeChanged() (all bool, ids []int32) {
	s.changedMu.Lock()
	defer s.changedMu.Unlock()
	all = s.rescan || !s.scanned
	ids = make([]int32, 0, len(s.changed))
	for id := range s.changed {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	s.rescan, s.scanned, s.changed = false, true, nil
	return all, ids
}

// changedDrawings lists the drawings a scan is to look at.
func (s *Service) changedDrawings(ctx context.Context, all bool, ids []int32) ([]*store.Attachment, error) {
	if all {
		search := drawingSuffix
		return s.Store.ListAttachments(ctx, &store.FindAttachment{FilenameSearch: &search, HasRelatedMemo: true, SkipDefaultLimit: true})
	}
	attachments := make([]*store.Attachment, 0, len(ids))
	for _, id := range ids {
		attachment, err := s.Store.GetAttachment(ctx, &store.FindAttachment{ID: &id})
		if err != nil {
			return nil, err
		}
		// Deleted since it changed.
		if attachment != nil {
			attachments = append(attachments, attachment)
		}
	}
	return attachments, nil
}

// ReadDueDrawings looks at the drawings saved since it last ran, and those
// still waiting, and reads a few that are due.
func (s *Service) ReadDueDrawings(ctx context.Context) error {
	if s.ReadBlob == nil || s.Markdown == nil {
		return nil
	}
	settings, err := s.Load(ctx)
	if err != nil {
		return err
	}
	if !settings.ReadDrawings {
		return nil
	}
	read, err := s.readerFor(ctx, settings)
	if err != nil || read == nil {
		return err
	}
	now := s.clock().Unix()
	if settings.ReadDrawingsSince == 0 {
		// Turned on before the server did the reading: start from now, so the
		// drawings there already aren't all sent to the AI at once.
		settings.ReadDrawingsSince = now
		if err := s.save(ctx, settings); err != nil {
			return err
		}
	}

	all, ids := s.takeChanged()
	if !all && len(ids) == 0 {
		return nil
	}
	attachments, err := s.changedDrawings(ctx, all, ids)
	if err != nil {
		// Nothing was looked at: look at everything next time.
		s.lookAtAllDrawings()
		return errors.Wrap(err, "failed to list drawings")
	}
	byUser := map[int32][]*store.Attachment{}
	for _, attachment := range attachments {
		if isDrawing(attachment) {
			byUser[attachment.CreatorID] = append(byUser[attachment.CreatorID], attachment)
		}
	}
	users := make([]int32, 0, len(byUser))
	for userID := range byUser {
		users = append(users, userID)
	}
	slices.Sort(users)

	budget := maxReadsPerScan
	for _, userID := range users {
		select {
		case <-ctx.Done():
			// Shutting down: the rest waits for the next start.
			return nil
		default:
		}
		if err := s.readUserDrawings(ctx, userID, byUser[userID], settings.ReadDrawingsSince, all, read, &budget); err != nil {
			// What was not looked at is looked at again.
			for _, drawing := range byUser[userID] {
				s.NoteAttachment(drawing.ID)
			}
			slog.Warn("failed to read a user's drawings", slog.Int("userID", int(userID)), slog.String("error", err.Error()))
		}
	}
	return nil
}

func (s *Service) readUserDrawings(ctx context.Context, userID int32, drawings []*store.Attachment, since int64, complete bool, read reader, budget *int) error {
	record := &drawingRecord{}
	if _, err := s.Store.GetUserRecord(ctx, store.UserRecordDrawingText, userID, record); err != nil {
		return err
	}
	before, _ := json.Marshal(record)
	now := s.clock().Unix()
	record.note(drawings, since, now, complete)

	// Changed drawings first, then older ones, each oldest first.
	slices.SortStableFunc(drawings, func(a, b *store.Attachment) int {
		first, second := record.Drawings[a.UID].Waiting != "", record.Drawings[b.UID].Waiting != ""
		if first != second {
			if first {
				return -1
			}
			return 1
		}
		return cmp.Compare(a.ID, b.ID)
	})
	var failure error
	for _, drawing := range drawings {
		entry := record.Drawings[drawing.UID]
		if !entry.ready(record.Older, now) {
			continue
		}
		if *budget <= 0 || ctx.Err() != nil {
			break
		}
		outcome, err := s.readDrawing(ctx, userID, drawing, entry, read, budget)
		if err != nil && failure == nil {
			failure = err
		}
		if outcome == drawingLimited {
			break
		}
		switch outcome {
		case drawingDone:
			*entry = drawingEntry{Filename: drawing.Filename, Version: drawingVersion(drawing)}
		case drawingGaveUp:
			*entry = drawingEntry{Filename: entry.Filename, Waiting: drawingVersion(drawing), Since: now, Tries: maxDrawingTries}
		default:
			// An older drawing now waits like a changed one, to be tried again.
			entry.Unread = false
			entry.Waiting, entry.Since, entry.Tries = drawingVersion(drawing), now, entry.Tries+1
			if entry.Version == entry.Waiting {
				entry.Version = ""
			}
		}
	}
	if after, _ := json.Marshal(record); string(after) != string(before) && ctx.Err() == nil {
		if err := s.saveDrawings(ctx, userID, record); err != nil {
			return err
		}
	}
	// A drawing that still waits is looked at again next time.
	for _, drawing := range drawings {
		if record.Drawings[drawing.UID].wanted(record.Older) {
			s.NoteAttachment(drawing.ID)
		}
	}
	if failure != nil {
		slog.Warn("failed to read a drawing", slog.Int("userID", int(userID)), slog.String("error", failure.Error()))
	}
	return nil
}

// saveDrawings saves what the job learned. The user may have asked for their
// older drawings meanwhile, which is kept.
func (s *Service) saveDrawings(ctx context.Context, userID int32, record *drawingRecord) error {
	s.drawingsMu.Lock()
	defer s.drawingsMu.Unlock()
	saved := &drawingRecord{}
	if _, err := s.Store.GetUserRecord(ctx, store.UserRecordDrawingText, userID, saved); err != nil {
		return err
	}
	record.Older = record.Older || saved.Older
	return s.Store.UpsertUserRecord(ctx, store.UserRecordDrawingText, userID, record)
}

type drawingOutcome int

const (
	// drawingDone: the memo holds the drawing's text, or the drawing has none.
	drawingDone drawingOutcome = iota
	// drawingFailed: try again later.
	drawingFailed
	// drawingGaveUp: this file can't be read; wait for the next one.
	drawingGaveUp
	// drawingLimited: the user's hourly limit is used up.
	drawingLimited
)

// readDrawing reads one drawing and puts its text in its memo.
func (s *Service) readDrawing(ctx context.Context, userID int32, drawing *store.Attachment, entry *drawingEntry, read reader, budget *int) (drawingOutcome, error) {
	memo, err := s.Store.GetMemo(ctx, &store.FindMemo{ID: drawing.MemoID})
	if err != nil {
		return drawingFailed, errors.Wrap(err, "failed to find the drawing's memo")
	}
	// Someone else's memo is not written to.
	if memo == nil || memo.CreatorID != userID {
		return drawingDone, nil
	}
	// An older drawing whose text the memo holds was read by hand, or by a
	// browser before the server did the reading.
	if entry.Waiting == "" && hasBlock(memo.Content, drawing.Filename) {
		return drawingDone, nil
	}

	file, err := s.ReadBlob(ctx, drawing)
	if err != nil {
		return drawingFailed, errors.Wrap(err, "failed to open a drawing")
	}
	picture, err := drawingPicture(file)
	if err != nil {
		return drawingGaveUp, nil //nolint:nilerr // Not a picture the AI can be sent; nothing to report.
	}

	key := strconv.Itoa(int(userID))
	if !s.limiter().Consume(rateLimitScope, key, 1).Allowed {
		return drawingLimited, nil
	}
	*budget--
	readCtx, cancel := context.WithTimeout(ctx, extractTimeout)
	defer cancel()
	result, err := read(readCtx, [][]byte{picture})
	if err != nil {
		// A failed call wasn't an extraction: give it back.
		s.limiter().Refund(rateLimitScope, key, 1)
		return drawingFailed, errors.New("the AI could not read a drawing: " + httpMessage(err))
	}
	text := strings.TrimSpace(result.Text)
	if utf8.RuneCountInString(text) > maxDrawingTextRunes {
		text = strings.TrimSpace(string([]rune(text)[:maxDrawingTextRunes]))
	}

	// The memo as it is now, so what was written while the AI read isn't lost.
	memo, err = s.Store.GetMemo(ctx, &store.FindMemo{ID: drawing.MemoID})
	if err != nil {
		return drawingFailed, errors.Wrap(err, "failed to find the drawing's memo")
	}
	if memo == nil || memo.CreatorID != userID {
		return drawingDone, nil
	}
	// Look for the previous section first. If it's gone, a section added
	// by hand while the drawing waited may already use the new filename.
	name := drawing.Filename
	if entry.Filename != "" && entry.Filename != name && hasBlock(memo.Content, entry.Filename) {
		name = entry.Filename
	}
	var content string
	if text == "" {
		content = removeBlock(memo.Content, name)
	} else {
		content = upsertBlock(memo.Content, name, textBlock(drawingTitlePrefix+drawing.Filename, text))
	}
	if content == memo.Content {
		return drawingDone, nil
	}
	memo.Content = content
	if err := memopayload.RebuildMemoPayload(ctx, memo, s.Markdown); err != nil {
		return drawingFailed, errors.Wrap(err, "failed to rebuild the memo")
	}
	updated := s.clock().Unix()
	if err := s.Store.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, Content: &memo.Content, Payload: memo.Payload, UpdatedTs: &updated}); err != nil {
		return drawingFailed, errors.Wrap(err, "failed to save the drawing's text")
	}
	if s.MemoChanged != nil {
		s.MemoChanged(memo.ID)
	}
	return drawingDone, nil
}

// httpMessage is the part of an error that is safe to log: the message made
// for the user, never the cause, which may quote the provider's answer.
func httpMessage(err error) string {
	var handled *httphandler.Error
	if errors.As(err, &handled) {
		return handled.Message
	}
	return "no answer"
}

// drawingsOf loads the user's record, brought up to date with their drawings.
func (s *Service) drawingsOf(ctx context.Context, userID int32) (*drawingRecord, error) {
	record := &drawingRecord{}
	if _, err := s.Store.GetUserRecord(ctx, store.UserRecordDrawingText, userID, record); err != nil {
		return nil, &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to read your drawings' record", Cause: err}
	}
	settings, err := s.Load(ctx)
	if err != nil {
		return nil, err
	}
	search := drawingSuffix
	attachments, err := s.Store.ListAttachments(ctx, &store.FindAttachment{CreatorID: &userID, FilenameSearch: &search, HasRelatedMemo: true, SkipDefaultLimit: true})
	if err != nil {
		return nil, &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to list your drawings", Cause: err}
	}
	drawings := make([]*store.Attachment, 0, len(attachments))
	for _, attachment := range attachments {
		if isDrawing(attachment) {
			drawings = append(drawings, attachment)
		}
	}
	now := s.clock().Unix()
	since := settings.ReadDrawingsSince
	if since == 0 {
		since = now
	}
	record.note(drawings, since, now, true)
	return record, nil
}

// askForOlder marks the user's record, leaving what the job keeps in it alone.
func (s *Service) askForOlder(ctx context.Context, userID int32) error {
	s.drawingsMu.Lock()
	defer s.drawingsMu.Unlock()
	record := &drawingRecord{}
	if _, err := s.Store.GetUserRecord(ctx, store.UserRecordDrawingText, userID, record); err != nil {
		return err
	}
	if record.Older {
		return nil
	}
	record.Older = true
	return s.Store.UpsertUserRecord(ctx, store.UserRecordDrawingText, userID, record)
}

func (s *Service) getDrawings(w http.ResponseWriter, r *http.Request) error {
	user, err := s.user(r)
	if err != nil {
		return err
	}
	record, err := s.drawingsOf(r.Context(), user.ID)
	if err != nil {
		return err
	}
	return httphandler.JSON(w, http.StatusOK, DrawingsResponse{Older: record.Older, Pending: record.pending()})
}

// readOlder has the server read the user's drawings from before reading was on.
func (s *Service) readOlder(w http.ResponseWriter, r *http.Request) error {
	// Each reading is paid for with the instance's key, so another site must
	// not be able to start them with the session cookie alone.
	if auth.ExtractBearerToken(r.Header.Get("Authorization")) == "" {
		return &httphandler.Error{Code: http.StatusUnauthorized, Message: "sign in to read text from files"}
	}
	user, err := s.user(r)
	if err != nil {
		return err
	}
	settings, err := s.Load(r.Context())
	if err != nil {
		return err
	}
	read, err := s.readerFor(r.Context(), settings)
	if err != nil {
		return err
	}
	if read == nil || !settings.ReadDrawings {
		return &httphandler.Error{Code: http.StatusConflict, Message: "reading drawings is turned off; an admin can turn it on in Settings > AI"}
	}
	if err := s.askForOlder(r.Context(), user.ID); err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to save your drawings' record", Cause: err}
	}
	s.lookAtAllDrawings()
	record, err := s.drawingsOf(r.Context(), user.ID)
	if err != nil {
		return err
	}
	return httphandler.JSON(w, http.StatusOK, DrawingsResponse{Older: true, Pending: record.pending()})
}
