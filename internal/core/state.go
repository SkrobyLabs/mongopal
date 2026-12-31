// Package core provides shared application state and event handling.
package core

import (
	"context"
	"errors"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/mongo"

	"github.com/peternagy/mongopal/internal/types"
)

// DefaultQueryTimeout is the default timeout for database queries.
const DefaultQueryTimeout = 30 * time.Second

// DefaultConnectTimeout is the default timeout for connection attempts.
const DefaultConnectTimeout = 10 * time.Second

// AppState holds the shared application state.
type AppState struct {
	Clients            map[string]*mongo.Client      // Active connections by ID
	Connecting         map[string]bool               // Connection IDs currently being connected (to prevent races)
	connectingAttempts map[string]*ConnectionAttempt // Cancellable connection attempts, protected by Mu
	SavedConnections   []types.SavedConnection       // In-memory cache of saved connections
	Folders            []types.Folder                // Connection folders
	ConfigDir          string                        // Config directory path
	Mu                 sync.RWMutex
	CancelMu           sync.Mutex                    // Mutex for export/import cancel functions
	ExportCancels      map[string]context.CancelFunc // Cancel functions for ongoing exports (keyed by export ID)
	ImportCancel       context.CancelFunc            // Cancel function for ongoing import
	ExportPause        *PauseController              // Pause controller for export operations
	ImportPause        *PauseController              // Pause controller for import operations
	Dialogs            FileDialogs                   // Native file and directory selection
	DisableEvents      bool                          // Disable event emission (for tests)
	Emitter            EventEmitter                  // Event emitter for UI notifications
}

// NewAppState creates a new AppState with initialized maps.
func NewAppState() *AppState {
	return &AppState{
		Clients:            make(map[string]*mongo.Client),
		Connecting:         make(map[string]bool),
		connectingAttempts: make(map[string]*ConnectionAttempt),
		SavedConnections:   []types.SavedConnection{},
		Folders:            []types.Folder{},
		ExportCancels:      make(map[string]context.CancelFunc),
		ExportPause:        NewPauseController(),
		ImportPause:        NewPauseController(),
	}
}

// ConnectionInProgressError is returned when a connection attempt is already in progress.
type ConnectionInProgressError struct {
	ConnID string
}

func (e *ConnectionInProgressError) Error() string {
	return "connection attempt already in progress for " + e.ConnID
}

// ConnectionAttempt identifies one in-flight connection attempt. Its identity
// prevents an older completion from changing the state of a newer attempt.
type ConnectionAttempt struct {
	ctx    context.Context
	cancel context.CancelFunc
}

// Context is cancelled when the attempt is detached by disconnect or shutdown.
func (a *ConnectionAttempt) Context() context.Context { return a.ctx }

// DetachedConnection is a logical detach performed under AppState.Mu. Call
// Cancel and clean up Client only after the state lock has been released.
type DetachedConnection struct {
	ID     string
	Client *mongo.Client
	Cancel context.CancelFunc
}

// StartConnecting registers and returns a cancellable attempt. Returns an
// error if another attempt for the same connection is already registered.
func (s *AppState) StartConnecting(connID string) (*ConnectionAttempt, error) {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	if s.Connecting[connID] {
		return nil, &ConnectionInProgressError{ConnID: connID}
	}
	ctx, cancel := context.WithCancel(context.Background())
	attempt := &ConnectionAttempt{ctx: ctx, cancel: cancel}
	s.Connecting[connID] = true
	s.connectingAttempts[connID] = attempt
	return attempt, nil
}

// FinishConnecting removes an attempt only when it is still the current
// attempt for connID. This makes delayed completion ABA-safe.
func (s *AppState) FinishConnecting(connID string, attempt *ConnectionAttempt) {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	if s.connectingAttempts[connID] == attempt {
		delete(s.connectingAttempts, connID)
		delete(s.Connecting, connID)
	}
}

// GetClient returns the MongoDB client for a connection, or error if not connected.
func (s *AppState) GetClient(connID string) (*mongo.Client, error) {
	return s.client(connID, false)
}

// GetWriteClient checks the current saved policy under the same lock as the
// client lookup. A connection can become read-only while a dialog is open.
func (s *AppState) GetWriteClient(connID string) (*mongo.Client, error) {
	return s.client(connID, true)
}

var ErrReadOnly = errors.New("cannot write to a read-only connection")

func (s *AppState) client(connID string, write bool) (*mongo.Client, error) {
	s.Mu.RLock()
	defer s.Mu.RUnlock()
	if write {
		for _, conn := range s.SavedConnections {
			if conn.ID == connID && conn.ReadOnly {
				return nil, ErrReadOnly
			}
		}
	}
	client, ok := s.Clients[connID]
	if !ok {
		return nil, &NotConnectedError{ConnID: connID}
	}
	return client, nil
}

// PublishClient conditionally installs a client for the current attempt. It
// returns a replaced client for cleanup by the caller, after releasing Mu.
func (s *AppState) PublishClient(connID string, attempt *ConnectionAttempt, client *mongo.Client) (*mongo.Client, bool) {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	if s.connectingAttempts[connID] != attempt || attempt.Context().Err() != nil {
		return nil, false
	}
	existing := s.Clients[connID]
	s.Clients[connID] = client
	delete(s.connectingAttempts, connID)
	delete(s.Connecting, connID)
	return existing, true
}

// DetachConnection removes both the active client and in-flight attempt in a
// single bounded transition. The returned cancellation callback must be
// invoked outside the state lock.
func (s *AppState) DetachConnection(connID string) DetachedConnection {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	detached := DetachedConnection{ID: connID, Client: s.Clients[connID]}
	if attempt := s.connectingAttempts[connID]; attempt != nil {
		detached.Cancel = attempt.cancel
	}
	delete(s.Clients, connID)
	delete(s.connectingAttempts, connID)
	delete(s.Connecting, connID)
	return detached
}

