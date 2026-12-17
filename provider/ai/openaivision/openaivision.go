// Package openaivision asks an OpenAI-style chat completions API to read the
// text in images, for the fork's text extraction. It serves OpenAI itself,
// OpenRouter and OpenAI-compatible servers such as LiteLLM or vLLM: each
// image goes as an image_url part holding a base64 data URL.
//
// The API key is sent only in the Authorization header and never appears in
// an error this package returns.
package openaivision

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/pkg/errors"
)

const (
	// DefaultOpenAIModel reads text well on OpenAI and is quick and cheap.
	DefaultOpenAIModel = "gpt-5-mini"
	// DefaultOpenRouterModel is the same model through OpenRouter.
	DefaultOpenRouterModel = "openai/gpt-5-mini"
	// maxErrorBody bounds how much of an error response is read.
	maxErrorBody = 8 << 10
)

var (
	// ErrBadRequest means the API refused the request, for example a model
	// that can't see images or an image it can't read. Its own message,
	// wrapped around this error, says which.
	ErrBadRequest = errors.New("the AI provider refused the request")
	// ErrUnauthorized means the key is missing, wrong or may not use this model.
	ErrUnauthorized = errors.New("the AI provider did not accept this API key")
	// ErrNotFound means there is no such model, or no chat completions API at the endpoint.
	ErrNotFound = errors.New("no such model, or no OpenAI-style API at this address")
	// ErrRateLimited means the provider asked to slow down.
	ErrRateLimited = errors.New("the AI provider is rate limiting this key; try again shortly")
	// ErrOverloaded means the provider is busy or failed for its own reasons.
	ErrOverloaded = errors.New("the AI provider is overloaded or unavailable; try again shortly")
	// ErrBlocked means the model declined to give the text, for example a
	// content filter or a refusal.
	ErrBlocked = errors.New("the model declined to give the text")
)

// TokenLimit names the field the request bounds its answer with.
type TokenLimit string

const (
	// MaxCompletionTokens is OpenAI's own field; its newer models refuse max_tokens.
	MaxCompletionTokens TokenLimit = "max_completion_tokens"
	// MaxTokens is the older field, which most compatible servers know.
	MaxTokens TokenLimit = "max_tokens"
)

// Image is one picture to send: PNG, JPEG, GIF or WebP bytes.
type Image struct {
	MediaType string
	Data      []byte
}

// TextRequest asks the model to read the text in some images.
type TextRequest struct {
	Model        string
	Instructions string
	Images       []Image
	// MaxTokens bounds the answer; zero leaves it to the model.
	MaxTokens int
}

// TextResult is the model's answer.
type TextResult struct {
	Text string
	// Truncated means the answer reached its token limit before it ended.
	Truncated bool
}

// Client calls one chat completions endpoint with one API key.
type Client struct {
	endpoint   string
	apiKey     string
	tokenLimit TokenLimit
	http       *http.Client
}

// NormalizeEndpoint checks a base address such as https://api.openai.com/v1
// and drops a trailing slash or a /chat/completions pasted in by mistake.
func NormalizeEndpoint(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", errors.New("the provider has no endpoint")
	}
	parsed, err := url.Parse(raw)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
		return "", errors.New("the provider's endpoint is not a full address")
	}
	if parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("the provider's endpoint can't include a user name, a query or a fragment")
	}
	path := strings.TrimRight(parsed.Path, "/")
	path = strings.TrimSuffix(path, "/chat/completions")
	return parsed.Scheme + "://" + parsed.Host + path, nil
}

// New returns a client. The key may be empty for a server that needs none.
// httpClient may be nil for a plain client with a two-minute timeout; servers
// pass one that refuses private addresses.
func New(endpoint, apiKey string, tokenLimit TokenLimit, httpClient *http.Client) (*Client, error) {
	normalized, err := NormalizeEndpoint(endpoint)
	if err != nil {
		return nil, err
	}
	if tokenLimit != MaxCompletionTokens && tokenLimit != MaxTokens {
		tokenLimit = MaxTokens
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 2 * time.Minute}
	}
	return &Client{endpoint: normalized, apiKey: strings.TrimSpace(apiKey), tokenLimit: tokenLimit, http: httpClient}, nil
}

type contentPart struct {
	Type     string    `json:"type"`
	Text     string    `json:"text,omitempty"`
	ImageURL *imageURL `json:"image_url,omitempty"`
}

type imageURL struct {
	URL string `json:"url"`
}

