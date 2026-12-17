package extensions

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/protobuf/types/known/timestamppb"

	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

const testSecret = "test-secret"

type testEnv struct {
	mux   *http.ServeMux
	admin string
	user  string
	// adminSession is a valid session cookie of the admin's.
	adminSession string
}

func newTestEnv(ctx context.Context, t *testing.T) *testEnv {
	t.Helper()
	testStore := teststore.NewTestingStore(ctx, t)
	t.Cleanup(func() { testStore.Close() })
	token := func(username string, role store.Role) string {
		user, err := testStore.CreateUser(ctx, &store.User{Username: username, Role: role, Email: username + "@example.com", PasswordHash: "hash"})
		require.NoError(t, err)
		token, _, err := auth.GenerateAccessTokenV2(user.ID, user.Username, string(user.Role), string(user.RowStatus), user.PasswordHash, []byte(testSecret))
		require.NoError(t, err)
		return token
	}
	mux := http.NewServeMux()
	NewService(testStore, testSecret, t.TempDir()).RegisterRoutes(mux)
	env := &testEnv{mux: mux, admin: token("admin", store.RoleAdmin), user: token("will", store.RoleUser)}

	adminName := "admin"
	admin, err := testStore.GetUser(ctx, &store.FindUser{Username: &adminName})
	require.NoError(t, err)
	refreshToken, expiresAt, err := auth.GenerateRefreshToken(admin.ID, "session-1", []byte(testSecret))
	require.NoError(t, err)
	require.NoError(t, testStore.AddUserRefreshToken(ctx, admin.ID, &storepb.RefreshTokensUserSetting_RefreshToken{
		TokenId:   "session-1",
		ExpiresAt: timestamppb.New(expiresAt),
		CreatedAt: timestamppb.Now(),
	}))
	env.adminSession = auth.RefreshTokenCookieName + "=" + refreshToken
	return env
}

func (e *testEnv) do(method, path string, body []byte, token string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, bytes.NewReader(body))
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	e.mux.ServeHTTP(recorder, request)
	return recorder
}

func themeZip(t *testing.T) []byte {
	t.Helper()
	body, err := os.ReadFile(writeZip(t, map[string]string{
		"manifest.json": themeManifest,
		"theme.css":     "a{}",
		"page.html":     "<script>1</script>",
	}))
	require.NoError(t, err)
	return body
}

