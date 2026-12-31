//go:build !production

package main

import "os"

func init() {
	useDevServer = os.Getenv("FRONTEND_DEVSERVER_URL") != ""
}
