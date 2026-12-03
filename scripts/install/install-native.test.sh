#!/bin/sh
# Tests install-native.sh: version gate, unpack/update safety, and the full flow with a fake `node`.
# Run: sh scripts/install/install-native.test.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
FAILS=0
check() { name="$1"; shift; if "$@"; then echo "PASS $name"; else echo "FAIL $name"; FAILS=$((FAILS + 1)); fi; }
has() { grep -q -- "$2" "$1" 2>/dev/null; }
content_is() { [ "$(cat "$1" 2>/dev/null)" = "$2" ]; }

PIX60_SOURCE_ONLY=1
export PIX60_SOURCE_ONLY
# shellcheck disable=SC1091
. "$HERE/install-native.sh"
set +e # the installer sets -e; the test must keep running through deliberate failures

# --- node_ok / tarball_url
check "v22.11.0 ok" node_ok v22.11.0
check "v24.1.0 ok" node_ok v24.1.0
check "22.0.0 (no v) ok" node_ok 22.0.0
check "v20.18.0 rejected" sh -c '! (. "'"$HERE"'/install-native.sh"; node_ok v20.18.0)'
check "v18 rejected" sh -c '! (. "'"$HERE"'/install-native.sh"; node_ok v18.19.1)'
check "empty rejected" sh -c '! (. "'"$HERE"'/install-native.sh"; node_ok "")'
check "garbage rejected" sh -c '! (. "'"$HERE"'/install-native.sh"; node_ok "node: not found")'
check "tarball url" test "$(tarball_url shuvgenai/pix60 v0.1.0)" = "https://codeload.github.com/shuvgenai/pix60/tar.gz/v0.1.0"

# --- a fake GitHub-style tarball with a top folder pix60-main/
W="$(mktemp -d)"
mkdir -p "$W/src/pix60-main/bin" "$W/src/pix60-main/src"
echo new-cli >"$W/src/pix60-main/bin/pix60.mjs"
echo '{"name":"pix60"}' >"$W/src/pix60-main/package.json"
echo v2 >"$W/src/pix60-main/src/app.ts"
echo dotfile >"$W/src/pix60-main/.hidden-config"
tar -czf "$W/rel.tar.gz" -C "$W/src" pix60-main

# --- fresh install
expand_release "$W/rel.tar.gz" "$W/fresh"
check "fresh: code unpacked, top folder stripped" content_is "$W/fresh/bin/pix60.mjs" new-cli
check "fresh: nested file" test -f "$W/fresh/src/app.ts"
check "fresh: dotfile copied" test -f "$W/fresh/.hidden-config"

# --- update keeps user data, drops stale code
mkdir -p "$W/upd/data/jobs" "$W/upd/node_modules/dep" "$W/upd/.next" "$W/upd/src"
echo MY-DATABASE >"$W/upd/data/pix60.db"
echo MY-SECRET >"$W/upd/data/.secret"
echo dep >"$W/upd/node_modules/dep/index.js"
echo stale >"$W/upd/src/old-removed-route.ts"
echo stale >"$W/upd/leftover.txt"
echo stale >"$W/upd/.old-dotfile"
expand_release "$W/rel.tar.gz" "$W/upd"
check "update: database kept" content_is "$W/upd/data/pix60.db" MY-DATABASE
check "update: .secret kept" content_is "$W/upd/data/.secret" MY-SECRET
check "update: node_modules kept" test -f "$W/upd/node_modules/dep/index.js"
check "update: .next kept" test -d "$W/upd/.next"
check "update: stale code removed" test ! -e "$W/upd/src/old-removed-route.ts"
check "update: stale root file removed" test ! -e "$W/upd/leftover.txt"
check "update: stale dotfile removed" test ! -e "$W/upd/.old-dotfile"
check "update: new code in place" content_is "$W/upd/src/app.ts" v2

# --- bad archive: error + existing install untouched
echo "not a tarball" >"$W/bad.tar.gz"
mkdir -p "$W/untouched"; echo x >"$W/untouched/keep.txt"
check "bad archive fails" sh -c '! (. "'"$HERE"'/install-native.sh"; expand_release "'"$W"'/bad.tar.gz" "'"$W"'/untouched") 2>/dev/null'
check "bad archive leaves files alone" test -f "$W/untouched/keep.txt"

# --- full flow with a fake `node` (no real install)
mkbin() { B="$W/bin-$1"; mkdir -p "$B"; printf '#!/bin/sh\nif [ "$1" = "-v" ]; then echo "%s"; exit 0; fi\necho "node $*" >>"%s/node.log"\nexit 0\n' "$2" "$W" >"$B/node"; chmod +x "$B/node"; : >"$W/node.log"; }

mkbin ok v22.5.0
HOME="$W/home" PATH="$W/bin-ok:/usr/bin:/bin" PIX60_SOURCE_ONLY=0 sh "$HERE/install-native.sh" --source "$W/rel.tar.gz" --dir "$W/flow" --port 3055 >"$W/out" 2>&1
check "flow: installed into --dir" test -f "$W/flow/bin/pix60.mjs"
check "flow: runs pix60 install" has "$W/node.log" "node bin/pix60.mjs install"
check "flow: then starts on the chosen port" has "$W/node.log" "node bin/pix60.mjs start --port 3055"

mkbin ok2 v22.5.0
HOME="$W/home" PATH="$W/bin-ok2:/usr/bin:/bin" PIX60_SOURCE_ONLY=0 sh "$HERE/install-native.sh" --source "$W/rel.tar.gz" --dir "$W/flow2" --no-start >"$W/out" 2>&1
check "flow --no-start: install runs" has "$W/node.log" "node bin/pix60.mjs install"
check "flow --no-start: start does not" test "$(grep -c 'start --port' "$W/node.log")" = 0

mkbin old v20.1.0
HOME="$W/home" PATH="$W/bin-old:/usr/bin:/bin" PIX60_SOURCE_ONLY=0 sh "$HERE/install-native.sh" --source "$W/rel.tar.gz" --dir "$W/flow3" >"$W/out" 2>&1
code=$?
check "old Node: exits 1" test "$code" = 1
check "old Node: says what is needed" has "$W/out" "Node.js 22 or newer"
check "old Node: installs nothing" test ! -e "$W/flow3"

HOME="$W/home" PATH="$W/nonode:/usr/bin:/bin" PIX60_SOURCE_ONLY=0 sh "$HERE/install-native.sh" --source "$W/rel.tar.gz" --dir "$W/flow4" >"$W/out" 2>&1
check "no Node: says it is not installed" has "$W/out" "not installed"

HOME="$W/home" PATH="$W/bin-ok:/usr/bin:/bin" PIX60_SOURCE_ONLY=0 sh "$HERE/install-native.sh" --nope >"$W/out" 2>&1
check "unknown option rejected (exit 2)" test $? = 2

check "syntax" sh -n "$HERE/install-native.sh"

rm -rf "$W"
if [ "$FAILS" -gt 0 ]; then echo "$FAILS check(s) failed"; exit 1; fi
echo "All checks passed"