// ReadText sends the images, then the instructions, in one user message and
// returns the text of the model's answer.
func (c *Client) ReadText(ctx context.Context, request TextRequest) (*TextResult, error) {
	model := strings.TrimSpace(request.Model)
	if model == "" {
		return nil, errors.New("a model is required")
	}
	if len(request.Images) == 0 {
		return nil, errors.New("at least one image is required")
	}
	parts := make([]contentPart, 0, len(request.Images)+1)
	for _, image := range request.Images {
		dataURL := "data:" + image.MediaType + ";base64," + base64.StdEncoding.EncodeToString(image.Data)
		parts = append(parts, contentPart{Type: "image_url", ImageURL: &imageURL{URL: dataURL}})
	}
	parts = append(parts, contentPart{Type: "text", Text: request.Instructions})
	payload := map[string]any{
		"model":    model,
		"messages": []map[string]any{{"role": "user", "content": parts}},
	}
	if request.MaxTokens > 0 {
		payload[string(c.tokenLimit)] = request.MaxTokens
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, errors.Wrap(err, "failed to encode the request")
	}
	httpRequest, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return nil, errors.Wrap(err, "failed to build the request")
	}
	if c.apiKey != "" {
		httpRequest.Header.Set("Authorization", "Bearer "+c.apiKey)
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	response, err := c.http.Do(httpRequest)
	if err != nil {
		return nil, errors.Wrap(err, "failed to reach the AI provider")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, statusError(response)
	}
	var answer struct {
		Choices []struct {
			Message struct {
				// Content is a string, or on some servers a list of parts.
				Content json.RawMessage `json:"content"`
				Refusal string          `json:"refusal"`
			} `json:"message"`
			FinishReason string `json:"finish_reason"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 8<<20)).Decode(&answer); err != nil {
		return nil, errors.Wrap(ErrNotFound, "the answer was not a chat completions response")
	}
	if len(answer.Choices) == 0 {
		return &TextResult{}, nil
	}
	choice := answer.Choices[0]
	if refusal := strings.TrimSpace(choice.Message.Refusal); refusal != "" {
		return nil, errors.Wrap(ErrBlocked, refusal)
	}
	text := strings.TrimSpace(contentText(choice.Message.Content))
	switch choice.FinishReason {
	case "length":
		return &TextResult{Text: text, Truncated: true}, nil
	case "content_filter":
		return nil, errors.Wrap(ErrBlocked, "content filter")
	default:
		return &TextResult{Text: text}, nil
	}
}

// contentText reads a message's content, whether a string or a list of parts.
func contentText(raw json.RawMessage) string {
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return text
	}
	var parts []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &parts) != nil {
		return ""
	}
	var joined strings.Builder
	for _, part := range parts {
		if part.Type == "" || part.Type == "text" || part.Type == "output_text" {
			joined.WriteString(part.Text)
		}
	}
	return joined.String()
}

// statusError turns an error response into one of the package's errors,
// adding the provider's own message (which never contains the key).
func statusError(response *http.Response) error {
	var payload struct {
		Error json.RawMessage `json:"error"`
	}
	raw, _ := io.ReadAll(io.LimitReader(response.Body, maxErrorBody))
	_ = json.Unmarshal(raw, &payload)
	message := errorMessage(payload.Error)
	var base error
	switch response.StatusCode {
	case http.StatusBadRequest, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity:
		base = ErrBadRequest
	case http.StatusUnauthorized, http.StatusForbidden:
		base = ErrUnauthorized
	case http.StatusNotFound:
		base = ErrNotFound
	case http.StatusTooManyRequests:
		base = ErrRateLimited
	case http.StatusInternalServerError, http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		base = ErrOverloaded
	default:
		base = errors.Errorf("the AI provider answered %d", response.StatusCode)
	}
	if message != "" {
		return errors.Wrap(base, message)
	}
	return base
}

// errorMessage reads OpenAI's {"error": {"message": …}} or a server's {"error": "…"}.
func errorMessage(raw json.RawMessage) string {
	var detailed struct {
		Message string `json:"message"`
	}
	if json.Unmarshal(raw, &detailed) == nil && detailed.Message != "" {
		return truncate(strings.TrimSpace(detailed.Message))
	}
	var plain string
	if json.Unmarshal(raw, &plain) == nil {
		return truncate(strings.TrimSpace(plain))
	}
	return ""
}

// truncate keeps a provider's message to a readable length.
func truncate(message string) string {
	const limit = 400
	if len(message) <= limit {
		return message
	}
	return message[:limit] + "…"
}
