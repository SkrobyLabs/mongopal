#!/usr/bin/env bash
# Make prepares the frontend and icons. Compile natively and package each OS.
set -euo pipefail

target=$1
output="build/bin/$2"
mode=$3
export GOOS=${target%/*} GOARCH=${target#*/}
mkdir -p build/bin

flags=(-buildvcs=false)
ldflags=$VERSION_LDFLAGS
if [[ $mode == release ]]; then
    flags+=(-trimpath -tags production)
    ldflags="-s -w $ldflags"
    version=${APP_VERSION:-$(awk '/^  version:/ {print $2}' build/config.yml | tr -d '\r')}
    if [[ ! $version =~ ^([0-9]+\.[0-9]+\.[0-9]+)([.-][0-9A-Za-z.-]+)?$ ]]; then
        echo "Invalid product version: $version" >&2
        exit 1
    fi
    numeric_version=${BASH_REMATCH[1]}
fi

metadata() {
    sed -e "s/@NUMERIC_VERSION@/$numeric_version/g" -e "s/@VERSION@/$version/g" "build/templates/$1"
}

case "$GOOS" in
    darwin)
        export CGO_ENABLED=1 MACOSX_DEPLOYMENT_TARGET=12.0
        export CGO_CFLAGS="-mmacosx-version-min=12.0 ${CGO_CFLAGS:-}"
        export CGO_LDFLAGS="-mmacosx-version-min=12.0 ${CGO_LDFLAGS:-}"
        if [[ $mode == release ]]; then
            bundle="$output.app"
            mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
            metadata Info.plist > "$bundle/Contents/Info.plist"
            cp build/bin/icons.icns "$bundle/Contents/Resources/"
            output="$bundle/Contents/MacOS/MongoPal"
        fi
        ;;
    windows)
        export CGO_ENABLED=0
        output="$output.exe"
        if [[ $mode == release ]]; then
            ldflags="-H windowsgui $ldflags"
            resource="mongopal_windows_$GOARCH.syso"
            trap 'rm -f "$resource"' EXIT
            metadata info.json > build/bin/info.json
            metadata wails.exe.manifest > build/bin/wails.exe.manifest
            "$WAILS3" generate syso -arch "$GOARCH" -icon build/bin/icon.ico \
                -manifest build/bin/wails.exe.manifest -info build/bin/info.json -out "$resource"
        fi
        ;;
    linux)
        export CGO_ENABLED=1
        ;;
    *)
        echo "Unsupported desktop target $target" >&2
        exit 1
        ;;
esac

go build "${flags[@]}" -ldflags "$ldflags" -o "$output" .
if [[ $GOOS == darwin && $mode == release ]]; then
    codesign --force --sign - --timestamp=none "$bundle"
    codesign --verify --strict "$bundle"
fi
echo "Built $output"
