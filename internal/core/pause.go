package core

import (
	"context"
	"sync"
)

// PauseController gates a group of transfers. Each pause owns a channel shared
// by its waiters. Cancelling one context wakes it without resuming the others.
type PauseController struct {
	mu      sync.Mutex
	resumed chan struct{}
}

func NewPauseController() *PauseController { return &PauseController{} }

func (pc *PauseController) Pause() {
	pc.mu.Lock()
	defer pc.mu.Unlock()
	if pc.resumed == nil {
		pc.resumed = make(chan struct{})
	}
}

func (pc *PauseController) Resume() {
	pc.mu.Lock()
	defer pc.mu.Unlock()
	if pc.resumed != nil {
		close(pc.resumed)
		pc.resumed = nil
	}
}

func (pc *PauseController) IsPaused() bool {
	pc.mu.Lock()
	defer pc.mu.Unlock()
	return pc.resumed != nil
}

// WaitIfPaused returns false as soon as the caller is cancelled, even when
// the transfer manager has not explicitly resumed the remaining jobs.
func (pc *PauseController) WaitIfPaused(ctx context.Context) bool {
	for {
		pc.mu.Lock()
		resumed := pc.resumed
		pc.mu.Unlock()
		if resumed == nil {
			return ctx.Err() == nil
		}
		select {
		case <-ctx.Done():
			return false
		case <-resumed:
			// Recheck in case the group was paused again before we woke.
		}
	}
}
