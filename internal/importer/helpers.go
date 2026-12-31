// Package importer handles MongoDB data import operations.
package importer

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/storage"
	"github.com/peternagy/mongopal/internal/types"
)

// Service handles import operations.
type Service struct {
	state     *core.AppState
	connStore *storage.ConnectionService
}

// NewService creates a new import service.
func NewService(state *core.AppState, connStore *storage.ConnectionService) *Service {
	return &Service{
		state:     state,
		connStore: connStore,
	}
}

// GetImportFilePath opens a file dialog for selecting import files and returns the chosen path.
func (s *Service) GetImportFilePath() (string, error) {
	filePath, err := s.state.Dialogs.OpenFile("Select file to import",
		core.FileFilter{DisplayName: "Supported Files (*.json, *.ndjson, *.csv, *.tsv, *.zip, *.archive)", Pattern: "*.json;*.ndjson;*.csv;*.tsv;*.zip;*.archive"},
		core.FileFilter{DisplayName: "JSON Files (*.json, *.ndjson)", Pattern: "*.json;*.ndjson"},
		core.FileFilter{DisplayName: "CSV Files (*.csv, *.tsv)", Pattern: "*.csv;*.tsv"},
		core.FileFilter{DisplayName: "ZIP Archives (*.zip)", Pattern: "*.zip"},
		core.FileFilter{DisplayName: "MongoDB Archive (*.archive)", Pattern: "*.archive"},
		core.FileFilter{DisplayName: "All Files (*.*)", Pattern: "*.*"},
	)
	if err != nil {
		return "", fmt.Errorf("failed to open file dialog: %w", err)
	}
	return filePath, nil
}

// countExistingIds is used for best-effort archive previews.
func countExistingIds(coll *mongo.Collection, ids []interface{}) int64 {
	count, _ := countExistingIDsContext(context.Background(), coll, ids)
	return count
}

func countExistingIDsContext(ctx context.Context, coll *mongo.Collection, ids []interface{}) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	ctx, cancel := context.WithTimeout(ctx, core.DefaultQueryTimeout)
	defer cancel()
	return coll.CountDocuments(ctx, bson.M{"_id": bson.M{"$in": ids}})
}

// Unordered writes can report both duplicate keys and fatal errors. The driver
// removes rejected documents from InsertedIDs, even for a partial result.
func insertBatchSkipDuplicates(ctx context.Context, coll *mongo.Collection, batch []interface{}) (inserted, skipped int64, err error) {
	if len(batch) == 0 {
		return 0, 0, nil
	}
	if err := ctx.Err(); err != nil {
		return 0, 0, err
	}

	ctx, cancel := context.WithTimeout(ctx, core.DefaultQueryTimeout)
	defer cancel()

	result, err := coll.InsertMany(ctx, batch, options.InsertMany().SetOrdered(false))
	if err == nil {
		return int64(len(result.InsertedIDs)), 0, nil
	}
	var bulk mongo.BulkWriteException
	if !errors.As(err, &bulk) {
		return 0, 0, err
	}
	if result != nil && bulk.WriteConcernError == nil {
		inserted = int64(len(result.InsertedIDs))
	}
	var failures []mongo.BulkWriteError
	for _, writeErr := range bulk.WriteErrors {
		if mongo.IsDuplicateKeyError(writeErr.WriteError) {
			skipped++
		} else {
			failures = append(failures, writeErr)
		}
	}
	if skipped > 0 && len(failures) == 0 && bulk.WriteConcernError == nil {
		return inserted, skipped, nil
	}
	bulk.WriteErrors = failures
	return inserted, skipped, bulk
}

// Both passes stream the same open file. Count-only reads can skip BSON
// conversion. When decoding, a nil document marks a malformed record.
type fileDocumentReader func(r io.Reader, countOnly bool, consume func(bson.M) error) error

func validateReplacementDocument(doc bson.M) error {
	if doc == nil {
		return fmt.Errorf("expected a valid document")
	}
	raw, err := bson.Marshal(doc)
	if err != nil {
		return err
	}
	switch id := bson.Raw(raw).Lookup("_id"); id.Type {
	case bson.TypeArray, bson.TypeRegex, bson.TypeUndefined:
		return fmt.Errorf("invalid _id type %s", id.Type)
	}
	return nil
}

