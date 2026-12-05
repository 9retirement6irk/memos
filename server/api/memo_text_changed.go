package api

// MemoTextChanged tells the rest of the server that a background job wrote to
// a memo's text, as an edit through the API would: semantic search indexes the
// memo again, and open browsers refresh it.
func (s *APIService) MemoTextChanged(memoID int32) {
	s.MemoEmbedding.NotifyMemos(memoID)
	if s.SSEHub != nil {
		s.SSEHub.publishMemoChanged()
	}
}
