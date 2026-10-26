#!/usr/bin/env bash
# Run on the approved VPS as root after uploading an archive and this script.
# Usage: bash deploy-pwa-phase1.sh /tmp/rhythm-phase1.tar.gz /tmp/pwa-phase1.nginx.conf
set -euo pipefail
LAB_ROOT=/var/www/rhythm-pwa-lab
ARCHIVE=$(realpath "${1:?archive required}")
SNIPPET_SOURCE=$(realpath "${2:?snippet required}")
SITE=$(readlink -f /etc/nginx/sites-enabled/Prod__DK__Lyrion.nginx)
case "$ARCHIVE" in /tmp/rhythm-phase1-*.tar.gz) ;; *) echo 'Unexpected archive path' >&2; exit 1;; esac
case "$SNIPPET_SOURCE" in /tmp/pwa-phase1-*.nginx.conf) ;; *) echo 'Unexpected snippet path' >&2; exit 1;; esac
case "$SITE" in /etc/nginx/sites-available/Prod__DK__Lyrion.nginx|/etc/nginx/sites-enabled/Prod__DK__Lyrion.nginx) ;; *) echo 'Unexpected site target' >&2; exit 1;; esac
grep -q 'server_name music.alibadiee.ir;' "$SITE"
install -d -m 755 "$LAB_ROOT/releases" "$LAB_ROOT/backups"
if [ -e "$LAB_ROOT/current" ] && [ ! -L "$LAB_ROOT/current" ]; then echo 'Current release path is not a symlink; review manually' >&2; exit 1; fi
exec 9>"$LAB_ROOT/deploy.lock"
flock -n 9 || { echo 'Another lab deployment is running' >&2; exit 1; }
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
RELEASE=$(mktemp -d "$LAB_ROOT/releases/$STAMP-XXXXXX")
chmod 755 "$RELEASE"
# Only the ten shell files belong in this deployment. No repository, user audio,
# credentials or node_modules are uploaded or served.
python3 - "$ARCHIVE" "$RELEASE" <<'PY'
import sys, tarfile, pathlib
allowed={'index.html','style.css','app.js','storage.js','sw.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','icon-maskable.png'}
with tarfile.open(sys.argv[1]) as archive:
    members=archive.getmembers()
    if {m.name for m in members} != allowed or len(members) != len(allowed) or any(not m.isfile() for m in members):
        raise SystemExit('Unexpected archive members')
    target=pathlib.Path(sys.argv[2])/'rhythm-phase1'
    target.mkdir(mode=0o755)
    for member in members:
        destination=target/member.name
        destination.write_bytes(archive.extractfile(member).read())
        destination.chmod(0o644)
PY
SITE_BACKUP="$LAB_ROOT/backups/$STAMP-site.conf"
cp -a "$SITE" "$SITE_BACKUP"
SNIPPET=/etc/nginx/snippets/rhythm-phase1.conf
OLD_LINK=$(readlink "$LAB_ROOT/current" || true)
OLD_SNIPPET=''
if [ -f "$SNIPPET" ]; then OLD_SNIPPET="$LAB_ROOT/backups/$STAMP-snippet.conf"; cp -a "$SNIPPET" "$OLD_SNIPPET"; fi
rollback() {
    cp -a "$SITE_BACKUP" "$SITE"
    if [ -n "$OLD_SNIPPET" ]; then cp -a "$OLD_SNIPPET" "$SNIPPET"; fi
    if [ -n "$OLD_LINK" ]; then ln -sfn "$OLD_LINK" "$LAB_ROOT/current"; fi
    echo "Lab deployment failed; restored previous site config. Release retained: $RELEASE" >&2
}
trap rollback ERR
install -m 644 "$SNIPPET_SOURCE" "$SNIPPET"
python3 - "$SITE" <<'PY'
import pathlib,sys
site=pathlib.Path(sys.argv[1]); content=site.read_text()
include='    include /etc/nginx/snippets/rhythm-phase1.conf;'
if include not in content:
    anchor='    location / {'
    if content.count(anchor)!=1: raise SystemExit('Root location changed; review configuration manually')
    site.write_text(content.replace(anchor,include+'\n'+anchor,1))
PY
ln -sfn "$RELEASE" "$LAB_ROOT/current"
nginx -t
systemctl reload nginx
trap - ERR
echo "Lab deployed: $RELEASE"
echo "Site backup: $SITE_BACKUP"
echo "Previous release: ${OLD_LINK:-none}"
