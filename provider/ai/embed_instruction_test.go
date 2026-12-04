package ai

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestQueryInstruction(t *testing.T) {
	require.Equal(t, "Instruct: Given a search query, retrieve notes that are about the query's subject\nQuery:",
		queryInstruction("Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0"))
	require.NotEmpty(t, queryInstruction("qwen3-embedding"))
	require.NotEmpty(t, queryInstruction("BAAI/bge-base-en-v1.5"))
	require.NotEmpty(t, queryInstruction("mxbai-embed-large"))
	// Models that take queries as they are, or that also mark their documents.
	for _, model := range []string{"text-embedding-3-small", "bge-m3", "nomic-embed-text", "qwen3", ""} {
		require.Empty(t, queryInstruction(model), model)
	}

	texts := []string{"dentist"}
	require.Equal(t, []string{"Represent this sentence for searching relevant passages: dentist"}, withQueryInstruction("bge-small-en-v1.5", texts))
	require.Equal(t, []string{"dentist"}, texts, "the caller's texts are left as they are")
	require.Equal(t, texts, withQueryInstruction("text-embedding-3-small", texts))
}

func TestEmbedTellsTheModelWhichTextIsTheQuery(t *testing.T) {
	var inputs [][]any
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		require.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		input, ok := body["input"].([]any)
		require.True(t, ok)
		inputs = append(inputs, input)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"object":"list","model":"m","usage":{"prompt_tokens":1,"total_tokens":1},"data":[
			{"object":"embedding","index":0,"embedding":[1,0]}]}`)
	}))
	defer upstream.Close()

	cfg := ProviderConfig{Type: ProviderOpenAICompatible, Endpoint: upstream.URL + "/v1", APIKey: "key"}
	_, err := Embed(t.Context(), cfg, "qwen3-embedding", []string{"what to cook"}, EmbeddingQuery)
	require.NoError(t, err)
	_, err = Embed(t.Context(), cfg, "qwen3-embedding", []string{"Pad thai recipe"}, EmbeddingDocument)
	require.NoError(t, err)
	_, err = Embed(t.Context(), cfg, "text-embedding-3-small", []string{"what to cook"}, EmbeddingQuery)
	require.NoError(t, err)

	require.Equal(t, [][]any{
		{"Instruct: Given a search query, retrieve notes that are about the query's subject\nQuery:what to cook"},
		{"Pad thai recipe"},
		{"what to cook"},
	}, inputs)
}