func (s *Service) importFile(connID, dbName, collName, path, mode string, dryRun bool, read fileDocumentReader) (*types.ImportResult, error) {
	getClient := s.state.GetWriteClient
	if dryRun {
		getClient = s.state.GetClient
	}
	client, err := getClient(connID)
	if err != nil {
		return nil, err
	}
	if path == "" {
		return nil, fmt.Errorf("no file path specified")
	}
	ctx, err := s.state.StartImport()
	if err != nil {
		return nil, err
	}
	defer s.state.FinishImport()

	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("failed to open file: %w", err)
	}
	defer f.Close()

	result := &types.ImportResult{Databases: []types.DatabaseImportResult{{
		Name: dbName, Collections: []types.CollectionImportResult{{Name: collName}},
	}}}
	cancelled := func() (*types.ImportResult, error) {
		result.Cancelled = true
		s.state.EmitEvent("import:cancelled", result)
		return result, nil
	}

	// Parse and validate the entire input before allowing a destructive drop.
	// An empty file (including a header-only CSV) is always a no-op.
	override := mode == "override"
	var total int64
	err = read(f, !override, func(doc bson.M) error {
		if !s.state.WaitIfImportPaused(ctx) {
			return ctx.Err()
		}
		total++
		if override {
			if err := validateReplacementDocument(doc); err != nil {
				return fmt.Errorf("cannot replace collection: invalid document %d: %w", total, err)
			}
		}
		return nil
	})
	if ctx.Err() != nil {
		return cancelled()
	}
	if err != nil {
		return nil, err
	}
	if total > 0 {
		if _, err := f.Seek(0, io.SeekStart); err != nil {
			return nil, fmt.Errorf("failed to rewind input: %w", err)
		}
		coll := client.Database(dbName).Collection(collName)
		err = s.importFileDocuments(ctx, coll, f, read, total, override, dryRun, result)
	}
	if result.DocumentsParseError > 0 {
		result.Errors = append(result.Errors, fmt.Sprintf("%d document(s) failed to parse and were skipped", result.DocumentsParseError))
	}
	if ctx.Err() != nil {
		return cancelled()
	}
	if err != nil {
		result.Errors = append(result.Errors, err.Error())
		if dryRun {
			return result, err
		}
		return s.importFailure(result, err, dbName, collName, nil)
	}
	if !dryRun {
		s.state.EmitEvent("import:complete", result)
	}
	return result, nil
}

func (s *Service) importFileDocuments(ctx context.Context, coll *mongo.Collection, r io.Reader, read fileDocumentReader,
	total int64, override, dryRun bool, result *types.ImportResult) error {
	db := &result.Databases[0]
	summary := &db.Collections[0]
	progress := types.ImportProgress{
		Database: db.Name, Collection: summary.Name, CollectionIndex: 1, CollectionTotal: 1,
		Total: total, TotalDocs: total, Phase: "importing",
	}
	if dryRun {
		progress.Phase = "previewing"
	}
	if override {
		if !dryRun {
			progress.Phase = "dropping"
			s.state.EmitEvent("import:progress", progress)
		}
		if !s.state.WaitIfImportPaused(ctx) {
			return ctx.Err()
		}
		opCtx, cancel := context.WithTimeout(ctx, core.DefaultQueryTimeout)
		if dryRun {
			count, err := coll.EstimatedDocumentCount(opCtx)
			cancel()
			if err != nil {
				return fmt.Errorf("count existing documents: %w", err)
			}
			summary.CurrentCount, db.CurrentCount, result.DocumentsDropped = count, count, count
		} else {
			err := coll.Drop(opCtx)
			cancel()
			if err != nil {
				return fmt.Errorf("failed to drop collection: %w", err)
			}
			progress.Phase = "importing"
		}
	}

	s.state.EmitEvent("import:progress", progress)
	const batchSize = 500
	batch := make([]interface{}, 0, batchSize)
	flush := func() error {
		if !s.state.WaitIfImportPaused(ctx) {
			return ctx.Err()
		}
		var inserted, skipped int64
		var err error
		if dryRun {
			if !override {
				var ids []interface{}
				for _, doc := range batch {
					if id, ok := doc.(bson.M)["_id"]; ok {
						ids = append(ids, id)
					}
				}
				skipped, err = countExistingIDsContext(ctx, coll, ids)
				if err != nil {
					return fmt.Errorf("count existing IDs: %w", err)
				}
			}
			inserted = int64(len(batch)) - skipped
		} else {
			inserted, skipped, err = insertBatchSkipDuplicates(ctx, coll, batch)
			var bulk mongo.BulkWriteException
			if errors.As(err, &bulk) {
				result.DocumentsFailed += int64(len(bulk.WriteErrors))
			}
		}
		summary.DocumentsInserted += inserted
		summary.DocumentsSkipped += skipped
		result.DocumentsInserted += inserted
		result.DocumentsSkipped += skipped
		batch = batch[:0]
		return err
	}

	err := read(r, false, func(doc bson.M) error {
		if !s.state.WaitIfImportPaused(ctx) {
			return ctx.Err()
		}
		if doc == nil {
			summary.DocumentsParseError++
			result.DocumentsParseError++
		} else {
			batch = append(batch, doc)
			if len(batch) == batchSize {
				if err := flush(); err != nil {
					return err
				}
			}
		}
		progress.Current++
		progress.ProcessedDocs++
		if progress.Current%100 == 0 {
			s.state.EmitEvent("import:progress", progress)
		}
		return nil
	})
	if err != nil {
		return err
	}
	if len(batch) > 0 {
		if err := flush(); err != nil {
			return err
		}
	}
	if progress.Current%100 != 0 {
		s.state.EmitEvent("import:progress", progress)
	}
	return nil
}
