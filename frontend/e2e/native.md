# Native macOS smoke test

Run `make test-native-smoke` from the repository root in a logged-in macOS desktop session. It builds the frontend and launches a hidden, ad hoc signed Wails app. To reuse an existing production build of `frontend/dist`, run `bash scripts/native-smoke.sh` directly.

The test checks that WebKit loads `wails://wails/` and React can call the real Go bindings. It opens Settings, selects another built-in theme, checks the resulting style and reloads the saved choice from disk. It then closes the native window and waits for React to acknowledge the draft flush.

Each run gets its own bundle ID, temporary home, empty configuration directory and in-memory keyring. It needs no MongoDB server. The script removes the test bundle and profile on exit. The app fails after 45 seconds if startup, the UI or shutdown stalls.

The `native_smoke` and `production` build tags select a fixed scenario in `native_smoke_darwin.go`. It exposes no debugging port or command runner. Use the browser scenarios for interactive UI exploration.

## Exercise a real query

Run `make test-native-db` with Docker available, or `bash scripts/native-smoke.sh --database` to reuse an existing frontend build. The script creates a disposable MongoDB 7 instance on a random loopback port and seeds two orders and a compound index. The hidden app fills out the new connection form, tests and saves it, opens the orders collection through the explorer, checks both rows and verifies the index field order. It then reorders two fields and creates a second index through the form. The script checks the new index directly in MongoDB and removes the test container on exit. It never uses a saved connection or a caller-supplied database URL.
