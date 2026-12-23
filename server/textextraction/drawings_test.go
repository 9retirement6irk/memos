package textextraction

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/ratelimit"
	"github.com/usememos/memos/markdown"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

// drawingEnv is a test environment whose service reads drawings, with a clock
// the test moves.
type drawingEnv struct {
	*testEnv
	fake *fakeAI

	mu      sync.Mutex
	now     time.Time
	changed []int32
}

func newDrawingEnv(ctx context.Context, t *testing.T) *drawingEnv {
	t.Helper()
	fake := newFakeAI(t)
	env := &drawingEnv{testEnv: newTestEnv(ctx, t, fake.server), fake: fake, now: time.Now()}
	file := drawingFile(t, 40, 20)
	env.service.ReadBlob = func(context.Context, *store.Attachment) ([]byte, error) { return file, nil }
	env.service.Markdown = markdown.NewService(markdown.WithTagExtension())
	env.service.MemoChanged = func(memoID int32) {
		env.mu.Lock()
		defer env.mu.Unlock()
		env.changed = append(env.changed, memoID)
	}
	env.store.WatchAttachments(env.service.NoteAttachment)
	env.service.Now = func() time.Time {
		env.mu.Lock()
		defer env.mu.Unlock()
		return env.now
	}
	return env
}

// later moves the clock on.
func (e *drawingEnv) later(by time.Duration) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.now = e.now.Add(by)
}

// turnOn chooses Claude and has drawings read as they're saved.
func (e *drawingEnv) turnOn(ctx context.Context, t *testing.T) {
	t.Helper()
	setProviders(ctx, t, e.testEnv, &storepb.AIProviderConfig{Id: "claude-1", Title: "Claude", Type: storepb.AIProviderType_ANTHROPIC, Endpoint: e.fake.server.URL, ApiKey: goodKey})
	response := decode(t, e.do(http.MethodPut, "/api/text-extraction/settings", `{"providerId":"claude-1","readDrawings":true}`, e.admin))
	require.True(t, response.ReadDrawings)
}

// scan looks at the drawings once and returns how many the AI has been sent so far.
func (e *drawingEnv) scan(ctx context.Context, t *testing.T) int {
	t.Helper()
	require.NoError(t, e.service.ReadDueDrawings(ctx))
	return e.fake.count()
}

// newDrawing adds a memo of the user's with one drawing, and returns both.
func (e *drawingEnv) newDrawing(ctx context.Context, t *testing.T, creatorID int32, uid, filename, content string) (*store.Memo, *store.Attachment) {
	t.Helper()
	memo, err := e.store.CreateMemo(ctx, &store.Memo{UID: uid + "-memo", CreatorID: creatorID, Content: content, Visibility: store.Private})
	require.NoError(t, err)
	attachment, err := e.store.CreateAttachment(ctx, &store.Attachment{
		UID: uid, CreatorID: creatorID, Filename: filename, Type: "image/png", Size: 100, MemoID: &memo.ID,
		StorageType: storepb.AttachmentStorageType_LOCAL, Reference: "assets/" + uid + "-1.png", Payload: &storepb.AttachmentPayload{},
	})
	require.NoError(t, err)
	return memo, attachment
}

// replace gives the drawing a new file, as editing it does: the attachment and
// its times stay.
func (e *drawingEnv) replace(ctx context.Context, t *testing.T, drawing *store.Attachment, filename, reference string) {
	t.Helper()
	require.NoError(t, e.store.UpdateAttachment(ctx, &store.UpdateAttachment{
		ID: drawing.ID, Filename: &filename,
		Content: &store.AttachmentContent{Type: "image/png", Size: 100, StorageType: storepb.AttachmentStorageType_LOCAL, Reference: reference},
	}))
}

func (e *drawingEnv) content(ctx context.Context, t *testing.T, memo *store.Memo) string {
	t.Helper()
	found, err := e.store.GetMemo(ctx, &store.FindMemo{ID: &memo.ID})
	require.NoError(t, err)
	require.NotNil(t, found)
	return found.Content
}

