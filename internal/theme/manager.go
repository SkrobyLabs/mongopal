// Package theme manages application themes (builtin + user-defined).
package theme

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"

	"github.com/peternagy/mongopal/internal/core"
	"github.com/peternagy/mongopal/internal/types"
)

// ThemeManager handles theme loading, switching, and persistence.
type ThemeManager struct {
	state     *core.AppState
	configDir string
	themesDir string

	mu       sync.RWMutex
	themes   map[string]types.Theme
	configID string // active theme ID
}

// NewThemeManager creates a new ThemeManager and loads all themes.
func NewThemeManager(state *core.AppState, configDir string) *ThemeManager {
	themesDir := filepath.Join(configDir, "themes")
	_ = os.MkdirAll(themesDir, 0755)

	m := &ThemeManager{
		state:     state,
		configDir: configDir,
		themesDir: themesDir,
		themes:    make(map[string]types.Theme),
	}

	m.loadBuiltinThemes()
	m.loadUserThemes()
	m.loadConfig()

	return m
}

// ---------- Built-in themes ----------

// The webview and browser tests import the same palettes as the desktop host.
//
//go:embed builtin.json
var builtinJSON []byte

func (m *ThemeManager) loadBuiltinThemes() {
	var builtins []types.Theme
	if err := json.Unmarshal(builtinJSON, &builtins); err != nil {
		panic(fmt.Errorf("invalid embedded MongoPal themes: %w", err))
	}
	for _, theme := range builtins {
		m.themes[theme.ID] = theme
	}
}

// ---------- User themes ----------

func (m *ThemeManager) loadUserThemes() {
	entries, err := os.ReadDir(m.themesDir)
	if err != nil {
		return
	}

	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}

		data, err := os.ReadFile(filepath.Join(m.themesDir, entry.Name()))
		if err != nil {
			continue
		}

		var t types.Theme
		if err := json.Unmarshal(data, &t); err != nil {
			continue
		}

		// Require at minimum an id and name
		if t.ID == "" || t.Name == "" {
			continue
		}

		// Never let a user theme overwrite a builtin
		if _, exists := m.themes[t.ID]; exists {
			if m.themes[t.ID].Builtin {
				continue
			}
		}

		t.Builtin = false
		m.themes[t.ID] = t
	}
}

// ---------- Config persistence ----------

func (m *ThemeManager) configPath() string {
	return filepath.Join(m.configDir, "theme_config.json")
}

func (m *ThemeManager) loadConfig() {
	data, err := os.ReadFile(m.configPath())
	if err != nil {
		m.configID = "mongopal-dark"
		return
	}

	var cfg types.ThemeConfig
	if err := json.Unmarshal(data, &cfg); err != nil || cfg.ActiveThemeID == "" {
		m.configID = "mongopal-dark"
		return
	}

	// Verify the theme exists
	if _, ok := m.themes[cfg.ActiveThemeID]; !ok {
		m.configID = "mongopal-dark"
		return
	}

	m.configID = cfg.ActiveThemeID
}

func (m *ThemeManager) saveConfig() error {
	cfg := types.ThemeConfig{ActiveThemeID: m.configID}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("failed to marshal theme config: %w", err)
	}
	return os.WriteFile(m.configPath(), data, 0644)
}

// ---------- Public API ----------

// GetThemes returns all available themes (builtin + user).
func (m *ThemeManager) GetThemes() []types.Theme {
	m.mu.RLock()
	defer m.mu.RUnlock()

	result := make([]types.Theme, 0, len(m.themes))
	for _, theme := range m.themes {
		result = append(result, theme)
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].Builtin != result[j].Builtin {
			return result[i].Builtin
		}
		if result[i].Name == result[j].Name {
			return result[i].ID < result[j].ID
		}
		return result[i].Name < result[j].Name
	})
	return result
}

// GetCurrentTheme returns the active theme.
func (m *ThemeManager) GetCurrentTheme() types.Theme {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if t, ok := m.themes[m.configID]; ok {
		return t
	}
	return m.themes["mongopal-dark"]
}

// SetTheme switches to the given theme ID and persists the choice.
func (m *ThemeManager) SetTheme(themeID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.themes[themeID]; !ok {
		return fmt.Errorf("theme not found: %s", themeID)
	}

	m.configID = themeID
	if err := m.saveConfig(); err != nil {
		return err
	}

	t := m.themes[themeID]
	m.state.EmitEvent("theme:changed", t)
	return nil
}

// ReloadUserThemes rescans the themes directory for new/modified user themes.
func (m *ThemeManager) ReloadUserThemes() {
	m.mu.Lock()
	defer m.mu.Unlock()

	// Remove existing user themes
	for id, t := range m.themes {
		if !t.Builtin {
			delete(m.themes, id)
		}
	}

	m.loadUserThemes()
	m.state.EmitEvent("theme:list-changed", nil)
}

// GetThemesDir returns the path to the user themes directory.
func (m *ThemeManager) GetThemesDir() string {
	return m.themesDir
}

// OpenThemesDir opens the themes directory in the OS file manager.
func (m *ThemeManager) OpenThemesDir() error {
	_ = os.MkdirAll(m.themesDir, 0755)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", m.themesDir)
	case "linux":
		cmd = exec.Command("xdg-open", m.themesDir)
	case "windows":
		cmd = exec.Command("explorer", m.themesDir)
	default:
		return fmt.Errorf("unsupported platform: %s", runtime.GOOS)
	}
	return cmd.Start()
}
