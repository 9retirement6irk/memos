// Package mealie is a small, read-only client for a user's own Mealie server,
// the self-hosted recipe manager: their recipes, found by name, each with its
// ingredients, steps and photo.
package mealie

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/pkg/errors"

	"github.com/usememos/memos/internal/safehttp"
)

const (
	requestTimeout = 30 * time.Second
	// maxBodyBytes bounds a JSON answer.
	maxBodyBytes = 8 << 20
	// MaxImageBytes bounds a recipe photo.
	MaxImageBytes = 10 << 20
	// MaxPerPage bounds one page of search results.
	MaxPerPage = 50
)

// Service describes Mealie for failure messages.
var Service = safehttp.Service{
	Name:        "Mealie",
	ExampleHost: "192.168.1.20:9925",
	DefaultPort: "9925",
	KeyName:     "API token",
	KeyHelp:     "Make a new one under your profile's API Tokens in Mealie.",
}

// Explain says why a call to Mealie failed and what to change.
func Explain(err error) string {
	return safehttp.Explain(err, Service)
}

// NewHTTPClient returns the HTTP client the package uses by default.
func NewHTTPClient() *http.Client {
	return safehttp.NewClient(requestTimeout)
}

// NormalizeURL checks a Mealie address a person typed and returns its base.
func NormalizeURL(rawURL string) (string, error) {
	normalized, err := safehttp.NormalizeBaseURL(rawURL, Service.ExampleHost, "/api")
	if err != nil {
		return "", errors.Wrap(err, "mealie")
	}
	return normalized, nil
}

// slugPattern is a recipe slug as Mealie makes them: letters, digits and
// dashes. Checking it keeps a slug from reaching any other path.
var slugPattern = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N}_-]{0,199}$`)

// idPattern is a recipe's ID, a UUID.
var idPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}$`)

// ValidSlug reports whether slug can name a recipe.
func ValidSlug(slug string) bool { return slugPattern.MatchString(slug) }

// ValidID reports whether id can be a recipe's ID.
func ValidID(id string) bool { return idPattern.MatchString(id) }

// ImageSizes maps the sizes a caller asks for to Mealie's file names.
var ImageSizes = map[string]string{
	"original": "original.webp",
	"min":      "min-original.webp",
	"tiny":     "tiny-original.webp",
}

// Client calls one Mealie server with one user's API token.
type Client struct {
	baseURL string
	token   string
	http    *http.Client
}

// NewClient returns a client for the server at rawURL. A nil httpClient uses
// NewHTTPClient.
func NewClient(rawURL, token string, httpClient *http.Client) (*Client, error) {
	baseURL, err := NormalizeURL(rawURL)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(token) == "" {
		return nil, errors.New("mealie: the API token is empty")
	}
	if httpClient == nil {
		httpClient = NewHTTPClient()
	}
	return &Client{baseURL: baseURL, token: strings.TrimSpace(token), http: httpClient}, nil
}

// BaseURL is the server address the client calls: the one it was given, or
// where a followed redirect moved it.
func (c *Client) BaseURL() string {
	return c.baseURL
}

func (c *Client) get(ctx context.Context, path string, query url.Values, accept string) (*http.Response, error) {
	target := c.baseURL + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, errors.Wrap(err, "mealie: failed to build request")
	}
	request.Header.Set("Accept", accept)
	request.Header.Set("Authorization", "Bearer "+c.token)
	response, err := c.http.Do(request)
	if err != nil {
		return nil, errors.Wrap(err, "mealie: request failed")
	}
	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		drain(response)
		return nil, safehttp.ErrUnauthorized
	}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		drain(response)
		return nil, &safehttp.StatusError{Code: response.StatusCode}
	}
	c.baseURL = safehttp.MovedBase(c.baseURL, request.URL, response.Request.URL)
	return response, nil
}

func (c *Client) getJSON(ctx context.Context, path string, query url.Values, out any) error {
	response, err := c.get(ctx, path, query, "application/json")
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if err := json.NewDecoder(io.LimitReader(response.Body, maxBodyBytes)).Decode(out); err != nil {
		return errors.Wrap(safehttp.ErrUnexpectedAnswer, err.Error())
	}
	return nil
}

