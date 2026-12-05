package store

// WatchAttachments has watch called with the ID of every attachment that is
// created or changed through the store: a new file, a replaced one, or one
// bound to a memo. It lets a background job look only at what changed, where
// the attachment's own times can't say (replacing a memo's file keeps them).
// watch must return quickly; it is called on the request's goroutine.
func (s *Store) WatchAttachments(watch func(attachmentID int32)) {
	s.attachmentWatch.Store(&watch)
}

func (s *Store) attachmentChanged(attachmentID int32) {
	if watch := s.attachmentWatch.Load(); watch != nil {
		(*watch)(attachmentID)
	}
}
