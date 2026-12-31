package importer

import (
	"archive/zip"
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

// PreviewCollectionsImportFile opens a file dialog and reads the export manifest.
func (s *Service) PreviewCollectionsImportFile() (*types.CollectionsImportPreview, error) {
	// Open file dialog
	filePath, err := s.state.Dialogs.OpenFile("Select Export File to Import", core.FileFilter{DisplayName: "Zip Files (*.zip)", Pattern: "*.zip"})
	if err != nil {
		return nil, fmt.Errorf("failed to open file dialog: %w", err)
	}
	if filePath == "" {
		return nil, nil // User cancelled
	}

	return s.PreviewCollectionsImportFilePath(filePath)
}

// PreviewCollectionsImportFilePath reads the export manifest from a zip file at the given path.
func (s *Service) PreviewCollectionsImportFilePath(filePath string) (*types.CollectionsImportPreview, error) {
	// Open zip file
	zipReader, err := zip.OpenReader(filePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open zip file: %w", err)
	}
	defer zipReader.Close()

	// Read manifest
	var manifest types.ExportManifest
	for _, file := range zipReader.File {
		if file.Name == "manifest.json" {
			rc, err := file.Open()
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

	// Build preview with databases and their collections
	preview := &types.CollectionsImportPreview{
		FilePath:   filePath,
		ExportedAt: manifest.ExportedAt.Format("2006-01-02 15:04:05"),
		Databases:  []types.CollectionsImportPreviewDatabase{},
	}

	for _, db := range manifest.Databases {
		dbPreview := types.CollectionsImportPreviewDatabase{
			Name:        db.Name,
			Collections: []types.CollectionsImportPreviewItem{},
		}
		for _, coll := range db.Collections {
			dbPreview.Collections = append(dbPreview.Collections, types.CollectionsImportPreviewItem{
				Name:     coll.Name,
				DocCount: coll.DocCount,
			})
		}
		preview.Databases = append(preview.Databases, dbPreview)
	}

	return preview, nil
}

type collectionArchive struct {
	name          string
	docs, indexes *zip.File
}

// Match the complete source namespace in both preview and execution. Two
// databases in one archive can contain identically named collections.
func selectedCollections(files []*zip.File, opts types.ImportOptions) ([]collectionArchive, error) {
	requested := make(map[string]bool, len(opts.Collections))
	for _, name := range opts.Collections {
		requested[name] = true
	}
	byName := make(map[string]collectionArchive)
	for _, file := range files {
		relative, match := strings.CutPrefix(file.Name, opts.SourceDatabase+"/")
		if !match {
			continue
		}
		separator := strings.LastIndexByte(relative, '/')
		if separator < 1 {
			continue
		}
		name, kind := relative[:separator], relative[separator+1:]
		if len(requested) > 0 && !requested[name] {
			continue
		}
		entry := byName[name]
		entry.name = name
		switch kind {
		case "documents.ndjson":
			if entry.docs != nil {
				return nil, fmt.Errorf("duplicate document entry for %s.%s", opts.SourceDatabase, name)
			}
			entry.docs = file
		case "indexes.json":
			if entry.indexes != nil {
				return nil, fmt.Errorf("duplicate index entry for %s.%s", opts.SourceDatabase, name)
			}
			entry.indexes = file
		default:
			continue
		}
		byName[name] = entry
	}
	for name := range requested {
		if byName[name].docs == nil {
			return nil, fmt.Errorf("missing documents for %s.%s", opts.SourceDatabase, name)
		}
	}
	entries := make([]collectionArchive, 0, len(byName))
	for _, entry := range byName {
		if entry.docs == nil {
			return nil, fmt.Errorf("missing documents for %s.%s", opts.SourceDatabase, entry.name)
		}
		entries = append(entries, entry)
	}
	if len(entries) == 0 {
		return nil, fmt.Errorf("no collections found for %s", opts.SourceDatabase)
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].name < entries[j].name })
	return entries, nil
}

// DryRunImportCollections previews what an import would do to a single database.
func (s *Service) DryRunImportCollections(connID, dbName string, opts types.ImportOptions) (*types.ImportResult, error) {
	if opts.FilePath == "" {
		return nil, fmt.Errorf("no file path specified")
	}
	if opts.SourceDatabase == "" {
		return nil, fmt.Errorf("no source database specified")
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

	result := &types.ImportResult{
		Databases: []types.DatabaseImportResult{},
	}

	db := client.Database(dbName)
	dbResult := types.DatabaseImportResult{
		Name:        dbName,
		Collections: []types.CollectionImportResult{},
	}

	collections, err := selectedCollections(zipReader.File, opts)
	if err != nil {
		return nil, err
	}
	for i, files := range collections {
		collName := files.name
		s.state.EmitEvent("import:progress", types.ImportProgress{
			Phase:           "previewing",
			Database:        dbName,
			Collection:      collName,
			CollectionIndex: i + 1,
			CollectionTotal: len(collections),
		})

		collResult := types.CollectionImportResult{
			Name: collName,
		}

		coll := db.Collection(collName)

		// Get current document count for override mode
		if opts.Mode == "override" {
			ctx, cancel := core.ContextWithTimeout()
			currentCount, _ := coll.EstimatedDocumentCount(ctx)
			cancel()
			collResult.CurrentCount = currentCount
			dbResult.CurrentCount += currentCount
		}

		// Count documents in the export file and check for existing IDs
		rc, err := files.docs.Open()
		if err != nil {
			return nil, fmt.Errorf("open %s: %w", files.docs.Name, err)
		}

		var allIDs []interface{}
		var validDocs int64
		scanner := bufio.NewScanner(rc)
		scanner.Buffer(make([]byte, 1024*1024), 16*1024*1024)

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
			validDocs++
			if id, ok := doc["_id"]; ok {
				allIDs = append(allIDs, id)
			}
		}
		rc.Close()
		if err := scanner.Err(); err != nil {
			return nil, fmt.Errorf("read %s: %w", files.docs.Name, err)
		}
		result.DocumentsParseError += collResult.DocumentsParseError

		// For skip mode, check how many already exist
		if opts.Mode == "skip" {
			existingCount := countExistingIds(coll, allIDs)
			collResult.DocumentsSkipped = existingCount
			collResult.DocumentsInserted = validDocs - existingCount
		} else {
			// Override mode: all documents will be inserted after drop
			collResult.DocumentsInserted = validDocs
		}

		result.DocumentsInserted += collResult.DocumentsInserted
		result.DocumentsSkipped += collResult.DocumentsSkipped

		dbResult.Collections = append(dbResult.Collections, collResult)
	}

	// Calculate dropped count for override mode
	if opts.Mode == "override" {
		result.DocumentsDropped = dbResult.CurrentCount
	}

	result.Databases = append(result.Databases, dbResult)
	return result, nil
}

// ImportCollections imports collections from a zip file into a single database.
func (s *Service) ImportCollections(connID, dbName string, opts types.ImportOptions) (*types.ImportResult, error) {
	if opts.FilePath == "" {
		return nil, fmt.Errorf("no file path specified")
	}
	if opts.SourceDatabase == "" {
		return nil, fmt.Errorf("no source database specified")
	}

	client, err := s.state.GetWriteClient(connID)
	if err != nil {
		return nil, err
	}

	filePath := opts.FilePath

	// Open zip file
	zipReader, err := zip.OpenReader(filePath)
	if err != nil {
		return nil, fmt.Errorf("failed to open zip file: %w", err)
	}
	defer zipReader.Close()

	// Read manifest to get doc counts for ETA
	var manifest types.ExportManifest
	for _, f := range zipReader.File {
		if f.Name == "manifest.json" {
			rc, err := f.Open()
			if err == nil {
				json.NewDecoder(rc).Decode(&manifest)
				rc.Close()
			}
			break
		}
	}

	// Create cancellable context
	importCtx, err := s.state.StartImport()
	if err != nil {
		return nil, err
	}
	defer s.state.FinishImport()

	result := &types.ImportResult{
		Databases: []types.DatabaseImportResult{},
	}

	db := client.Database(dbName)
	dbResult := types.DatabaseImportResult{
		Name:        dbName,
		Collections: []types.CollectionImportResult{},
	}

	collections, err := selectedCollections(zipReader.File, opts)
	if err != nil {
		return nil, err
	}
	selectedColls := make(map[string]bool, len(collections))
	for _, files := range collections {
		selectedColls[files.name] = true
	}

	result.Databases = append(result.Databases, dbResult)
	target := &result.Databases[0]
	cancelled := func() (*types.ImportResult, error) {
		result.Cancelled = true
		s.state.EmitEvent("import:cancelled", result)
		return result, nil
	}

	// Calculate total docs for ETA from manifest
	var totalDocs int64
	collDocCounts := make(map[string]int64)
	for _, db := range manifest.Databases {
		if db.Name == opts.SourceDatabase {
			for _, coll := range db.Collections {
				if selectedColls[coll.Name] {
					totalDocs += coll.DocCount
					collDocCounts[coll.Name] = coll.DocCount
				}
			}
			break
		}
	}
	var processedDocs int64

	for i, files := range collections {
		name := files.name
		coll := db.Collection(name)
		progress := types.ImportProgress{
			Database: dbName, Collection: name,
			CollectionIndex: i + 1, CollectionTotal: len(collections),
			Total: collDocCounts[name], ProcessedDocs: processedDocs, TotalDocs: totalDocs,
		}
		if !s.state.WaitIfImportPaused(importCtx) {
			return cancelled()
		}
		if opts.Mode == "override" {
			// Never drop a target for an unsupported or unreadable archive entry.
			reader, err := files.docs.Open()
			if err != nil {
				return s.importFailure(result, fmt.Errorf("open %s: %w", files.docs.Name, err), dbName, name, nil)
			}
			reader.Close()
			progress.Phase = "dropping"
			s.state.EmitEvent("import:progress", progress)
			if !s.state.WaitIfImportPaused(importCtx) {
				return cancelled()
			}
			ctx, cancel := context.WithTimeout(importCtx, core.DefaultQueryTimeout)
			err = coll.Drop(ctx)
			cancel()
			if importCtx.Err() != nil {
				return cancelled()
			}
			if err != nil {
				return s.importFailure(result, fmt.Errorf("drop collection %s: %w", name, err), dbName, name, nil)
			}
		}

		progress.Phase = "importing"
		s.state.EmitEvent("import:progress", progress)
		target.Collections = append(target.Collections, types.CollectionImportResult{Name: name})
		summary := &target.Collections[len(target.Collections)-1]
		err = s.restoreDocuments(importCtx, files.docs, coll, progress, result, summary)
		if importCtx.Err() != nil {
			return cancelled()
		}
		if err != nil {
			return s.importFailure(result, err, dbName, name, nil)
		}
		processedDocs += summary.DocumentsInserted + summary.DocumentsSkipped + summary.DocumentsParseError
		s.restoreIndexes(importCtx, files.indexes, coll, result, summary)
		if importCtx.Err() != nil {
			return cancelled()
		}
	}

	// Add summary error if there were parse failures
	if result.DocumentsParseError > 0 {
		result.Errors = append(result.Errors, fmt.Sprintf("%d document(s) failed to parse and were skipped", result.DocumentsParseError))
	}

	s.state.EmitEvent("import:complete", result)
	return result, nil
}
