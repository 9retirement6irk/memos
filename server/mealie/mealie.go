// Package mealie serves /api/mealie: each signed-in user's connection to their
// own Mealie recipe server, and a read-only proxy the ＋ menu's recipe picker
// lists recipes, reads one and fetches its photo through. The browser never
// sees the API token.
package mealie

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"

	"github.com/usememos/memos/internal/httphandler"
	mealieclient "github.com/usememos/memos/internal/mealie"
	"github.com/usememos/memos/internal/safehttp"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

const (
	// maxRequestBytes bounds the body of a connection update.
	maxRequestBytes = 16 << 10
	// perPage is how many recipes one page of the picker lists.
	perPage = 24
	// maxSearchRunes bounds a search.
	maxSearchRunes = 200
)

// Connection is what the store keeps for a user.
type Connection struct {
	URL   string `json:"url"`
	Token string `json:"token"`
	// GroupSlug names the user's group in recipe page addresses.
	GroupSlug string `json:"groupSlug,omitempty"`
}

// Service handles the /api/mealie routes.
type Service struct {
	Store         *store.Store
	authenticator *auth.Authenticator
	// HTTPClient calls Mealie; nil uses mealieclient.NewHTTPClient. Tests
	// replace it to reach a fake server on loopback.
	HTTPClient *http.Client
}

// NewService returns the service for the store and the instance secret.
func NewService(store *store.Store, secret string) *Service {
	return &Service{Store: store, authenticator: auth.NewAuthenticator(store, secret)}
}

// RegisterRoutes adds the /api/mealie routes to mux.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/mealie/connection", httphandler.Func(s.getConnection))
	mux.Handle("PUT /api/mealie/connection", httphandler.Func(s.putConnection))
	mux.Handle("DELETE /api/mealie/connection", httphandler.Func(s.deleteConnection))
	mux.Handle("GET /api/mealie/recipes", httphandler.Func(s.listRecipes))
	mux.Handle("GET /api/mealie/recipes/{slug}", httphandler.Func(s.getRecipe))
	mux.Handle("GET /api/mealie/images/{id}", httphandler.Func(s.getImage))
}

// ConnectionResponse is what a user sees of their connection: never the token.
type ConnectionResponse struct {
	Configured bool   `json:"configured"`
	URL        string `json:"url"`
}

// ConnectionRequest updates the connection. An empty Token keeps the saved
// one, as long as URL is still the server it was saved for.
type ConnectionRequest struct {
	URL   string `json:"url"`
	Token string `json:"token"`
}

var errNotSignedIn = &httphandler.Error{Code: http.StatusUnauthorized, Message: "sign in to use Mealie"}

func (s *Service) currentUser(r *http.Request) (*store.User, error) {
	user, err := s.authenticator.AuthenticateToUser(r.Context(), r.Header.Get("Authorization"), r.Header.Get("Cookie"))
	if err != nil || user == nil {
		return nil, errNotSignedIn
	}
	return user, nil
}

// currentUserFromBearer requires a Bearer token, so another site can't make a
// signed-in browser change the connection with the session cookie alone.
func (s *Service) currentUserFromBearer(r *http.Request) (*store.User, error) {
	if auth.ExtractBearerToken(r.Header.Get("Authorization")) == "" {
		return nil, errNotSignedIn
	}
	return s.currentUser(r)
}

func (s *Service) loadConnection(ctx context.Context, userID int32) (*Connection, error) {
	connection := &Connection{}
	found, err := s.Store.GetUserRecord(ctx, store.UserRecordMealieConnection, userID, connection)
	if err != nil {
		return nil, &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to read the Mealie connection", Cause: err}
	}
	if !found {
		return nil, nil
	}
	return connection, nil
}

func (s *Service) getConnection(w http.ResponseWriter, r *http.Request) error {
	user, err := s.currentUser(r)
	if err != nil {
		return err
	}
	connection, err := s.loadConnection(r.Context(), user.ID)
	if err != nil {
		return err
	}
	if connection == nil {
		return httphandler.JSON(w, http.StatusOK, ConnectionResponse{})
	}
	return httphandler.JSON(w, http.StatusOK, ConnectionResponse{Configured: true, URL: connection.URL})
}

