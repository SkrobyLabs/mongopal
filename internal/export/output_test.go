package export

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"go.mongodb.org/mongo-driver/mongo"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

func TestStageExportReservesOneWriter(t *testing.T) {
	const attempts = 8
	path := filepath.Join(t.TempDir(), "orders.csv")
	results := make(chan *pendingExport, attempts)
	for range attempts {
		go func() {
			file, err := stageExport(path)
			if err != nil && !strings.Contains(err.Error(), "another export") {
				t.Errorf("stage export: %v", err)
			}
			results <- file
		}()
	}
	writers := 0
	for range attempts {
		if file := <-results; file != nil {
			defer file.discard()
			writers++
		}
	}
	if writers != 1 {
		t.Fatalf("got %d writers, want exactly one", writers)
	}
}

func TestDirectExportRejectsAliasOfActiveDestination(t *testing.T) {
	dir := t.TempDir()
	alias := filepath.Join(t.TempDir(), "alias")
	if err := os.Symlink(dir, alias); err != nil {
		t.Skipf("cannot create directory symlink: %v", err)
	}
	file, err := stageExport(filepath.Join(dir, "orders.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.discard()

	state := core.NewAppState()
	state.Clients["other"] = &mongo.Client{}
	// Invalid filter ensures the test cannot query MongoDB if the reservation fails.
	opts := types.JSONExportOptions{FilePath: filepath.Join(alias, "orders"), Filter: "{"}
	err = NewService(state, nil).ExportCollectionAsJSON("other", "shop", "orders", "", opts)
	if err == nil || !strings.Contains(err.Error(), "another export") {
		t.Fatalf("second export returned %v, want destination conflict", err)
	}
}

type exportPicker struct {
	core.FileDialogs
	path string
}

func (p exportPicker) SaveFile(string, string, ...core.FileFilter) (string, error) {
	return p.path, nil
}

func TestDocumentZIPCannotTruncateActiveExport(t *testing.T) {
	base := filepath.Join(t.TempDir(), "orders")
	path := base + ".zip"
	writeTestArchive(t, path, "previous backup")
	file, err := stageExport(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.discard()
	state := core.NewAppState()
	state.Dialogs = exportPicker{path: base}
	err = NewService(state, nil).ExportDocumentsAsZip([]types.DocumentExportEntry{{JSON: "{}"}}, "")
	if err == nil || !strings.Contains(err.Error(), "another export") {
		t.Fatalf("document export returned %v, want destination conflict", err)
	}
	checkTestArchive(t, path, "previous backup")
}

func TestStageExportReleasesDestinationOnCreateFailure(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "missing")
	path := filepath.Join(dir, "orders.zip")
	if _, err := stageExport(path); err == nil {
		t.Fatal("staged export in missing directory")
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	file, err := stageExport(path)
	if err != nil {
		t.Fatal(err)
	}
	file.discard()
}

func TestExportReplacesDestinationOnlyOnSuccess(t *testing.T) {
	for _, result := range []string{"complete", "cancelled", "write failure"} {
		t.Run(result, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "orders.zip")
			writeTestArchive(t, path, "previous backup")
			state := core.NewAppState()
			exporter := NewService(state, nil)
			ctx := state.StartExport("one")
			defer state.FinishExport("one")
			file, err := stageExport(path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := file.WriteString("new backup"); err != nil {
				t.Fatal(err)
			}
			checkTestArchive(t, path, "previous backup")
			switch result {
			case "cancelled":
				state.CancelExport("one")
			case "write failure":
				_ = file.Close()
			}
			err = exporter.publish(ctx, "one", file)
			file.discard()
			if result == "complete" {
				if err != nil {
					t.Fatal(err)
				}
				checkTestArchive(t, path, "new backup")
			} else {
				if err == nil {
					t.Fatal("published incomplete export")
				}
				checkTestArchive(t, path, "previous backup")
			}
			entries, err := os.ReadDir(dir)
			if err != nil || len(entries) != 1 {
				t.Fatalf("unexpected leftover export files %v, %v", entries, err)
			}
			retry, err := stageExport(path)
			if err != nil {
				t.Fatal(err)
			}
			retry.discard()
		})
	}
}
