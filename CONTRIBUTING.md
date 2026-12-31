# Contributing to MongoPal

This document covers building, running, and testing MongoPal locally. For what the
project is and how it is shaped, start with the [README](README.md) and [docs/](docs/).

## Prerequisites

- Go 1.26 or later (the module selects Go 1.26.12) and Node.js 24 LTS
- GNU Make, Bash and ImageMagick for packaging
- Wails 3 CLI (`make install-wails` reads the version from `go.mod`)
- macOS 12 or later with Xcode Command Line Tools, Windows with WebView2,
  or Linux with GTK 4, WebKitGTK 6.0 and X11 development headers

Optional runtime tools (only needed for the features that use them):

- `mongosh` — required for mongosh script execution and SQL/native query preview
- `mongodump` / `mongorestore` — required for BSON export and import

## Development

```bash
make install-wails  # install wails3 in the Go bin directory
make install        # install Go and frontend dependencies
make dev            # run with hot reload for both Go and React
make build          # production build → build/bin/
```

### Build for specific platforms

```bash
make build-darwin    # macOS amd64 and arm64 app bundles
make build-windows   # Windows
make build-linux     # Linux
```

### Regenerating Wails bindings

After changing Go types or `App` methods, run `make generate` to refresh
`frontend/bindings/`. The generated TypeScript stays out of Git. Development,
build and frontend test targets generate it automatically. Keep the Wails module,
`wails3` CLI and `@wailsio/runtime` on the same release. See
[docs/architecture.md](docs/architecture.md) for how the bindings work.

## Testing

```bash
make test                       # all tests (unit + integration)

make test-unit                  # all unit tests (used by commit hook)
make test-unit-frontend         # Vitest + TypeScript typecheck
make test-unit-go               # Go unit tests
make typecheck                  # TypeScript type checking only
make test-watch                 # frontend watch mode

make test-integration           # all integration tests (requires Docker)
make test-integration-go        # Go integration (testcontainers)
make test-integration-frontend  # frontend integration

make test-ui                    # Playwright in Chromium and WebKit
make ui-preview                 # browser preview with sample data
make ui-capture                 # capture the screen inventory
make ui-review                  # pack the report into build/bin/MongoPal-review.html
make test-native-smoke          # isolated macOS Wails runtime and close handshake
make test-native-db             # macOS app with a disposable MongoDB 7 container
make test-review                # verify the folder and single-file reports offline
make test-coverage              # coverage reports
```

Install the browsers once with `(cd frontend && npx playwright install chromium webkit)`.
The [UI test guide](frontend/e2e/README.md) covers individual screen journeys, fixtures
and captures. These checks are separate from the unit and integration targets. The
[native checks](frontend/e2e/native.md) require a logged-in macOS desktop.

## Version metadata

MongoPal builds embed runtime version metadata exposed through Wails via
`GetVersionInfo`. Local builds use the exact git tag when the current commit is tagged,
otherwise they report the current commit as a development build. Dirty working trees are
marked as development builds.

## Releases

Pull requests run the reusable GitHub Actions build workflow automatically, and
maintainers can trigger it manually from the Actions tab. The workflow runs unit tests,
TypeScript typecheck, `go vet`, and the frontend build before platform packaging.

To publish a release:

```bash
git tag -a vX.Y.Z -m "MongoPal vX.Y.Z"
git push origin vX.Y.Z
```

Pushing a `v*` tag runs the release workflow, builds platform artifacts, generates
GitHub release notes, and publishes zipped binaries for Linux, Windows, and macOS
(amd64 and arm64). `scripts/build-desktop.sh` fills in the native metadata in
`build/templates/` from the tag version. macOS bundles use an ad hoc signature
without Apple notarization. Users may need to allow the app in Privacy & Security.

## Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd+/` | Show keyboard shortcuts reference |
| `Cmd+S` | Save document |
| `Cmd+Enter` | Execute query |
| `Cmd+W` | Close current tab |
| `Cmd+Shift+[` | Previous tab |
| `Cmd+Shift+]` | Next tab |
| `Cmd+A` | Select all documents (in bulk mode) |
| `Delete` | Delete selected documents |
| `Escape` | Close panel / cancel edit |
| `↑↓←→` | Navigate sidebar tree |
| `Enter` | Expand/collapse or open item |
| `Home/End` | Jump to first/last item |
