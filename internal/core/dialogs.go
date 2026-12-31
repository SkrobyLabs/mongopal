package core

// FileDialogs selects local paths. Cancelling a dialog returns an empty path.
type FileDialogs interface {
	SaveFile(title, filename string, filters ...FileFilter) (string, error)
	OpenFile(title string, filters ...FileFilter) (string, error)
	OpenDirectory(title string) (string, error)
}

type FileFilter struct {
	DisplayName string
	Pattern     string
}
