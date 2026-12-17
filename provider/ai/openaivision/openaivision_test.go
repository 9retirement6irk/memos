package openaivision

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

const testKey = "test-openai-key-not-real"

func TestNormalizeEndpoint(t *testing.T) {
	for raw, want := range map[string]string{
		"https://api.openai.com/v1":                   "https://api.openai.com/v1",
		"https://api.openai.com/v1/":                  "https://api.openai.com/v1",
		"https://llm.example.com/v1/chat/completions": "https://llm.example.com/v1",
		"http://localhost:4000":                       "http://localhost:4000",
	} {
		got, err := NormalizeEndpoint(raw)
		require.NoError(t, err, raw)
		require.Equal(t, want, got, raw)
	}
	for _, raw := range []string{"", "api.openai.com/v1", "ftp://example.com", "https://user:pw@example.com", "https://example.com/?key=1"} {
		_, err := NormalizeEndpoint(raw)
		require.Error(t, err, raw)
	}
}

type sentRequest struct {
	Model    string `json:"model"`
	Messages []struct {
		Role    string `json:"role"`
		Content []struct {
			Type     string `json:"type"`
			Text     string `json:"text"`
			ImageURL *struct {
				URL string `json:"url"`
			} `json:"image_url"`
		} `json:"content"`
	} `json:"messages"`
	MaxTokens           int `json:"max_tokens"`
	MaxCompletionTokens int `json:"max_completion_tokens"`
}

func TestReadText(t *testing.T) {
	var got sentRequest
	var path, authorization string
	answer := `{"choices":[{"message":{"role":"assistant","content":" Line one\nLine two \n"},"finish_reason":"stop"}]}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, http.MethodPost, r.Method)
		require.Equal(t, "application/json", r.Header.Get("Content-Type"))
		path = r.URL.Path
		authorization = r.Header.Get("Authorization")
		got = sentRequest{}
		require.NoError(t, json.NewDecoder(r.Body).Decode(&got))
		_, _ = w.Write([]byte(answer))
	}))
	defer server.Close()
	client, err := New(server.URL+"/v1", testKey, MaxCompletionTokens, server.Client())
	require.NoError(t, err)
	images := []Image{{MediaType: "image/png", Data: []byte("png-1")}, {MediaType: "image/jpeg", Data: []byte("jpg-2")}}

	result, err := client.ReadText(context.Background(), TextRequest{Model: "gpt-5-mini", Instructions: "Transcribe.", Images: images, MaxTokens: 4096})
	require.NoError(t, err)
	require.Equal(t, "/v1/chat/completions", path)
	require.Equal(t, "Bearer "+testKey, authorization)
	require.Equal(t, "Line one\nLine two", result.Text)
	require.False(t, result.Truncated)
	require.Equal(t, "gpt-5-mini", got.Model)
	require.Len(t, got.Messages, 1)
	require.Equal(t, "user", got.Messages[0].Role)
	parts := got.Messages[0].Content
	require.Len(t, parts, 3)
	require.Equal(t, "image_url", parts[0].Type)
	require.Equal(t, "data:image/png;base64,"+base64.StdEncoding.EncodeToString([]byte("png-1")), parts[0].ImageURL.URL)
	require.Equal(t, "data:image/jpeg;base64,"+base64.StdEncoding.EncodeToString([]byte("jpg-2")), parts[1].ImageURL.URL)
	require.Equal(t, "text", parts[2].Type)
	require.Equal(t, "Transcribe.", parts[2].Text)
	// OpenAI's own field, and not the older one beside it.
	require.Equal(t, 4096, got.MaxCompletionTokens)
	require.Zero(t, got.MaxTokens)

	// Content as a list of parts, as some servers send it.
	answer = `{"choices":[{"message":{"content":[{"type":"text","text":"From "},{"type":"text","text":"parts"}]},"finish_reason":"stop"}]}`
	result, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: images})
	require.NoError(t, err)
	require.Equal(t, "From parts", result.Text)
	// No limit asked for: no limit sent.
	require.Zero(t, got.MaxCompletionTokens)

	answer = `{"choices":[{"message":{"content":"Partial"},"finish_reason":"length"}]}`
	result, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: images})
	require.NoError(t, err)
	require.True(t, result.Truncated)
	require.Equal(t, "Partial", result.Text)

	answer = `{"choices":[{"message":{"content":null,"refusal":"I can't help with that."},"finish_reason":"stop"}]}`
	_, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: images})
	require.ErrorIs(t, err, ErrBlocked)
	require.Contains(t, err.Error(), "can't help")

	answer = `{"choices":[{"message":{"content":""},"finish_reason":"content_filter"}]}`
	_, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: images})
	require.ErrorIs(t, err, ErrBlocked)

	answer = `{"choices":[]}`
	result, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: images})
	require.NoError(t, err)
	require.Empty(t, result.Text)

	answer = `not json`
	_, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: images})
	require.ErrorIs(t, err, ErrNotFound)
}

func TestCompatibleServers(t *testing.T) {
	var got sentRequest
	var authorization string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authorization = r.Header.Get("Authorization")
		require.NoError(t, json.NewDecoder(r.Body).Decode(&got))
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}`))
	}))
	defer server.Close()

	// The older token field, and no key for a server that needs none.
	client, err := New(server.URL, "", MaxTokens, server.Client())
	require.NoError(t, err)
	_, err = client.ReadText(context.Background(), TextRequest{Model: "claude-haiku-latest", Images: []Image{{MediaType: "image/png", Data: []byte("x")}}, MaxTokens: 100})
	require.NoError(t, err)
	require.Empty(t, authorization)
	require.Equal(t, 100, got.MaxTokens)
	require.Zero(t, got.MaxCompletionTokens)
}

func TestReadTextErrors(t *testing.T) {
	status, body := http.StatusBadRequest, `{"error":{"message":"Invalid image: this model does not support image input.","type":"invalid_request_error"}}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	defer server.Close()
	client, err := New(server.URL, testKey, MaxTokens, server.Client())
	require.NoError(t, err)
	image := []Image{{MediaType: "image/png", Data: []byte("x")}}

	_, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: image})
	require.ErrorIs(t, err, ErrBadRequest)
	require.Contains(t, err.Error(), "does not support image input")
	require.NotContains(t, err.Error(), testKey)

	// A server that puts a plain string in "error".
	status, body = http.StatusUnauthorized, `{"error":"Authentication Error, Invalid proxy server token passed."}`
	_, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: image})
	require.ErrorIs(t, err, ErrUnauthorized)
	require.Contains(t, err.Error(), "Invalid proxy server token")

	for code, want := range map[int]error{
		http.StatusForbidden:          ErrUnauthorized,
		http.StatusNotFound:           ErrNotFound,
		http.StatusTooManyRequests:    ErrRateLimited,
		http.StatusServiceUnavailable: ErrOverloaded,
		http.StatusBadGateway:         ErrOverloaded,
	} {
		status, body = code, ""
		_, err = client.ReadText(context.Background(), TextRequest{Model: "m", Images: image})
		require.ErrorIs(t, err, want, code)
	}

	_, err = client.ReadText(context.Background(), TextRequest{Model: " ", Images: image})
	require.Error(t, err)
	_, err = client.ReadText(context.Background(), TextRequest{Model: "m"})
	require.Error(t, err)
}
