package mealie

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

const (
	testSecret = "test-secret"
	recipeID   = "0b7d3f8e-1c2a-4b5d-9e6f-7a8b9c0d1e2f"
)

func fakeMealie(t *testing.T) *httptest.Server {
	t.Helper()
	authorized := func(w http.ResponseWriter, r *http.Request) bool {
		if r.Header.Get("Authorization") != "Bearer good-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return false
		}
		return true
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/users/self", func(w http.ResponseWriter, r *http.Request) {
		if authorized(w, r) {
			_, _ = io.WriteString(w, `{"id":"u1","username":"will","email":"will@example.com","groupSlug":"home"}`)
		}
	})
	mux.HandleFunc("GET /api/recipes", func(w http.ResponseWriter, r *http.Request) {
		if !authorized(w, r) {
			return
		}
		require.Equal(t, "noodles", r.URL.Query().Get("search"))
		_, _ = io.WriteString(w, `{"page":1,"per_page":24,"total":1,"total_pages":1,"items":[
			{"id":"`+recipeID+`","slug":"pad-thai","name":"Pad Thai","image":"Ab12","totalTime":"30 minutes","recipeServings":4}]}`)
	})
	mux.HandleFunc("GET /api/recipes/pad-thai", func(w http.ResponseWriter, r *http.Request) {
		if authorized(w, r) {
			_, _ = io.WriteString(w, `{"id":"`+recipeID+`","slug":"pad-thai","name":"Pad Thai","image":"Ab12","recipeServings":4,
				"recipeIngredient":[{"display":"200 g rice noodles"}],"recipeInstructions":[{"text":"Soak the noodles."}],
				"comments":[{"text":"[comment]"}]}`)
		}
	})
	mux.HandleFunc("GET /api/media/recipes/{id}/images/{file}", func(w http.ResponseWriter, r *http.Request) {
		if !authorized(w, r) {
			return
		}
		if r.PathValue("file") == "tiny-original.webp" {
			// A picture that isn't one is not passed on.
			w.Header().Set("Content-Type", "text/html")
			_, _ = io.WriteString(w, "<html>")
			return
		}
		w.Header().Set("Content-Type", "image/webp")
		_, _ = io.WriteString(w, "RIFF-webp")
	})
	return httptest.NewServer(mux)
}

type testEnv struct {
	mux   *http.ServeMux
	store *store.Store
	user  *store.User
	token string
}

func newTestEnv(ctx context.Context, t *testing.T, server *httptest.Server) *testEnv {
	t.Helper()
	testStore := teststore.NewTestingStore(ctx, t)
	t.Cleanup(func() { testStore.Close() })
	user, err := testStore.CreateUser(ctx, &store.User{Username: "will", Role: store.RoleUser, Email: "will@example.com", PasswordHash: "hash"})
	require.NoError(t, err)
	token, _, err := auth.GenerateAccessTokenV2(user.ID, user.Username, string(user.Role), string(user.RowStatus), user.PasswordHash, []byte(testSecret))
	require.NoError(t, err)
	service := NewService(testStore, testSecret)
	service.HTTPClient = server.Client()
	mux := http.NewServeMux()
	service.RegisterRoutes(mux)
	return &testEnv{mux: mux, store: testStore, user: user, token: token}
}

func (e *testEnv) request(method, path, body string, bearer bool) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	request := httptest.NewRequest(method, path, reader)
	if bearer {
		request.Header.Set("Authorization", "Bearer "+e.token)
	}
	recorder := httptest.NewRecorder()
	e.mux.ServeHTTP(recorder, request)
	return recorder
}