func (e *drawingEnv) drawings(t *testing.T, token string) DrawingsResponse {
	t.Helper()
	recorder := e.do(http.MethodGet, "/api/text-extraction/drawings", "", token)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	response := DrawingsResponse{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	return response
}

func TestNewDrawingIsReadOnceItIsLeftAlone(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.turnOn(ctx, t)
	// The first scan looks at everything; from then on, only at what is saved.
	require.Equal(t, 0, env.scan(ctx, t))
	env.later(time.Second)
	memo, drawing := env.newDrawing(ctx, t, env.userID, "d1", "page.canvas.png", "Shopping #list")
	// Not drawings: a photo, and the writing on a PDF's page.
	env.newDrawing(ctx, t, env.userID, "d2", "photo.png", "A photo")
	env.newDrawing(ctx, t, env.userID, "d3", "scan.pdf.p2.canvas.png", "A PDF")

	require.Equal(t, 0, env.scan(ctx, t))
	require.Equal(t, 1, env.drawings(t, env.user).Pending)
	require.Equal(t, 0, env.drawings(t, env.admin).Pending)
	env.later(2 * time.Minute)
	require.Equal(t, 0, env.scan(ctx, t))
	env.later(2 * time.Minute)
	require.Equal(t, 1, env.scan(ctx, t))

	require.Equal(t, "Shopping #list\n\n"+textBlock("Text from page.canvas.png", "Text from Claude")+"\n", env.content(ctx, t, memo))
	require.Equal(t, []string{"image/jpeg"}, env.fake.last(t).mediaTypes)
	require.Equal(t, []int32{memo.ID}, env.changed)
	found, err := env.store.GetMemo(ctx, &store.FindMemo{ID: &memo.ID})
	require.NoError(t, err)
	require.Equal(t, []string{"list"}, found.Payload.GetTags())
	require.Equal(t, 0, env.drawings(t, env.user).Pending)

	// It is not read again, and nothing is left to look at.
	env.later(time.Hour)
	require.Equal(t, 1, env.scan(ctx, t))
	all, ids := env.service.takeChanged()
	require.False(t, all)
	require.Empty(t, ids)

	// Saving the memo's attachments in another order isn't a new file.
	stamp := env.service.clock().Unix()
	require.NoError(t, env.store.UpdateAttachment(ctx, &store.UpdateAttachment{ID: drawing.ID, UpdatedTs: &stamp}))
	require.Equal(t, 1, env.scan(ctx, t))
	env.later(time.Hour)
	require.Equal(t, 1, env.scan(ctx, t))
	_, ids = env.service.takeChanged()
	require.Empty(t, ids)
}

func TestChangedDrawingHasItsTextReplaced(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.turnOn(ctx, t)
	env.later(time.Second)
	memo, drawing := env.newDrawing(ctx, t, env.userID, "d1", "page.canvas.png", "Typed")
	env.scan(ctx, t)
	env.later(4 * time.Minute)
	require.Equal(t, 1, env.scan(ctx, t))

	// Edited on another device: the same attachment, a new file.
	env.fake.reads("Second reading")
	env.replace(ctx, t, drawing, drawing.Filename, "assets/d1-2.png")
	require.Equal(t, 1, env.scan(ctx, t))
	// Edited again before it settled: the wait starts over.
	env.later(2 * time.Minute)
	env.replace(ctx, t, drawing, drawing.Filename, "assets/d1-3.png")
	require.Equal(t, 1, env.scan(ctx, t))
	env.later(2 * time.Minute)
	require.Equal(t, 1, env.scan(ctx, t))
	env.later(2 * time.Minute)
	require.Equal(t, 2, env.scan(ctx, t))

	require.Equal(t, "Typed\n\n"+textBlock("Text from page.canvas.png", "Second reading")+"\n", env.content(ctx, t, memo))
}

func TestRenamedDrawingReplacesItsSectionAfterRetry(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.turnOn(ctx, t)
	memo, drawing := env.newDrawing(ctx, t, env.userID, "d1", "drawing-20260101-120000.canvas.png", "Typed")
	env.scan(ctx, t)
	env.later(drawingQuiet)
	require.Equal(t, 1, env.scan(ctx, t))

	// Another page and typed notes follow the first page's text.
	tail := "\n\n" + textBlock("Text aus other.canvas.png", "Another page") + "\n\nMore notes\n"
	content := "Typed\n\n" + textBlock("Text from "+drawing.Filename, "Text from Claude") + tail
	require.NoError(t, env.store.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, Content: &content}))

	// The editor gives the same attachment a new filename on every save.
	edit := func(filename string) {
		t.Helper()
		env.replace(ctx, t, drawing, filename, "assets/"+filename)
		env.scan(ctx, t)
		env.later(drawingQuiet)
	}
	edit("drawing-20260101-121000.canvas.png")
	edit("drawing-20260101-121100.canvas.png")
	env.fake.failNext(http.StatusInternalServerError)
	require.Equal(t, 2, env.scan(ctx, t))
	require.Equal(t, content, env.content(ctx, t, memo))

	env.later(drawingRetryAfter)
	env.fake.reads("Revised")
	require.Equal(t, 3, env.scan(ctx, t))
	require.Equal(t, "Typed\n\n"+textBlock("Text from drawing-20260101-121100.canvas.png", "Revised")+tail, env.content(ctx, t, memo))

	// Erasing the writing removes just that page's section, under its last name.
	edit("drawing-20260101-123000.canvas.png")
	env.fake.reads(NoText)
	require.Equal(t, 4, env.scan(ctx, t))
	require.Equal(t, "Typed"+tail, env.content(ctx, t, memo))
}

