package export

import (
	"archive/zip"
	"context"
	"encoding/json"
	"fmt"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"

	"github.com/peternagy/mongopal/internal/core"
)

// Marshal each index directly from BSON. Converting its nested key document
// to a Go map would reorder the fields of a compound index in the archive.
func (s *Service) writeIndexes(ctx context.Context, writer *zip.Writer, coll *mongo.Collection) (int, error) {
	db, name := coll.Database().Name(), coll.Name()
	ctx, cancel := context.WithTimeout(ctx, core.DefaultQueryTimeout)
	defer cancel()
	indexes := []json.RawMessage{}
	cursor, err := coll.Indexes().List(ctx)
	if err != nil {
		s.state.EmitEvent("export:warning", map[string]interface{}{
			"database": db, "collection": name, "error": fmt.Sprintf("failed to list indexes: %v", err),
		})
	} else {
		defer cursor.Close(ctx)
		for cursor.Next(ctx) {
			if label, _ := cursor.Current.Lookup("name").StringValueOK(); label == "_id_" {
				continue
			}
			data, err := bson.MarshalExtJSON(cursor.Current, false, false)
			if err != nil {
				return 0, fmt.Errorf("encode index on %s.%s: %w", db, name, err)
			}
			indexes = append(indexes, data)
		}
		if err := cursor.Err(); err != nil {
			return 0, fmt.Errorf("list indexes on %s.%s: %w", db, name, err)
		}
	}

	out, err := writer.Create(db + "/" + name + "/indexes.json")
	if err != nil {
		return 0, err
	}
	if err := json.NewEncoder(out).Encode(indexes); err != nil {
		return 0, err
	}
	return len(indexes), nil
}
