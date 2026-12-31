package importer

import (
	"bufio"
	"encoding/csv"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"

	"github.com/peternagy/mongopal/internal/types"
)

// detectDelimiter reads the first few lines of a file and determines the most
// likely field delimiter by parsing with csv.NewReader for each candidate
// delimiter and picking the one that gives the most consistent field count.
func detectDelimiter(filePath string) (rune, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return ',', fmt.Errorf("failed to open file for delimiter detection: %w", err)
	}
	defer f.Close()

	// Read up to 10 non-empty lines for analysis
	reader := skipBOM(f)
	scanner := bufio.NewScanner(reader)
	var sampleLines []string
	for len(sampleLines) < 10 && scanner.Scan() {
		line := scanner.Text()
		if strings.TrimSpace(line) == "" {
			continue
		}
		sampleLines = append(sampleLines, line)
	}

	if len(sampleLines) == 0 {
		return ',', nil
	}

	candidates := []rune{',', '\t', ';'}
	bestDelim := ','
	bestScore := -1

	for _, c := range candidates {
		// Parse each sample line with csv.NewReader using this delimiter
		var fieldCounts []int
		for _, line := range sampleLines {
			r := csv.NewReader(strings.NewReader(line))
			r.Comma = c
			r.LazyQuotes = true
			fields, err := r.Read()
			if err != nil {
				continue
			}
			fieldCounts = append(fieldCounts, len(fields))
		}

		if len(fieldCounts) == 0 {
			continue
		}

		firstCount := fieldCounts[0]
		// A single field means this delimiter doesn't split the data
		if firstCount <= 1 {
			continue
		}

		consistent := true
		for _, fc := range fieldCounts[1:] {
			if fc != firstCount {
				consistent = false
				break
			}
		}

		score := firstCount
		if !consistent {
			score = score / 2
		}
		if score > bestScore {
			bestScore = score
			bestDelim = c
		}
	}

	return bestDelim, nil
}

// inferType converts a string value to its most likely Go type.
func inferType(value string) interface{} {
	if value == "" {
		return nil
	}

	// Boolean
	lower := strings.ToLower(value)
	if lower == "true" {
		return true
	}
	if lower == "false" {
		return false
	}

	// Integer
	if i, err := strconv.ParseInt(value, 10, 64); err == nil {
		return i
	}

	// Float
	if f, err := strconv.ParseFloat(value, 64); err == nil {
		return f
	}

	// Date/time formats
	dateFormats := []string{
		"2006-01-02T15:04:05Z07:00",
		"2006-01-02T15:04:05",
		"2006-01-02",
	}
	for _, layout := range dateFormats {
		if t, err := time.Parse(layout, value); err == nil {
			return primitive.NewDateTimeFromTime(t)
		}
	}

	return value
}

// unflattenDocument converts a flat map with dot-notation keys into a nested bson.M.
// For example, {"address.city": "NY", "name": "John"} becomes
// {"address": {"city": "NY"}, "name": "John"}.
func unflattenDocument(flat map[string]interface{}) bson.M {
	result := bson.M{}
	for key, val := range flat {
		parts := strings.Split(key, ".")
		if len(parts) == 1 {
			result[key] = val
			continue
		}
		// Walk into nested maps, creating intermediate bson.M as needed
		current := result
		for i := 0; i < len(parts)-1; i++ {
			part := parts[i]
			if existing, ok := current[part]; ok {
				if m, ok2 := existing.(bson.M); ok2 {
					current = m
				} else {
					// Conflict: a non-map value already exists at this path.
					// Overwrite with a new map (last writer wins).
					m := bson.M{}
					current[part] = m
					current = m
				}
			} else {
				m := bson.M{}
				current[part] = m
				current = m
			}
		}
		current[parts[len(parts)-1]] = val
	}
	return result
}

// skipBOM returns a reader that skips a UTF-8 BOM (0xEF, 0xBB, 0xBF) if present.
func skipBOM(r io.Reader) io.Reader {
	buf := make([]byte, 3)
	n, err := io.ReadFull(r, buf)
	if err != nil || n < 3 {
		// File shorter than 3 bytes or read error — prepend what we got
		return io.MultiReader(strings.NewReader(string(buf[:n])), r)
	}
	if buf[0] == 0xEF && buf[1] == 0xBB && buf[2] == 0xBF {
		// BOM found — skip it
		return r
	}
	// Not a BOM — put the bytes back
	return io.MultiReader(strings.NewReader(string(buf[:n])), r)
}