func TestExistingDrawingRecordLearnsFilenameWithoutRereading(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.turnOn(ctx, t)
	other := textBlock("Text from other-first.canvas.png", "Other page") + "\n\n"
	original := other + textBlock("Text aus first.canvas.png", "Original") + "\n"
	memo, drawing := env.newDrawing(ctx, t, env.userID, "d1", "first.canvas.png", original)
	// A record written before the server tracked filenames.
	record := &drawingRecord{Drawings: map[string]*drawingEntry{drawing.UID: {Version: drawingVersion(drawing)}}}
	require.NoError(t, env.store.UpsertUserRecord(ctx, store.UserRecordDrawingText, env.userID, record))
	require.Equal(t, 0, env.scan(ctx, t))
	require.Equal(t, original, env.content(ctx, t, memo))

	env.replace(ctx, t, drawing, "second.canvas.png", "assets/second.png")
	env.scan(ctx, t)
	env.later(drawingQuiet)
	require.Equal(t, 1, env.scan(ctx, t))
	require.Equal(t, other+textBlock("Text from second.canvas.png", "Text from Claude")+"\n", env.content(ctx, t, memo))
}

func TestOlderDrawingsAreReadWhenTheirOwnerAsks(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	unread, drawing := env.newDrawing(ctx, t, env.userID, "d1", "old.canvas.png", "Old")
	byHand := "Read by hand\n\n" + textBlock("Text aus done.canvas.png", "By hand") + "\n"
	read, _ := env.newDrawing(ctx, t, env.userID, "d2", "done.canvas.png", byHand)
	env.later(time.Hour)
	env.turnOn(ctx, t)

	// Asking needs a Bearer token, like every call that spends the instance's key.
	require.Equal(t, http.StatusUnauthorized, env.do(http.MethodPost, "/api/text-extraction/drawings/older", "", "").Code)

	env.later(time.Hour)
	require.Equal(t, 0, env.scan(ctx, t))
	require.Equal(t, DrawingsResponse{}, env.drawings(t, env.user))

	recorder := env.do(http.MethodPost, "/api/text-extraction/drawings/older", "", env.user)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	require.Equal(t, DrawingsResponse{Older: true, Pending: 2}, env.drawings(t, env.user))

	// The one whose memo holds its text already isn't sent again.
	require.Equal(t, 1, env.scan(ctx, t))
	require.Contains(t, env.content(ctx, t, unread), "Text from Claude")
	require.Equal(t, byHand, env.content(ctx, t, read))
	require.Equal(t, DrawingsResponse{Older: true}, env.drawings(t, env.user))

	// An older drawing that is edited later is read like any other.
	env.replace(ctx, t, drawing, drawing.Filename, "assets/d1-2.png")
	env.scan(ctx, t)
	env.later(4 * time.Minute)
	require.Equal(t, 2, env.scan(ctx, t))
}

