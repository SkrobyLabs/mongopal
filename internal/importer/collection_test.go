package importer

import (
	"archive/zip"
	"testing"

	"github.com/peternagy/mongopal/internal/types"
	"github.com/stretchr/testify/require"
)

func TestSelectedCollectionsUseExactSourceAndMatchingIndexes(t *testing.T) {
	file := func(name string) *zip.File { return &zip.File{FileHeader: zip.FileHeader{Name: name}} }
	files := []*zip.File{
		file("a/users/documents.ndjson"), file("a/users/indexes.json"),
		file("a/logs/documents.ndjson"), file("a/users/notes.json"),
		file("ab/users/documents.ndjson"), file("b/users/documents.ndjson"),
		file("b/users/indexes.json"), file("users/documents.ndjson"),
	}
	opts := types.ImportOptions{SourceDatabase: "a", Collections: []string{"users"}}
	entries, err := selectedCollections(files, opts)
	require.NoError(t, err)
	require.Len(t, entries, 1)
	require.Same(t, files[0], entries[0].docs)
	require.Same(t, files[1], entries[0].indexes)

	opts.Collections = nil
	all, err := selectedCollections(files, opts)
	require.NoError(t, err)
	require.Len(t, all, 2)
	require.Equal(t, "logs", all[0].name)
	require.Equal(t, "users", all[1].name)
}

func TestSelectedCollectionsRejectIncompleteOrAmbiguousSources(t *testing.T) {
	opts := types.ImportOptions{SourceDatabase: "a", Collections: []string{"users"}, Mode: "override"}
	for _, paths := range [][]string{
		{"b/users/documents.ndjson"},
		{"a/users/indexes.json"},
		{"a/users/documents.ndjson", "a/users/documents.ndjson"},
		{"a/users/documents.ndjson", "a/users/indexes.json", "a/users/indexes.json"},
	} {
		var files []*zip.File
		for _, path := range paths {
			files = append(files, &zip.File{FileHeader: zip.FileHeader{Name: path}})
		}
		_, err := selectedCollections(files, opts)
		require.Error(t, err, "unexpected valid selection for %v", paths)
	}
}