// User is who the token belongs to, as far as recipe links need.
type User struct {
	// GroupSlug names the user's group in recipe page addresses.
	GroupSlug string
}

// Check confirms the address and token work, and returns the token's user.
func (c *Client) Check(ctx context.Context) (*User, error) {
	raw := struct {
		ID        string `json:"id"`
		GroupSlug string `json:"groupSlug"`
	}{}
	if err := c.getJSON(ctx, "/api/users/self", nil, &raw); err != nil {
		return nil, err
	}
	if raw.ID == "" {
		return nil, safehttp.ErrUnexpectedAnswer
	}
	return &User{GroupSlug: raw.GroupSlug}, nil
}

// Summary is one recipe in a list.
type Summary struct {
	ID          string
	Slug        string
	Name        string
	Description string
	TotalTime   string
	Yield       string
	// HasImage is set when the recipe has a photo.
	HasImage bool
}

// Page is one page of recipes.
type Page struct {
	Items      []Summary
	Page       int
	TotalPages int
	Total      int
}

type rawSummary struct {
	ID             string    `json:"id"`
	Slug           string    `json:"slug"`
	Name           string    `json:"name"`
	Description    string    `json:"description"`
	Image          any       `json:"image"`
	TotalTime      string    `json:"totalTime"`
	RecipeYield    string    `json:"recipeYield"`
	RecipeServings flexFloat `json:"recipeServings"`
}

func (raw rawSummary) summary() Summary {
	hasImage := false
	switch image := raw.Image.(type) {
	case string:
		hasImage = image != ""
	case bool:
		hasImage = image
	case nil:
	default:
		hasImage = true
	}
	return Summary{
		ID: raw.ID, Slug: raw.Slug, Name: raw.Name, Description: raw.Description,
		TotalTime: raw.TotalTime, Yield: yield(raw.RecipeYield, raw.RecipeServings), HasImage: hasImage,
	}
}

// Search lists the user's recipes whose name or text matches search, by
// name; an empty search lists them all. Pages count from 1.
func (c *Client) Search(ctx context.Context, search string, page, perPage int) (*Page, error) {
	if page < 1 {
		page = 1
	}
	if perPage < 1 || perPage > MaxPerPage {
		perPage = MaxPerPage
	}
	query := url.Values{}
	query.Set("page", strconv.Itoa(page))
	query.Set("perPage", strconv.Itoa(perPage))
	query.Set("orderBy", "name")
	query.Set("orderDirection", "asc")
	if search = strings.TrimSpace(search); search != "" {
		query.Set("search", search)
	}
	raw := struct {
		Page           int          `json:"page"`
		TotalPages     int          `json:"total_pages"`
		TotalPagesAlso int          `json:"totalPages"`
		Total          int          `json:"total"`
		Items          []rawSummary `json:"items"`
	}{}
	if err := c.getJSON(ctx, "/api/recipes", query, &raw); err != nil {
		return nil, err
	}
	result := &Page{Items: []Summary{}, Page: raw.Page, TotalPages: max(raw.TotalPages, raw.TotalPagesAlso), Total: raw.Total}
	for _, item := range raw.Items {
		if !ValidSlug(item.Slug) {
			continue
		}
		result.Items = append(result.Items, item.summary())
	}
	return result, nil
}

// Line is one of a recipe's ingredients, steps or notes.
type Line struct {
	// Title starts a new section, like "For the sauce", when set.
	Title string
	Text  string
}

// Recipe is one recipe, as a card shows it.
type Recipe struct {
	Summary
	PrepTime    string
	CookTime    string
	Ingredients []Line
	Steps       []Line
	Notes       []Line
	// Source is the page the recipe came from, when Mealie kept it.
	Source string
}

