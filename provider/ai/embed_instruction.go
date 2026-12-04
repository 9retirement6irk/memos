package ai

import "strings"

// queryInstructions are the texts some open embedding models are trained to
// see in front of a search query, and not in front of the documents it is
// compared with. Without it such a model embeds a query as one more document,
// and unrelated texts score closer. Each entry is a part of a model's name, in
// lower case, and what goes in front of the query.
//
// Only models whose documents are embedded as they are belong here: an entry
// changes how queries are embedded, never the stored embeddings of memos.
var queryInstructions = []struct {
	model  string
	prefix string
}{
	// Qwen3-Embedding: "Instruct: <task>\nQuery:<query>".
	{"qwen3-embedding", "Instruct: Given a search query, retrieve notes that are about the query's subject\nQuery:"},
	// BAAI's English bge v1.5 models, and mixedbread's mxbai-embed.
	{"bge-small-en", "Represent this sentence for searching relevant passages: "},
	{"bge-base-en", "Represent this sentence for searching relevant passages: "},
	{"bge-large-en", "Represent this sentence for searching relevant passages: "},
	{"mxbai-embed", "Represent this sentence for searching relevant passages: "},
}

// queryInstruction returns what goes in front of a search query for model, or
// nothing for a model that takes queries as they are.
func queryInstruction(model string) string {
	name := strings.ToLower(model)
	for _, instruction := range queryInstructions {
		if strings.Contains(name, instruction.model) {
			return instruction.prefix
		}
	}
	return ""
}

// withQueryInstruction returns texts as model expects search queries. The
// result is texts itself when the model has no instruction.
func withQueryInstruction(model string, texts []string) []string {
	prefix := queryInstruction(model)
	if prefix == "" {
		return texts
	}
	instructed := make([]string, len(texts))
	for i, text := range texts {
		instructed[i] = prefix + text
	}
	return instructed
}