func (s *Service) putConnection(w http.ResponseWriter, r *http.Request) error {
	user, err := s.currentUserFromBearer(r)
	if err != nil {
		return err
	}
	request := ConnectionRequest{}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxRequestBytes)).Decode(&request); err != nil {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: "invalid request body", Cause: err}
	}
	baseURL, err := mealieclient.NormalizeURL(request.URL)
	if err != nil {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: err.Error()}
	}
	token := request.Token
	if token == "" {
		saved, err := s.loadConnection(r.Context(), user.ID)
		if err != nil {
			return err
		}
		if saved == nil {
			return &httphandler.Error{Code: http.StatusBadRequest, Message: "enter your Mealie API token"}
		}
		// The saved token is never sent to a server other than the one it was saved for.
		if !safehttp.SameServer(saved.URL, baseURL) {
			return &httphandler.Error{Code: http.StatusBadRequest, Message: "enter the API token again to use a different server address"}
		}
		token = saved.Token
	}
	client, err := mealieclient.NewClient(baseURL, token, s.HTTPClient)
	if err != nil {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: err.Error()}
	}
	// Save only a connection that works, at the address it ended up at.
	self, err := client.Check(r.Context())
	if err != nil {
		return mealieError(err)
	}
	connection := &Connection{URL: client.BaseURL(), Token: token, GroupSlug: self.GroupSlug}
	if err := s.Store.UpsertUserRecord(r.Context(), store.UserRecordMealieConnection, user.ID, connection); err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to save the Mealie connection", Cause: err}
	}
	return httphandler.JSON(w, http.StatusOK, ConnectionResponse{Configured: true, URL: connection.URL})
}

func (s *Service) deleteConnection(w http.ResponseWriter, r *http.Request) error {
	user, err := s.currentUserFromBearer(r)
	if err != nil {
		return err
	}
	if err := s.Store.DeleteUserRecord(r.Context(), store.UserRecordMealieConnection, user.ID); err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to remove the Mealie connection", Cause: err}
	}
	return httphandler.JSON(w, http.StatusOK, ConnectionResponse{})
}

func (s *Service) clientFor(r *http.Request) (*mealieclient.Client, *Connection, error) {
	user, err := s.currentUser(r)
	if err != nil {
		return nil, nil, err
	}
	connection, err := s.loadConnection(r.Context(), user.ID)
	if err != nil {
		return nil, nil, err
	}
	if connection == nil {
		return nil, nil, &httphandler.Error{Code: http.StatusNotFound, Message: "connect Mealie in Settings first"}
	}
	client, err := mealieclient.NewClient(connection.URL, connection.Token, s.HTTPClient)
	if err != nil {
		return nil, nil, &httphandler.Error{Code: http.StatusInternalServerError, Message: "the saved Mealie connection is invalid", Cause: err}
	}
	return client, connection, nil
}

