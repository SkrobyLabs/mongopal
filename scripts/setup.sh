#!/usr/bin/env bash
# Cross-platform setup script for MongoPal development environment
# Supports: macOS, Linux (Arch, Debian/Ubuntu, Fedora)

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

info() { echo -e "${BLUE}[INFO]${NC} $1"; }
success() { echo -e "${GREEN}[OK]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Detect OS and package manager
detect_os() {
    if [[ "$OSTYPE" == "darwin"* ]]; then
        OS="macos"
        PKG_MGR="brew"
    elif [[ -f /etc/os-release ]]; then
        . /etc/os-release
        case "$ID" in
            arch|cachyos|manjaro|endeavouros|garuda)
                OS="arch"
                PKG_MGR="pacman"
                ;;
            debian|ubuntu|pop|linuxmint|elementary)
                OS="debian"
                PKG_MGR="apt"
                ;;
            fedora|rhel|centos|rocky|almalinux)
                OS="fedora"
                PKG_MGR="dnf"
                ;;
            *)
                OS="unknown"
                PKG_MGR="unknown"
                ;;
        esac
    else
        OS="unknown"
        PKG_MGR="unknown"
    fi
    info "Detected OS: $OS (package manager: $PKG_MGR)"
}

# Check if a command exists
has_cmd() {
    command -v "$1" &>/dev/null
}

# Install system dependencies based on OS
install_system_deps() {
    info "Checking system dependencies for Wails..."

    case "$PKG_MGR" in
        pacman)
            local pkgs="gtk4 webkitgtk-6.0 libx11 base-devel imagemagick"
            info "Installing: $pkgs"
            sudo pacman -S --needed --noconfirm $pkgs
            ;;
        apt)
            sudo apt-get update
            sudo apt-get install -y build-essential pkg-config libgtk-4-dev libwebkitgtk-6.0-dev libx11-dev imagemagick
            ;;
        dnf)
            sudo dnf install -y gtk4-devel webkitgtk6.0-devel libX11-devel gcc-c++ make ImageMagick
            ;;
        brew)
            if ! xcode-select -p &>/dev/null; then
                info "Installing Xcode Command Line Tools..."
                xcode-select --install
                echo "Please complete the Xcode CLI tools installation and re-run this script."
                exit 0
            fi
            success "Xcode CLI tools available"
            if ! has_cmd magick && ! has_cmd convert; then
                brew install imagemagick
            fi
            ;;
        *)
            warn "Unknown package manager. Please install GTK4, WebKitGTK 6.0, X11 development files and ImageMagick."
            ;;
    esac
    success "System dependencies ready"
}

# Install Go
install_go() {
    if has_cmd go; then
        local go_version=$(go version | grep -oE 'go[0-9]+\.[0-9]+' | head -1)
        success "Go already installed: $go_version"
        return 0
    fi

    info "Installing Go..."
    case "$PKG_MGR" in
        pacman) sudo pacman -S --needed --noconfirm go ;;
        apt) sudo apt-get install -y golang-go ;;
        dnf) sudo dnf install -y golang ;;
        brew) brew install go ;;
        *) error "Please install Go manually from https://go.dev/dl/"; exit 1 ;;
    esac
    success "Go installed"
}

# Install Node.js
install_node() {
    if has_cmd node; then
        local node_version=$(node --version)
        success "Node.js already installed: $node_version"
        return 0
    fi

    info "Installing Node.js..."
    case "$PKG_MGR" in
        pacman) sudo pacman -S --needed --noconfirm nodejs npm ;;
        apt) sudo apt-get install -y nodejs npm ;;
        dnf) sudo dnf install -y nodejs npm ;;
        brew) brew install node ;;
        *) error "Please install Node.js manually from https://nodejs.org/"; exit 1 ;;
    esac
    success "Node.js installed"
}

# Setup Go environment
setup_go_env() {
    local gopath=$(go env GOPATH 2>/dev/null || echo "$HOME/go")
    local gobin="$gopath/bin"

    if [[ ":$PATH:" != *":$gobin:"* ]]; then
        warn "GOPATH/bin not in PATH"
        echo ""
        echo "Add this to your shell profile (~/.bashrc, ~/.zshrc, etc.):"
        echo ""
        echo "  export PATH=\"\$PATH:$gobin\""
        echo ""
        export PATH="$PATH:$gobin"
        info "Added to PATH for this session"
    fi
}

# Install Wails CLI
install_wails() {
    setup_go_env

    local expected
    expected=$(awk '$1 == "github.com/wailsapp/wails/v3" {print $2}' go.mod | tr -d '\r')
    if has_cmd wails3 && [[ "$(wails3 version 2>&1)" == "$expected" ]]; then
        success "Wails already installed: $expected"
        return 0
    fi

    info "Installing Wails CLI $expected..."
    make install-wails
    success "Wails installed"
}

# Install frontend dependencies
install_frontend() {
    if [[ -d "frontend" ]]; then
        info "Installing frontend dependencies..."
        cd frontend
        npm install
        cd ..
        success "Frontend dependencies installed"
    else
        warn "No frontend directory found, skipping npm install"
    fi
}

# Install Go dependencies
install_go_deps() {
    if [[ -f "go.mod" ]]; then
        info "Installing Go dependencies..."
        go mod download
        success "Go dependencies installed"
    fi
}

# Install git hooks
install_hooks() {
    if [[ -d ".githooks" ]]; then
        info "Installing git hooks..."
        cp .githooks/* .git/hooks/ 2>/dev/null || true
        chmod +x .git/hooks/* 2>/dev/null || true
        success "Git hooks installed"
    else
        warn "No .githooks directory found"
    fi
}

# Run wails3 doctor to verify setup
run_doctor() {
    echo ""
    info "Running 'wails3 doctor' to verify setup..."
    echo ""
    wails3 doctor || true
    echo ""
}

# Main
main() {
    echo ""
    echo "=========================================="
    echo "  MongoPal Development Setup"
    echo "=========================================="
    echo ""

    detect_os
    echo ""

    # Check for --skip-system-deps flag
    if [[ "$1" != "--skip-system-deps" ]]; then
        install_system_deps
    else
        info "Skipping system dependencies (--skip-system-deps)"
    fi

    install_go
    install_node
    install_wails
    install_go_deps
    install_frontend
    make generate
    install_hooks
    run_doctor

    echo ""
    echo "=========================================="
    success "Setup complete!"
    echo "=========================================="
    echo ""
    echo "Next steps:"
    echo "  make dev          # Start development server"
    echo "  make build        # Build for current platform"
    echo "  make test         # Run tests"
    echo ""
}

main "$@"