func listed(t *testing.T, env *testEnv) []*Installed {
	t.Helper()
	recorder := env.do(http.MethodGet, "/api/extensions", nil, "")
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	response := ListResponse{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	return response.Extensions
}

func TestOnlyAdminsChangeExtensions(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(ctx, t)
	body := themeZip(t)
	require.Equal(t, http.StatusUnauthorized, env.do(http.MethodPut, "/api/extensions/theme", body, "").Code)
	require.Equal(t, http.StatusForbidden, env.do(http.MethodPut, "/api/extensions/theme", body, env.user).Code)
	require.Equal(t, http.StatusForbidden, env.do(http.MethodDelete, "/api/extensions/theme/sample", nil, env.user).Code)
	require.Empty(t, listed(t, env))

	// An admin's session cookie is not enough: not alone, not beside a Bearer
	// token that is refused, and not beside another user's token.
	for _, authorization := range []string{"", "Bearer not-a-token", "Bearer " + env.user} {
		for _, target := range [][2]string{{http.MethodPut, "/api/extensions/theme"}, {http.MethodDelete, "/api/extensions/theme/sample"}} {
			request := httptest.NewRequest(target[0], target[1], bytes.NewReader(body))
			request.Header.Set("Cookie", env.adminSession)
			if authorization != "" {
				request.Header.Set("Authorization", authorization)
			}
			recorder := httptest.NewRecorder()
			env.mux.ServeHTTP(recorder, request)
			require.NotEqual(t, http.StatusOK, recorder.Code, authorization)
			require.NotEqual(t, http.StatusNoContent, recorder.Code, authorization)
			require.Contains(t, []int{http.StatusUnauthorized, http.StatusForbidden}, recorder.Code, authorization)
		}
	}
	require.Empty(t, listed(t, env))

	// An expired or forged token is no token.
	forged, _, err := auth.GenerateAccessTokenV2(1, "admin", string(store.RoleAdmin), string(store.Normal), "hash", []byte("another-secret"))
	require.NoError(t, err)
	require.Equal(t, http.StatusUnauthorized, env.do(http.MethodPut, "/api/extensions/theme", body, forged).Code)
	require.Empty(t, listed(t, env))
}

func TestUploadServeAndRemove(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(ctx, t)
	uploaded := env.do(http.MethodPut, "/api/extensions/theme", themeZip(t), env.admin)
	require.Equal(t, http.StatusOK, uploaded.Code, uploaded.Body.String())

	// Anyone can read the list and the files: the sign-in page is themed too.
	extensions := listed(t, env)
	require.Len(t, extensions, 1)
	require.Equal(t, KindTheme, extensions[0].Kind)
	base := "/api/extensions/theme/files/" + extensions[0].Revision + "/"

	stylesheet := env.do(http.MethodGet, base+"theme.css", nil, "")
	require.Equal(t, http.StatusOK, stylesheet.Code)
	require.Equal(t, "a{}", stylesheet.Body.String())
	require.Equal(t, "text/css; charset=utf-8", stylesheet.Header().Get("Content-Type"))
	require.Equal(t, "nosniff", stylesheet.Header().Get("X-Content-Type-Options"))
	require.Contains(t, stylesheet.Header().Get("Cache-Control"), "immutable")

	// A page in the zip is never served as a page.
	page := env.do(http.MethodGet, base+"page.html", nil, "")
	require.Equal(t, http.StatusOK, page.Code)
	require.Equal(t, "application/octet-stream", page.Header().Get("Content-Type"))

	require.Equal(t, http.StatusNotFound, env.do(http.MethodGet, base+"missing.css", nil, "").Code)
	require.Equal(t, http.StatusNotFound, env.do(http.MethodGet, "/api/extensions/theme/files/0000000000000000/theme.css", nil, "").Code)
	require.Equal(t, http.StatusNotFound, env.do(http.MethodGet, "/api/extensions/plugin/files/"+extensions[0].Revision+"/theme.css", nil, "").Code)

	// A second theme sits beside the first, and each is removed by its id.
	other, err := os.ReadFile(writeZip(t, map[string]string{"manifest.json": otherManifest, "other.css": "o{}"}))
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, env.do(http.MethodPut, "/api/extensions/theme", other, env.admin).Code)
	both := listed(t, env)
	require.Len(t, both, 2)
	for _, extension := range both {
		file := map[string]string{"sample": "theme.css", "other": "other.css"}[extension.ID]
		require.NotEmpty(t, file, extension.ID)
		require.Equal(t, http.StatusOK, env.do(http.MethodGet, "/api/extensions/theme/files/"+extension.Revision+"/"+file, nil, "").Code)
	}

	require.Equal(t, http.StatusNoContent, env.do(http.MethodDelete, "/api/extensions/theme/sample", nil, env.admin).Code)
	left := listed(t, env)
	require.Len(t, left, 1)
	require.Equal(t, "other", left[0].ID)
	require.Equal(t, http.StatusNoContent, env.do(http.MethodDelete, "/api/extensions/theme/other", nil, env.admin).Code)
	require.Empty(t, listed(t, env))
	require.Equal(t, http.StatusNotFound, env.do(http.MethodGet, base+"theme.css", nil, "").Code)
}

func TestUpdateOne(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(ctx, t)
	require.Equal(t, http.StatusOK, env.do(http.MethodPut, "/api/extensions/theme", themeZip(t), env.admin).Code)
	first := listed(t, env)[0].Revision

	// Another theme's zip is not an update of this one, and is not added by mistake.
	other, err := os.ReadFile(writeZip(t, map[string]string{"manifest.json": otherManifest, "other.css": "o{}"}))
	require.NoError(t, err)
	refused := env.do(http.MethodPut, "/api/extensions/theme/sample", other, env.admin)
	require.Equal(t, http.StatusBadRequest, refused.Code)
	require.Contains(t, refused.Body.String(), "other")
	require.Len(t, listed(t, env), 1)
	require.Equal(t, first, listed(t, env)[0].Revision)

	// Its own newer zip takes its place.
	newer, err := os.ReadFile(writeZip(t, map[string]string{"manifest.json": themeManifest, "theme.css": "b{}"}))
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, env.do(http.MethodPut, "/api/extensions/theme/sample", newer, env.admin).Code)
	after := listed(t, env)
	require.Len(t, after, 1)
	require.NotEqual(t, first, after[0].Revision)

	// Updating needs an admin, like uploading.
	require.Equal(t, http.StatusUnauthorized, env.do(http.MethodPut, "/api/extensions/theme/sample", newer, "").Code)
	require.Equal(t, http.StatusForbidden, env.do(http.MethodPut, "/api/extensions/theme/sample", newer, env.user).Code)
}

func TestUploadRefusals(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(ctx, t)
	// A theme zip does not go in the plugin slot, and the answer says why.
	wrongSlot := env.do(http.MethodPut, "/api/extensions/plugin", themeZip(t), env.admin)
	require.Equal(t, http.StatusBadRequest, wrongSlot.Code)
	require.Contains(t, wrongSlot.Body.String(), "theme")
	require.Equal(t, http.StatusBadRequest, env.do(http.MethodPut, "/api/extensions/theme", []byte("not a zip"), env.admin).Code)
	require.Equal(t, http.StatusNotFound, env.do(http.MethodPut, "/api/extensions/other", themeZip(t), env.admin).Code)
	require.Empty(t, listed(t, env))
}
