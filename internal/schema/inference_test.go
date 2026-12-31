package schema

import (
	"testing"

	"github.com/stretchr/testify/require"
	"go.mongodb.org/mongo-driver/bson"
)

func TestLiteralFieldNamesAreNotPaths(t *testing.T) {
	fields := buildSchemaFields([]bson.M{
		{
			"a":         bson.M{"b": int32(1), "x.y": true},
			"a.b":       "literal",
			"items":     bson.A{bson.M{"part": "sampled"}, bson.M{"other": "ignored"}},
			"items[]":   bson.M{"part": false},
			"__proto__": nil,
			"":          "empty",
		},
		{"a": bson.M{"b": int32(5)}, "items": bson.A{}},
	})
	require.Len(t, fields, 6)
	require.Equal(t, "String", fields["a.b"].Type)
	require.Equal(t, 50.0, fields["a.b"].Occurrence)
	require.Equal(t, "Int32", fields["a"].Fields["b"].Type)
	require.Equal(t, 100.0, fields["a"].Fields["b"].Occurrence)
	require.Equal(t, 50.0, fields["a"].Fields["x.y"].Occurrence)
	require.Equal(t, "Array | Array<Object>", fields["items"].Type)
	require.Len(t, fields["items"].ArrayType.Fields, 1)
	require.Equal(t, "String", fields["items"].ArrayType.Fields["part"].Type)
	require.Equal(t, "Boolean", fields["items[]"].Fields["part"].Type)
	require.Equal(t, "Null", fields["__proto__"].Type)
	require.Equal(t, "String", fields[""].Type)
}

func TestPresenceUsesParentSamples(t *testing.T) {
	fields := buildSchemaFields([]bson.M{
		{"value": bson.M{"inner": int32(1)}},
		{"value": bson.M{}},
		{"value": bson.A{bson.M{"inner": "string"}}},
		{"value": nil},
		{},
	})
	value := fields["value"]
	require.Equal(t, "Array<Object> | Null | Object", value.Type)
	require.Equal(t, 80.0, value.Occurrence)
	require.Equal(t, 50.0, value.Fields["inner"].Occurrence)
	require.Equal(t, 100.0, value.ArrayType.Fields["inner"].Occurrence)
	require.Equal(t, "String", value.ArrayType.Fields["inner"].Type)
	require.Empty(t, buildSchemaFields(nil))
}
