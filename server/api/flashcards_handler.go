package api

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/access"
	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/internal/ratelimit"
	"github.com/usememos/memos/provider/ai"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

const (
	// flashcardChoicesMaxCards bounds how many cards of a deck one quiz asks about.
	flashcardChoicesMaxCards = 200
	// flashcardChoicesMaxBody bounds the request: a memo name and up to the
	// quiz's questions.
	flashcardChoicesMaxBody = 256 << 10
	// flashcardChoicesBatch is how many cards go to the model in one call. The
	// batches run side by side, so a long deck takes about as long as a short one
	// and each reply stays small enough to come back whole.
	flashcardChoicesBatch = 50
	// flashcardChoiceMaxRunes is the longest question or answer sent; a card
	// with a longer answer isn't asked about and is checked by hand instead.
	flashcardChoiceMaxRunes = 300
)

type flashcardChoicesRequest struct {
	// Memo is the deck's resource name, memos/{memo}.
	Memo string `json:"memo"`
	// Questions limits the quiz to the deck's cards with these questions,
	// when the quiz asks only some of them; empty asks about the whole deck.
	Questions []string `json:"questions"`
}

type flashcardChoice struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
	Note     string `json:"note"`
	// Wrong holds the card's own wrong answers, else the AI's; empty for a card it wasn't asked about.
	Wrong []string `json:"wrong"`
}

type flashcardChoicesResponse struct {
	Cards []flashcardChoice `json:"cards"`
}

// RegisterFlashcardRoutes registers the fork's route that writes wrong answers
// for a flashcard deck's multiple-choice quiz, with the instance's text
// generation provider (Settings > AI > Text generation).
//
// It takes the deck by name, not its cards: the server reads the cards from a
// memo the caller can read, so the route can't be used to send the model
// anything else. Each request is charged to the caller under
// ratelimit.ScopeFlashcardChoicesUser.
func (s *APIService) RegisterFlashcardRoutes(mux *http.ServeMux) {
	authenticator := auth.NewAuthenticator(s.Store, s.Secret)
	mux.Handle("POST /api/flashcards/choices", httphandler.Func(func(w http.ResponseWriter, r *http.Request) error {
		return s.handleFlashcardChoices(w, r, authenticator)
	}))
}

func (s *APIService) handleFlashcardChoices(w http.ResponseWriter, r *http.Request, authenticator *auth.Authenticator) error {
	ctx := r.Context()
	userID := getSSEClientUserID(authenticator.Authenticate(ctx, r.Header.Get("Authorization")))
	if userID == 0 {
		return &httphandler.Error{Code: http.StatusUnauthorized, Message: "authentication required"}
	}
	user, err := s.Store.GetUser(ctx, &store.FindUser{ID: &userID})
	if err != nil || user == nil {
		return &httphandler.Error{Code: http.StatusUnauthorized, Message: "authentication required"}
	}
	request := flashcardChoicesRequest{}
	if err := json.NewDecoder(io.LimitReader(r.Body, flashcardChoicesMaxBody)).Decode(&request); err != nil {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: "invalid request body"}
	}
	notFound := &httphandler.Error{Code: http.StatusNotFound, Message: "memo not found"}
	uid, err := ExtractMemoUIDFromName(strings.TrimSpace(request.Memo))
	if err != nil {
		return notFound
	}
	memo, err := s.Store.GetMemo(ctx, &store.FindMemo{UID: &uid})
	if err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to get memo", Cause: err}
	}
	if memo == nil {
		return notFound
	}
	readContext, err := s.buildMemoReadContextForViewer(ctx, memo, user, false, nil)
	if err != nil || !access.CheckMemoReadContext(readContext).Allowed() {
		return notFound
	}

	cards := parseFlashcards(memo.Content)
	if len(request.Questions) > 0 {
		wanted := make(map[string]bool, len(request.Questions))
		for _, question := range request.Questions {
			wanted[question] = true
		}
		cards = slices.DeleteFunc(cards, func(card flashcard) bool { return !wanted[card.Question] })
	}
	if len(cards) > flashcardChoicesMaxCards {
		cards = cards[:flashcardChoicesMaxCards]
	}
	response := flashcardChoicesResponse{Cards: make([]flashcardChoice, len(cards))}
	asked := []ai.Flashcard{}
	askedIndex := []int{}
	for i, card := range cards {
		response.Cards[i] = flashcardChoice{Question: card.Question, Answer: card.Answer, Note: card.Note, Wrong: []string{}}
		// A card with its own wrong answers keeps them, and the AI isn't asked about it.
		if len(card.Choices) > 0 {
			response.Cards[i].Wrong = card.Choices
			continue
		}
		if utf8.RuneCountInString(card.Question) <= flashcardChoiceMaxRunes && utf8.RuneCountInString(card.Answer) <= flashcardChoiceMaxRunes {
			asked = append(asked, ai.Flashcard{Question: card.Question, Answer: card.Answer})
			askedIndex = append(askedIndex, i)
		}
	}
	if len(asked) == 0 {
		return httphandler.JSON(w, http.StatusOK, response)
	}

	setting, err := s.Store.GetInstanceAISetting(ctx)
	if err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to get AI settings", Cause: err}
	}
	cfg := setting.GetTextGeneration()
	if cfg.GetProviderId() == "" || cfg.GetModel() == "" {
		return &httphandler.Error{Code: http.StatusPreconditionFailed, Message: "text generation is not configured"}
	}
	provider, err := s.resolveAIProvider(setting, cfg.ProviderId)
	if err != nil {
		return &httphandler.Error{Code: http.StatusPreconditionFailed, Message: "the text generation provider is not available"}
	}
	// Charged last, so only a request that reaches the provider spends the budget.
	if s.RateLimiter != nil && !s.RateLimiter.Consume(ratelimit.ScopeFlashcardChoicesUser, userKey(user.ID), 1).Allowed {
		return &httphandler.Error{Code: http.StatusTooManyRequests, Message: "too many quiz requests; try again later"}
	}
	// Each batch fills in its own cards; a batch that fails leaves its cards to
	// be checked by hand, and only a quiz where every batch failed is an error.
	batches := (len(asked) + flashcardChoicesBatch - 1) / flashcardChoicesBatch
	failures := make([]error, batches)
	var group sync.WaitGroup
	for b := range batches {
		start := b * flashcardChoicesBatch
		end := min(start+flashcardChoicesBatch, len(asked))
		group.Go(func() {
			wrong, err := ai.FlashcardChoices(ctx, provider, cfg.Model, asked[start:end])
			if err != nil {
				failures[b] = err
				return
			}
			for n, i := range askedIndex[start:end] {
				if n < len(wrong) {
					response.Cards[i].Wrong = wrong[n]
				}
			}
		})
	}
	group.Wait()
	if ctx.Err() != nil {
		return &httphandler.Error{Code: http.StatusRequestTimeout, Message: "request cancelled"}
	}
	failed := 0
	for _, err := range failures {
		if err == nil {
			continue
		}
		failed++
		// The caller gets a fixed message; the cause goes to the log.
		logAIFailure("flashcard_choices", provider, cfg.Model, ai.ClassifyFailure(err))
	}
	if failed == batches {
		message := "failed to write answer choices"
		if st, ok := status.FromError(newAIFailureError("failed to write answer choices: ", provider, ai.ClassifyFailure(failures[0]))); ok && st.Code() != codes.Unknown {
			message = st.Message()
		}
		return &httphandler.Error{Code: http.StatusBadGateway, Message: message}
	}
	return httphandler.JSON(w, http.StatusOK, response)
}
