#!/usr/bin/env bash
set -euo pipefail

TEST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS_DIR="$(cd "$TEST_DIR/.." && pwd)"
PROJECT_ROOT="$(cd "$SCRIPTS_DIR/.." && pwd)"
EXTENSION_ID="abcdefghijklmnopabcdefghijklmnop"
TEMP_BASE="${TMPDIR:-/tmp}"
TEMP_BASE="${TEMP_BASE%/}"
FIXTURE_ROOT=""

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

assert_file() {
  [ -f "$1" ] || fail "expected file: $1"
}

assert_contains() {
  local file="$1"
  local expected="$2"
  grep -F -- "$expected" "$file" >/dev/null ||
    fail "expected '$expected' in $file"
}

cleanup() {
  if [ -n "$FIXTURE_ROOT" ] &&
    [ -d "$FIXTURE_ROOT" ] &&
    [ -f "$FIXTURE_ROOT/.install-macos-test-owned" ]; then
    case "$FIXTURE_ROOT" in
      "$TEMP_BASE"/install-macos-test.*)
        rm -rf -- "$FIXTURE_ROOT"
        ;;
      *)
        echo "FAIL: refusing to remove unexpected fixture path: $FIXTURE_ROOT" >&2
        return 1
        ;;
    esac
  fi
  FIXTURE_ROOT=""
}

make_fixture() {
  cleanup
  FIXTURE_ROOT="$(mktemp -d "$TEMP_BASE/install-macos-test.XXXXXX")"
  touch "$FIXTURE_ROOT/.install-macos-test-owned"
  FIXTURE_PROJECT="$FIXTURE_ROOT/project with & | back\\slash \"quote/smwext"
  FIXTURE_HOME="$FIXTURE_ROOT/home"
  FIXTURE_BIN="$FIXTURE_ROOT/bin"
  CHMOD_LOG="$FIXTURE_ROOT/chmod.log"
  export CHMOD_LOG
  mkdir -p \
    "$FIXTURE_PROJECT/scripts" \
    "$FIXTURE_PROJECT/native-messaging-hosts" \
    "$FIXTURE_PROJECT/native-host/bin/macos" \
    "$FIXTURE_HOME" \
    "$FIXTURE_BIN"
  cp "$SCRIPTS_DIR/install-macos.sh" "$FIXTURE_PROJECT/scripts/install-macos.sh"
  cp "$PROJECT_ROOT/native-messaging-hosts/com.smw.native.json" \
    "$FIXTURE_PROJECT/native-messaging-hosts/com.smw.native.json"
  printf '#!/usr/bin/env bash\nexit 0\n' > \
    "$FIXTURE_PROJECT/native-host/bin/macos/smwext-native"

  cat > "$FIXTURE_BIN/uname" <<'EOF'
#!/usr/bin/env bash
echo Darwin
EOF
  cat > "$FIXTURE_BIN/plutil" <<'EOF'
#!/usr/bin/env bash
if [ -x /usr/bin/plutil ]; then
  exec /usr/bin/plutil "$@"
fi
case "$1" in
  -lint)
    perl -MJSON::PP -0777 -e 'JSON::PP::decode_json(<STDIN>);' < "$2"
    ;;
  -extract)
    [ "$3" = "raw" ] && [ "$4" = "-o" ] && [ "$5" = "-" ] || exit 2
    perl -MJSON::PP -0777 -e '
      my $value = JSON::PP::decode_json(<STDIN>);
      for my $part (split /\./, $ARGV[0]) {
        $value = ref($value) eq "ARRAY" ? $value->[$part] : $value->{$part};
      }
      print $value;
    ' "$2" < "$6"
    ;;
  *) exit 2 ;;
esac
EOF
  cat > "$FIXTURE_BIN/chmod" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$CHMOD_LOG"
exec /bin/chmod "$@"
EOF
  /bin/chmod +x "$FIXTURE_BIN/uname" "$FIXTURE_BIN/plutil" "$FIXTURE_BIN/chmod"
}

assert_fails_with() {
  local expected="$1"
  shift
  local output
  if output="$("$@" 2>&1)"; then
    fail "expected command to fail: $*"
  fi
  case "$output" in
    *"$expected"*) ;;
    *) fail "expected failure containing '$expected', got: $output" ;;
  esac
}

trap cleanup EXIT

test_installs_manifest_with_exact_values() {
  make_fixture
  HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID"

  local manifest="$FIXTURE_HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.smw.native.json"
  local executable="$FIXTURE_PROJECT/native-host/bin/macos/smwext-native"
  local installed_path
  local installed_origin
  assert_file "$manifest"
  installed_path="$("$FIXTURE_BIN/plutil" -extract path raw -o - "$manifest")"
  installed_origin="$("$FIXTURE_BIN/plutil" -extract allowed_origins.0 raw -o - "$manifest")"
  [ "$installed_path" = "$executable" ] ||
    fail "installed executable path differs: $installed_path"
  [ "$installed_origin" = "chrome-extension://$EXTENSION_ID/" ] ||
    fail "installed extension origin differs: $installed_origin"
  assert_contains "$CHMOD_LOG" "+x $executable"
  [ -x "$executable" ] || fail "installer did not make host executable"
  if grep -F 'REPLACE_WITH_' "$manifest" >/dev/null; then
    fail "manifest still contains template placeholders"
  fi
}

test_rejects_invalid_extension_id() {
  make_fixture
  assert_fails_with "Invalid Chrome extension ID" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" invalid
}

test_rejects_invalid_argument_count() {
  make_fixture
  assert_fails_with "Usage:" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh"
  assert_fails_with "Usage:" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID" release extra
}

test_rejects_invalid_configuration() {
  make_fixture
  assert_fails_with "Invalid configuration" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID" profile
}

test_rejects_non_darwin_system() {
  make_fixture
  cat > "$FIXTURE_BIN/uname" <<'EOF'
#!/usr/bin/env bash
echo Linux
EOF
  /bin/chmod +x "$FIXTURE_BIN/uname"
  assert_fails_with "macOS only" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID"
}

test_rejects_missing_executable_without_installing_manifest() {
  make_fixture
  rm "$FIXTURE_PROJECT/native-host/bin/macos/smwext-native"
  assert_fails_with "Native host executable not found" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID"
  local manifest="$FIXTURE_HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.smw.native.json"
  [ ! -e "$manifest" ] || fail "manifest installed despite missing executable"
}

test_rejects_missing_template() {
  make_fixture
  rm "$FIXTURE_PROJECT/native-messaging-hosts/com.smw.native.json"
  assert_fails_with "Native host manifest template not found" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID"
}

test_rejects_invalid_generated_manifest_without_installing_it() {
  make_fixture
  cat > "$FIXTURE_BIN/plutil" <<'EOF'
#!/usr/bin/env bash
exit 1
EOF
  /bin/chmod +x "$FIXTURE_BIN/plutil"
  assert_fails_with "Generated native host manifest is invalid" \
    env HOME="$FIXTURE_HOME" PATH="$FIXTURE_BIN:$PATH" \
    bash "$FIXTURE_PROJECT/scripts/install-macos.sh" "$EXTENSION_ID"
  local manifest="$FIXTURE_HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.smw.native.json"
  [ ! -e "$manifest" ] || fail "invalid manifest was installed"
}

test_installs_manifest_with_exact_values
test_rejects_invalid_argument_count
test_rejects_invalid_extension_id
test_rejects_invalid_configuration
test_rejects_non_darwin_system
test_rejects_missing_executable_without_installing_manifest
test_rejects_missing_template
test_rejects_invalid_generated_manifest_without_installing_it
echo "PASS: install-macos.sh"
