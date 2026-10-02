#!/usr/bin/env bash
# Run as root only after staging and tests. No package installs, firewall edits,
# Docker changes, other service restarts, or global Nginx configuration edits.
set -Eeuo pipefail
ROOT=/opt/prod/rythm_dock
UNIT=/etc/systemd/system/rythm-dock.service
SITE=/etc/nginx/sites-available/Prod__DK__Lyrion.nginx
LINK=/etc/nginx/sites-enabled/Prod__DK__Lyrion.nginx
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.'; exit 1; }
[[ $(realpath "$ROOT") == "$ROOT" && ! -L "$ROOT" ]]
[[ $(realpath "$LINK") == "$SITE" ]]
[[ -f "$ROOT/.env" && -f "$ROOT/server/src/index.js" ]]
[[ $(stat -c %a "$ROOT/.env") == 600 ]]
[[ -d "$ROOT/server/node_modules/express" && -d "$ROOT/server/node_modules/ws" ]]
grep -q '^CREATE_SECRET=.' "$ROOT/.env"
grep -q '^HOST=127.0.0.1$' "$ROOT/.env"
grep -q '^PORT=8111$' "$ROOT/.env" || { echo 'Align the existing installation with deploy/align-vps-ports.py --apply first.'; exit 1; }
# Refuse to take another service's listener or overwrite an unrelated unit.
if ss -H -ltn 'sport = :8111' | grep -q .; then
    systemctl is-active --quiet rythm-dock.service || { echo 'Port 8111 belongs to another process.'; exit 1; }
    PID=$(systemctl show rythm-dock.service -p MainPID --value)
    ss -H -ltnp 'sport = :8111' | grep -Fq "pid=$PID," || { echo 'Port 8111 belongs to another process.'; exit 1; }
fi
if [[ -e "$UNIT" ]]; then
    grep -q 'WorkingDirectory=/opt/prod/rythm_dock/server' "$UNIT" || { echo 'Unit name is already used.'; exit 1; }
fi
python3 - "$SITE" <<'PY'
import re, sys
text = open(sys.argv[1]).read()
names = re.findall(r'\bserver_name\s+([^;]+);', text)
if not names or any(name.split() != ['music.alibadiee.ir'] for name in names):
    raise SystemExit('Refusing to replace a proxy that includes another domain.')
PY
nginx -t
STAMP=$(date -u +%Y%m%dT%H%M%SZ)-$$
BACKUP="$ROOT/backups/$STAMP"
install -d -m 0700 "$BACKUP"
cp -p "$SITE" "$BACKUP/nginx.conf"
HAD_UNIT=false
WAS_ACTIVE=false
WAS_ENABLED=false
[[ ! -e "$UNIT" ]] || { cp -p "$UNIT" "$BACKUP/service.unit"; HAD_UNIT=true; }
systemctl is-active --quiet rythm-dock.service && WAS_ACTIVE=true
systemctl is-enabled --quiet rythm-dock.service && WAS_ENABLED=true
# Record hashes of every other Nginx file. Compare without printing their content.
other_configs() {
    find /etc/nginx -type f ! -path "$SITE" -exec sha256sum {} + | sort
}
other_configs > "$BACKUP/other-nginx.sha256"
rollback() {
    trap - ERR
    cp -p "$BACKUP/nginx.conf" "$SITE"
    if $HAD_UNIT; then cp -p "$BACKUP/service.unit" "$UNIT";
    else systemctl disable --now rythm-dock.service || true; rm -f "$UNIT"; fi
    systemctl daemon-reload
    if $HAD_UNIT; then
        if $WAS_ACTIVE; then systemctl restart rythm-dock.service; else systemctl stop rythm-dock.service; fi
        if ! $WAS_ENABLED; then systemctl disable rythm-dock.service; fi
    fi
    nginx -t && systemctl reload nginx
    echo "Activation failed; previous proxy/unit restored. Backup: $BACKUP"
}
trap rollback ERR
install -m 0644 "$ROOT/server/deploy/rythm-dock.service" "$UNIT"
systemd-analyze verify "$UNIT"
systemctl daemon-reload
systemctl enable rythm-dock.service
systemctl restart rythm-dock.service
for attempt in $(seq 1 20); do
    if curl -fsS --max-time 2 http://127.0.0.1:8111/healthz > "$BACKUP/health.json" 2>/dev/null; then break; fi
    sleep 1
done
python3 - "$BACKUP/health.json" <<'PY'
import json, sys
health = json.load(open(sys.argv[1]))
assert health['ok'] and health['persistenceEnabled'] and health['storageHealthy']
PY
install -m 0644 "$ROOT/server/deploy/music.alibadiee.ir.conf" "$SITE"
nginx -t
systemctl reload nginx
# Nginx reload returns before new workers have taken over. Existing workers can
# briefly answer with the old Lyrion upstream; wait for valid Rhythm Dock JSON.
PROXY_READY=false
for attempt in $(seq 1 20); do
    if curl -fkSs --max-time 2 --resolve music.alibadiee.ir:443:127.0.0.1 \
        https://music.alibadiee.ir/healthz > "$BACKUP/proxy-health.json" 2>/dev/null && \
        python3 -c 'import json,sys;h=json.load(open(sys.argv[1]));assert h["ok"] and h["persistenceEnabled"] and h["storageHealthy"]' "$BACKUP/proxy-health.json" 2>/dev/null; then
        PROXY_READY=true
        break
    fi
    sleep 1
done
$PROXY_READY
python3 - "$BACKUP/proxy-health.json" <<'PY'
import json, sys
assert json.load(open(sys.argv[1]))['ok']
PY
other_configs > "$BACKUP/other-nginx-after.sha256"
cmp "$BACKUP/other-nginx.sha256" "$BACKUP/other-nginx-after.sha256"
trap - ERR
echo "Activated only rythm-dock.service and music.alibadiee.ir. Backup: $BACKUP"
echo 'Public HTTPS/WSS and Telegram acceptance must be tested separately.'
