package export

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

// All connections share the filesystem. Staging files are invisible to the
// save picker, so reserve the final name until the export has been cleaned up.
var activeOutputs = struct {
	sync.Mutex
	paths map[string]bool // true for a folder owned by a multi-archive dump
}{paths: make(map[string]bool)}

func reserveOutput(path string, directory bool) (func(), error) {
	key, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	// Resolve aliases of the parent. The destination itself may not exist yet.
	if parent, err := filepath.EvalSymlinks(filepath.Dir(key)); err == nil {
		key = filepath.Join(parent, filepath.Base(key))
	}
	if runtime.GOOS == "windows" || runtime.GOOS == "darwin" {
		key = strings.ToLower(key)
	}

	activeOutputs.Lock()
	defer activeOutputs.Unlock()
	if _, busy := activeOutputs.paths[key]; busy || activeOutputs.paths[filepath.Dir(key)] {
		return nil, fmt.Errorf("another export is already using %q, choose a different destination", path)
	}
	activeOutputs.paths[key] = directory
	return sync.OnceFunc(func() {
		activeOutputs.Lock()
		delete(activeOutputs.paths, key)
		activeOutputs.Unlock()
	}), nil
}

// Stage CSV, JSON and ZIP output beside the destination. A failed or
// cancelled transfer must never truncate a previous export the user picked.
type pendingExport struct {
	*os.File
	destination string
	release     func()
}

func stageExport(destination string) (*pendingExport, error) {
	release, err := reserveOutput(destination, false)
	if err != nil {
		return nil, err
	}
	file, err := os.CreateTemp(filepath.Dir(destination), ".mongopal-export-*")
	if err != nil {
		release()
		return nil, err
	}
	return &pendingExport{File: file, destination: destination, release: release}, nil
}

func (output *pendingExport) discard() {
	if output.File != nil {
		_ = output.Close()
		_ = os.Remove(output.Name())
	}
	output.release()
}

// publish runs after the encoder has flushed. Only report success to the
// transfer manager once the final path refers to a complete, closed file.
func (s *Service) publish(ctx context.Context, id string, output *pendingExport) error {
	if !s.state.WaitIfExportPaused(ctx) {
		s.state.EmitEvent("export:cancelled", map[string]string{"exportId": id})
		return errors.New("export cancelled")
	}
	if err := output.Close(); err != nil {
		return fmt.Errorf("close export: %w", err)
	}
	if err := os.Rename(output.Name(), output.destination); err != nil {
		return fmt.Errorf("save export: %w", err)
	}
	output.File = nil
	return nil
}