func TestConnectionLifecycle(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	server := fakeMealie(t)
	defer server.Close()
	env := newTestEnv(ctx, t, server)

	response := env.request(http.MethodGet, "/api/mealie/connection", "", true)
	require.JSONEq(t, `{"configured":false,"url":""}`, response.Body.String())

	// A wrong token is explained and nothing is saved.
	response = env.request(http.MethodPut, "/api/mealie/connection", `{"url":"`+server.URL+`","token":"bad-token"}`, true)
	require.Equal(t, http.StatusBadGateway, response.Code)
	require.Contains(t, response.Body.String(), "Mealie refused the API token")
	require.NotContains(t, response.Body.String(), "bad-token")

	// Changes need a Bearer token, not just the cookie.
	response = env.request(http.MethodPut, "/api/mealie/connection", `{"url":"`+server.URL+`","token":"good-token"}`, false)
	require.Equal(t, http.StatusUnauthorized, response.Code)

	response = env.request(http.MethodPut, "/api/mealie/connection", `{"url":"`+server.URL+`/api","token":"good-token"}`, true)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.JSONEq(t, `{"configured":true,"url":"`+server.URL+`"}`, response.Body.String())

	// An empty token keeps the saved one, but only for the same server.
	response = env.request(http.MethodPut, "/api/mealie/connection", `{"url":"`+server.URL+`","token":""}`, true)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	saved := &Connection{}
	found, err := env.store.GetUserRecord(ctx, store.UserRecordMealieConnection, env.user.ID, saved)
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, "good-token", saved.Token)
	require.Equal(t, "home", saved.GroupSlug)
	response = env.request(http.MethodPut, "/api/mealie/connection", `{"url":"https://recipes.example.com","token":""}`, true)
	require.Equal(t, http.StatusBadRequest, response.Code)

	response = env.request(http.MethodDelete, "/api/mealie/connection", "", true)
	require.Equal(t, http.StatusOK, response.Code)
	response = env.request(http.MethodGet, "/api/mealie/recipes", "", true)
	require.Equal(t, http.StatusNotFound, response.Code)
}

func TestRecipesAndPhotos(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	server := fakeMealie(t)
	defer server.Close()
	env := newTestEnv(ctx, t, server)
	require.NoError(t, env.store.UpsertUserRecord(ctx, store.UserRecordMealieConnection, env.user.ID, &Connection{URL: server.URL, Token: "good-token", GroupSlug: "home"}))

	response := env.request(http.MethodGet, "/api/mealie/recipes?search=noodles", "", true)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.JSONEq(t, `{"recipes":[{"id":"`+recipeID+`","slug":"pad-thai","name":"Pad Thai","totalTime":"30 minutes","yield":"4","hasImage":true}],
		"page":1,"totalPages":1,"total":1}`, response.Body.String())

	response = env.request(http.MethodGet, "/api/mealie/recipes/pad-thai", "", true)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.JSONEq(t, `{"id":"`+recipeID+`","slug":"pad-thai","name":"Pad Thai","yield":"4","hasImage":true,
		"ingredients":[{"text":"200 g rice noodles"}],"steps":[{"text":"Soak the noodles."}],"notes":[],
		"link":"`+server.URL+`/g/home/r/pad-thai"}`, response.Body.String())
	require.NotContains(t, response.Body.String(), "[comment]")

	response = env.request(http.MethodGet, "/api/mealie/recipes/..%2Fusers%2Fself", "", true)
	require.Equal(t, http.StatusBadRequest, response.Code)

	response = env.request(http.MethodGet, "/api/mealie/images/"+recipeID+"?size=min", "", true)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, "image/webp", response.Header().Get("Content-Type"))
	require.Equal(t, "RIFF-webp", response.Body.String())

	response = env.request(http.MethodGet, "/api/mealie/images/"+recipeID+"?size=tiny", "", true)
	require.Equal(t, http.StatusBadGateway, response.Code)
	response = env.request(http.MethodGet, "/api/mealie/images/not-an-id", "", true)
	require.Equal(t, http.StatusBadRequest, response.Code)

	// Signed out, nothing is read.
	response = env.request(http.MethodGet, "/api/mealie/recipes", "", false)
	require.Equal(t, http.StatusUnauthorized, response.Code)
}
