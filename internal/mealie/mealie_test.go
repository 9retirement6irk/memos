package mealie

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/safehttp"
)

const recipeID = "0b7d3f8e-1c2a-4b5d-9e6f-7a8b9c0d1e2f"

func TestNormalizeURL(t *testing.T) {
	t.Parallel()
	for input, want := range map[string]string{
		"http://mealie.local:9925":          "http://mealie.local:9925",
		"https://recipes.example.com/":      "https://recipes.example.com",
		"  https://recipes.example.com/api": "https://recipes.example.com",
		"https://example.com/mealie/api/":   "https://example.com/mealie",
	} {
		got, err := NormalizeURL(input)
		require.NoError(t, err, input)
		require.Equal(t, want, got, input)
	}
	for _, input := range []string{"", "mealie.local", "ftp://mealie.local", "http://user:pass@mealie.local"} {
		_, err := NormalizeURL(input)
		require.Error(t, err, input)
	}
}

func TestValidSlugAndID(t *testing.T) {
	t.Parallel()
	for _, slug := range []string{"pad-thai", "grandmas-apple-pie-2", "crème-brûlée"} {
		require.True(t, ValidSlug(slug), slug)
	}
	for _, slug := range []string{"", "../users/self", "a/b", "-lead", "a?b", "a%2Fb"} {
		require.False(t, ValidSlug(slug), slug)
	}
	require.True(t, ValidID(recipeID))
	require.False(t, ValidID("../../users"))
}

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
			_, _ = io.WriteString(w, `{"id":"u1","username":"will","email":"will@example.com","groupSlug":"home","tokens":[{"name":"memos","id":1}]}`)
		}
	})
	mux.HandleFunc("GET /api/recipes", func(w http.ResponseWriter, r *http.Request) {
		if !authorized(w, r) {
			return
		}
		require.Equal(t, "2", r.URL.Query().Get("page"))
		require.Equal(t, "10", r.URL.Query().Get("perPage"))
		require.Equal(t, "name", r.URL.Query().Get("orderBy"))
		require.Equal(t, "thai", r.URL.Query().Get("search"))
		_, _ = io.WriteString(w, `{"page":2,"per_page":10,"total":12,"total_pages":2,"items":[
			{"id":"`+recipeID+`","slug":"pad-thai","name":"Pad Thai","description":"Weeknight noodles","image":"Ab12","totalTime":"30 minutes","recipeYield":"","recipeServings":4},
			{"id":"x","slug":"../users/self","name":"Odd"},
			{"id":"y","slug":"thai-iced-tea","name":"Thai iced tea","image":null,"recipeYield":"2 glasses"}]}`)
	})
	mux.HandleFunc("GET /api/recipes/pad-thai", func(w http.ResponseWriter, r *http.Request) {
		if authorized(w, r) {
			_, _ = io.WriteString(w, `{"id":"`+recipeID+`","slug":"pad-thai","name":"Pad Thai","image":"Ab12","recipeServings":4,
				"prepTime":"15 minutes","performTime":"15 minutes","totalTime":"30 minutes","orgURL":"https://cooking.example.com/pad-thai",
				"recipeIngredient":[{"title":"Sauce","display":"3 tbsp fish sauce","note":"fish sauce"},{"display":"","note":"","originalText":"200 g rice noodles"},{"display":" "}],
				"recipeInstructions":[{"title":"","text":"Soak the noodles."},{"title":"Wok","text":"Fry everything."},{"text":""}],
				"notes":[{"title":"Tip","text":"Lime at the end."}],
				"nutrition":{"calories":"600"},"comments":[{"text":"[comment]"}]}`)
		}
	})
	mux.HandleFunc("GET /api/media/recipes/{id}/images/{file}", func(w http.ResponseWriter, r *http.Request) {
		if !authorized(w, r) {
			return
		}
		require.Equal(t, recipeID, r.PathValue("id"))
		require.Equal(t, "min-original.webp", r.PathValue("file"))
		w.Header().Set("Content-Type", "image/webp")
		_, _ = io.WriteString(w, "RIFF-webp")
	})
	return httptest.NewServer(mux)
}

func TestClient(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	server := fakeMealie(t)
	defer server.Close()

	bad, err := NewClient(server.URL, "bad-token", server.Client())
	require.NoError(t, err)
	_, err = bad.Check(ctx)
	require.ErrorIs(t, err, safehttp.ErrUnauthorized)
	require.Equal(t, "Mealie refused the API token. Make a new one under your profile's API Tokens in Mealie.", Explain(err))

	client, err := NewClient(server.URL+"/api", "good-token", server.Client())
	require.NoError(t, err)
	user, err := client.Check(ctx)
	require.NoError(t, err)
	require.Equal(t, "home", user.GroupSlug)

	page, err := client.Search(ctx, " thai ", 2, 10)
	require.NoError(t, err)
	require.Equal(t, 2, page.TotalPages)
	require.Equal(t, 12, page.Total)
	// A slug that isn't one is left out.
	require.Equal(t, []Summary{
		{ID: recipeID, Slug: "pad-thai", Name: "Pad Thai", Description: "Weeknight noodles", TotalTime: "30 minutes", Yield: "4", HasImage: true},
		{ID: "y", Slug: "thai-iced-tea", Name: "Thai iced tea", Yield: "2 glasses"},
	}, page.Items)

	recipe, err := client.Recipe(ctx, "pad-thai")
	require.NoError(t, err)
	require.Equal(t, "15 minutes", recipe.PrepTime)
	require.Equal(t, "15 minutes", recipe.CookTime)
	require.Equal(t, "https://cooking.example.com/pad-thai", recipe.Source)
	require.Equal(t, []Line{{Title: "Sauce", Text: "3 tbsp fish sauce"}, {Text: "200 g rice noodles"}}, recipe.Ingredients)
	require.Equal(t, []Line{{Text: "Soak the noodles."}, {Title: "Wok", Text: "Fry everything."}}, recipe.Steps)
	require.Equal(t, []Line{{Title: "Tip", Text: "Lime at the end."}}, recipe.Notes)

	_, err = client.Recipe(ctx, "../users/self")
	require.Error(t, err)

	image, contentType, err := client.Image(ctx, recipeID, "min")
	require.NoError(t, err)
	defer image.Close()
	body, err := io.ReadAll(image)
	require.NoError(t, err)
	require.Equal(t, "image/webp", contentType)
	require.Equal(t, "RIFF-webp", string(body))

	_, _, err = client.Image(ctx, "../../users", "min")
	require.Error(t, err)
	_, _, err = client.Image(ctx, recipeID, "huge")
	require.Error(t, err)
}
