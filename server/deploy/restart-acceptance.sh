#!/usr/bin/env bash
# Scoped restart/cleanup after an interrupted acceptance run. Never delete user rooms.
set -Eeuo pipefail
ROOT=/opt/prod/rythm_dock
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.'; exit 1; }
[[ $(realpath "$ROOT") == "$ROOT" && ! -L "$ROOT" ]]
systemctl stop rythm-dock.service
trap 'systemctl start rythm-dock.service' EXIT
[[ $(systemctl show rythm-dock.service -p MainPID --value) == 0 ]]
if [[ -e "$ROOT/state/rooms.json" ]]; then
    install -d -m 0700 "$ROOT/backups/acceptance-cleanup"
    cp -p "$ROOT/state/rooms.json" "$ROOT/backups/acceptance-cleanup/rooms-$(date -u +%Y%m%dT%H%M%SZ)-$$.json"
    runuser -u parez -- python3 - <<'PY'
import json, os
from pathlib import Path
state = Path('/opt/prod/rythm_dock/state/rooms.json')
assert state.resolve() == state
data = json.loads(state.read_text())
target = next((r for r in data['rooms'] if r['code'] == 'AUQMA2'), None)
if target:
    assert target['name'] == 'Desktop acceptance' and target['createdAt'] == 1790940288874
    data['rooms'] = [r for r in data['rooms'] if r['code'] != 'AUQMA2']
    temporary = state.with_suffix('.cleanup.tmp')
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as stream:
        json.dump(data, stream)
    os.replace(temporary, state)
    print('Removed only the exact expired acceptance room; all other rooms preserved.')
PY
fi
systemctl start rythm-dock.service
trap - EXIT
echo 'Restarted only rythm-dock.service.'