func TestOlderDrawingThatIsEditedIsReadWithoutAsking(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	memo, drawing := env.newDrawing(ctx, t, env.userID, "d1", "old.canvas.png", "Old")
	env.later(time.Hour)
	env.turnOn(ctx, t)
	require.Equal(t, 0, env.scan(ctx, t))

	env.replace(ctx, t, drawing, drawing.Filename, "assets/d1-2.png")
	require.Equal(t, 0, env.scan(ctx, t))
	env.later(4 * time.Minute)
	require.Equal(t, 1, env.scan(ctx, t))
	require.Contains(t, env.content(ctx, t, memo), "Text from Claude")
}

func TestFailedReadingIsTriedAgainLater(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.turnOn(ctx, t)
	env.later(time.Second)
	memo, _ := env.newDrawing(ctx, t, env.userID, "d1", "page.canvas.png", "Typed")
	env.scan(ctx, t)
	env.later(4 * time.Minute)

	env.fake.failNext(http.StatusInternalServerError)
	require.Equal(t, 1, env.scan(ctx, t))
	require.Equal(t, "Typed", env.content(ctx, t, memo))
	require.Equal(t, 1, env.drawings(t, env.user).Pending)
	// Not at once, and it didn't count against the hourly limit.
	env.later(time.Minute)
	require.Equal(t, 1, env.scan(ctx, t))
	env.later(10 * time.Minute)
	require.Equal(t, 2, env.scan(ctx, t))
	require.Contains(t, env.content(ctx, t, memo), "Text from Claude")
}

func TestReadingStopsAtTheLimits(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.service.Limiter = ratelimit.NewMemoryLimiter(ratelimit.Policy{rateLimitScope: {Limit: 4, Window: time.Hour}})
	env.turnOn(ctx, t)
	env.scan(ctx, t)
	env.later(time.Second)
	for _, uid := range []string{"d1", "d2", "d3", "d4", "d5"} {
		env.newDrawing(ctx, t, env.userID, uid, uid+".canvas.png", "Typed")
	}
	env.scan(ctx, t)
	env.later(4 * time.Minute)
	// A few each scan, then the user's hourly limit.
	require.Equal(t, maxReadsPerScan, env.scan(ctx, t))
	require.Equal(t, 4, env.scan(ctx, t))
	require.Equal(t, 4, env.scan(ctx, t))
	require.Equal(t, 1, env.drawings(t, env.user).Pending)
}

func TestDrawingsAreNotReadWhileItIsOff(t *testing.T) {
	ctx := context.Background()
	env := newDrawingEnv(ctx, t)
	env.turnOn(ctx, t)
	decode(t, env.do(http.MethodPut, "/api/text-extraction/settings", `{"providerId":"claude-1","readDrawings":false}`, env.admin))
	env.later(time.Second)
	memo, _ := env.newDrawing(ctx, t, env.userID, "d1", "page.canvas.png", "Typed")
	env.later(time.Hour)
	require.Equal(t, 0, env.scan(ctx, t))
	require.Equal(t, http.StatusConflict, env.do(http.MethodPost, "/api/text-extraction/drawings/older", "", env.user).Code)

	// Turned on again, what was drawn meanwhile counts as older.
	env.turnOn(ctx, t)
	env.later(time.Hour)
	require.Equal(t, 0, env.scan(ctx, t))
	require.NotContains(t, env.content(ctx, t, memo), "<details>")
}
