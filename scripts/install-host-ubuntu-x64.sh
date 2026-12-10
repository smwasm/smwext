#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <ExtensionId> [release|debug]"
  exit 1
fi

EXTENSION_ID="$1"
CONFIGURATION="${2:-release}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

HOST_NAME="com.smw.native"
EXE_NAME="smwext-native"

HOST_EXE="$PROJECT_ROOT/bin/ubuntu-x64/$EXE_NAME"
TEMPLATE_PATH="$PROJECT_ROOT/native-messaging-hosts/$HOST_NAME.json"
GENERATED_DIR="$PROJECT_ROOT/.generated"
GENERATED_MANIFEST="$GENERATED_DIR/$HOST_NAME.json"

ls -l $HOST_EXE

if [ ! -f "$HOST_EXE" ]; then
  echo "Native host executable not found: $HOST_EXE"
  echo "Run 'cargo build --release' in smwext/native-host first."
  exit 1
fi

chmod +x "$HOST_EXE"

mkdir -p "$GENERATED_DIR"

sed \
  -e "s|REPLACE_WITH_ABSOLUTE_PATH_TO_SMWEXT_NATIVE_EXE|$HOST_EXE|g" \
  -e "s|REPLACE_WITH_EXTENSION_ID|$EXTENSION_ID|g" \
  "$TEMPLATE_PATH" > "$GENERATED_MANIFEST"

mkdir -p "$HOME/.config/google-chrome/NativeMessagingHosts"

cp "$GENERATED_MANIFEST" \
   "$HOME/.config/google-chrome/NativeMessagingHosts/$HOST_NAME.json"

echo "Registered $HOST_NAME"
echo "Manifest: $HOME/.config/google-chrome/NativeMessagingHosts/$HOST_NAME.json"