func csvDelimiter(path, delimiter string) (rune, error) {
	if delimiter == "" {
		return detectDelimiter(path)
	}
	delim, _ := utf8.DecodeRuneInString(delimiter)
	if delim == utf8.RuneError {
		return ',', nil
	}
	return delim, nil
}

func newCSVReader(r io.Reader, delim rune) *csv.Reader {
	reader := csv.NewReader(skipBOM(r))
	reader.Comma = delim
	reader.FieldsPerRecord = -1 // Allow variable field counts
	return reader
}

// PreviewCSVFile reads a CSV file and returns header, sample rows, and metadata.
func (s *Service) PreviewCSVFile(opts types.CSVImportPreviewOptions) (*types.CSVImportPreview, error) {
	info, err := os.Stat(opts.FilePath)
	if err != nil {
		return nil, fmt.Errorf("failed to stat file: %w", err)
	}

	delim, err := csvDelimiter(opts.FilePath, opts.Delimiter)
	if err != nil {
		return nil, err
	}

	maxRows := opts.MaxRows
	if maxRows <= 0 {
		maxRows = 10
	}

	// Open file for reading headers + sample rows
	f, err := os.Open(opts.FilePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open file: %w", err)
	}
	defer f.Close()

	reader := newCSVReader(f, delim)

	// Read headers (first row)
	headers, err := reader.Read()
	if err != nil {
		return nil, fmt.Errorf("failed to read CSV headers: %w", err)
	}

	// Include malformed rows in the total. A skip-mode preview reports their
	// parse errors, while an override must reject them before dropping data.
	var sampleRows [][]string
	var totalRows int64
	for {
		row, err := reader.Read()
		if err == io.EOF {
			break
		}
		if _, parseError := err.(*csv.ParseError); err != nil && !parseError {
			return nil, fmt.Errorf("failed to read CSV row: %w", err)
		}
		if err == nil && len(sampleRows) < maxRows {
			sampleRows = append(sampleRows, row)
		}
		totalRows++
	}

	delimStr := string(delim)

	return &types.CSVImportPreview{
		FilePath:   opts.FilePath,
		Headers:    headers,
		SampleRows: sampleRows,
		TotalRows:  totalRows,
		FileSize:   info.Size(),
		Delimiter:  delimStr,
	}, nil
}

// ImportCSV imports a CSV file into a collection.
func (s *Service) ImportCSV(connID, dbName, collName string, opts types.CSVImportOptions) (*types.ImportResult, error) {
	return s.importCSVInternal(connID, dbName, collName, opts, false)
}

// DryRunImportCSV previews what a CSV import would do without modifying data.
func (s *Service) DryRunImportCSV(connID, dbName, collName string, opts types.CSVImportOptions) (*types.ImportResult, error) {
	return s.importCSVInternal(connID, dbName, collName, opts, true)
}

func (s *Service) importCSVInternal(connID, dbName, collName string, opts types.CSVImportOptions, dryRun bool) (*types.ImportResult, error) {
	var delim rune
	read := func(r io.Reader, countOnly bool, consume func(bson.M) error) error {
		if delim == 0 {
			var err error
			delim, err = csvDelimiter(opts.FilePath, opts.Delimiter)
			if err != nil {
				return err
			}
		}
		reader := newCSVReader(r, delim)
		headers := opts.FieldNames
		if opts.HasHeaders {
			row, err := reader.Read()
			if err == io.EOF {
				return nil
			}
			if err != nil {
				return fmt.Errorf("failed to read CSV headers: %w", err)
			}
			if len(headers) == 0 {
				headers = row
			}
		}
		for {
			record, err := reader.Read()
			if err == io.EOF {
				return nil
			}
			if _, parseError := err.(*csv.ParseError); err != nil && !parseError {
				return fmt.Errorf("failed to read CSV row: %w", err)
			}
			if err != nil || countOnly {
				if err := consume(nil); err != nil {
					return err
				}
				continue
			}
			if len(headers) == 0 {
				headers = make([]string, len(record))
				for i := range record {
					headers[i] = fmt.Sprintf("field_%d", i)
				}
			}
			flat := make(map[string]interface{}, len(headers))
			for i, header := range headers {
				switch {
				case i >= len(record):
					flat[header] = nil
				case opts.TypeInference:
					flat[header] = inferType(record[i])
				default:
					flat[header] = record[i]
				}
			}
			if err := consume(unflattenDocument(flat)); err != nil {
				return err
			}
		}
	}
	return s.importFile(connID, dbName, collName, opts.FilePath, opts.Mode, dryRun, read)
}
