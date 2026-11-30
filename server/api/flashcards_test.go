package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

const mobyDickDeck = `#flashcards
**Flashcards: Moby-Dick** · Loomings

<details>
<summary>Who tells the story?</summary>

Ishmael.

</details>

<details open>
<summary>What is a &lt;lay&gt;?</summary>

A sailor's share
of the voyage's profit.

<details>
<summary>Aside</summary>

Paid at the end.

</details>
</details>

<details>
<summary>Unanswered</summary>
</details>

Q: Who is the captain?
A: Ahab.
Q: Which ship?
A: The Pequod,
out of Nantucket.

Q: No answer here`

func TestSplitFlashcardAnswer(t *testing.T) {
	for _, test := range []struct{ text, answer, note string }{
		{"51\n\n> [!NOTE]\n> AH = 51, ESP = 50.", "51", "AH = 51, ESP = 50."},
		{"First line\n\nsecond paragraph\n\n> [!tip] Remember\n> both parts", "First line\n\nsecond paragraph", "Remember\nboth parts"},
		{"> [!NOTE]\n> only a note", "only a note", ""},
		{"Ishmael.\n\nThe narrator.\n\nAnd more.", "Ishmael.", "The narrator.\n\nAnd more."},
		{"<details>\n<summary>x</summary>\n\n> [!NOTE]\n> inside\n\n</details>", "<details>\n<summary>x</summary>\n\n> [!NOTE]\n> inside\n\n</details>", ""},
		{"Just this", "Just this", ""},
	} {
		answer, note := splitFlashcardAnswer(test.text)
		require.Equal(t, test.answer, answer, test.text)
		require.Equal(t, test.note, note, test.text)
	}
}

func TestReadFlashcardChoices(t *testing.T) {
	right, wrong, ok := readFlashcardChoices("- [x] 51\n- [ ] 50\n- [ ] 17")
	require.True(t, ok)
	require.Equal(t, "51", right)
	require.Equal(t, []string{"50", "17"}, wrong)
	right, wrong, ok = readFlashcardChoices("- [x] AES\n- [x] DES\n- [ ] RSA")
	require.True(t, ok)
	require.Equal(t, "AES, DES", right)
	require.Equal(t, []string{"RSA"}, wrong)
	for _, answer := range []string{"- [x] 51", "- [x] 51\n- [x] 50", "- [ ] 51\n- [ ] 50", "51\n- [ ] 50", "Just text"} {
		_, _, ok := readFlashcardChoices(answer)
		require.False(t, ok, answer)
	}
	card := newFlashcard("AH?", "- [x] 51\n- [ ] 50\n\n> [!NOTE]\n> ESP = 50.")
	require.Equal(t, flashcard{Question: "AH?", Answer: "51", Note: "ESP = 50.", Choices: []string{"50"}}, card)
}

func TestParseFlashcards(t *testing.T) {
	cards := parseFlashcards(mobyDickDeck)
	require.Equal(t, []flashcard{
		{Question: "Who tells the story?", Answer: "Ishmael."},
		{Question: "What is a <lay>?", Answer: "A sailor's share\nof the voyage's profit.", Note: "<details>\n<summary>Aside</summary>\n\nPaid at the end.\n\n</details>"},
		{Question: "Who is the captain?", Answer: "Ahab."},
		{Question: "Which ship?", Answer: "The Pequod,\nout of Nantucket."},
	}, cards)
	require.Empty(t, parseFlashcards("Just a note\n\n<details>\nno summary\n</details>"))
	require.Len(t, parseFlashcards(strings.ReplaceAll(mobyDickDeck, "\n", "\r\n")), 4)
}

// The route reads a deck the caller can read and, with no text generation set
// up, says so before spending anything.
func TestFlashcardChoicesRoute(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	mux := http.NewServeMux()
	service.RegisterFlashcardRoutes(mux)

	newUser := func(username string) (*store.User, string) {
		user, err := service.Store.CreateUser(ctx, &store.User{Username: username, Role: store.RoleUser, Email: username + "@example.com", PasswordHash: "hash"})
		require.NoError(t, err)
		token, _, err := auth.GenerateAccessTokenV2(user.ID, user.Username, string(user.Role), string(user.RowStatus), user.PasswordHash, []byte(service.Secret))
		require.NoError(t, err)
		return user, token
	}
	post := func(token, body string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/api/flashcards/choices", strings.NewReader(body))
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, request)
		return recorder
	}

	will, willToken := newUser("will")
	_, seanToken := newUser("sean")
	_, err := service.Store.CreateMemo(ctx, &store.Memo{UID: "deck", CreatorID: will.ID, Content: mobyDickDeck, Visibility: store.Private})
	require.NoError(t, err)
	_, err = service.Store.CreateMemo(ctx, &store.Memo{UID: "plain", CreatorID: will.ID, Content: "No cards here", Visibility: store.Private})
	require.NoError(t, err)

	require.Equal(t, http.StatusUnauthorized, post("", `{"memo":"memos/deck"}`).Code)
	require.Equal(t, http.StatusBadRequest, post(willToken, `not json`).Code)
	require.Equal(t, http.StatusNotFound, post(willToken, `{"memo":"memos/missing"}`).Code)
	// Someone else's private deck is not theirs to quiz on.
	require.Equal(t, http.StatusNotFound, post(seanToken, `{"memo":"memos/deck"}`).Code)

	// A memo without cards needs no model.
	recorder := post(willToken, `{"memo":"memos/plain"}`)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	response := flashcardChoicesResponse{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	require.Empty(t, response.Cards)

	// A deck with no text generation set up is refused before any call.
	require.Equal(t, http.StatusPreconditionFailed, post(willToken, `{"memo":"memos/deck"}`).Code)

	// A quiz on some of the cards asks only about those; a question with its own
	// answers to choose from needs no model either.
	_, err = service.Store.CreateMemo(ctx, &store.Memo{
		UID:        "questions",
		CreatorID:  will.ID,
		Content:    "#flashcards\n\n<details>\n<summary>AH?</summary>\n\n- [x] 51\n- [ ] 50\n\n</details>\n\nQ: Captain?\nA: Ahab.",
		Visibility: store.Private,
	})
	require.NoError(t, err)
	recorder = post(willToken, `{"memo":"memos/questions","questions":["AH?"]}`)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	response = flashcardChoicesResponse{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	require.Equal(t, []flashcardChoice{{Question: "AH?", Answer: "51", Wrong: []string{"50"}}}, response.Cards)
}
