package importer

import (
	"archive/zip"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
	"go.mongodb.org/mongo-driver/mongo"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

// Empty document streams let the tests exercise the real archive reader
// and event order without issuing any database commands.
func databaseTestArchive(t *testing.T, missing string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "databases.zip")
	f, err := os.Create(path)
	require.NoError(t, err)
	w := zip.NewWriter(f)
	var manifest types.ExportManifest
	for _, name := range []string{"first", "second", "third"} {
		db := types.ExportManifestDatabase{Name: name}
		for _, coll := range []string{"users", "orders"} {
			db.Collections = append(db.Collections, types.ExportManifestCollection{Name: coll})
			if name+"/"+coll != missing {
				_, err := w.Create(name + "/" + coll + "/documents.ndjson")
				require.NoError(t, err)
			}
		}
		manifest.Databases = append(manifest.Databases, db)
	}
	entry, err := w.Create("manifest.json")
	require.NoError(t, err)
	require.NoError(t, json.NewEncoder(entry).Encode(manifest))
	require.NoError(t, w.Close())
	require.NoError(t, f.Close())
	return path
}

func TestDatabaseImportFailureScope(t *testing.T) {
	path := databaseTestArchive(t, "second/orders")
	for _, tc := range []struct {
		name     string
		selected map[string][]string
		pending  []string
	}{
		{name: "whole databases", pending: []string{"third"}},
		{name: "selective", selected: map[string][]string{"first": {"users"}, "second": {"orders"}, "third": {"users"}}, pending: []string{"third"}},
		{name: "last selected database", selected: map[string][]string{"first": {"users"}, "second": {"orders"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := core.NewAppState()
			state.Clients["conn"] = new(mongo.Client)
			var failure types.ImportErrorResult
			var terminal []string
			state.Emitter = core.EventEmitterFunc(func(name string, data any) {
				if name != "import:progress" {
					terminal = append(terminal, name)
				}
				if name == "import:error" {
					failure = data.(types.ImportErrorResult)
				}
			})
			service := NewService(state, nil)
			opts := types.ImportOptions{FilePath: path, Mode: "skip"}
			var result *types.ImportResult
			var err error
			if tc.selected == nil {
				result, err = service.ImportDatabases("conn", opts)
			} else {
				result, err = service.ImportSelectiveDatabases("conn", tc.selected, opts)
			}
			require.ErrorContains(t, err, "second.orders")
			require.Equal(t, []string{"import:error"}, terminal)
			require.NotEmpty(t, failure.ErrorID)
			require.Equal(t, "second", failure.FailedDatabase)
			require.Equal(t, "orders", failure.FailedCollection)
			require.Equal(t, tc.pending, failure.RemainingDatabases)
			require.Equal(t, *result, failure.PartialResult)
			require.Equal(t, "first", result.Databases[0].Name)

			// Wails serializes the returned error separately from import:error.
			payload, marshalErr := json.Marshal(&err)
			require.NoError(t, marshalErr)
			var cause struct {
				Failure types.ImportErrorResult `json:"importFailure"`
			}
			require.NoError(t, json.Unmarshal(payload, &cause))
			require.Equal(t, failure, cause.Failure)
		})
	}
}

func TestDatabaseImportCancelledBeforeWrite(t *testing.T) {
	path := databaseTestArchive(t, "")
	for _, tc := range []struct {
		name, mode, phase string
		selective         bool
	}{
		{"whole database drop", "override", "dropping", false},
		{"selective collection drop", "override", "dropping", true},
		{"whole database read", "skip", "importing", false},
		{"selective collection read", "skip", "importing", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := core.NewAppState()
			state.Clients["conn"] = new(mongo.Client)
			var events []string
			var eventResult types.ImportResult
			state.Emitter = core.EventEmitterFunc(func(name string, data any) {
				events = append(events, name)
				switch name {
				case "import:progress":
					progress := data.(types.ImportProgress)
					require.Equal(t, tc.phase, progress.Phase)
					if tc.selective {
						require.Equal(t, "users", progress.Collection)
					}
					state.PauseImport()
					state.CancelImport()
				case "import:cancelled":
					eventResult = *data.(*types.ImportResult)
				}
			})
			service := NewService(state, nil)
			opts := types.ImportOptions{Mode: tc.mode, FilePath: path}
			var result *types.ImportResult
			var err error
			if tc.selective {
				result, err = service.ImportSelectiveDatabases("conn", map[string][]string{"first": {"users", "orders"}}, opts)
			} else {
				result, err = service.ImportDatabases("conn", opts)
			}
			require.NoError(t, err)
			require.Equal(t, []string{"import:progress", "import:cancelled"}, events)
			require.True(t, result.Cancelled)
			require.Equal(t, eventResult, *result)
			require.False(t, state.IsImportPaused())
			payload, err := json.Marshal(result)
			require.NoError(t, err)
			require.Contains(t, string(payload), `"cancelled":true`)
		})
	}
}

func TestDatabaseImportWritePolicyAndSelection(t *testing.T) {
	state := core.NewAppState()
	state.Clients["conn"] = new(mongo.Client)
	state.SavedConnections = []types.SavedConnection{{ID: "conn", ReadOnly: true}}
	service := NewService(state, nil)
	opts := types.ImportOptions{Mode: "override", FilePath: databaseTestArchive(t, "")}
	_, err := service.ImportDatabases("conn", opts)
	require.ErrorIs(t, err, core.ErrReadOnly)
	_, err = service.ImportSelectiveDatabases("conn", map[string][]string{"first": {"users"}}, opts)
	require.ErrorIs(t, err, core.ErrReadOnly)

	state.SavedConnections[0].ReadOnly = false
	_, err = service.ImportSelectiveDatabases("conn", nil, opts)
	require.ErrorContains(t, err, "no databases selected")
}

func TestDatabaseImportChecksRetryScopeBeforeDropping(t *testing.T) {
	state := core.NewAppState()
	state.Clients["conn"] = new(mongo.Client)
	state.Emitter = core.EventEmitterFunc(func(event string, _ any) {
		t.Fatalf("unexpected event before selection validation: %s", event)
	})
	service := NewService(state, nil)
	opts := types.ImportOptions{
		Mode: "override", FilePath: databaseTestArchive(t, ""), Databases: []string{"first", "removed"},
	}
	_, err := service.ImportDatabases("conn", opts)
	require.ErrorContains(t, err, "removed")
	_, err = service.ImportSelectiveDatabases("conn", map[string][]string{
		"first": {"users"}, "second": {"orders", "removed"},
	}, opts)
	require.ErrorContains(t, err, "second.removed")
}

func TestDatabaseImportHonorsSelectiveRetryScope(t *testing.T) {
	state := core.NewAppState()
	state.Clients["conn"] = new(mongo.Client)
	service := NewService(state, nil)
	opts := types.ImportOptions{Mode: "skip", FilePath: databaseTestArchive(t, "second/orders")}
	result, err := service.ImportSelectiveDatabases("conn", map[string][]string{
		"second": {"users"}, "third": {"orders"},
	}, opts)
	require.NoError(t, err)
	require.Equal(t, []types.DatabaseImportResult{
		{Name: "second", Collections: []types.CollectionImportResult{{Name: "users"}}},
		{Name: "third", Collections: []types.CollectionImportResult{{Name: "orders"}}},
	}, result.Databases)
}
