package database

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/peternagy/mongopal/internal/bsonutil"
	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

// ListIndexes returns all indexes for a collection with stats.
func (s *Service) ListIndexes(connID, dbName, collName string) ([]types.IndexInfo, error) {
	if err := ValidateDatabaseAndCollection(dbName, collName); err != nil {
		return nil, err
	}

	client, err := s.state.GetClient(connID)
	if err != nil {
		return nil, err
	}

	ctx, cancel := core.ContextWithTimeout()
	defer cancel()

	coll := client.Database(dbName).Collection(collName)
	cursor, err := coll.Indexes().List(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to list indexes: %w", err)
	}
	defer cursor.Close(ctx)

	// Get index stats for usage counts
	indexStats := make(map[string]int64)
	statsCmd := bson.D{{Key: "aggregate", Value: collName}, {Key: "pipeline", Value: bson.A{bson.D{{Key: "$indexStats", Value: bson.D{}}}}}, {Key: "cursor", Value: bson.D{}}}
	var statsResult bson.M
	if err := client.Database(dbName).RunCommand(ctx, statsCmd).Decode(&statsResult); err == nil {
		if cursorDoc, ok := statsResult["cursor"].(bson.M); ok {
			if firstBatch, ok := cursorDoc["firstBatch"].(bson.A); ok {
				for _, item := range firstBatch {
					if doc, ok := item.(bson.M); ok {
						name, _ := doc["name"].(string)
						if accesses, ok := doc["accesses"].(bson.M); ok {
							if ops, ok := accesses["ops"].(int64); ok {
								indexStats[name] = ops
							} else if ops32, ok := accesses["ops"].(int32); ok {
								indexStats[name] = int64(ops32)
							}
						}
					}
				}
			}
		}
	}

	// Get collection stats for index sizes
	indexSizes := make(map[string]int64)
	var collStats bson.M
	if err := client.Database(dbName).RunCommand(ctx, bson.D{{Key: "collStats", Value: collName}}).Decode(&collStats); err == nil {
		if sizes, ok := collStats["indexSizes"].(bson.M); ok {
			for name, size := range sizes {
				switch v := size.(type) {
				case int64:
					indexSizes[name] = v
				case int32:
					indexSizes[name] = int64(v)
				case float64:
					indexSizes[name] = int64(v)
				}
			}
		}
	}

	var indexes []types.IndexInfo
	for cursor.Next(ctx) {
		index, err := readIndex(cursor.Current, indexSizes, indexStats)
		if err != nil {
			return nil, fmt.Errorf("failed to read index: %w", err)
		}
		indexes = append(indexes, index)
	}
	if err := cursor.Err(); err != nil {
		return nil, fmt.Errorf("failed to list indexes: %w", err)
	}
	return indexes, nil
}

// Keep the ordered key document intact. Decoding into a map here would lose
// the difference between {a: 1, b: -1} and {b: -1, a: 1}.
func readIndex(raw bson.Raw, sizes, usage map[string]int64) (types.IndexInfo, error) {
	var spec struct {
		Name                    string `bson:"name"`
		Keys                    bson.D `bson:"key"`
		Version                 int    `bson:"v"`
		Unique                  bool   `bson:"unique"`
		Sparse                  bool   `bson:"sparse"`
		ExpireAfterSeconds      *int64 `bson:"expireAfterSeconds"`
		PartialFilterExpression bson.M `bson:"partialFilterExpression"`
	}
	if err := bson.Unmarshal(raw, &spec); err != nil {
		return types.IndexInfo{}, err
	}
	size, hasSize := sizes[spec.Name]
	count, hasUsage := usage[spec.Name]
	index := types.IndexInfo{
		Name:                    spec.Name,
		Keys:                    make(map[string]int),
		KeyTypes:                make(map[string]string),
		Version:                 spec.Version,
		Unique:                  spec.Unique || spec.Name == "_id_",
		Sparse:                  spec.Sparse,
		PartialFilterExpression: spec.PartialFilterExpression,
		Size:                    size,
		SizeUnavailable:         !hasSize,
		UsageCount:              count,
		UsageAvailable:          hasUsage,
	}
	if spec.ExpireAfterSeconds != nil {
		index.TTL = *spec.ExpireAfterSeconds
		index.HasTTL = true
	}
	for _, field := range spec.Keys {
		index.KeyOrder = append(index.KeyOrder, field.Key)
		if kind, ok := field.Value.(string); ok {
			index.KeyTypes[field.Key] = kind
			// Keep the legacy text key marker for older clients.
			index.Keys[field.Key] = 0
		} else {
			index.Keys[field.Key] = int(bsonutil.ToInt64(field.Value))
		}
	}
	return index, nil
}

