#!/usr/bin/env bash
# Deploy only the reviewed static web build on the existing VPS.
set -euo pipefail
ROOT=/var/www/rhythm-web
ARCHIVE=$(realpath "${1:?archive}")
CONFIG=$(realpath "${2:?nginx snippet}")
case "$ARCHIVE" in /tmp/rhythm-web-*.tar.gz) ;; *) exit 1;; esac
case "$CONFIG" in /tmp/rhythm-web-*.nginx.conf) ;; *) exit 1;; esac
SITE=$(readlink -f /etc/nginx/sites-enabled/Prod__DK__Lyrion.nginx)
case "$SITE" in /etc/nginx/sites-available/Prod__DK__Lyrion.nginx|/etc/nginx/sites-enabled/Prod__DK__Lyrion.nginx) ;; *) exit 1;; esac
grep -q 'server_name music.alibadiee.ir;' "$SITE"
install -d -m 755 "$ROOT/releases" "$ROOT/backups"
exec 9>"$ROOT/deploy.lock"; flock -n 9
if [ -e "$ROOT/current" ] && [ ! -L "$ROOT/current" ]; then echo 'Unexpected current path' >&2; exit 1; fi
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
RELEASE=$(mktemp -d "$ROOT/releases/$STAMP-XXXXXX"); chmod 755 "$RELEASE"
python3 - "$ARCHIVE" "$RELEASE" <<'PY'
import tarfile,pathlib,sys,json,hashlib
allowed={'index.html','app.js','style.css','offline.js','manifest.webmanifest','sw.js','assets.json','shared/platform-contract.js','platform/web.js','platform/storage.js','assets/icon.svg','assets/icon-192.png','assets/icon-512.png','assets/icon-maskable.png','library.js','lyrics-parser.js','metadata-worker.js','playback.js'}
with tarfile.open(sys.argv[1]) as archive:
    members=archive.getmembers()
    if {m.name for m in members}!=allowed or len(members)!=len(allowed) or any(not m.isfile() for m in members):
        raise SystemExit('Unexpected static archive')
    target=pathlib.Path(sys.argv[2])/'rhythm-web';target.mkdir(mode=0o755)
    for member in members:
        destination=target/member.name;destination.parent.mkdir(parents=True,exist_ok=True)
        destination.write_bytes(archive.extractfile(member).read());destination.chmod(0o644)
    for name,digest in json.loads((target/'assets.json').read_text())['files'].items():
        if name not in allowed or hashlib.sha256((target/name).read_bytes()).hexdigest()!=digest:raise SystemExit('Build integrity mismatch')
PY
BACKUP="$ROOT/backups/$STAMP-site.conf"; cp -a "$SITE" "$BACKUP"
OLD=$(readlink "$ROOT/current" || true)
SNIPPET=/etc/nginx/snippets/rhythm-web.conf
if [ -f "$SNIPPET" ]; then cp -a "$SNIPPET" "$ROOT/backups/$STAMP-snippet.conf"; fi
rollback(){ cp -a "$BACKUP" "$SITE"; if [ -f "$ROOT/backups/$STAMP-snippet.conf" ]; then cp -a "$ROOT/backups/$STAMP-snippet.conf" "$SNIPPET"; fi; if [ -n "$OLD" ]; then ln -sfn "$OLD" "$ROOT/current"; fi; echo 'Configuration restored after deployment failure' >&2; }
trap rollback ERR
install -m 644 "$CONFIG" "$SNIPPET"
python3 - "$SITE" <<'PY'
import pathlib,sys
site=pathlib.Path(sys.argv[1]);text=site.read_text();include='    include /etc/nginx/snippets/rhythm-web.conf;'
if include not in text:
    if text.count('    location / {')!=1:raise SystemExit('Review root location manually')
    site.write_text(text.replace('    location / {',include+'\n    location / {',1))
PY
ln -sfn "$RELEASE" "$ROOT/current"
nginx -t; systemctl reload nginx
trap - ERR
echo "Release: $RELEASE; backup: $BACKUP; previous: ${OLD:-none}"
