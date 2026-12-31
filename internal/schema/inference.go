// Package schema handles MongoDB collection schema inference.
package schema

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/debug"
	"github.com/peternagy/mongopal/internal/types"
)

// Service handles schema inference operations.
type Service struct {
	state *core.AppState
}

// NewService creates a new schema service.
func NewService(state *core.AppState) *Service {
	return &Service{state: state}
}

// InferCollectionSchema analyzes a collection and returns its inferred schema.
func (s *Service) InferCollectionSchema(connID, dbName, collName string, sampleSize int) (*types.SchemaResult, error) {
	start := time.Now()
	debug.LogSchema("Inferring collection schema", map[string]interface{}{
		"database":   dbName,
		"collection": collName,
		"sampleSize": sampleSize,
	})

	client, err := s.state.GetClient(connID)
	if err != nil {
		debug.LogSchema("Schema inference failed - not connected", map[string]interface{}{
			"database":     dbName,
			"collection":   collName,
			"connectionId": connID,
			"error":        err.Error(),
		})
		return nil, err
	}

	ctx, cancel := core.ContextWithTimeout()
	defer cancel()

	coll := client.Database(dbName).Collection(collName)

	// Count total documents
	total, err := coll.CountDocuments(ctx, bson.M{})
	if err != nil {
		debug.LogSchema("Schema inference failed - count error", map[string]interface{}{
			"database":   dbName,
			"collection": collName,
			"error":      err.Error(),
		})
		return nil, fmt.Errorf("failed to count documents: %w", err)
	}

	if total == 0 {
		debug.LogSchema("Schema inference - empty collection", map[string]interface{}{
			"database":   dbName,
			"collection": collName,
		})
		return &types.SchemaResult{
			Collection: collName,
			SampleSize: 0,
			TotalDocs:  0,
			Fields:     make(map[string]types.SchemaField),
		}, nil
	}

	// Default sample size
	if sampleSize <= 0 {
		sampleSize = 10
	}

	// Calculate interval for even sampling
	interval := total / int64(sampleSize)
	if interval < 1 {
		interval = 1
	}

	// Collect samples by skipping at regular intervals
	var samples []bson.M
	actualSamples := 0

	emitProgress := func() {
		s.state.EmitEvent("schema:progress", map[string]interface{}{
			"connectionId": connID,
			"database":     dbName,
			"collection":   collName,
			"current":      actualSamples,
			"total":        sampleSize,
			"phase":        "sampling",
		})
	}
	emitProgress()

	for i := int64(0); i < total && actualSamples < sampleSize; i += interval {
		findOpts := options.FindOne().SetSkip(i)
		var doc bson.M
		if err := coll.FindOne(ctx, bson.M{}, findOpts).Decode(&doc); err != nil {
			continue
		}
		samples = append(samples, doc)
		actualSamples++

		emitProgress()
	}

	schema := buildSchemaFields(samples)

	debug.LogSchema("Schema inference completed", map[string]interface{}{
		"database":   dbName,
		"collection": collName,
		"sampleSize": len(samples),
		"totalDocs":  total,
		"fieldCount": len(schema),
		"durationMs": time.Since(start).Milliseconds(),
	})

	return &types.SchemaResult{
		Collection: collName,
		SampleSize: len(samples),
		TotalDocs:  total,
		Fields:     schema,
	}, nil
}

// getBsonTypeName returns a human-readable type name for a BSON value.
func getBsonTypeName(value interface{}) string {
	if value == nil {
		return "Null"
	}

	switch v := value.(type) {
	case primitive.ObjectID:
		return "ObjectId"
	case string:
		return "String"
	case int32:
		return "Int32"
	case int64:
		return "Int64"
	case float64:
		return "Double"
	case bool:
		return "Boolean"
	case primitive.DateTime:
		return "Date"
	case primitive.Timestamp:
		return "Timestamp"
	case bson.M:
		return "Object"
	case bson.A:
		if len(v) > 0 {
			elemType := getBsonTypeName(v[0])
			return "Array<" + elemType + ">"
		}
		return "Array"
	case primitive.Binary:
		return "Binary"
	case primitive.Decimal128:
		return "Decimal128"
	case primitive.Regex:
		return "Regex"
	default:
		return fmt.Sprintf("%T", value)
	}
}

// Analyze one object level at a time. Paths are for display only. A literal
// "a.b" field is distinct from a child of "a", and "a[]" can itself be a key.
func buildSchemaFields(samples []bson.M) map[string]types.SchemaField {
	type observations struct {
		count      int
		typeNames  map[string]bool
		objects    []bson.M
		arrayItems []bson.M
	}
	fields := make(map[string]*observations)
	for _, doc := range samples {
		for key, value := range doc {
			seen := fields[key]
			if seen == nil {
				seen = &observations{typeNames: make(map[string]bool)}
				fields[key] = seen
			}
			seen.count++
			seen.typeNames[getBsonTypeName(value)] = true
			switch v := value.(type) {
			case bson.M:
				seen.objects = append(seen.objects, v)
			case bson.A:
				// Array inference samples only the first element per document.
				if len(v) > 0 {
					if item, ok := v[0].(bson.M); ok {
						seen.arrayItems = append(seen.arrayItems, item)
					}
				}
			}
		}
	}

	result := make(map[string]types.SchemaField, len(fields))
	for key, seen := range fields {
		typeList := make([]string, 0, len(seen.typeNames))
		for name := range seen.typeNames {
			typeList = append(typeList, name)
		}
		sort.Strings(typeList)
		field := types.SchemaField{
			Type:       strings.Join(typeList, " | "),
			Occurrence: float64(seen.count) * 100 / float64(len(samples)),
		}
		if len(seen.objects) > 0 {
			field.Fields = buildSchemaFields(seen.objects)
		}
		if len(seen.arrayItems) > 0 {
			if items := buildSchemaFields(seen.arrayItems); len(items) > 0 {
				field.ArrayType = &types.SchemaField{Type: "Object", Fields: items}
			}
		}
		result[key] = field
	}
	return result
}
