//go:build native_smoke && production

package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/zalando/go-keyring"

	"github.com/peternagy/mongopal/internal/theme"
)

// Only scripts/native-smoke.sh builds this variant. The webview can report
// the outcome of the fixed scenario but cannot supply code or commands.
func prepareDesktop(app *App, options *application.Options, window *application.WebviewWindowOptions) string {
	home := os.Getenv("HOME")
	if home == "" || home != os.Getenv("CFFIXED_USER_HOME") || os.TempDir() != filepath.Join(home, "tmp") ||
		filepath.Base(os.Args[0]) != "MongoPalSmoke" {
		log.Fatal("Run the isolated app with scripts/native-smoke.sh")
	}
	time.AfterFunc(45*time.Second, func() {
		log.Fatal("Native smoke timed out waiting for WebKit, Settings or the draft flush")
	})
	keyring.MockInit()
	configDir, err := os.MkdirTemp("", "config-")
	if err != nil {
		log.Fatal(err)
	}
	options.Name = "MongoPalSmoke"
	options.Mac.ActivationPolicy = application.ActivationPolicyAccessory
	window.Hidden = true
	port := 0
	if requested := os.Getenv("MONGOPAL_SMOKE_PORT"); requested != "" {
		port, err = strconv.Atoi(requested)
		if err != nil || port < 1 || port > 65535 {
			log.Fatal("Invalid database port for smoke test")
		}
	}
	window.JS = strings.Replace(nativeSmokeFlow, "__SMOKE_PORT__", strconv.Itoa(port), 1)

	var closing atomic.Bool
	options.RawMessageHandler = func(win application.Window, message string, origin *application.OriginInfo) {
		if origin == nil || !origin.IsMainFrame || origin.Origin != "wails://wails/" || win.IsVisible() {
			log.Fatalf("Unexpected smoke window or origin %v", origin)
		}
		saved := theme.NewThemeManager(app.state, configDir).GetCurrentTheme()
		expected := "theme:" + saved.ID
		if port != 0 {
			expected += ":mongo"
		}
		if message != expected {
			log.Fatalf("Native smoke failed with %q (persisted theme %q)", message, saved.ID)
		}
		app.draftFlushMu.Lock()
		ready := app.draftFlushEnabled && !app.draftFlushPending
		app.draftFlushMu.Unlock()
		if !ready || !closing.CompareAndSwap(false, true) {
			log.Fatal("Expected React to arm the draft listener before closing")
		}
		fmt.Println("Native smoke verified wails://wails/, React Settings and persisted theme", saved.Name)
		if port != 0 {
			fmt.Println("Native smoke verified connection form, explorer, query and compound index creation against MongoDB")
		}
		win.Close()
	}
	// On macOS the application can terminate without returning from Run.
	options.PostShutdown = func() {
		app.draftFlushMu.Lock()
		defer app.draftFlushMu.Unlock()
		if !closing.Load() || app.draftFlushPending || app.draftFlushEnabled {
			log.Fatal("App exited without completing the draft flush")
		}
		fmt.Println("PASS native smoke including draft flush")
	}
	return configDir
}

const nativeSmokeFlow = `(async () => {
  const report = message => window.webkit.messageHandlers.external.postMessage(message)
  const waitFor = async (label, check) => {
    const deadline = Date.now() + 10000
    do {
      const value = check()
      if (value) return value
      await new Promise(resolve => setTimeout(resolve, 50))
    } while (Date.now() < deadline)
    throw new Error("Timed out waiting for " + label)
  }
  const control = name =>
    [...document.querySelectorAll('button, [role="button"], [role="radio"], [role="tab"]')].find(el =>
      !el.disabled && el.getClientRects().length &&
      [el.getAttribute("aria-label"), el.title, el.textContent].some(label =>
        label?.toLowerCase().includes(name.toLowerCase())))

  try {
    if (location.href !== "wails://wails/") throw new Error("Unexpected URL " + location.href)
    const settings = await waitFor("Settings button", () => control("Settings"))
    const service = window.go.main.App
    const { version } = await service.GetVersionInfo()
    if (version !== "native-smoke") throw new Error("Unexpected Go build " + version)
    if ((await service.ListSavedConnections()).length) throw new Error("Expected an empty profile")

    const current = await service.GetCurrentTheme()
    const next = (await service.GetThemes()).find(theme => theme.builtin && theme.id !== current.id)
    if (!next) throw new Error("Missing alternate built-in theme")
    settings.click()
    const picker = await waitFor(next.name + " in Settings", () => control(next.name))
    picker.click()
    await waitFor("theme:changed to update React", () =>
      getComputedStyle(document.documentElement).getPropertyValue("--color-background").trim() === next.colors.background)
    if ((await service.GetCurrentTheme()).id !== next.id) throw new Error("Theme change did not reach Go")
    const port = __SMOKE_PORT__
    if (port) {
      const click = async name => (await waitFor(name, () => control(name))).click()
      const fill = async (selector, value) => {
        const input = await waitFor(selector, () => document.querySelector(selector))
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      }
      const open = async (type, name) => {
        const node = await waitFor(name, () => [...document.querySelectorAll('[data-node-id]')].find(el =>
          el.dataset.nodeId.startsWith(type + ":") && el.textContent.includes(name)))
        node.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
      }
      await click("Done")
      await click("New connection")
      await fill("#field-name", "Smoke")
      await fill(".connection-host input[type=text], .connection-host input:not([type])", "127.0.0.1")
      await fill(".connection-host input[type=number]", String(port))
      await click("Test Connection")
      await waitFor("connection test", () => document.body.textContent.includes("Connection successful"))
      await click("Save Connection")
      await open("conn", "Smoke")
      await open("db", "workbench")
      await open("coll", "orders")
      await waitFor("two MongoDB result rows", () => {
        const grid = document.querySelector('[role="grid"]')
        return grid?.textContent.includes("River") && grid.textContent.includes("Sky")
      })
      const [connection] = await service.ListSavedConnections()
      const indexes = await service.ListIndexes(connection.id, "workbench", "orders")
      const compound = indexes.find(index => index.name === "total_-1_customer_1")
      if (compound?.keyOrder?.join(",") !== "total,customer") throw new Error("Compound index order lost")
      await click("Indexes")
      await waitFor("compound index in the UI", () => document.body.textContent.includes(compound.name))
      await click("Create Index")
      await fill('[aria-label="Field 1"]', "customer")
      await click("Add key")
      await fill('[aria-label="Field 2"]', "total")
      await click("Move key 2 up")
      await waitFor("reordered index fields", () =>
        document.querySelector('[aria-label="Field 1"]')?.value === "total")
      await click("Create Index")
      await waitFor("new index in the UI", () => document.body.textContent.includes("total_1_customer_1"))
      const updated = await service.ListIndexes(connection.id, "workbench", "orders")
      const created = updated.find(index => index.name === "total_1_customer_1")
      if (created?.keyOrder?.join(",") !== "total,customer") throw new Error("New index is in the wrong order")
    }
    report("theme:" + next.id + (port ? ":mongo" : ""))
  } catch (error) {
    report("error:" + String(error))
  }
})()`
