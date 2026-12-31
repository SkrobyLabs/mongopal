package importer

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/peternagy/mongopal/internal/types"
)

// PreviewJSONFile reads file metadata and first document for preview.
func (s *Service) PreviewJSONFile(filePath string) (*types.JSONImportPreview, error) {
	format, err := DetectFileFormat(filePath)
	if err != nil {
		return nil, err
	}
	if format != "ndjson" && format != "jsonarray" {
		return nil, fmt.Errorf("unsupported format: %s (expected JSON or NDJSON)", format)
	}

	info, err := os.Stat(filePath)
	if err != nil {
		return nil, fmt.Errorf("failed to stat file: %w", err)
	}

	preview := &types.JSONImportPreview{
		FilePath: filePath,
		Format:   format,
		FileSize: info.Size(),
	}

	// Count documents and extract sample
	f, err := os.Open(filePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open file: %w", err)
	}
	defer f.Close()

	if format == "ndjson" {
		err := processNDJSON(f, func(line []byte) error {
			preview.DocumentCount++
			if preview.DocumentCount == 1 {
				preview.SampleDoc = prettyJSON(string(line))
			}
			return nil
		})
		if err != nil {
			return nil, fmt.Errorf("failed to read NDJSON file: %w", err)
		}
	} else {
		// JSON array: stream-count
		count, sample, err := countJSONArrayDocs(f)
		if err != nil {
			return nil, err
		}
		preview.DocumentCount = count
		if sample != "" {
			preview.SampleDoc = prettyJSON(sample)
		}
	}

	return preview, nil
}

// ImportJSON imports a JSON/NDJSON file into a collection.
func (s *Service) ImportJSON(connID, dbName, collName string, opts types.JSONImportOptions) (*types.ImportResult, error) {
	return s.importJSONInternal(connID, dbName, collName, opts, false)
}

// DryRunImportJSON previews what will be inserted/skipped without changes.
func (s *Service) DryRunImportJSON(connID, dbName, collName string, opts types.JSONImportOptions) (*types.ImportResult, error) {
	return s.importJSONInternal(connID, dbName, collName, opts, true)
}

func (s *Service) importJSONInternal(connID, dbName, collName string, opts types.JSONImportOptions, dryRun bool) (*types.ImportResult, error) {
	var process func(io.Reader, func([]byte) error) error
	read := func(r io.Reader, countOnly bool, consume func(bson.M) error) error {
		if process == nil {
			format, err := DetectFileFormat(opts.FilePath)
			if err != nil {
				return err
			}
			switch format {
			case "ndjson":
				process = processNDJSON
			case "jsonarray":
				process = processJSONArray
			default:
				return fmt.Errorf("unsupported format: %s (expected JSON or NDJSON)", format)
			}
		}
		return process(r, func(raw []byte) error {
			if countOnly {
				return consume(nil)
			}
			// Reject scalars and null, which cannot represent MongoDB documents.
			if len(raw) == 0 || raw[0] != '{' || !json.Valid(raw) {
				return consume(nil)
			}
			var doc bson.M
			if err := bson.UnmarshalExtJSON(raw, true, &doc); err != nil {
				doc = nil
				if err := json.Unmarshal(raw, &doc); err != nil {
					return consume(nil)
				}
			}
			return consume(doc)
		})
	}
	return s.importFile(connID, dbName, collName, opts.FilePath, opts.Mode, dryRun, read)
}

// processNDJSON reads NDJSON (one JSON object per line) and calls processDoc for each.
func processNDJSON(r io.Reader, processDoc func([]byte) error) error {
	scanner := bufio.NewScanner(skipBOM(r))
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		if err := processDoc(line); err != nil {
			return err
		}
	}
	return scanner.Err()
}

// processJSONArray streams an array or a single object. Both the count and
// import passes must reject truncated input and unexpected trailing data.
func processJSONArray(r io.Reader, processDoc func([]byte) error) error {
	r = skipBOM(r)
	decoder := json.NewDecoder(r)
	token, err := decoder.Token()
	if err != nil {
		return fmt.Errorf("failed to read JSON: %w", err)
	}
	switch token {
	case json.Delim('['):
		for decoder.More() {
			var raw json.RawMessage
			if err := decoder.Decode(&raw); err != nil {
				return fmt.Errorf("failed to decode JSON element: %w", err)
			}
			if err := processDoc(raw); err != nil {
				return err
			}
		}
		if _, err := decoder.Token(); err != nil {
			return fmt.Errorf("failed to read closing JSON bracket: %w", err)
		}
	case json.Delim('{'):
		// Restore the opening brace and any data already buffered by Token.
		decoder = json.NewDecoder(io.MultiReader(strings.NewReader("{"), decoder.Buffered(), r))
		var raw json.RawMessage
		if err := decoder.Decode(&raw); err != nil {
			return fmt.Errorf("failed to decode JSON object: %w", err)
		}
		if err := processDoc(raw); err != nil {
			return err
		}
	default:
		return fmt.Errorf("expected JSON array or object")
	}
	if _, err := decoder.Token(); err != io.EOF {
		if err != nil {
			return fmt.Errorf("failed to read end of JSON: %w", err)
		}
		return fmt.Errorf("unexpected data after JSON array or object")
	}
	return nil
}

// countJSONArrayDocs counts documents in a JSON array and returns the first doc as sample.
func countJSONArrayDocs(r io.ReadSeeker) (int64, string, error) {
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return 0, "", err
	}
	var count int64
	var sample string
	err := processJSONArray(r, func(raw []byte) error {
		count++
		if count == 1 {
			sample = string(raw)
		}
		return nil
	})
	return count, sample, err
}

// prettyJSON formats a JSON string with indentation.
func prettyJSON(s string) string {
	var out json.RawMessage
	if json.Unmarshal([]byte(s), &out) != nil {
		return s
	}
	pretty, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		return s
	}
	return string(pretty)
}
