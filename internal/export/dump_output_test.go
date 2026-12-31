package export

import (
	"os"
	"path/filepath"
	"testing"
)

func writeTestArchive(t *testing.T, path, value string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(value), 0600); err != nil {
		t.Fatal(err)
	}
}

func checkTestArchive(t *testing.T, path, value string) {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil || string(b) != value {
		t.Fatalf("read %s = %q, %v, want %q", path, b, err, value)
	}
}

func TestDumpOutputRejectsExistingFolder(t *testing.T) {
	parent := t.TempDir()
	sentinel := filepath.Join(parent, "previous.archive")
	writeTestArchive(t, sentinel, "original")
	for _, suffix := range []string{"", ".archive", ".GZ"} {
		if _, err := newDumpOutput(parent+suffix, true); err == nil {
			t.Errorf("allowed existing output directory with suffix %q", suffix)
		}
	}
	checkTestArchive(t, sentinel, "original")
}

func TestDumpReservesFinalDestination(t *testing.T) {
	base := filepath.Join(t.TempDir(), "backup")
	out, err := newDumpOutput(base, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := newDumpOutput(base+".archive", false); err == nil {
		t.Fatal("allowed a second dump to the same archive")
	}
	if _, err := stageExport(base + ".archive"); err == nil {
		t.Fatal("allowed another writer to the same archive")
	}
	out.cleanup()
	retry, err := newDumpOutput(base+".archive", false)
	if err != nil {
		t.Fatal(err)
	}
	retry.cleanup()
}

func TestMultiDumpReservesItsFolderAndArchives(t *testing.T) {
	base := filepath.Join(t.TempDir(), "backup")
	out, err := newDumpOutput(base+".archive", true)
	if err != nil {
		t.Fatal(err)
	}
	defer out.cleanup()
	if _, err := stageExport(base); err == nil {
		t.Fatal("allowed a file export to the reserved folder")
	}
	if _, err := newDumpOutput(filepath.Join(base, "orders"), false); err == nil {
		t.Fatal("allowed another dump inside the reserved folder")
	}
}

func TestDumpCleanupLeavesOtherFilesAlone(t *testing.T) {
	out, err := newDumpOutput(filepath.Join(t.TempDir(), "backup.archive"), true)
	if err != nil {
		t.Fatal(err)
	}
	path, err := out.archive("commerce", "orders")
	if err != nil {
		t.Fatal(err)
	}
	if name := filepath.Base(path); name != "commerce.orders.archive" {
		t.Fatalf("unexpected archive name %q", name)
	}
	if _, err := out.archive("commerce", "orders"); err == nil {
		t.Fatal("allowed an existing file to be overwritten")
	}
	if _, err := out.archive("commerce", "/../../elsewhere"); err == nil {
		t.Fatal("allowed an archive outside the selected folder")
	}
	sentinel := filepath.Join(out.path, "unrelated")
	writeTestArchive(t, sentinel, "keep")
	out.cleanup()
	checkTestArchive(t, sentinel, "keep")
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("cleanup left an incomplete archive: %v", err)
	}
}

func TestSingleDumpPreservesDestinationUntilComplete(t *testing.T) {
	parent := t.TempDir()
	path := filepath.Join(parent, "orders.archive")
	writeTestArchive(t, path, "original")
	for _, complete := range []bool{false, true} {
		out, err := newDumpOutput(path, false)
		if err != nil {
			t.Fatal(err)
		}
		partial, err := out.archive("commerce", "orders")
		if err != nil {
			t.Fatal(err)
		}
		if filepath.Ext(partial) == ".archive" {
			t.Fatal("temporary dump would be included in a folder restore")
		}
		writeTestArchive(t, partial, "replacement")
		checkTestArchive(t, path, "original")
		expected := "original"
		if complete {
			if err := out.complete(); err != nil {
				t.Fatal(err)
			}
			expected = "replacement"
		}
		out.cleanup()
		checkTestArchive(t, path, expected)
		if _, err := os.Stat(partial); !os.IsNotExist(err) {
			t.Fatalf("cleanup left a temporary file: %v", err)
		}
	}
}

func TestMultiDumpPreservesCompletedArchives(t *testing.T) {
	out, err := newDumpOutput(filepath.Join(t.TempDir(), "backup"), true)
	if err != nil {
		t.Fatal(err)
	}
	for _, db := range []string{"sales", "orders"} {
		path, err := out.archive(db, "")
		if err != nil {
			t.Fatal(err)
		}
		writeTestArchive(t, path, db)
	}
	if err := out.complete(); err != nil {
		t.Fatal(err)
	}
	out.cleanup()
	for _, db := range []string{"sales", "orders"} {
		checkTestArchive(t, filepath.Join(out.path, db+".archive"), db)
	}
}
