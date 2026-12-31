package export

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// A multi-target dump owns a new directory. A single dump uses a temporary
// sibling so cancellation cannot destroy an earlier archive at the save path.
type dumpOutput struct {
	path      string
	directory bool
	files     []string
	release   func()
}

func newDumpOutput(path string, directory bool) (*dumpOutput, error) {
	if directory {
		switch strings.ToLower(filepath.Ext(path)) {
		case ".archive", ".gz":
			path = strings.TrimSuffix(path, filepath.Ext(path))
		}
	} else if !strings.HasSuffix(strings.ToLower(path), ".archive") {
		path += ".archive"
	}
	release, err := reserveOutput(path, directory)
	if err != nil {
		return nil, err
	}
	if directory {
		if err := os.Mkdir(path, 0700); err != nil {
			release()
			if os.IsExist(err) {
				return nil, fmt.Errorf("export folder %q already exists, choose a new folder name", path)
			}
			return nil, fmt.Errorf("create export folder: %w", err)
		}
	}
	return &dumpOutput{path: path, directory: directory, release: release}, nil
}

func (out *dumpOutput) archive(database, collection string) (string, error) {
	var f *os.File
	var err error
	if out.directory {
		name := database
		if collection != "" {
			name += "." + collection
		}
		name += ".archive"
		if !filepath.IsLocal(name) || filepath.Base(name) != name {
			return "", fmt.Errorf("cannot write archive named %q", name)
		}
		f, err = os.OpenFile(filepath.Join(out.path, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	} else {
		// A folder restore enumerates *.archive files, including hidden ones.
		f, err = os.CreateTemp(filepath.Dir(out.path), ".mongopal-*.partial")
	}
	if err != nil {
		return "", fmt.Errorf("create archive: %w", err)
	}
	out.files = append(out.files, f.Name())
	return f.Name(), f.Close()
}

func (out *dumpOutput) complete() error {
	if !out.directory {
		if err := os.Rename(out.files[0], out.path); err != nil {
			return fmt.Errorf("save archive: %w", err)
		}
	}
	out.files = nil
	out.directory = false
	return nil
}

// Only remove files we reserved. Never recursively remove a user path.
func (out *dumpOutput) cleanup() {
	for _, path := range out.files {
		_ = os.Remove(path)
	}
	if out.directory {
		_ = os.Remove(out.path)
	}
	out.release()
}
