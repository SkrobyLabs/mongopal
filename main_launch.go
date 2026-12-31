//go:build !native_smoke

package main

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/peternagy/mongopal/internal/storage"
)

func prepareDesktop(*App, *application.Options, *application.WebviewWindowOptions) string {
	return storage.InitConfigDir()
}