// SummaryResponse is one recipe in the picker's list.
type SummaryResponse struct {
	ID          string `json:"id"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	TotalTime   string `json:"totalTime,omitempty"`
	Yield       string `json:"yield,omitempty"`
	HasImage    bool   `json:"hasImage"`
}

// RecipesResponse is one page of recipes.
type RecipesResponse struct {
	Recipes    []SummaryResponse `json:"recipes"`
	Page       int               `json:"page"`
	TotalPages int               `json:"totalPages"`
	Total      int               `json:"total"`
}

func summaryResponse(summary mealieclient.Summary) SummaryResponse {
	return SummaryResponse{
		ID: summary.ID, Slug: summary.Slug, Name: summary.Name, Description: summary.Description,
		TotalTime: summary.TotalTime, Yield: summary.Yield, HasImage: summary.HasImage,
	}
}

func (s *Service) listRecipes(w http.ResponseWriter, r *http.Request) error {
	client, _, err := s.clientFor(r)
	if err != nil {
		return err
	}
	search := []rune(r.URL.Query().Get("search"))
	if len(search) > maxSearchRunes {
		search = search[:maxSearchRunes]
	}
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	result, err := client.Search(r.Context(), string(search), max(page, 1), perPage)
	if err != nil {
		return mealieError(err)
	}
	response := RecipesResponse{Recipes: []SummaryResponse{}, Page: result.Page, TotalPages: result.TotalPages, Total: result.Total}
	for _, item := range result.Items {
		response.Recipes = append(response.Recipes, summaryResponse(item))
	}
	return httphandler.JSON(w, http.StatusOK, response)
}

// LineResponse is one ingredient, step or note; a title starts a section.
type LineResponse struct {
	Title string `json:"title,omitempty"`
	Text  string `json:"text"`
}

// RecipeResponse is one recipe, as its card shows it.
type RecipeResponse struct {
	SummaryResponse
	PrepTime    string         `json:"prepTime,omitempty"`
	CookTime    string         `json:"cookTime,omitempty"`
	Ingredients []LineResponse `json:"ingredients"`
	Steps       []LineResponse `json:"steps"`
	Notes       []LineResponse `json:"notes"`
	// Source is the page the recipe came from, when Mealie kept it.
	Source string `json:"source,omitempty"`
	// Link is the recipe's page in Mealie.
	Link string `json:"link"`
}

func lines(from []mealieclient.Line) []LineResponse {
	out := make([]LineResponse, 0, len(from))
	for _, line := range from {
		out = append(out, LineResponse{Title: line.Title, Text: line.Text})
	}
	return out
}

// recipeLink is the recipe's page in Mealie: under its group since Mealie 1.0,
// at /recipe/ before that.
func recipeLink(baseURL, groupSlug, slug string) string {
	if groupSlug == "" {
		return baseURL + "/recipe/" + url.PathEscape(slug)
	}
	return baseURL + "/g/" + url.PathEscape(groupSlug) + "/r/" + url.PathEscape(slug)
}

func (s *Service) getRecipe(w http.ResponseWriter, r *http.Request) error {
	slug := r.PathValue("slug")
	if !mealieclient.ValidSlug(slug) {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: "not a recipe"}
	}
	client, connection, err := s.clientFor(r)
	if err != nil {
		return err
	}
	recipe, err := client.Recipe(r.Context(), slug)
	if err != nil {
		return mealieError(err)
	}
	return httphandler.JSON(w, http.StatusOK, RecipeResponse{
		SummaryResponse: summaryResponse(recipe.Summary),
		PrepTime:        recipe.PrepTime,
		CookTime:        recipe.CookTime,
		Ingredients:     lines(recipe.Ingredients),
		Steps:           lines(recipe.Steps),
		Notes:           lines(recipe.Notes),
		Source:          recipe.Source,
		Link:            recipeLink(connection.URL, connection.GroupSlug, recipe.Slug),
	})
}

func (s *Service) getImage(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	size := r.URL.Query().Get("size")
	if size == "" {
		size = "min"
	}
	if _, ok := mealieclient.ImageSizes[size]; !ok || !mealieclient.ValidID(id) {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: "not a recipe photo"}
	}
	client, _, err := s.clientFor(r)
	if err != nil {
		return err
	}
	image, contentType, err := client.Image(r.Context(), id, size)
	if err != nil {
		return mealieError(err)
	}
	defer image.Close()
	body, err := io.ReadAll(io.LimitReader(image, mealieclient.MaxImageBytes+1))
	if err != nil {
		return mealieError(err)
	}
	if len(body) > mealieclient.MaxImageBytes {
		return &httphandler.Error{Code: http.StatusBadGateway, Message: "the recipe photo is too large"}
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	return httphandler.Blob(w, http.StatusOK, contentType, body)
}

// mealieError turns a failed Mealie call into an answer for the browser that
// says what went wrong and what to change.
func mealieError(err error) error {
	return &httphandler.Error{Code: http.StatusBadGateway, Message: mealieclient.Explain(err), Cause: err}
}
