package importer

import (
	"archive/zip"
	"context"
	"encoding/json"
	"fmt"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

// Decode the key as an ordered document. A map could silently change the
// leading field of a compound index when restoring a ZIP.
func archiveIndex(data []byte) (mongo.IndexModel, error) {
	var idx struct {
		Key                bson.D             `bson:"key"`
		Name               string             `bson:"name"`
		Unique             *bool              `bson:"unique"`
		Sparse             *bool              `bson:"sparse"`
		Hidden             *bool              `bson:"hidden"`
		ExpireAfterSeconds *int32             `bson:"expireAfterSeconds"`
		PartialFilter      bson.D             `bson:"partialFilterExpression"`
		Collation          *options.Collation `bson:"collation"`
	}
	if err := bson.UnmarshalExtJSON(data, false, &idx); err != nil {
		return mongo.IndexModel{}, err
	}
	if len(idx.Key) == 0 || idx.Name == "" {
		return mongo.IndexModel{}, fmt.Errorf("missing index name or keys")
	}
	opts := options.Index().SetName(idx.Name)
	opts.Unique, opts.Sparse, opts.Hidden = idx.Unique, idx.Sparse, idx.Hidden
	opts.ExpireAfterSeconds, opts.Collation = idx.ExpireAfterSeconds, idx.Collation
	if idx.PartialFilter != nil {
		opts.SetPartialFilterExpression(idx.PartialFilter)
	}
	return mongo.IndexModel{Keys: idx.Key, Options: opts}, nil
}

func (s *Service) restoreIndexes(ctx context.Context, file *zip.File, coll *mongo.Collection, result *types.ImportResult, summary *types.CollectionImportResult) {
	if file == nil {
		return
	}
	report := func(err error) {
		summary.IndexErrors = append(summary.IndexErrors, err.Error())
		result.Errors = append(result.Errors, fmt.Sprintf("[%s.%s] %v", coll.Database().Name(), coll.Name(), err))
	}
	reader, err := file.Open()
	if err != nil {
		report(fmt.Errorf("open %s: %w", file.Name, err))
		return
	}
	defer reader.Close()
	var indexes []json.RawMessage
	if err := json.NewDecoder(reader).Decode(&indexes); err != nil {
		report(fmt.Errorf("read %s: %w", file.Name, err))
		return
	}
	for _, data := range indexes {
		if !s.state.WaitIfImportPaused(ctx) {
			return
		}
		model, err := archiveIndex(data)
		if err != nil {
			report(fmt.Errorf("decode index: %w", err))
			continue
		}
		if *model.Options.Name == "_id_" {
			continue
		}
		createCtx, cancel := context.WithTimeout(ctx, core.DefaultQueryTimeout)
		_, err = coll.Indexes().CreateOne(createCtx, model)
		cancel()
		if err != nil && ctx.Err() == nil {
			report(fmt.Errorf("create index %q: %w", *model.Options.Name, err))
		}
	}
}
