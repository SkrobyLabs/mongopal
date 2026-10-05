// Package storage handles configuration file I/O operations.
package storage

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"github.com/peternagy/mongopal/internal/types"
)

// Service handles configuration file persistence.
type Service struct {
	configDir string
}

// NewService creates a new storage service.
func NewService(configDir string) *Service {
	return &Service{configDir: configDir}
}

// InitConfigDir sets up the config directory.
func InitConfigDir() string {
	configDir, err := os.UserConfigDir()
	if err != nil {
		configDir = os.Getenv("HOME")
	}
	dir := filepath.Join(configDir, "mongopal")
	os.MkdirAll(dir, 0700)
	return dir
}

// FoldersFile returns the path to the folders file.
func (s *Service) FoldersFile() string {
	return filepath.Join(s.configDir, "folders.json")
}

// LoadFolders loads folders from disk.
func (s *Service) LoadFolders() ([]types.Folder, error) {
	data, err := os.ReadFile(s.FoldersFile())
	if err != nil {
		if os.IsNotExist(err) {
			return []types.Folder{}, nil
		}
		return nil, err
	}
	var folders []types.Folder
	if err := json.Unmarshal(data, &folders); err != nil {
		return nil, err
	}
	return folders, nil
}

// PersistFolders saves folders to disk.
func (s *Service) PersistFolders(folders []types.Folder) error {
	data, err := json.MarshalIndent(folders, "", "  ")
	if err != nil {
		return err
	}
	return s.writePrivateFile(s.FoldersFile(), data)
}

// DraftsFile returns the path used for recoverable editor content. Draft data is
// intentionally separate from browser session metadata so document and query
// text never ends up in ordinary browser storage.
func (s *Service) DraftsFile() string {
	return filepath.Join(s.configDir, "drafts.json")
}

// LoadDrafts returns the previously stored draft payload. A missing file is a
// normal first-run condition. The payload remains schema-opaque here, but it
// must be valid JSON before it crosses the desktop storage boundary.
func (s *Service) LoadDrafts() (string, error) {
	data, err := os.ReadFile(s.DraftsFile())
	if err != nil {
		if os.IsNotExist(err) {
			return "", nil
		}
		return "", err
	}
	if !json.Valid(data) {
		return "", fmt.Errorf("draft file contains invalid JSON")
	}
	return string(data), nil
}

// PersistDrafts atomically replaces the recoverable editor draft payload with
// restrictive permissions. Callers supply JSON so Wails bindings can use one
// small, connection-ID-only storage boundary.
func (s *Service) PersistDrafts(payload string) error {
	if !json.Valid([]byte(payload)) {
		return fmt.Errorf("draft payload is not valid JSON")
	}
	return s.writePrivateFile(s.DraftsFile(), []byte(payload))
}

func (s *Service) writePrivateFile(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	temp, err := os.CreateTemp(dir, ".mongopal-*")
	if err != nil {
		return err
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	if err := temp.Chmod(0600); err != nil {
		temp.Close()
		return err
	}
	if _, err := temp.Write(data); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Sync(); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(tempPath, path)
}
