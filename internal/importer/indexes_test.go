package importer

import (
	"testing"

	"github.com/stretchr/testify/require"
	"go.mongodb.org/mongo-driver/bson"
)

func TestArchiveIndexPreservesOrderAndOptions(t *testing.T) {
	model, err := archiveIndex([]byte(`{"v":2,"name":"ordered","key":{"z":-1,"a":1},"unique":true,"sparse":true}`))
	require.NoError(t, err)
	require.Equal(t, bson.D{{Key: "z", Value: int32(-1)}, {Key: "a", Value: int32(1)}}, model.Keys)
	require.True(t, *model.Options.Unique)
	require.True(t, *model.Options.Sparse)
	require.Nil(t, model.Options.ExpireAfterSeconds)

	model, err = archiveIndex([]byte(`{"name":"ttl","key":{"end":1},"expireAfterSeconds":0,"partialFilterExpression":{"active":true}}`))
	require.NoError(t, err)
	require.Equal(t, int32(0), *model.Options.ExpireAfterSeconds)
	require.Equal(t, bson.D{{Key: "active", Value: true}}, model.Options.PartialFilterExpression)
	_, err = archiveIndex([]byte(`{"name":"no fields"}`))
	require.Error(t, err)
}
