package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/linkmeta"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

func TestMemoHasLink(t *testing.T) {
	content := "Wish list:\n\n- https://shop.example.com/products/book-fair?ref=abc\n- [a bottle](https://perfume.example.com/raccoon), please.\n\nSee https://example.com/page."
	for target, want := range map[string]bool{
		"https://shop.example.com/products/book-fair?ref=abc": true,
		"https://perfume.example.com/raccoon":                 true,
		"https://example.com/page":                            true,
		// Only the start of a link in the memo, another site, or not a web address.
		"https://shop.example.com/products":   false,
		"https://shop.example.com/":           false,
		"https://other.example.com/":          false,
		"http://169.254.169.254/latest":       false,
		"shop.example.com/products/book-fair": false,
		"https://example.com/page .":          false,
		"":                                    false,
	} {
		require.Equal(t, want, memoHasLink(content, target), target)
	}
}

// A share link's page gets the previews of the links in its memo, and of no
// other address, on an instance that is closed to visitors.
func TestShareLinkMetadata(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	var fetched []string
	service.linkMetadataFetcher = fakeLinkMetadataFetcher(func(_ context.Context, target string) (*linkmeta.HTMLMeta, error) {
		fetched = append(fetched, target)
		return &linkmeta.HTMLMeta{Title: "Book Fair", Description: "A perfume", Image: "https://shop.example.com/bottle.png"}, nil
	})
	_, err := service.Store.UpsertInstanceSetting(ctx, &storepb.InstanceSetting{
		Key: storepb.InstanceSettingKey_ACCESS,
		Value: &storepb.InstanceSetting_AccessSetting{AccessSetting: &storepb.InstanceAccessSetting{
			AccessMode: storepb.InstanceAccessMode_INSTANCE_ACCESS_MODE_PRIVATE,
		}},
	})
	require.NoError(t, err)

	user, err := service.Store.CreateUser(ctx, &store.User{Username: "will", Role: store.RoleUser, Email: "will@example.com", PasswordHash: "hash"})
	require.NoError(t, err)
	link := "https://shop.example.com/products/book-fair?ref=abc"
	memo, err := service.Store.CreateMemo(ctx, &store.Memo{UID: "wish-list", CreatorID: user.ID, Content: "Wish list:\n\n" + link, Visibility: store.Private})
	require.NoError(t, err)
	_, err = service.Store.CreateMemoShare(ctx, &store.MemoShare{UID: "share-token-1", MemoID: memo.ID, CreatorID: user.ID})
	require.NoError(t, err)
	past := time.Now().Add(-time.Hour).Unix()
	_, err = service.Store.CreateMemoShare(ctx, &store.MemoShare{UID: "share-token-old", MemoID: memo.ID, CreatorID: user.ID, ExpiresTs: &past})
	require.NoError(t, err)

	mux := http.NewServeMux()
	service.RegisterShareLinkMetadataRoute(mux)
	get := func(token, target string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/memo-shares/"+token+"/link-metadata?url="+url.QueryEscape(target), nil))
		return recorder
	}

	recorder := get("share-token-1", link)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	preview := shareLinkMetadata{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &preview))
	require.Equal(t, shareLinkMetadata{URL: link, Title: "Book Fair", Description: "A perfume", Image: "https://shop.example.com/bottle.png"}, preview)
	require.Equal(t, []string{link}, fetched)

	// An address that isn't in the memo is never fetched, whatever the token.
	require.Equal(t, http.StatusBadRequest, get("share-token-1", "https://other.example.com/").Code)
	require.Equal(t, http.StatusBadRequest, get("share-token-1", "https://shop.example.com/products").Code)
	// Neither is anything for a token that is unknown or expired.
	require.Equal(t, http.StatusNotFound, get("no-such-token", link).Code)
	require.Equal(t, http.StatusNotFound, get("share-token-old", link).Code)
	require.Equal(t, []string{link}, fetched)

	// An archived memo's share stops giving previews, as it stops showing the memo.
	archived := store.Archived
	require.NoError(t, service.Store.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, RowStatus: &archived}))
	require.Equal(t, http.StatusNotFound, get("share-token-1", link).Code)
}
