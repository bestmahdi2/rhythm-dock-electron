"""Stage only Rhythm Dock. SSH uses amirpark_vps; credentials go over stdin.

Run from this checkout. getpass prevents the token appearing in terminal output,
command arguments or files in this checkout. Root activation is a separate step.
"""
import getpass
import io
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile

REPO = Path(__file__).resolve().parents[1]
TARGET = '/opt/prod/rythm_dock'


def ssh(command, data=None):
    result = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15',
                             'amirpark_vps', command], input=data, capture_output=True)
    if result.returncode:
        # Never print captured errors from provisioning or Bot API calls.
        raise RuntimeError('Remote step failed; inspect its non-secret configuration and connectivity.')
    return result.stdout.decode()


def main():
    ssh(f'test -d {TARGET} && test ! -L {TARGET} && test -w {TARGET}')
    package = io.BytesIO()
    with tarfile.open(fileobj=package, mode='w:gz') as archive:
        for folder in ('src', 'public', 'deploy', 'test'):
            for source in sorted((REPO / 'server' / folder).rglob('*')):
                if source.is_file() and not source.is_symlink():
                    archive.add(source, arcname=source.relative_to(REPO).as_posix())
        for name in ('package.json', 'package-lock.json', 'README.md', '.env.example', 'Dockerfile', 'docker-compose.yml'):
            source = REPO / 'server' / name
            archive.add(source, arcname=source.relative_to(REPO).as_posix())
    # Refresh is allowed only before activation. Credentials/state remain outside
    # the archive and must survive every update.
    refresh = '--refresh' in sys.argv[1:]
    if refresh:
        ssh(f'test -d {TARGET}/server && ! systemctl is-active --quiet rythm-dock.service')
    else:
        ssh(f'test ! -e {TARGET}/server')
    ssh(f'umask 077 && tar -xzf - -C {TARGET}', package.getvalue())
    print('Server source staged in the requested directory.', flush=True)
    if not refresh:
        token = getpass.getpass('Telegram bot token (hidden): ')
        if not re.fullmatch(r'\d+:[A-Za-z0-9_-]+', token):
            raise RuntimeError('Invalid token format')
    provision = r'''
import json, os, pathlib, secrets, sys
root = pathlib.Path('/opt/prod/rythm_dock')
assert root.resolve() == root and not root.is_symlink()
config = root / '.env'
assert not config.exists(), 'Existing credentials must be preserved'
token = json.load(sys.stdin)['token']
assert '\n' not in token and '\r' not in token
for name in ('state', 'tmp'):
    (root / name).mkdir(mode=0o700, exist_ok=True)
values = dict(NODE_ENV='production', HOST='127.0.0.1', PORT='8420', MAX_ROOMS='50',
    CREATE_SECRET=secrets.token_hex(32), TELEGRAM_BOT_TOKEN=token,
    TELEGRAM_STATE_FILE=str(root / 'state/telegram-offset.json'),
    ROOM_STATE_FILE=str(root / 'state/rooms.json'), ROOM_RETENTION_DAYS='7',
    TMPDIR=str(root / 'tmp'))
with os.fdopen(os.open(config, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as stream:
    stream.write(''.join(f'{key}={value}\n' for key, value in values.items()))
print('Private configuration and isolated state directories created.')
'''
    import shlex
    if not refresh:
        print(ssh('python3 -c ' + shlex.quote(provision), json.dumps({'token': token}).encode()), end='')
        del token
    install = f'cd {TARGET}/server && npm ci --omit=dev --ignore-scripts --no-audit --no-fund'
    print(ssh(install), end='')
    print(ssh(f'cd {TARGET}/server && TELEGRAM_BOT_TOKEN= TELEGRAM_STATE_FILE= ROOM_STATE_FILE= CRASH_REPORTS_DIR= CREATE_SECRET= HOST=127.0.0.1 npm test'), end='')
    print(ssh(f'cd {TARGET}/server && node --env-file={TARGET}/.env deploy/configure-telegram.js'), end='')
    print(f'Staged and tested. Activate with: sudo bash {TARGET}/server/deploy/activate-vps.sh')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        raise SystemExit('Staging did not finish. No credentials were printed. Preserve the target and inspect the failed step before retrying.')
