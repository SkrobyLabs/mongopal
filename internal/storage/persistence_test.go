package storage

import (
	"os"
	"testing"
)

func TestDraftsRoundTripUsesPrivateFile(t *testing.T) {
	dir := t.TempDir()
	service := NewService(dir)
	payload := `{"version":1,"active":{"tab":{"content":"{ invalid"}},"closed":[]}`

	if err := service.PersistDrafts(payload); err != nil {
		t.Fatalf("PersistDrafts() error = %v", err)
	}
	got, err := service.LoadDrafts()
	if err != nil {
		t.Fatalf("LoadDrafts() error = %v", err)
	}
	if got != payload {
		t.Fatalf("LoadDrafts() = %q, want %q", got, payload)
	}
	info, err := os.Stat(service.DraftsFile())
	if err != nil {
		t.Fatalf("Stat() error = %v", err)
	}
	if info.Mode().Perm() != 0600 {
		t.Fatalf("draft permissions = %o, want 0600", info.Mode().Perm())
	}
}

func TestLoadDraftsAllowsMissingFileAndRejectsCorruptPayload(t *testing.T) {
	service := NewService(t.TempDir())
	got, err := service.LoadDrafts()
	if err != nil || got != "" {
		t.Fatalf("LoadDrafts() = %q, %v; want empty draft and nil error", got, err)
	}
	if err := service.PersistDrafts("not json"); err == nil {
		t.Fatal("PersistDrafts() accepted corrupt JSON")
	}
	if err := os.WriteFile(service.DraftsFile(), []byte("not json"), 0600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	if _, err := service.LoadDrafts(); err == nil {
		t.Fatal("LoadDrafts() accepted corrupt JSON")
	}
}
