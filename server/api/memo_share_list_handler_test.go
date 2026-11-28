package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

func TestMemoShareSnippet(t *testing.T) {
	require.Equal(t, "Will's list:", memoShareSnippet("\n\n  Will's list:  \n- one"))
	require.Empty(t, memoShareSnippet(" \n\n"))
	long := memoShareSnippet(strings.Repeat("é", 200))
	require.Equal(t, strings.Repeat("é", 120)+"…", long)
}

// A user sees every share link they made, across memos, and nobody else's.
func TestListOwnMemoShares(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	mux := http.NewServeMux()
	service.RegisterMemoShareListRoute(mux)

	newUser := func(username string) (*store.User, string) {
		user, err := service.Store.CreateUser(ctx, &store.User{Username: username, Role: store.RoleUser, Email: username + "@example.com", PasswordHash: "hash"})
		require.NoError(t, err)
		token, _, err := auth.GenerateAccessTokenV2(user.ID, user.Username, string(user.Role), string(user.RowStatus), user.PasswordHash, []byte(service.Secret))
		require.NoError(t, err)
		return user, token
	}
	list := func(token string) (int, []ownMemoShare) {
		request := httptest.NewRequest(http.MethodGet, "/api/memo-shares", nil)
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, request)
		response := ownMemoSharesResponse{}
		if recorder.Code == http.StatusOK {
			require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
		}
		return recorder.Code, response.Shares
	}

	will, willToken := newUser("will")
	sean, seanToken := newUser("sean")

	code, shares := list("")
	require.Equal(t, http.StatusUnauthorized, code)
	require.Empty(t, shares)
	code, shares = list(willToken)
	require.Equal(t, http.StatusOK, code)
	require.Empty(t, shares)

	wishList, err := service.Store.CreateMemo(ctx, &store.Memo{UID: "wish-list", CreatorID: will.ID, Content: "Will's list:\n\n- one", Visibility: store.Private})
	require.NoError(t, err)
	recipe, err := service.Store.CreateMemo(ctx, &store.Memo{UID: "recipe", CreatorID: will.ID, Content: "Soup", Visibility: store.Private})
	require.NoError(t, err)
	seansMemo, err := service.Store.CreateMemo(ctx, &store.Memo{UID: "seans", CreatorID: sean.ID, Content: "Sean's note", Visibility: store.Private})
	require.NoError(t, err)

	expires := time.Now().Unix() + 3600
	// Made in this order, oldest first.
	for _, share := range []*store.MemoShare{
		{UID: "token-old", MemoID: wishList.ID, CreatorID: will.ID},
		{UID: "token-recipe", MemoID: recipe.ID, CreatorID: will.ID},
		{UID: "token-new", MemoID: wishList.ID, CreatorID: will.ID, ExpiresTs: &expires},
		{UID: "token-sean", MemoID: seansMemo.ID, CreatorID: sean.ID},
	} {
		_, err := service.Store.CreateMemoShare(ctx, share)
		require.NoError(t, err)
	}
	archived := store.Archived
	require.NoError(t, service.Store.UpdateMemo(ctx, &store.UpdateMemo{ID: recipe.ID, RowStatus: &archived}))

	code, shares = list(willToken)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, shares, 3)
	// Newest first, each with its memo.
	require.Equal(t, "memos/wish-list/shares/token-new", shares[0].Name)
	require.Equal(t, "memos/wish-list", shares[0].Memo)
	require.Equal(t, "Will's list:", shares[0].Snippet)
	require.Equal(t, time.Unix(expires, 0).UTC().Format(time.RFC3339), shares[0].ExpireTime)
	require.False(t, shares[0].MemoArchived)
	require.Equal(t, "memos/recipe/shares/token-recipe", shares[1].Name)
	require.True(t, shares[1].MemoArchived)
	require.Equal(t, "memos/wish-list/shares/token-old", shares[2].Name)
	require.Empty(t, shares[2].ExpireTime)

	code, shares = list(seanToken)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, shares, 1)
	require.Equal(t, "memos/seans/shares/token-sean", shares[0].Name)
}