func indexModel(keys map[string]int, opts types.IndexOptions) (mongo.IndexModel, error) {
	if len(keys) == 0 {
		return mongo.IndexModel{}, fmt.Errorf("index keys cannot be empty")
	}
	order := opts.KeyOrder
	if len(order) == 0 {
		// Older clients supply only a map. Give them a stable fallback.
		for field := range keys {
			order = append(order, field)
		}
		sort.Strings(order)
	}
	if len(keys) != len(order) {
		return mongo.IndexModel{}, fmt.Errorf("key order must include each index field once")
	}
	seen := make(map[string]bool, len(keys))
	keysDoc := make(bson.D, 0, len(keys))
	for _, field := range order {
		direction, ok := keys[field]
		if !ok || seen[field] || field == "" || strings.ContainsRune(field, '\x00') {
			return mongo.IndexModel{}, fmt.Errorf("invalid or duplicate index field %q", field)
		}
		if direction != 1 && direction != -1 {
			return mongo.IndexModel{}, fmt.Errorf("invalid index direction for %q", field)
		}
		seen[field] = true
		keysDoc = append(keysDoc, bson.E{Key: field, Value: direction})
	}

	indexOpts := options.Index().SetBackground(opts.Background)
	if opts.Unique {
		indexOpts.SetUnique(true)
	}
	if opts.Sparse {
		indexOpts.SetSparse(true)
	}
	if opts.ExpireAfterSeconds < 0 || opts.ExpireAfterSeconds > math.MaxInt32 {
		return mongo.IndexModel{}, fmt.Errorf("TTL must be between 0 and %d seconds", math.MaxInt32)
	}
	if opts.ExpireAfterSeconds > 0 {
		if len(keys) != 1 {
			return mongo.IndexModel{}, fmt.Errorf("TTL requires a single index field")
		}
		indexOpts.SetExpireAfterSeconds(int32(opts.ExpireAfterSeconds))
	}
	if opts.Name != "" {
		indexOpts.SetName(opts.Name)
	}
	return mongo.IndexModel{Keys: keysDoc, Options: indexOpts}, nil
}

// CreateIndex creates a new index on a collection.
func (s *Service) CreateIndex(connID, dbName, collName string, keys map[string]int, opts types.IndexOptions) error {
	if err := ValidateDatabaseAndCollection(dbName, collName); err != nil {
		return err
	}
	model, err := indexModel(keys, opts)
	if err != nil {
		return err
	}
	client, err := s.state.GetWriteClient(connID)
	if err != nil {
		return err
	}
	ctx, cancel := core.ContextWithTimeout()
	defer cancel()
	_, err = client.Database(dbName).Collection(collName).Indexes().CreateOne(ctx, model)
	if err != nil {
		return fmt.Errorf("failed to create index: %w", err)
	}
	return nil
}

// DropIndex drops an index from a collection.
func (s *Service) DropIndex(connID, dbName, collName, indexName string) error {
	if err := ValidateDatabaseAndCollection(dbName, collName); err != nil {
		return err
	}

	if indexName == "" {
		return fmt.Errorf("index name cannot be empty")
	}

	if indexName == "_id_" {
		return fmt.Errorf("cannot drop the default _id index")
	}

	client, err := s.state.GetWriteClient(connID)
	if err != nil {
		return err
	}

	ctx, cancel := core.ContextWithTimeout()
	defer cancel()

	coll := client.Database(dbName).Collection(collName)
	_, err = coll.Indexes().DropOne(ctx, indexName)
	if err != nil {
		return fmt.Errorf("failed to drop index: %w", err)
	}

	return nil
}