type rawRecipe struct {
	rawSummary
	PrepTime    string `json:"prepTime"`
	CookTime    string `json:"cookTime"`
	PerformTime string `json:"performTime"`
	OrgURL      string `json:"orgURL"`
	Ingredients []struct {
		Title        string `json:"title"`
		Display      string `json:"display"`
		Note         string `json:"note"`
		OriginalText string `json:"originalText"`
	} `json:"recipeIngredient"`
	Instructions []struct {
		Title string `json:"title"`
		Text  string `json:"text"`
	} `json:"recipeInstructions"`
	Notes []struct {
		Title string `json:"title"`
		Text  string `json:"text"`
	} `json:"notes"`
}

// Recipe returns the recipe with the slug.
func (c *Client) Recipe(ctx context.Context, slug string) (*Recipe, error) {
	if !ValidSlug(slug) {
		return nil, errors.New("mealie: not a recipe slug")
	}
	raw := rawRecipe{}
	if err := c.getJSON(ctx, "/api/recipes/"+url.PathEscape(slug), nil, &raw); err != nil {
		return nil, err
	}
	if raw.Slug == "" || raw.Name == "" {
		return nil, safehttp.ErrUnexpectedAnswer
	}
	recipe := &Recipe{
		Summary:     raw.summary(),
		PrepTime:    raw.PrepTime,
		CookTime:    firstNonEmpty(raw.CookTime, raw.PerformTime),
		Ingredients: []Line{},
		Steps:       []Line{},
		Notes:       []Line{},
	}
	if source, err := url.Parse(strings.TrimSpace(raw.OrgURL)); err == nil && (source.Scheme == "http" || source.Scheme == "https") && source.Host != "" && source.User == nil {
		recipe.Source = source.String()
	}
	for _, item := range raw.Ingredients {
		text := strings.TrimSpace(firstNonEmpty(item.Display, item.Note, item.OriginalText))
		if text == "" && item.Title == "" {
			continue
		}
		recipe.Ingredients = append(recipe.Ingredients, Line{Title: strings.TrimSpace(item.Title), Text: text})
	}
	for _, step := range raw.Instructions {
		text := strings.TrimSpace(step.Text)
		if text == "" && step.Title == "" {
			continue
		}
		recipe.Steps = append(recipe.Steps, Line{Title: strings.TrimSpace(step.Title), Text: text})
	}
	for _, note := range raw.Notes {
		text := strings.TrimSpace(note.Text)
		if text == "" && note.Title == "" {
			continue
		}
		recipe.Notes = append(recipe.Notes, Line{Title: strings.TrimSpace(note.Title), Text: text})
	}
	return recipe, nil
}

// Image returns the recipe's photo at one of ImageSizes, with its media type.
// The caller closes the reader.
func (c *Client) Image(ctx context.Context, id, size string) (io.ReadCloser, string, error) {
	fileName, ok := ImageSizes[size]
	if !ok || !ValidID(id) {
		return nil, "", errors.New("mealie: not a recipe image")
	}
	response, err := c.get(ctx, "/api/media/recipes/"+url.PathEscape(id)+"/images/"+fileName, nil, "image/*")
	if err != nil {
		return nil, "", err
	}
	contentType := response.Header.Get("Content-Type")
	if !strings.HasPrefix(contentType, "image/") || strings.HasPrefix(contentType, "image/svg") {
		drain(response)
		return nil, "", safehttp.ErrUnexpectedAnswer
	}
	return response.Body, contentType, nil
}

// yield is how much a recipe makes: Mealie's text, or its servings count.
func yield(text string, servings flexFloat) string {
	if text = strings.TrimSpace(text); text != "" {
		return text
	}
	if servings.ok && servings.value > 0 {
		return strconv.FormatFloat(servings.value, 'f', -1, 64)
	}
	return ""
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

// flexFloat reads a number Mealie may send as a JSON number, a string or null.
type flexFloat struct {
	value float64
	ok    bool
}

func (f *flexFloat) UnmarshalJSON(data []byte) error {
	text := strings.Trim(string(data), `"`)
	if text == "" || text == "null" {
		return nil
	}
	f.value, f.ok = parseNumber(text)
	return nil
}

// parseNumber reads a number, reporting false for anything else.
func parseNumber(text string) (float64, bool) {
	value, err := strconv.ParseFloat(text, 64)
	return value, err == nil
}

func drain(response *http.Response) {
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 64<<10))
	response.Body.Close()
}
