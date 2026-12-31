# Drive MongoPal with Playwright

The browser suite runs the React app, Monaco and the generated Wails service in Chromium and WebKit. The opt-in Vite config substitutes an in-memory implementation of the Wails transport. The desktop build uses the real runtime. The browser suite can exercise destructive actions without credentials, files, a database or an AI subscription.

## Start here

Run these commands from the repository root after [installing dependencies](../../CONTRIBUTING.md).

```bash
(cd frontend && npx playwright install chromium webkit)
make test-ui
make ui-preview
```

The preview is available at [127.0.0.1 on port 4273](http://127.0.0.1:4273/). It stays open until you stop it. Use a fresh browser profile to keep preferences separate. Double-click **Northstar**, **commerce**, then **orders**. Right-click a tree entry or press Shift+F10 for more actions. The preview uses fictional data. Reload to restore documents and connections. Browser preferences and drafts can persist across reloads.

| Query string | Scenario |
|---|---|
| `?empty=1` | First launch without connections |
| `?theme=light` | Start with the light theme |
| `?custom=1` | Add Indigo to the available themes |
| `?readonly=1` | Start Northstar with read-only access |
| `?protected=1` | Apply a two-second delay and require DELETE |
| `?long=1&punctuation=1` | Exercise long names, mixed BSON values, quotes and brackets |

The tests start their own local server. Stop the interactive preview first. The following commands reuse the isolated build and exercise specific screens. The capture command accepts screen IDs or group names from [screens.mjs](screens.mjs).

```bash
make ui-build
cd frontend
npm run test:ui -- --project=webkit -g 'dirty-close|failed save'
npm run ui:capture -- --output test-results/desktop Workspace table compare
npm run ui:capture -- --output test-results/compact --width 800 --height 600 --theme light
npm run ui:capture -- --output test-results/inspector --png schema new-index
npm run ui:capture -- --output test-results/audit --audit --workers 3
```

Run `make ui-capture` at the root to save all screens to `frontend/test-results/screens`. The default capture is a 1280 × 800 dark WebP of the webview content. Chromium produces the report images. WebKit provides additional compatibility coverage. The runner records the visible text, method names, overflow and errors in `results.json`. Playwright keeps traces and screenshots of failing tests in `frontend/test-results/browser`.

Pass `--audit` to run axe-core after each capture. Checks cover automated WCAG 2.0 and 2.1 level A and AA rules on the active dialog or the page. The command exits with a failure for violations and records the rules and affected selectors in `results.json`. Use keyboard journeys and visual review to check focus order, feedback and readability too.

## Add a journey

1. Register a screen in [screens.mjs](screens.mjs) and add its user actions and expected content to [drive.mjs](drive.mjs). Reuse `openTree`, `openOrders` and `editText` for common tasks.
2. Supply deterministic replies in [runtime.js](runtime.js) for any new native methods. Keep the test data fictional. Unexpected calls fail the test. The fixture runs inside the isolated page and exposes `window.__mongoPalTest` for assertions, failures and progress events.
3. Add a behavioral test in [workbench.spec.mjs](workbench.spec.mjs) for effects such as saving, cancellation or focus return. Check the service calls as well as the visible result. [browser.mjs](browser.mjs) supplies a fresh page setup with a Mac keyboard, sample history and a fixture for AI suggestions.
4. Use [the native checks](native.md) for the actual Wails event bridge, keyring isolation, close handshake and an optional disposable MongoDB.

## Review the images

Open [the offline report](../../docs/ui-review/index.html) from the checkout. No server is required. The sidebar lists the inventory. Use / to search, the arrow keys to move between screens and a click to enlarge an image. Choose a proposal under **Compare** to see it alongside the implementation, or select **Reveal** to slide between them. The arrows inside the viewer cycle through captures and proposals for that screen.

Run `make ui-review` at the repository root to package a single portable copy at `build/bin/MongoPal-review.html`. It contains the styles, scripts and all 748 images. Run `make test-review` to rebuild that copy and verify both versions offline in Chromium and WebKit.

The original captures and the seven design proposals are historical artifacts. Keep them when refreshing the implementation. Save complete capture sets under `after/`, `light/` and `compact/` in a separate folder. Use the default size for dark and light, and 800 × 600 for compact dark. From `frontend` run the following commands with your capture directory.

```bash
node e2e/review.mjs --from test-results/review after light compact
cd ..
make test-review
```

The assembly command checks the capture results and regenerates the inventory. The offline test checks the published page, image dimensions, links, mobile layout, keyboard navigation, reveal slider and full-size viewer. It opens only local files.
