package database

import (
	"math"
	"testing"

	"github.com/stretchr/testify/require"
	"go.mongodb.org/mongo-driver/bson"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

func TestReadIndex(t *testing.T) {
	raw, err := bson.Marshal(bson.M{
		"name": "compound",
		"key": bson.D{
			{Key: "z", Value: int32(-1)},
			{Key: "3", Value: int64(1)},
			{Key: "a", Value: float64(-1)},
			{Key: "where", Value: "2dsphere"},
			{Key: "other", Value: "hashed"},
			{Key: "_fts", Value: "text"},
		},
		"v":                       2,
		"sparse":                  true,
		"partialFilterExpression": bson.M{"active": true},
	})
	require.NoError(t, err)
	index, err := readIndex(raw, nil, nil)
	require.NoError(t, err)
	require.Equal(t, []string{"z", "3", "a", "where", "other", "_fts"}, index.KeyOrder)
	require.Equal(t, map[string]int{"3": 1, "z": -1, "a": -1, "_fts": 0, "where": 0, "other": 0}, index.Keys)
	require.Equal(t, map[string]string{"where": "2dsphere", "other": "hashed", "_fts": "text"}, index.KeyTypes)
	require.True(t, index.SizeUnavailable)
	require.False(t, index.UsageAvailable)
	require.False(t, index.HasTTL)
	require.True(t, index.Sparse)
	require.Equal(t, 2, index.Version)
	require.Equal(t, true, index.PartialFilterExpression["active"])
}

func TestIndexZeroValues(t *testing.T) {
	raw, err := bson.Marshal(bson.M{"name": "expire", "key": bson.D{{Key: "due", Value: 1}}, "expireAfterSeconds": 0})
	require.NoError(t, err)
	index, err := readIndex(raw, map[string]int64{"expire": 0}, map[string]int64{"expire": 0})
	require.NoError(t, err)
	require.True(t, index.HasTTL)
	require.Zero(t, index.TTL)
	require.False(t, index.SizeUnavailable)
	require.True(t, index.UsageAvailable)
}

func TestBuildIndexModel(t *testing.T) {
	keys := map[string]int{"a": -1, "z": 1, "3": 1}
	model, err := indexModel(keys, types.IndexOptions{
		KeyOrder: []string{"z", "3", "a"},
		Name:     "mine", Unique: true, Sparse: true, Background: true,
	})
	require.NoError(t, err)
	require.Equal(t, bson.D{{Key: "z", Value: 1}, {Key: "3", Value: 1}, {Key: "a", Value: -1}}, model.Keys)
	require.Equal(t, "mine", *model.Options.Name)
	require.True(t, *model.Options.Background)
	require.True(t, *model.Options.Unique)
	require.True(t, *model.Options.Sparse)
	require.Nil(t, model.Options.ExpireAfterSeconds)

	model, err = indexModel(keys, types.IndexOptions{})
	require.NoError(t, err)
	require.Equal(t, bson.D{{Key: "3", Value: 1}, {Key: "a", Value: -1}, {Key: "z", Value: 1}}, model.Keys)

	model, err = indexModel(map[string]int{"due": 1}, types.IndexOptions{ExpireAfterSeconds: math.MaxInt32})
	require.NoError(t, err)
	require.Equal(t, int32(math.MaxInt32), *model.Options.ExpireAfterSeconds)
}

func TestRejectInvalidIndexModel(t *testing.T) {
	for _, order := range [][]string{{"a", "a"}, {"a"}, {"a", "x"}, {"a", "b", "c"}} {
		_, err := indexModel(map[string]int{"a": 1, "b": -1}, types.IndexOptions{KeyOrder: order})
		require.Error(t, err)
	}
	for _, keys := range []map[string]int{nil, {"": 1}, {"a\x00b": 1}, {"a": 2}} {
		_, err := indexModel(keys, types.IndexOptions{})
		require.Error(t, err)
	}
	for _, ttl := range []int64{-1, math.MaxInt32 + 1} {
		_, err := indexModel(map[string]int{"x": 1}, types.IndexOptions{ExpireAfterSeconds: ttl})
		require.Error(t, err)
	}
	_, err := indexModel(map[string]int{"a": 1, "b": 1}, types.IndexOptions{ExpireAfterSeconds: 60})
	require.Error(t, err)
}

func TestIndexWriteProtection(t *testing.T) {
	state := core.NewAppState()
	state.SavedConnections = []types.SavedConnection{{ID: "ro", ReadOnly: true}}
	service := NewService(state)
	require.ErrorContains(t, service.DropIndex("rw", "db", "test", "_id_"), "default")
	require.ErrorContains(t, service.DropIndex("ro", "db", "test", "foo"), "read-only")
	require.ErrorContains(t, service.CreateIndex("ro", "db", "test", map[string]int{"id": 1}, types.IndexOptions{}), "read-only")
	require.ErrorAs(t, service.DropIndex("rw", "db", "test", "foo"), new(*core.NotConnectedError))
}
