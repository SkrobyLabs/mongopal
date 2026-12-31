package main

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/peternagy/mongopal/internal/core"
)

type nativeDialogs struct {
	manager *application.DialogManager
	window  application.Window
}

// AppKit shows the message on the sheet. GTK and Windows show the title.
func (d nativeDialogs) SaveFile(title, filename string, filters ...core.FileFilter) (string, error) {
	dialog := d.manager.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Window: d.window, Title: title, Message: title, Filename: filename, CanCreateDirectories: true,
	})
	for _, filter := range filters {
		dialog.AddFilter(filter.DisplayName, filter.Pattern)
	}
	return dialog.PromptForSingleSelection()
}

func (d nativeDialogs) OpenFile(title string, filters ...core.FileFilter) (string, error) {
	dialog := d.manager.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Window: d.window, Title: title, Message: title, CanChooseFiles: true, CanCreateDirectories: true,
	})
	for _, filter := range filters {
		dialog.AddFilter(filter.DisplayName, filter.Pattern)
	}
	return dialog.PromptForSingleSelection()
}

func (d nativeDialogs) OpenDirectory(title string) (string, error) {
	return d.manager.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Window: d.window, Title: title, Message: title, CanChooseDirectories: true,
	}).PromptForSingleSelection()
}
