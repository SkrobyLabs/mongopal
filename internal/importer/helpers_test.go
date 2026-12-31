package importer

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/integration/mtest"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

func importTestFile(t *testing.T, state *core.AppState, format, content, mode string, dryRun bool) (*types.ImportResult, error) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "input."+format)
	require.NoError(t, os.WriteFile(path, []byte(content), 0600))
	service := NewService(state, nil)
	if format == "csv" {
		return service.importCSVInternal("conn", "db", "items", types.CSVImportOptions{
			FilePath: path, Delimiter: ",", HasHeaders: true, Mode: mode,
		}, dryRun)
	}
	return service.importJSONInternal("conn", "db", "items", types.JSONImportOptions{FilePath: path, Mode: mode}, dryRun)
}

func TestFileOverrideValidatesBeforeDrop(t *testing.T) {
	for _, tc := range []struct {
		name, format, data string
		empty              bool
	}{
		{"header only", "csv", "id,name\n", true},
		{"empty array", "json", "[]", true},
		{"unclosed CSV", "csv", "id,name\n1,valid\n2,\"malformed\n", false},
		{"invalid CSV header", "csv", "name\x00invalid\nAlice\n", false},
		{"truncated array", "json", "[{},{}", false},
		{"trailing JSON", "json", "[{}] garbage", false},
		{"truncated object", "json", "{\"name\":", false},
		{"invalid element", "json", "[{},null]", false},
		{"invalid ID", "json", `[{"_id":[]}]`, false},
		{"invalid line after full batch", "ndjson", strings.Repeat("{}\n", 500) + "{", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := core.NewAppState()
			state.Clients["conn"] = new(mongo.Client)
			state.Emitter = core.EventEmitterFunc(func(name string, _ any) {
				require.True(t, tc.empty && name == "import:complete", "unexpected event %q", name)
			})
			result, err := importTestFile(t, state, tc.format, tc.data, "override", false)
			if tc.empty {
				require.NoError(t, err)
				require.Zero(t, result.DocumentsInserted)
				require.Zero(t, result.DocumentsDropped)
			} else {
				require.Error(t, err)
			}
			require.Nil(t, state.ImportCancel)
		})
	}
}

func TestFileImportSkipPreviewCountsMalformedRows(t *testing.T) {
	for _, tc := range []struct{ format, data string }{
		{"ndjson", "{}\n{invalid}\n{}\n"},
		{"json", "[{},null,{}]"},
		{"csv", "name\nAlice\nBob\n\"unterminated\n"},
	} {
		t.Run(tc.format, func(t *testing.T) {
			state := core.NewAppState()
			state.Clients["conn"] = new(mongo.Client)
			state.SavedConnections = []types.SavedConnection{{ID: "conn", ReadOnly: true}}
			_, err := importTestFile(t, state, tc.format, tc.data, "skip", false)
			require.ErrorIs(t, err, core.ErrReadOnly)

			// Rows without _id don't need a database query during preview.
			result, err := importTestFile(t, state, tc.format, tc.data, "skip", true)
			require.NoError(t, err)
			require.EqualValues(t, 2, result.DocumentsInserted)
			require.EqualValues(t, 1, result.DocumentsParseError)
			require.EqualValues(t, 1, result.Databases[0].Collections[0].DocumentsParseError)
			require.Len(t, result.Errors, 1)
		})
	}
}

func TestFileImportCancellationDoesNotWritePendingRows(t *testing.T) {
	for _, tc := range []struct {
		name, format, data, mode, phase string
		at                              int64
	}{
		{"CSV last row", "csv", "name\n" + strings.Repeat("Alice\n", 100), "skip", "importing", 100},
		{"JSON partial batch", "json", strings.Repeat("{}\n", 101), "skip", "importing", 100},
		{"CSV drop", "csv", "name\nAlice\n", "override", "dropping", 0},
		{"JSON drop", "json", "[{}]", "override", "dropping", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := core.NewAppState()
			state.Clients["conn"] = new(mongo.Client)
			var terminal []string
			var eventResult *types.ImportResult
			state.Emitter = core.EventEmitterFunc(func(name string, data any) {
				if name == "import:progress" {
					progress := data.(types.ImportProgress)
					if progress.Current == tc.at && progress.Phase == tc.phase {
						state.PauseImport()
						state.CancelImport()
					}
					return
				}
				terminal = append(terminal, name)
				if name == "import:cancelled" {
					eventResult = data.(*types.ImportResult)
				}
			})
			result, err := importTestFile(t, state, tc.format, tc.data, tc.mode, false)
			require.NoError(t, err)
			require.True(t, result.Cancelled)
			require.Zero(t, result.DocumentsInserted)
			require.Equal(t, []string{"import:cancelled"}, terminal)
			require.Equal(t, result, eventResult)
			require.False(t, state.IsImportPaused())
		})
	}
}

