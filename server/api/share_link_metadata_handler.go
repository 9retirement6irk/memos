package api

import (
	"net/http"
	"strings"

	"github.com/usememos/memos/core/access"
	"github.com/usememos/memos/internal/clientip"
	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/internal/ratelimit"
	"github.com/usememos/memos/store"
)

// shareLinkMetadata is a link's preview as the share page draws it.
type shareLinkMetadata struct {
	URL         string `json:"url"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Image       string `json:"image"`
}

// RegisterShareLinkMetadataRoute registers the fork's route that gives a
// share link's page the previews of the links in its memo.
//
// A visitor who isn't signed in can't ask for link metadata on a private
// instance: the server would fetch whatever address a stranger names. This
// route asks for less. It takes a share token and fetches only a link that
// is written in the memo that token shares, so the addresses it will fetch
// are the ones the memo's author chose. It is charged to the caller's
// address like any other link metadata request.
func (s *APIService) RegisterShareLinkMetadataRoute(mux *http.ServeMux) {
	mux.Handle("GET /api/memo-shares/{token}/link-metadata", httphandler.Func(s.handleShareLinkMetadata))
}

func (s *APIService) handleShareLinkMetadata(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	// An unknown, expired or unusable share is one answer, as in GetSharedMemo.
	notFound := &httphandler.Error{Code: http.StatusNotFound, Message: "not found"}
	token := r.PathValue("token")
	if token == "" {
		return notFound
	}
	share, err := s.Store.GetMemoShare(ctx, &store.FindMemoShare{UID: &token})
	if err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to get memo share", Cause: err}
	}
	if share == nil || isMemoShareExpired(share) {
		return notFound
	}
	memo, err := s.Store.GetMemo(ctx, &store.FindMemo{ID: &share.MemoID})
	if err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to get memo", Cause: err}
	}
	if memo == nil || memo.RowStatus != store.Normal || memo.Visibility == store.SpaceAudience {
		return notFound
	}
	// The share token is the request's only authority: any session is ignored.
	readContext, err := s.buildMemoReadContextForViewer(ctx, memo, nil, false, &share.MemoID)
	if err != nil || !access.CheckMemoReadContext(readContext).Allowed() {
		return notFound
	}

	target := strings.TrimSpace(r.URL.Query().Get("url"))
	if !memoHasLink(memo.Content, target) {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: "that link is not in the shared memo"}
	}
	if s.RateLimiter != nil {
		if key := clientip.FromContext(ctx); key != "" && !s.RateLimiter.Consume(ratelimit.ScopeLinkMetadata, key, 1).Allowed {
			return &httphandler.Error{Code: http.StatusTooManyRequests, Message: "too many requests"}
		}
	}
	meta, err := s.linkMetadataFetcher.Get(ctx, target)
	if err != nil {
		// The linked site's failure is not the caller's to read in detail.
		return &httphandler.Error{Code: http.StatusBadGateway, Message: "failed to fetch link metadata"}
	}
	return httphandler.JSON(w, http.StatusOK, shareLinkMetadata{URL: target, Title: meta.Title, Description: meta.Description, Image: meta.Image})
}

// memoHasLink reports whether a web address is written in a memo's Markdown,
// whole: where it appears, it ends at the end of the text, at white space, or
// at punctuation that closes or follows a link. A shorter address that is only
// the start of one in the memo is not in it.
func memoHasLink(content, target string) bool {
	if !strings.HasPrefix(target, "https://") && !strings.HasPrefix(target, "http://") {
		return false
	}
	if strings.ContainsAny(target, " \t\r\n") {
		return false
	}
	for from := 0; from < len(content); {
		at := strings.Index(content[from:], target)
		if at < 0 {
			return false
		}
		end := from + at + len(target)
		if end == len(content) || strings.ContainsRune(" \t\r\n)>]\"'<.,;:!?", rune(content[end])) {
			return true
		}
		from += at + 1
	}
	return false
}
