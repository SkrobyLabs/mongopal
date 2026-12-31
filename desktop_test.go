package main

import (
	"testing"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/storage"
)

func TestDesktopOrigins(t *testing.T) {
	for _, platform := range []string{"darwin", "linux", "windows"} {
		expected := "wails://wails/"
		if platform == "windows" {
			expected = "/"
		}
		if got := startURL(platform, false); got != expected {
			t.Errorf("%s production URL = %q, want %q", platform, got, expected)
		}
		if got := startURL(platform, true); got != "/" {
			t.Errorf("%s dev URL = %q, want /", platform, got)
		}
	}
}

func TestDesktopQuitWaitsForDrafts(t *testing.T) {
	app := NewApp()
	app.storage = storage.NewService(t.TempDir())
	flushes, quits := 0, 0
	app.state.Emitter = core.EventEmitterFunc(func(name string, data any) {
		if name != "drafts:flush" || data != nil {
			t.Fatalf("unexpected event %q: %v", name, data)
		}
		flushes++
	})
	app.quit = func() {
		if !app.shouldQuit() {
			t.Fatal("quit after saving started another flush")
		}
		quits++
	}

	if !app.shouldQuit() {
		t.Fatal("closing during startup would wait for a listener that does not exist")
	}
	if _, err := app.LoadDrafts(); err != nil {
		t.Fatal(err)
	}
	app.CompleteDraftFlush(true)
	if quits != 0 || app.shouldQuit() || app.shouldQuit() || flushes != 1 {
		t.Fatal("window close and application quit must wait for one flush")
	}
	app.CompleteDraftFlush(false)
	if quits != 0 || app.shouldQuit() || flushes != 2 {
		t.Fatal("failed flush must leave the app open and allow another attempt")
	}
	app.CompleteDraftFlush(true)
	app.CompleteDraftFlush(true)
	if quits != 1 {
		t.Fatalf("expected exactly one quit, got %d", quits)
	}
}