func TestFileImportBatchResults(t *testing.T) {
	mt := mtest.New(t, mtest.NewOptions().ClientType(mtest.Mock))
	mt.Run("cancelled batch does not send an insert", func(mt *mtest.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		inserted, skipped, err := insertBatchSkipDuplicates(ctx, mt.Coll, []any{bson.M{}})
		require.ErrorIs(mt, err, context.Canceled)
		require.Zero(mt, inserted)
		require.Zero(mt, skipped)
		require.Empty(mt, mt.GetAllStartedEvents())
	})

	for _, tc := range []struct{ format, data string }{
		{"json", "[{\"_id\":1},{\"_id\":2}]"},
		{"csv", "_id\n1\n2\n"},
	} {
		mt.Run(tc.format+" override preview", func(mt *mtest.T) {
			state := core.NewAppState()
			state.Clients["conn"] = mt.Client
			mt.AddMockResponses(mtest.CreateSuccessResponse(bson.E{Key: "n", Value: int64(7)}))
			result, err := importTestFile(mt.T, state, tc.format, tc.data, "override", true)
			require.NoError(mt, err)
			require.EqualValues(mt, 7, result.DocumentsDropped)
			require.EqualValues(mt, 7, result.Databases[0].Collections[0].CurrentCount)
			require.EqualValues(mt, 2, result.DocumentsInserted)
			require.Zero(mt, result.DocumentsSkipped)
			require.Len(mt, mt.GetAllStartedEvents(), 1)
			require.Equal(mt, "count", mt.GetStartedEvent().CommandName)
		})
	}

	for _, tc := range []struct {
		name, format, data string
		attempted          int
	}{
		{"JSON full batch", "json", strings.Repeat("{}\n", 501), 500},
		{"CSV final batch", "csv", "name\nAlice\nBob\nCarol\n", 3},
		{"JSON final batch", "json", "[{},{},{}]", 3},
	} {
		mt.Run(tc.name, func(mt *mtest.T) {
			state := core.NewAppState()
			state.Clients["conn"] = mt.Client
			var terminal []string
			var failure types.ImportErrorResult
			state.Emitter = core.EventEmitterFunc(func(name string, data any) {
				if name != "import:progress" {
					terminal = append(terminal, name)
				}
				if name == "import:error" {
					failure = data.(types.ImportErrorResult)
				}
			})
			mt.AddMockResponses(mtest.CreateWriteErrorsResponse(
				mtest.WriteError{Index: 0, Code: 11000, Message: "duplicate key"},
				mtest.WriteError{Index: 1, Code: 121, Message: "validation failed"},
			))
			result, err := importTestFile(mt.T, state, tc.format, tc.data, "skip", false)
			require.ErrorContains(mt, err, "validation failed")
			require.Len(mt, mt.GetAllStartedEvents(), 1, "a failed batch must not be resubmitted")
			require.Equal(mt, []string{"import:error"}, terminal)
			require.Equal(mt, *result, failure.PartialResult)
			require.Equal(mt, "items", failure.FailedCollection)
			require.EqualValues(mt, tc.attempted-2, result.DocumentsInserted)
			require.EqualValues(mt, 1, result.DocumentsSkipped)
			require.EqualValues(mt, 1, result.DocumentsFailed)
			require.Equal(mt, result.DocumentsInserted, result.Databases[0].Collections[0].DocumentsInserted)
			require.Equal(mt, []string{err.Error()}, result.Errors)
		})
	}

	mt.Run("cancel with previous writes", func(mt *mtest.T) {
		state := core.NewAppState()
		state.Clients["conn"] = mt.Client
		mt.AddMockResponses(mtest.CreateWriteErrorsResponse(mtest.WriteError{Index: 0, Code: 11000, Message: "duplicate key"}))
		state.Emitter = core.EventEmitterFunc(func(name string, data any) {
			if name == "import:progress" && data.(types.ImportProgress).Current == 600 {
				state.CancelImport()
			}
		})
		result, err := importTestFile(mt.T, state, "json", strings.Repeat("{}\n", 600), "skip", false)
		require.NoError(mt, err)
		require.True(mt, result.Cancelled)
		require.EqualValues(mt, 499, result.DocumentsInserted)
		require.EqualValues(mt, 1, result.DocumentsSkipped)
		require.Len(mt, mt.GetAllStartedEvents(), 1)
	})

	mt.Run("write concern errors are fatal", func(mt *mtest.T) {
		mt.AddMockResponses(mtest.CreateWriteConcernErrorResponse(mtest.WriteConcernError{Code: 64, Message: "write concern timeout"}))
		inserted, skipped, err := insertBatchSkipDuplicates(context.Background(), mt.Coll, []any{bson.M{}})
		require.ErrorContains(mt, err, "write concern timeout")
		require.Zero(mt, inserted)
		require.Zero(mt, skipped)
	})
}
