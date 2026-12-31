package importer

import (
	"archive/zip"
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

// PreviewImportFile opens a file dialog and returns info about the databases in the zip.
func (s *Service) PreviewImportFile() (*types.ImportPreview, error) {
	// Open file dialog
	filePath, err := s.state.Dialogs.OpenFile("Select Import File", core.FileFilter{DisplayName: "Zip Files (*.zip)", Pattern: "*.zip"})
	if err != nil {
		return nil, fmt.Errorf("failed to open file dialog: %w", err)
	}
	if filePath == "" {
		return nil, nil // User cancelled
	}

	return s.PreviewImportFilePath(filePath)
}

// PreviewImportFilePath returns info about the databases in a zip file at the given path.
func (s *Service) PreviewImportFilePath(filePath string) (*types.ImportPreview, error) {
	// Open zip file
	zipReader, err := zip.OpenReader(filePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open zip file: %w", err)
	}
	defer zipReader.Close()

	// Read manifest
	var manifest types.ExportManifest
	for _, f := range zipReader.File {
		if f.Name == "manifest.json" {
			rc, err := f.Open()
			if err != nil {
				return nil, fmt.Errorf("failed to open manifest: %w", err)
			}
			if err := json.NewDecoder(rc).Decode(&manifest); err != nil {
				rc.Close()
				return nil, fmt.Errorf("failed to parse manifest: %w", err)
			}
			rc.Close()
			break
		}
	}

	if len(manifest.Databases) == 0 {
		return nil, fmt.Errorf("no databases found in archive")
	}

	// Build preview
	preview := &types.ImportPreview{
		FilePath:   filePath,
		ExportedAt: manifest.ExportedAt.Format("2006-01-02 15:04:05"),
		Databases:  make([]types.ImportPreviewDatabase, 0, len(manifest.Databases)),
	}

	for _, db := range manifest.Databases {
		var docCount int64
		for _, coll := range db.Collections {
			docCount += coll.DocCount
		}
		preview.Databases = append(preview.Databases, types.ImportPreviewDatabase{
			Name:            db.Name,
			CollectionCount: len(db.Collections),
			DocumentCount:   docCount,
		})
	}

	return preview, nil
}

// DryRunImport previews what an import would do without making changes.
func (s *Service) DryRunImport(connID string, opts types.ImportOptions) (*types.ImportResult, error) {
	if opts.FilePath == "" {
		return nil, fmt.Errorf("no file path specified")
	}

	client, err := s.state.GetClient(connID)
	if err != nil {
		return nil, err
	}

	// Open zip file
	zipReader, err := zip.OpenReader(opts.FilePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open zip file: %w", err)
	}
	defer zipReader.Close()

	// Read manifest
	var manifest types.ExportManifest
	for _, f := range zipReader.File {
		if f.Name == "manifest.json" {
			rc, err := f.Open()
			if err != nil {
				return nil, fmt.Errorf("failed to open manifest: %w", err)
			}
			if err := json.NewDecoder(rc).Decode(&manifest); err != nil {
				rc.Close()
				return nil, fmt.Errorf("failed to parse manifest: %w", err)
			}
			rc.Close()
			break
		}
	}

	// Build selected databases set
	selectedDbs := make(map[string]bool)
	for _, db := range opts.Databases {
		selectedDbs[db] = true
	}

	// Filter manifest databases
	var databasesToCheck []types.ExportManifestDatabase
	for _, db := range manifest.Databases {
		if len(selectedDbs) == 0 || selectedDbs[db.Name] {
			databasesToCheck = append(databasesToCheck, db)
		}
	}

	if len(databasesToCheck) == 0 {
		return nil, fmt.Errorf("no databases selected for import")
	}

	result := &types.ImportResult{
		Databases: []types.DatabaseImportResult{},
		Errors:    []string{},
	}

	// Build a map for quick file lookup
	fileMap := make(map[string]*zip.File)
	for _, f := range zipReader.File {
		fileMap[f.Name] = f
	}

	totalDatabases := len(databasesToCheck)

	// Check each database
	for dbIdx, dbManifest := range databasesToCheck {
		dbName := dbManifest.Name
		db := client.Database(dbName)

		dbResult := types.DatabaseImportResult{
			Name:        dbName,
			Collections: []types.CollectionImportResult{},
		}

		// Emit progress
		s.state.EmitEvent("dryrun:progress", types.ExportProgress{
			Phase:         "analyzing",
			Database:      dbName,
			DatabaseIndex: dbIdx + 1,
			DatabaseTotal: totalDatabases,
		})

		// Override mode: count what currently exists (will be dropped)
		if opts.Mode == "override" {
			// Get list of collections currently in this database
			ctx, cancel := core.ContextWithTimeout()
			collNames, err := db.ListCollectionNames(ctx, bson.M{})
			cancel()
			if err != nil {
				collNames = []string{}
			}

			// Count documents in each current collection
			var dbCurrentTotal int64
			for _, collName := range collNames {
				// Skip system collections
				if strings.HasPrefix(collName, "system.") {
					continue
				}
				ctx, cancel := core.ContextWithTimeout()
				count, err := db.Collection(collName).CountDocuments(ctx, bson.M{})
				cancel()
				if err == nil {
					dbCurrentTotal += count
				}
			}
			dbResult.CurrentCount = dbCurrentTotal
			result.DocumentsDropped += dbCurrentTotal

			// Now add the collections from the archive (what will be inserted)
			for _, collManifest := range dbManifest.Collections {
				// Check if this collection currently exists and get its count
				var currentCount int64
				for _, existingColl := range collNames {
					if existingColl == collManifest.Name {
						ctx, cancel := core.ContextWithTimeout()
						count, err := db.Collection(collManifest.Name).CountDocuments(ctx, bson.M{})
						cancel()
						if err == nil {
							currentCount = count
						}
						break
					}
				}

				collResult := types.CollectionImportResult{
					Name:              collManifest.Name,
					DocumentsInserted: collManifest.DocCount,
					DocumentsSkipped:  0,
					CurrentCount:      currentCount,
				}
				dbResult.Collections = append(dbResult.Collections, collResult)
				result.DocumentsInserted += collManifest.DocCount
			}
			result.Databases = append(result.Databases, dbResult)
			continue
		}

		// Skip mode: check which documents exist
		for _, collManifest := range dbManifest.Collections {
			collName := collManifest.Name
			coll := db.Collection(collName)

			collResult := types.CollectionImportResult{
				Name: collName,
			}

			s.state.EmitEvent("dryrun:progress", types.ExportProgress{
				Phase:         "analyzing",
				Database:      dbName,
				Collection:    collName,
				Current:       0,
				Total:         collManifest.DocCount,
				DatabaseIndex: dbIdx + 1,
				DatabaseTotal: totalDatabases,
			})

			// Read documents from NDJSON
			ndjsonPath := fmt.Sprintf("%s/%s/documents.ndjson", dbName, collName)
			ndjsonFile := fileMap[ndjsonPath]
			if ndjsonFile == nil {
				result.Errors = append(result.Errors, fmt.Sprintf("missing documents file for %s.%s", dbName, collName))
				dbResult.Collections = append(dbResult.Collections, collResult)
				continue
			}

			rc, err := ndjsonFile.Open()
			if err != nil {
				result.Errors = append(result.Errors, fmt.Sprintf("failed to open documents for %s.%s: %v", dbName, collName, err))
				dbResult.Collections = append(dbResult.Collections, collResult)
				continue
			}

			scanner := bufio.NewScanner(rc)
			const maxScanTokenSize = 16 * 1024 * 1024
			buf := make([]byte, maxScanTokenSize)
			scanner.Buffer(buf, maxScanTokenSize)

			// Collect IDs in batches to check existence
			var ids []interface{}
			var current int64
			const batchSize = 500

			for scanner.Scan() {
				line := scanner.Bytes()
				if len(line) == 0 {
					continue
				}

				var doc bson.M
				if err := bson.UnmarshalExtJSON(line, true, &doc); err != nil {
					collResult.DocumentsParseError++
					continue
				}

				if id, ok := doc["_id"]; ok {
					ids = append(ids, id)
				}

				current++

				// Check batch
				if len(ids) >= batchSize {
					existing := countExistingIds(coll, ids)
					collResult.DocumentsSkipped += existing
					collResult.DocumentsInserted += int64(len(ids)) - existing
					ids = ids[:0]
				}

				if current%1000 == 0 {
					s.state.EmitEvent("dryrun:progress", types.ExportProgress{
						Phase:         "analyzing",
						Database:      dbName,
						Collection:    collName,
						Current:       current,
						Total:         collManifest.DocCount,
						DatabaseIndex: dbIdx + 1,
						DatabaseTotal: totalDatabases,
					})
				}
			}
			rc.Close()

			// Check remaining IDs
			if len(ids) > 0 {
				existing := countExistingIds(coll, ids)
				collResult.DocumentsSkipped += existing
				collResult.DocumentsInserted += int64(len(ids)) - existing
			}

			result.DocumentsInserted += collResult.DocumentsInserted
			result.DocumentsSkipped += collResult.DocumentsSkipped
			dbResult.Collections = append(dbResult.Collections, collResult)
		}

		result.Databases = append(result.Databases, dbResult)
	}

	s.state.EmitEvent("dryrun:complete", result)
	return result, nil
}

// ImportDatabases imports whole databases from a ZIP archive.
func (s *Service) ImportDatabases(connID string, opts types.ImportOptions) (*types.ImportResult, error) {
	return s.importDatabases(connID, nil, opts)
}

// ImportSelectiveDatabases only replaces explicitly selected collections,
// even if the selection includes every collection in a database.
func (s *Service) ImportSelectiveDatabases(connID string, dbCollections map[string][]string, opts types.ImportOptions) (*types.ImportResult, error) {
	if len(dbCollections) == 0 {
		return nil, fmt.Errorf("no databases selected for import")
	}
	return s.importDatabases(connID, dbCollections, opts)
}

// Wails puts the JSON representation of a rejected call's error in Error.cause.
// Keep its retry scope and partial counts identical to the asynchronous event.
type archiveImportError struct {
	Failure types.ImportErrorResult `json:"importFailure"`
	cause   error
}

func (e *archiveImportError) Error() string { return e.Failure.Error }
func (e *archiveImportError) Unwrap() error { return e.cause }

func (s *Service) importFailure(result *types.ImportResult, cause error, dbName, collName string, unattempted []types.ExportManifestDatabase) (*types.ImportResult, error) {
	failure := types.ImportErrorResult{
		ErrorID:          uuid.NewString(),
		Error:            cause.Error(),
		PartialResult:    *result,
		FailedDatabase:   dbName,
		FailedCollection: collName,
	}
	for _, pending := range unattempted {
		failure.RemainingDatabases = append(failure.RemainingDatabases, pending.Name)
	}
	s.state.EmitEvent("import:error", failure)
	return result, &archiveImportError{Failure: failure, cause: cause}
}

func (s *Service) importDatabases(connID string, dbCollections map[string][]string, opts types.ImportOptions) (*types.ImportResult, error) {
	if opts.FilePath == "" {
		return nil, fmt.Errorf("no file path specified")
	}

	client, err := s.state.GetWriteClient(connID)
	if err != nil {
		return nil, err
	}

	// Create cancellable context for the import operation
	importCtx, err := s.state.StartImport()
	if err != nil {
		return nil, err
	}
	defer s.state.FinishImport()

	// Open zip file
	zipReader, err := zip.OpenReader(opts.FilePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open zip file: %w", err)
	}
	defer zipReader.Close()

	// Read manifest
	var manifest types.ExportManifest
	for _, f := range zipReader.File {
		if f.Name == "manifest.json" {
			rc, err := f.Open()
			if err != nil {
				return nil, fmt.Errorf("failed to open manifest: %w", err)
			}
			if err := json.NewDecoder(rc).Decode(&manifest); err != nil {
				rc.Close()
				return nil, fmt.Errorf("failed to parse manifest: %w", err)
			}
			rc.Close()
			break
		}
	}

	// Preserve manifest order so a retry can distinguish the failed database
	// from databases that have not been attempted yet.
	selective := dbCollections != nil
	// A ZIP can change after preview or between retries. Check the full
	// requested scope before any writes to avoid silently skipping a target.
	matched := make(map[string]bool)
	if selective {
		for name, collections := range dbCollections {
			if len(collections) > 0 {
				matched[name] = false
			}
		}
	} else {
		for _, name := range opts.Databases {
			matched[name] = false
		}
	}
	allDatabases := !selective && len(matched) == 0

	var databases []types.ExportManifestDatabase
	var totalDocs int64
	for _, db := range manifest.Databases {
		if _, requested := matched[db.Name]; !requested && !allDatabases {
			continue
		}
		if matched[db.Name] {
			return nil, fmt.Errorf("duplicate database in archive manifest: %s", db.Name)
		}
		matched[db.Name] = true
		if selective {
			names := dbCollections[db.Name]
			include := make(map[string]bool, len(names))
			for _, name := range names {
				include[name] = true
			}
			var collections []types.ExportManifestCollection
			for _, coll := range db.Collections {
				if include[coll.Name] {
					collections = append(collections, coll)
					delete(include, coll.Name)
				}
			}
			for name := range include {
				return nil, fmt.Errorf("missing collection in archive manifest: %s.%s", db.Name, name)
			}
			db.Collections = collections
		}
		databases = append(databases, db)
		for _, coll := range db.Collections {
			totalDocs += coll.DocCount
		}
	}
	for name, found := range matched {
		if !found {
			return nil, fmt.Errorf("missing database in archive manifest: %s", name)
		}
	}
	if len(databases) == 0 {
		return nil, fmt.Errorf("no databases selected for import")
	}

	fileMap := make(map[string]*zip.File)
	for _, f := range zipReader.File {
		if fileMap[f.Name] != nil && !f.FileInfo().IsDir() {
			return nil, fmt.Errorf("duplicate file in archive: %s", f.Name)
		}
		fileMap[f.Name] = f
	}

	result := &types.ImportResult{Databases: []types.DatabaseImportResult{}, Errors: []string{}}
	cancelled := func() (*types.ImportResult, error) {
		result.Cancelled = true
		s.state.EmitEvent("import:cancelled", result)
		return result, nil
	}

	var processedDocs int64
	for dbIdx, dbManifest := range databases {
		if !s.state.WaitIfImportPaused(importCtx) {
			return cancelled()
		}
		dbName := dbManifest.Name
		db := client.Database(dbName)
		result.Databases = append(result.Databases, types.DatabaseImportResult{
			Name: dbName, Collections: []types.CollectionImportResult{},
		})
		dbResult := &result.Databases[len(result.Databases)-1]

		fail := func(collName string, err error) (*types.ImportResult, error) {
			return s.importFailure(result, err, dbName, collName, databases[dbIdx+1:])
		}

		progress := types.ImportProgress{
			Database: dbName, DatabaseIndex: dbIdx + 1, DatabaseTotal: len(databases),
			ProcessedDocs: processedDocs, TotalDocs: totalDocs,
		}
		// Validate that each selected collection has data before dropping anything.
		for _, coll := range dbManifest.Collections {
			if fileMap[dbName+"/"+coll.Name+"/documents.ndjson"] == nil {
				return fail(coll.Name, fmt.Errorf("missing documents file for %s.%s", dbName, coll.Name))
			}
		}
		if opts.Mode == "override" && !selective {
			progress.Phase = "dropping"
			s.state.EmitEvent("import:progress", progress)
			if !s.state.WaitIfImportPaused(importCtx) {
				return cancelled()
			}
			ctx, cancel := context.WithTimeout(importCtx, core.DefaultQueryTimeout)
			err := db.Drop(ctx)
			cancel()
			if importCtx.Err() != nil {
				return cancelled()
			}
			if err != nil {
				return fail("", fmt.Errorf("failed to drop database %s: %w", dbName, err))
			}
		}

		for _, collManifest := range dbManifest.Collections {
			if !s.state.WaitIfImportPaused(importCtx) {
				return cancelled()
			}
			collName := collManifest.Name
			coll := db.Collection(collName)
			progress.Collection = collName
			progress.Current, progress.Total = 0, collManifest.DocCount
			progress.ProcessedDocs = processedDocs
			// Drop only the collection about to be restored. Stopping here must
			// leave subsequent collections in the same database untouched.
			if selective && opts.Mode == "override" {
				progress.Phase = "dropping"
				s.state.EmitEvent("import:progress", progress)
				if !s.state.WaitIfImportPaused(importCtx) {
					return cancelled()
				}
				ctx, cancel := context.WithTimeout(importCtx, core.DefaultQueryTimeout)
				err := coll.Drop(ctx)
				cancel()
				if importCtx.Err() != nil {
					return cancelled()
				}
				if err != nil {
					return fail(collName, fmt.Errorf("failed to drop collection %s.%s: %w", dbName, collName, err))
				}
			}

			progress.Phase = "importing"
			s.state.EmitEvent("import:progress", progress)
			dbResult.Collections = append(dbResult.Collections, types.CollectionImportResult{Name: collName})
			collResult := &dbResult.Collections[len(dbResult.Collections)-1]
			docs := fileMap[dbName+"/"+collName+"/documents.ndjson"]
			err := s.restoreDocuments(importCtx, docs, coll, progress, result, collResult)
			if importCtx.Err() != nil {
				return cancelled()
			}
			if err != nil {
				return fail(collName, err)
			}
			processedDocs += collResult.DocumentsInserted + collResult.DocumentsSkipped + collResult.DocumentsParseError

			if indexFile := fileMap[dbName+"/"+collName+"/indexes.json"]; indexFile != nil {
				s.restoreIndexes(importCtx, indexFile, coll, result, collResult)
				if importCtx.Err() != nil {
					return cancelled()
				}
			}
		}
	}

	if importCtx.Err() != nil {
		return cancelled()
	}
	if result.DocumentsParseError > 0 {
		result.Errors = append(result.Errors, fmt.Sprintf("%d document(s) failed to parse and were skipped", result.DocumentsParseError))
	}

	s.state.EmitEvent("import:complete", result)
	return result, nil
}

func (s *Service) restoreDocuments(ctx context.Context, file *zip.File, coll *mongo.Collection,
	progress types.ImportProgress, result *types.ImportResult, collResult *types.CollectionImportResult) error {
	rc, err := file.Open()
	if err != nil {
		return fmt.Errorf("open %s: %w", file.Name, err)
	}
	defer rc.Close()

	scanner := bufio.NewScanner(rc)
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)
	const batchSize = 100
	batch := make([]interface{}, 0, batchSize)
	flush := func() error {
		if !s.state.WaitIfImportPaused(ctx) {
			return ctx.Err()
		}
		inserted, skipped, err := insertBatchSkipDuplicates(ctx, coll, batch)
		collResult.DocumentsInserted += inserted
		collResult.DocumentsSkipped += skipped
		result.DocumentsInserted += inserted
		result.DocumentsSkipped += skipped
		batch = batch[:0]
		return err
	}

	for scanner.Scan() {
		if progress.Current%batchSize == 0 && !s.state.WaitIfImportPaused(ctx) {
			return ctx.Err()
		}
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		var doc bson.M
		if err := bson.UnmarshalExtJSON(line, true, &doc); err != nil {
			collResult.DocumentsParseError++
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
		if progress.Current%1000 == 0 {
			s.state.EmitEvent("import:progress", progress)
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("read %s: %w", file.Name, err)
	}
	if len(batch) > 0 {
		return flush()
	}
	return nil
}

// DryRunSelectiveImport previews what a selective import would do without making changes.
// Unlike DryRunImport which takes a list of database names, this takes a map of dbName→collectionNames
// so users can pick individual collections within each database.
func (s *Service) DryRunSelectiveImport(connID string, dbCollections map[string][]string, opts types.ImportOptions) (*types.ImportResult, error) {
	if opts.FilePath == "" {
		return nil, fmt.Errorf("no file path specified")
	}

	client, err := s.state.GetClient(connID)
	if err != nil {
		return nil, err
	}

	// Open zip file
	zipReader, err := zip.OpenReader(opts.FilePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open zip file: %w", err)
	}
	defer zipReader.Close()

	// Read manifest
	var manifest types.ExportManifest
	for _, f := range zipReader.File {
		if f.Name == "manifest.json" {
			rc, err := f.Open()
			if err != nil {
				return nil, fmt.Errorf("failed to open manifest: %w", err)
			}
			if err := json.NewDecoder(rc).Decode(&manifest); err != nil {
				rc.Close()
				return nil, fmt.Errorf("failed to parse manifest: %w", err)
			}
			rc.Close()
			break
		}
	}

	// Build selected collections sets per database
	selectedColls := make(map[string]map[string]bool)
	for dbName, colls := range dbCollections {
		collSet := make(map[string]bool)
		for _, c := range colls {
			collSet[c] = true
		}
		selectedColls[dbName] = collSet
	}

	// Filter manifest databases to only those in the selection
	var databasesToCheck []types.ExportManifestDatabase
	for _, db := range manifest.Databases {
		if _, ok := selectedColls[db.Name]; ok {
			databasesToCheck = append(databasesToCheck, db)
		}
	}

	if len(databasesToCheck) == 0 {
		return nil, fmt.Errorf("no databases selected for import")
	}

	result := &types.ImportResult{
		Databases: []types.DatabaseImportResult{},
		Errors:    []string{},
	}

	// Build a map for quick file lookup
	fileMap := make(map[string]*zip.File)
	for _, f := range zipReader.File {
		fileMap[f.Name] = f
	}

	totalDatabases := len(databasesToCheck)

	for dbIdx, dbManifest := range databasesToCheck {
		dbName := dbManifest.Name
		db := client.Database(dbName)
		collSet := selectedColls[dbName]

		dbResult := types.DatabaseImportResult{
			Name:        dbName,
			Collections: []types.CollectionImportResult{},
		}

		s.state.EmitEvent("dryrun:progress", types.ExportProgress{
			Phase:         "analyzing",
			Database:      dbName,
			DatabaseIndex: dbIdx + 1,
			DatabaseTotal: totalDatabases,
		})

		// Filter collections to only selected ones
		var collectionsToCheck []types.ExportManifestCollection
		for _, coll := range dbManifest.Collections {
			if collSet[coll.Name] {
				collectionsToCheck = append(collectionsToCheck, coll)
			}
		}

		// Override mode: count what currently exists in selected collections (will be dropped individually)
		if opts.Mode == "override" {
			for _, collManifest := range collectionsToCheck {
				var currentCount int64
				ctx, cancel := core.ContextWithTimeout()
				count, err := db.Collection(collManifest.Name).CountDocuments(ctx, bson.M{})
				cancel()
				if err == nil {
					currentCount = count
				}

				collResult := types.CollectionImportResult{
					Name:              collManifest.Name,
					DocumentsInserted: collManifest.DocCount,
					DocumentsSkipped:  0,
					CurrentCount:      currentCount,
				}
				dbResult.Collections = append(dbResult.Collections, collResult)
				result.DocumentsInserted += collManifest.DocCount
				result.DocumentsDropped += currentCount
				dbResult.CurrentCount += currentCount
			}
			result.Databases = append(result.Databases, dbResult)
			continue
		}

		// Skip mode: check which documents exist
		for _, collManifest := range collectionsToCheck {
			collName := collManifest.Name
			coll := db.Collection(collName)

			collResult := types.CollectionImportResult{
				Name: collName,
			}

			s.state.EmitEvent("dryrun:progress", types.ExportProgress{
				Phase:         "analyzing",
				Database:      dbName,
				Collection:    collName,
				Current:       0,
				Total:         collManifest.DocCount,
				DatabaseIndex: dbIdx + 1,
				DatabaseTotal: totalDatabases,
			})

			ndjsonPath := fmt.Sprintf("%s/%s/documents.ndjson", dbName, collName)
			ndjsonFile := fileMap[ndjsonPath]
			if ndjsonFile == nil {
				result.Errors = append(result.Errors, fmt.Sprintf("missing documents file for %s.%s", dbName, collName))
				dbResult.Collections = append(dbResult.Collections, collResult)
				continue
			}

			rc, err := ndjsonFile.Open()
			if err != nil {
				result.Errors = append(result.Errors, fmt.Sprintf("failed to open documents for %s.%s: %v", dbName, collName, err))
				dbResult.Collections = append(dbResult.Collections, collResult)
				continue
			}

			scanner := bufio.NewScanner(rc)
			const maxScanTokenSize = 16 * 1024 * 1024
			buf := make([]byte, maxScanTokenSize)
			scanner.Buffer(buf, maxScanTokenSize)

			var ids []interface{}
			var current int64
			const batchSize = 500

			for scanner.Scan() {
				line := scanner.Bytes()
				if len(line) == 0 {
					continue
				}

				var doc bson.M
				if err := bson.UnmarshalExtJSON(line, true, &doc); err != nil {
					collResult.DocumentsParseError++
					continue
				}

				if id, ok := doc["_id"]; ok {
					ids = append(ids, id)
				}

				current++

				if len(ids) >= batchSize {
					existing := countExistingIds(coll, ids)
					collResult.DocumentsSkipped += existing
					collResult.DocumentsInserted += int64(len(ids)) - existing
					ids = ids[:0]
				}

				if current%1000 == 0 {
					s.state.EmitEvent("dryrun:progress", types.ExportProgress{
						Phase:         "analyzing",
						Database:      dbName,
						Collection:    collName,
						Current:       current,
						Total:         collManifest.DocCount,
						DatabaseIndex: dbIdx + 1,
						DatabaseTotal: totalDatabases,
					})
				}
			}
			rc.Close()

			if len(ids) > 0 {
				existing := countExistingIds(coll, ids)
				collResult.DocumentsSkipped += existing
				collResult.DocumentsInserted += int64(len(ids)) - existing
			}

			result.DocumentsInserted += collResult.DocumentsInserted
			result.DocumentsSkipped += collResult.DocumentsSkipped
			dbResult.Collections = append(dbResult.Collections, collResult)
		}

		result.Databases = append(result.Databases, dbResult)
	}

	s.state.EmitEvent("dryrun:complete", result)
	return result, nil
}

// CancelImport cancels an ongoing import operation.
func (s *Service) CancelImport() {
	s.state.CancelImport()
}

// PauseImport pauses the current import operation.
func (s *Service) PauseImport() {
	s.state.PauseImport()
	s.state.EmitEvent("import:paused", nil)
}

// ResumeImport resumes a paused import operation.
func (s *Service) ResumeImport() {
	s.state.ResumeImport()
	s.state.EmitEvent("import:resumed", nil)
}

// IsImportPaused returns whether import is currently paused.
func (s *Service) IsImportPaused() bool {
	return s.state.IsImportPaused()
}