// DetachAll atomically removes all active clients and pending attempts. Driver
// calls and cancellation callbacks are intentionally left to the caller.
func (s *AppState) DetachAll() []DetachedConnection {
	s.Mu.Lock()
	defer s.Mu.Unlock()
	byID := make(map[string]DetachedConnection, len(s.Clients)+len(s.connectingAttempts))
	for id, client := range s.Clients {
		byID[id] = DetachedConnection{ID: id, Client: client}
	}
	for id, attempt := range s.connectingAttempts {
		detached := byID[id]
		detached.ID = id
		detached.Cancel = attempt.cancel
		byID[id] = detached
	}
	result := make([]DetachedConnection, 0, len(byID))
	for _, detached := range byID {
		result = append(result, detached)
	}
	s.Clients = make(map[string]*mongo.Client)
	s.Connecting = make(map[string]bool)
	s.connectingAttempts = make(map[string]*ConnectionAttempt)
	return result
}

// HasClient checks if a client exists for a connection ID.
func (s *AppState) HasClient(connID string) bool {
	s.Mu.RLock()
	defer s.Mu.RUnlock()
	_, ok := s.Clients[connID]
	return ok
}

// GetAllClients returns a copy of the clients map.
func (s *AppState) GetAllClients() map[string]*mongo.Client {
	s.Mu.RLock()
	defer s.Mu.RUnlock()
	result := make(map[string]*mongo.Client, len(s.Clients))
	for k, v := range s.Clients {
		result[k] = v
	}
	return result
}

// ContextWithTimeout creates a context with the default query timeout.
func ContextWithTimeout() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), DefaultQueryTimeout)
}

// ContextWithConnectTimeout creates a context with the default connect timeout.
func ContextWithConnectTimeout() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), DefaultConnectTimeout)
}

// StartExport registers a job without changing the pause state of its peers.
func (s *AppState) StartExport(exportID string) context.Context {
	s.CancelMu.Lock()
	defer s.CancelMu.Unlock()
	if len(s.ExportCancels) == 0 {
		s.ExportPause.Resume()
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.ExportCancels[exportID] = cancel
	return ctx
}

func (s *AppState) FinishExport(exportID string) {
	s.CancelMu.Lock()
	defer s.CancelMu.Unlock()
	if cancel := s.ExportCancels[exportID]; cancel != nil {
		cancel()
		delete(s.ExportCancels, exportID)
	}
	if len(s.ExportCancels) == 0 {
		s.ExportPause.Resume()
	}
}

// CancelExport cancels an export by ID, or all exports if ID is empty.
// Jobs stay registered until each worker has finished cleaning up.
func (s *AppState) CancelExport(exportID string) {
	s.CancelMu.Lock()
	defer s.CancelMu.Unlock()
	for id, cancel := range s.ExportCancels {
		if exportID == "" || id == exportID {
			cancel()
		}
	}
}

// StartImport reserves the single native import slot. A second request must
// never replace the cancellation handle for an import still writing data.
func (s *AppState) StartImport() (context.Context, error) {
	s.CancelMu.Lock()
	defer s.CancelMu.Unlock()
	if s.ImportCancel != nil {
		return nil, errors.New("another import is still running")
	}
	s.ImportPause.Resume()
	ctx, cancel := context.WithCancel(context.Background())
	s.ImportCancel = cancel
	return ctx, nil
}

func (s *AppState) FinishImport() {
	s.CancelMu.Lock()
	defer s.CancelMu.Unlock()
	if s.ImportCancel != nil {
		s.ImportCancel()
		s.ImportCancel = nil
	}
	s.ImportPause.Resume()
}

func (s *AppState) CancelImport() {
	s.CancelMu.Lock()
	defer s.CancelMu.Unlock()
	if s.ImportCancel != nil {
		s.ImportCancel()
	}
}

// EmitEvent safely emits an event through the emitter.
func (s *AppState) EmitEvent(eventName string, data interface{}) {
	if s.DisableEvents || s.Emitter == nil {
		return
	}
	s.Emitter.Emit(eventName, data)
}

// PauseExport pauses ongoing export operations.
func (s *AppState) PauseExport() { s.ExportPause.Pause() }

// ResumeExport resumes paused export operations.
func (s *AppState) ResumeExport() { s.ExportPause.Resume() }

// IsExportPaused returns whether export is currently paused.
func (s *AppState) IsExportPaused() bool { return s.ExportPause.IsPaused() }

// WaitIfExportPaused blocks until export is resumed (if paused).
// Returns true if the operation should continue, false if cancelled.
func (s *AppState) WaitIfExportPaused(ctx context.Context) bool {
	return s.ExportPause.WaitIfPaused(ctx)
}

// ResetExportPause resets the export pause state (called when export completes or is cancelled).
func (s *AppState) ResetExportPause() { s.ExportPause.Resume() }

// PauseImport pauses ongoing import operations.
func (s *AppState) PauseImport() { s.ImportPause.Pause() }

// ResumeImport resumes paused import operations.
func (s *AppState) ResumeImport() { s.ImportPause.Resume() }

// IsImportPaused returns whether import is currently paused.
func (s *AppState) IsImportPaused() bool { return s.ImportPause.IsPaused() }

// WaitIfImportPaused blocks until import is resumed (if paused).
// Returns true if the operation should continue, false if cancelled.
func (s *AppState) WaitIfImportPaused(ctx context.Context) bool {
	return s.ImportPause.WaitIfPaused(ctx)
}

// ResetImportPause resets the import pause state (called when import completes or is cancelled).
func (s *AppState) ResetImportPause() { s.ImportPause.Resume() }
