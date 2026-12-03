#!/bin/sh
# Tests install.sh / pix60.sh logic with fake docker/curl/nc (no real Docker needed).
# Run: sh scripts/install/install.test.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
FAILS=0
check() { # check <name> <command...>
  name="$1"; shift
  if "$@"; then echo "PASS $name"; else echo "FAIL $name"; FAILS=$((FAILS + 1)); fi
}
has() { grep -q -- "$2" "$1" 2>/dev/null; }
hasnt() { ! grep -q -- "$2" "$1" 2>/dev/null; }

new_env() { # fresh sandbox: $T (HOME), $BIN (fakes), $LOG (docker call log)
  T="$(mktemp -d)"; BIN="$T/bin"; LOG="$T/docker.log"; mkdir -p "$BIN" "$T/home"
  : >"$LOG"
  cat >"$BIN/docker" <<'EOF'
#!/bin/sh
echo "docker $*" >>"$FAKE_LOG"
case "$1" in
  info) exit "${FAKE_INFO_EXIT:-0}" ;;
  image) exit 1 ;; # image not present locally
  compose)
    case " $* " in
      *" pull "*) exit "${FAKE_PULL_EXIT:-0}" ;;
    esac
    exit 0 ;;
esac
exit 0
EOF
  cat >"$BIN/curl" <<'EOF'
#!/bin/sh
exit "${FAKE_CURL_EXIT:-0}"
EOF
  cat >"$BIN/nc" <<'EOF'
#!/bin/sh
# nc -z 127.0.0.1 PORT : "open" (exit 0) when PORT is listed in FAKE_BUSY
port="$3"
for b in ${FAKE_BUSY:-}; do [ "$b" = "$port" ] && exit 0; done
exit 1
EOF
  chmod +x "$BIN/docker" "$BIN/curl" "$BIN/nc"
}

run_install() { # run_install <args...>  (output in $T/out)
  HOME="$T/home" FAKE_LOG="$LOG" PATH="$BIN:/usr/bin:/bin" sh "$HERE/install.sh" --no-open "$@" >"$T/out" 2>&1
  echo $? >"$T/code"
}

# 1) happy path
new_env
run_install --image example.com/pix60:test
check "happy path exits 0" test "$(cat "$T/code")" = 0
check "binds 127.0.0.1:80 by default" has "$T/home/.pix60/docker-compose.yml" '127.0.0.1:80:3000'
check "prints the no-port URL" has "$T/out" 'http://pix60.localhost$'
check "pulls before up" sh -c "grep -n 'pull' '$LOG' | head -1 | cut -d: -f1 | { read p; grep -n ' up ' '$LOG' | head -1 | cut -d: -f1 | { read u; [ \"\$p\" -lt \"\$u\" ]; }; }"
check "pull temp file cleaned up" test ! -f "$T/home/.pix60/docker-compose.pull.yml"

# 2) port 80 busy -> 8080
new_env
FAKE_BUSY="80" run_install --image example.com/pix60:test
check "falls back to 8080" has "$T/home/.pix60/docker-compose.yml" '127.0.0.1:8080:3000'
check "URL shows :8080" has "$T/out" 'http://pix60.localhost:8080'

# 3) 80 and 8080 busy -> 3000 ; all busy -> error
new_env
FAKE_BUSY="80 8080" run_install --image example.com/pix60:test
check "falls back to 3000" has "$T/home/.pix60/docker-compose.yml" '127.0.0.1:3000:3000'
new_env
FAKE_BUSY="80 8080 3000" run_install --image example.com/pix60:test
check "all busy fails with readable message" has "$T/out" 'are all in use'
check "all busy exit non-zero" test "$(cat "$T/code")" != 0

# 4) --public
new_env
run_install --public --image example.com/pix60:test
check "--public binds 0.0.0.0" has "$T/home/.pix60/docker-compose.yml" '0.0.0.0:80:3000'
check "--public prints password warning" has "$T/out" 'admin password'
check "--public sets PIX60_PUBLIC" has "$T/home/.pix60/docker-compose.yml" 'PIX60_PUBLIC: "1"'
# 5) failed pull leaves a working install untouched (no 'down', old compose file kept)
new_env
mkdir -p "$T/home/.pix60"; echo "OLD-COMPOSE" >"$T/home/.pix60/docker-compose.yml"
FAKE_PULL_EXIT=1 run_install --image example.com/pix60:test
check "failed pull exits non-zero" test "$(cat "$T/code")" != 0
check "failed pull does not run down" hasnt "$LOG" ' down'
check "failed pull keeps old compose file" has "$T/home/.pix60/docker-compose.yml" 'OLD-COMPOSE'

# 6) update: existing install gets stopped AFTER the pull
new_env
mkdir -p "$T/home/.pix60"; echo "OLD-COMPOSE" >"$T/home/.pix60/docker-compose.yml"
run_install --image example.com/pix60:test
check "update runs down" has "$LOG" ' down'
check "update ends up with new compose" hasnt "$T/home/.pix60/docker-compose.yml" 'OLD-COMPOSE'

# 7) docker missing / not running
new_env
HOME="$T/home" FAKE_LOG="$LOG" PATH="$T/nodocker:/usr/bin:/bin" sh "$HERE/install.sh" --no-open >"$T/out" 2>&1; echo $? >"$T/code"
check "no docker: exits 1 with install hint" sh -c "[ \"\$(cat '$T/code')\" = 1 ] && grep -q 'not installed' '$T/out'"
new_env
FAKE_INFO_EXIT=1 run_install --image example.com/pix60:test
check "docker not running: exits 1 with start hint" sh -c "[ \"\$(cat '$T/code')\" = 1 ] && grep -q 'not running' '$T/out'"

# 8) health never comes up -> clear error
new_env
FAKE_CURL_EXIT=22 run_install --image example.com/pix60:test
check "unhealthy: exits non-zero" test "$(cat "$T/code")" != 0

# 9) bad option
new_env
run_install --nope
check "unknown option rejected (exit 2)" test "$(cat "$T/code")" = 2

# 10) pix60.sh
new_env
mkdir -p "$T/home/.pix60"
printf 'ports:\n      - "127.0.0.1:8080:3000"\n' >"$T/home/.pix60/docker-compose.yml"
HOME="$T/home" FAKE_LOG="$LOG" PATH="$BIN:/usr/bin:/bin" sh "$HERE/pix60.sh" open >"$T/out" 2>&1
check "pix60.sh open reads the port" has "$T/out" 'http://pix60.localhost:8080'
HOME="$T/home" FAKE_LOG="$LOG" PATH="$BIN:/usr/bin:/bin" sh "$HERE/pix60.sh" stop >/dev/null 2>&1
check "pix60.sh stop calls compose stop" has "$LOG" ' stop'
HOME="$T/empty" FAKE_LOG="$LOG" PATH="$BIN:/usr/bin:/bin" sh "$HERE/pix60.sh" status >"$T/out" 2>&1
check "pix60.sh before install says so" has "$T/out" 'not installed'

# 11) syntax of all shell scripts
check "install.sh syntax" sh -n "$HERE/install.sh"
check "pix60.sh syntax" sh -n "$HERE/pix60.sh"

if [ "$FAILS" -gt 0 ]; then echo "$FAILS check(s) failed"; exit 1; fi
echo "All checks passed"
