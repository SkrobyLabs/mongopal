#!/usr/bin/env bash
# Package the current frontend/dist without touching a production bundle.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname -s) != Darwin ]]; then
    echo "The native smoke test requires a macOS desktop session." >&2
    exit 1
fi
if ! grep -q 'src="/assets/' frontend/dist/index.html; then
    echo "Build the frontend first with make frontend-build." >&2
    exit 1
fi

work=$(mktemp -d /private/tmp/mongopal-smoke.XXXXXXXX)
container=""
port=""
cleanup() {
    if [[ -n "$container" ]]; then
        docker rm --force "$container" >/dev/null
    fi
    rm -rf -- "$work"
}
trap cleanup EXIT
bundle="$work/MongoPalSmoke.app"
plist="$bundle/Contents/Info.plist"
binary="$bundle/Contents/MacOS/MongoPalSmoke"
mkdir -p "$bundle/Contents/MacOS" "$work/home/tmp"
sed 's/@NUMERIC_VERSION@/0.0.1/g' build/templates/Info.plist > "$plist"
plutil -replace CFBundleName -string MongoPalSmoke "$plist"
plutil -replace CFBundleExecutable -string MongoPalSmoke "$plist"
bundleID="com.wails.mongopal.smoke.$(uuidgen)"
plutil -replace CFBundleIdentifier -string "$bundleID" "$plist"
plutil -remove CFBundleIconFile "$plist"
plutil -insert LSUIElement -bool true "$plist"

export CGO_ENABLED=1 MACOSX_DEPLOYMENT_TARGET=12.0
export CGO_CFLAGS="-mmacosx-version-min=12.0 ${CGO_CFLAGS:-}"
export CGO_LDFLAGS="-mmacosx-version-min=12.0 ${CGO_LDFLAGS:-}"
go build -buildvcs=false -trimpath -tags production,native_smoke \
    -ldflags "-s -w -X main.AppVersion=native-smoke" -o "$binary" .
codesign --force --sign - --timestamp=none "$bundle"
codesign --verify --strict "$bundle"

# Only use a freshly created MongoDB and a random loopback port. Nothing
# here reads connection strings from a developer's environment or profile.
if [[ ${1:-} == --database ]]; then
    container=$(docker run --detach --rm --publish 127.0.0.1::27017 mongo:7)
    address=$(docker port "$container" 27017/tcp)
    port=${address##*:}
    for attempt in {1..40}; do
        if docker exec "$container" mongosh --quiet --eval 'db.runCommand({ping:1})' > /dev/null 2>&1; then
            break
        fi
        sleep 0.25
    done
    docker exec "$container" mongosh --quiet --eval '
      const coll = db.getSiblingDB("workbench").getCollection("orders")
      coll.insertMany([{ customer: "River", total: 53 }, { customer: "Sky", total: 81 }])
      coll.createIndex({ total: -1, customer: 1 })
    ' > /dev/null
elif [[ $# -ne 0 ]]; then
    echo "Usage: bash scripts/native-smoke.sh [--database]" >&2
    exit 2
fi

# Keep Go, WebKit and Apple preferences away from the developer's profile.
env -i HOME="$work/home" CFFIXED_USER_HOME="$work/home" TMPDIR="$work/home/tmp" \
    MONGOPAL_SMOKE_PORT="$port" PATH=/usr/bin:/bin "$binary" -ApplePersistenceIgnoreState YES | tee "$work/result"
grep -Fxq "PASS native smoke including draft flush" "$work/result" || {
    echo "The native app exited before confirming shutdown." >&2
    exit 1
}
if [[ -n "$container" ]]; then
    docker exec "$container" mongosh --quiet --eval '
      const indexes = db.getSiblingDB("workbench").orders.getIndexes()
      const created = indexes.find(index => index.name === "total_1_customer_1")
      if (!created) throw new Error("The new index did not reach the server")
      if (Object.keys(created.key).join(",") !== "total,customer" ||
          created.key.total !== 1 || created.key.customer !== 1) {
        throw new Error("MongoDB stored different index fields or directions")
      }
    ' > /dev/null
    echo "PASS MongoDB confirmed the new index and key order"
fi
