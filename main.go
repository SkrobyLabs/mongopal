package main

import (
	"context"
	"embed"
	"log"
	"runtime"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/peternagy/mongopal/internal/core"
)

//go:embed all:frontend/dist
var assets embed.FS

// Keep the v2 origin for WebKit's existing localStorage and IndexedDB data.
// WebView2 already uses the same default origin on Windows.
func startURL(platform string, devServer bool) string {
	if !devServer && (platform == "darwin" || platform == "linux") {
		return "wails://wails/"
	}
	return "/"
}

var useDevServer bool

func main() {
	app := NewApp()
	options := application.Options{
		Name:        "MongoPal",
		Description: "Lightweight MongoDB Explorer",
		Services:    []application.Service{application.NewService(app)},
		Assets:      application.AssetOptions{Handler: application.AssetFileServerFS(assets)},
		Mac:         application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		ShouldQuit:  app.shouldQuit,
	}
	windowOptions := application.WebviewWindowOptions{
		Title:            "MongoPal",
		URL:              startURL(runtime.GOOS, useDevServer),
		Width:            1280,
		Height:           800,
		MinWidth:         800,
		MinHeight:        600,
		BackgroundColour: application.NewRGB(23, 28, 30),
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBar{AppearsTransparent: true, FullSizeContent: true},
			Backdrop: application.MacBackdropTransparent,
		},
	}
	configDir := prepareDesktop(app, &options, &windowOptions)
	host := application.New(options)
	window := host.Window.NewWithOptions(windowOptions)

	// Closing the window and quitting the application are separate in Wails 3.
	// Both must keep the webview alive until the editors have saved their drafts.
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if !app.shouldQuit() {
			event.Cancel()
		}
	})
	app.quit = host.Quit
	app.state.Dialogs = nativeDialogs{host.Dialog, window}
	app.state.Emitter = core.EventEmitterFunc(func(name string, data any) {
		host.Event.Emit(name, data)
	})
	app.startup(configDir)
	host.OnShutdown(func() {
		// The application context is already cancelled when shutdown starts.
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		app.shutdown(ctx)
	})
	if err := host.Run(); err != nil {
		log.Fatal(err)
	}
}
