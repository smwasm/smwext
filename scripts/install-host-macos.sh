#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "Usage: $0 <ExtensionId> [release|debug]" >&2
  exit 1
fi

EXTENSION_ID="$1"
CONFIGURATION="${2:-release}"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This installer supports macOS only." >&2
  exit 1
fi

if [[ ! "$EXTENSION_ID" =~ ^[a-p]{32}$ ]]; then
  echo "Invalid Chrome extension ID: $EXTENSION_ID" >&2
  exit 1
fi

case "$CONFIGURATION" in
  release|debug) ;;
  *)
    echo "Invalid configuration: $CONFIGURATION (expected release or debug)" >&2
    exit 1
    ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

HOST_NAME="com.smw.native"
EXE_NAME="smwext-native"

HOST_EXE="$PROJECT_ROOT/bin/macos/$EXE_NAME"
TEMPLATE_PATH="$PROJECT_ROOT/native-messaging-hosts/$HOST_NAME.json"
GENERATED_DIR="$PROJECT_ROOT/.generated"
GENERATED_MANIFEST="$GENERATED_DIR/$HOST_NAME.json"
NATIVE_HOST_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
INSTALLED_MANIFEST="$NATIVE_HOST_DIR/$HOST_NAME.json"

escape_sed_replacement() {
  printf '%s' "$1" | sed 's/[&|\\]/\\&/g'
}

escape_json_string() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

if [ ! -f "$HOST_EXE" ]; then
  echo "Native host executable not found: $HOST_EXE" >&2
  echo "Build it and copy it to native-host/bin/macos/$EXE_NAME." >&2
  exit 1
fi

if [ ! -f "$TEMPLATE_PATH" ]; then
  echo "Native host manifest template not found: $TEMPLATE_PATH" >&2
  exit 1
fi

chmod +x "$HOST_EXE"

mkdir -p "$GENERATED_DIR"

JSON_HOST_EXE="$(escape_json_string "$HOST_EXE")"
ESCAPED_HOST_EXE="$(escape_sed_replacement "$JSON_HOST_EXE")"
ESCAPED_EXTENSION_ID="$(escape_sed_replacement "$EXTENSION_ID")"
sed \
  -e "s|REPLACE_WITH_ABSOLUTE_PATH_TO_SMWEXT_NATIVE_EXE|$ESCAPED_HOST_EXE|g" \
  -e "s|REPLACE_WITH_EXTENSION_ID|$ESCAPED_EXTENSION_ID|g" \
  "$TEMPLATE_PATH" > "$GENERATED_MANIFEST"

if ! jq empty "$GENERATED_MANIFEST" >/dev/null 2>&1; then
  echo "Generated native host manifest is invalid: $GENERATED_MANIFEST" >&2
  exit 1
fi

mkdir -p "$NATIVE_HOST_DIR"
cp "$GENERATED_MANIFEST" "$INSTALLED_MANIFEST"

echo "Registered $HOST_NAME"
echo "Executable: $HOST_EXE"
echo "Configuration: $CONFIGURATION"
echo "Manifest: $INSTALLED_MANIFEST"
