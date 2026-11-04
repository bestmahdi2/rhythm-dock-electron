"""Refresh the existing Rhythm Dock service, preserving its private configuration.

Run from a reviewed checkout: python tools/deploy-rhythm-vps.py
Only /opt/prod/rythm_dock and rythm-dock.service are changed. Nginx, the
static PWA, other services, credentials and the listener port are preserved.
"""
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
from datetime import datetime, timezone

REPO = Path(__file__).resolve().parents[1]
ROOT = '/opt/prod/rythm_dock'


def remote(command, data=None, timeout=180):
    result = subprocess.run(
        ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15',
         'amirpark_vps', command], input=data, capture_output=True, timeout=timeout)
    # Commands never print configuration, tokens or room snapshots. Withhold stderr
    # because remote runtimes/network errors can include sensitive request URLs.
    print(result.stdout.decode('utf-8', errors='replace'), end='', flush=True)
    if result.returncode:
        raise RuntimeError('Remote step failed; private stderr withheld. Inspect service health before retrying.')


def main():
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=REPO).decode().strip()
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + revision[:8]
    stage = ROOT + '/releases/' + stamp
    backup = ROOT + '/backups/' + stamp
    remote(f'test -d {ROOT}/server/node_modules && test ! -L {ROOT} && '
           f'test ! -L {ROOT}/server && test -f {ROOT}/.env && '
           f'test "$(stat -c %a {ROOT}/.env)" = 600 && '
           f'test ! -e {stage} && test ! -e {backup} && '
           f'install -d -m 700 {stage} && '
           f'sudo -n install -d -m 700 -o "$(id -un)" -g "$(id -gn)" {backup}')
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode='w:gz') as bundle:
        for folder in ('src', 'public', 'test', 'deploy'):
            for source in sorted((REPO / 'server' / folder).rglob('*')):
                if source.is_file() and not source.is_symlink():
                    bundle.add(source, arcname=source.relative_to(REPO / 'server').as_posix())
        for name in ('package.json', 'README.md'):
            bundle.add(REPO / 'server' / name, arcname=name)
        metadata = json.dumps({'revision': revision, 'release': stamp}).encode()
        entry = tarfile.TarInfo('deployment.json')
        entry.size = len(metadata)
        entry.mode = 0o600
        bundle.addfile(entry, io.BytesIO(metadata))
    remote(f'tar -xzf - -C {stage} && cp -a {ROOT}/server/node_modules {stage}/node_modules', archive.getvalue())
    # No second Telegram poller or writes to production snapshots during tests.
    remote(f'cd {stage} && env TELEGRAM_BOT_TOKEN= TELEGRAM_STATE_FILE= '
           'ROOM_STATE_FILE= CRASH_REPORTS_DIR= CREATE_SECRET= HOST=127.0.0.1 npm test && npm ls --omit=dev')
    script = f'''set -Eeuo pipefail
ROOT={ROOT}
STAGE={stage}
BACKUP={backup}
test "$(systemctl show rythm-dock.service -p WorkingDirectory --value)" = "$ROOT/server"
test "$(systemctl show rythm-dock.service -p User --value)" = "$(id -un)"
PORT=$(sed -n 's/^PORT=//p' "$ROOT/.env")
[[ "$PORT" =~ ^[0-9]+$ ]]
rollback() {{
    trap - ERR
    sudo -n systemctl stop rythm-dock.service || true
    if [[ -d "$BACKUP/server" ]]; then
        [[ ! -d "$ROOT/server" ]] || mv "$ROOT/server" "$BACKUP/failed-server"
        mv "$BACKUP/server" "$ROOT/server"
    fi
    sudo -n systemctl start rythm-dock.service
    echo "Refresh failed; previous source restored. Backup: $BACKUP"
}}
trap rollback ERR
sudo -n systemctl stop rythm-dock.service
cp -p "$ROOT/.env" "$BACKUP/config.env"
[[ ! -d "$ROOT/state" ]] || cp -a "$ROOT/state" "$BACKUP/state"
mv "$ROOT/server" "$BACKUP/server"
mv "$STAGE" "$ROOT/server"
sudo -n systemctl start rythm-dock.service
READY=false
for attempt in $(seq 1 20); do
    if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/healthz" > "$BACKUP/health.json"; then READY=true; break; fi
    sleep 1
done
$READY
node -e 'const h=require(process.argv[1]);if(!h.ok||!h.persistenceEnabled||!h.storageHealthy)process.exit(1)' "$BACKUP/health.json"
cd "$ROOT/server"
node --env-file="$ROOT/.env" deploy/verify-public.js
trap - ERR
echo "Updated only Rhythm Dock. Source: {revision}. Backup: $BACKUP"
'''
    remote('bash -s', script.encode(), timeout=180)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    main()
