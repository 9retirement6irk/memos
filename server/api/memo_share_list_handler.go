package api

import (
	"cmp"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

// ownMemoShare is one of the caller's share links, with enough of its memo to
// tell which one it is.
type ownMemoShare struct {
	// Name is the share's resource name, memos/{memo}/shares/{token}.
	Name string `json:"name"`
	// Memo is the shared memo's resource name.
	Memo string `json:"memo"`
	// Snippet is the start of the memo's text.
	Snippet string `json:"snippet"`
	// MemoArchived says the memo is archived, so the link shows nothing for now.
	MemoArchived bool   `json:"memoArchived"`
	CreateTime   string `json:"createTime"`
	// ExpireTime is empty for a link that never expires.
	ExpireTime string `json:"expireTime,omitempty"`
}

type ownMemoSharesResponse struct {
	Shares []ownMemoShare `json:"shares"`
}

// memoShareSnippetRunes bounds how much of a memo a row of the list shows.
const memoShareSnippetRunes = 120

// RegisterMemoShareListRoute registers the fork's route that lists every share
// link the caller has made, newest first. Stock Memos lists share links one
// memo at a time (ListMemoShares), which leaves no way to see what is shared
// overall. Revoking one is the stock DeleteMemoShare.
func (s *APIService) RegisterMemoShareListRoute(mux *http.ServeMux) {
	authenticator := auth.NewAuthenticator(s.Store, s.Secret)
	mux.Handle("GET /api/memo-shares", httphandler.Func(func(w http.ResponseWriter, r *http.Request) error {
		return s.handleListOwnMemoShares(w, r, authenticator)
	}))
}

func (s *APIService) handleListOwnMemoShares(w http.ResponseWriter, r *http.Request, authenticator *auth.Authenticator) error {
	ctx := r.Context()
	userID := getSSEClientUserID(authenticator.Authenticate(ctx, r.Header.Get("Authorization")))
	if userID == 0 {
		return &httphandler.Error{Code: http.StatusUnauthorized, Message: "authentication required"}
	}
	shares, err := s.Store.ListMemoShares(ctx, &store.FindMemoShare{CreatorID: &userID})
	if err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to list memo shares", Cause: err}
	}
	// Newest first; links made in the same second fall back to the order they were made in.
	slices.SortStableFunc(shares, func(a, b *store.MemoShare) int {
		if a.CreatedTs != b.CreatedTs {
			return cmp.Compare(b.CreatedTs, a.CreatedTs)
		}
		return cmp.Compare(b.ID, a.ID)
	})

	memos := map[int32]*store.Memo{}
	response := ownMemoSharesResponse{Shares: []ownMemoShare{}}
	for _, share := range shares {
		memo, seen := memos[share.MemoID]
		if !seen {
			memo, err = s.Store.GetMemo(ctx, &store.FindMemo{ID: &share.MemoID})
			if err != nil {
				return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to get memo", Cause: err}
			}
			memos[share.MemoID] = memo
		}
		// A share whose memo is gone shares nothing and has nothing to show.
		if memo == nil {
			continue
		}
		entry := ownMemoShare{
			Name:         fmt.Sprintf("%s%s/%s%s", MemoNamePrefix, memo.UID, MemoShareNamePrefix, share.UID),
			Memo:         MemoNamePrefix + memo.UID,
			Snippet:      memoShareSnippet(memo.Content),
			MemoArchived: memo.RowStatus != store.Normal,
			CreateTime:   time.Unix(share.CreatedTs, 0).UTC().Format(time.RFC3339),
		}
		if share.ExpiresTs != nil {
			entry.ExpireTime = time.Unix(*share.ExpiresTs, 0).UTC().Format(time.RFC3339)
		}
		response.Shares = append(response.Shares, entry)
	}
	return httphandler.JSON(w, http.StatusOK, response)
}

// memoShareSnippet is the first line of a memo that has any text, cut to a
// row's length.
func memoShareSnippet(content string) string {
	for line := range strings.SplitSeq(content, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		runes := []rune(line)
		if len(runes) > memoShareSnippetRunes {
			return string(runes[:memoShareSnippetRunes]) + "…"
		}
		return line
	}
	return ""
}
