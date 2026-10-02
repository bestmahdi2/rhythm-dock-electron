"""Align only Rhythm Dock's native listener with the VPS production web range.

Run without arguments to check; --apply requires interactive sudo. Never prints
configuration contents, credentials, container environment or unrelated files.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request

ROOT = Path('/opt/prod/rythm_dock')
SITE = Path('/etc/nginx/sites-available/Prod__DK__Lyrion.nginx')
UNIT = 'rythm-dock.service'
OLD_PORT, NEW_PORT = 8420, 8111


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=30)
    if result.returncode:
        raise RuntimeError('Scoped command failed: ' + args[0])
    return result.stdout


def aligned_env(text):
    hosts = re.findall(r'^HOST=([^\r\n]*)$', text, re.M)
    ports = re.findall(r'^PORT=([^\r\n]*)$', text, re.M)
    if hosts != ['127.0.0.1'] or ports not in ([str(OLD_PORT)], [str(NEW_PORT)]):
        raise ValueError('Expected exactly one loopback HOST and a known Rhythm Dock PORT.')
    return re.sub(r'^PORT=' + str(OLD_PORT) + r'$', 'PORT=' + str(NEW_PORT), text, flags=re.M)


def aligned_proxy(text):
    names = re.findall(r'\bserver_name\s+([^;]+);', text)
    targets = re.findall(r'^\s*proxy_pass\s+([^;]+);', text, re.M)
    if not names or any(name.split() != ['music.alibadiee.ir'] for name in names):
        raise ValueError('Refusing a proxy that includes another domain.')
    if targets not in ([f'http://127.0.0.1:{OLD_PORT}'], [f'http://127.0.0.1:{NEW_PORT}']):
        raise ValueError('Expected only the known Rhythm Dock upstream.')
    return text.replace(f'proxy_pass http://127.0.0.1:{OLD_PORT};',
                        f'proxy_pass http://127.0.0.1:{NEW_PORT};')


def atomic_write(path, text):
    original = path.stat()
    if path.is_symlink() or path.resolve() != path:
        raise ValueError('Refusing a redirected configuration path.')
    fd, temporary = tempfile.mkstemp(prefix='.rhythm-port-', dir=path.parent)
    try:
        os.fchmod(fd, original.st_mode & 0o777)
        os.fchown(fd, original.st_uid, original.st_gid)
        with os.fdopen(fd, 'w') as output:
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def other_nginx_hashes():
    return {str(path): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in Path('/etc/nginx').rglob('*')
            if path.is_file() and path.resolve() != SITE}


def preflight(require_full=False):
    if ROOT.is_symlink() or ROOT.resolve() != ROOT:
        raise ValueError('Unexpected project root.')
    config = ROOT / '.env'
    if config.is_symlink() or config.stat().st_mode & 0o777 != 0o600:
        raise ValueError('Private configuration must be a regular mode-0600 file.')
    if SITE.is_symlink() or SITE.resolve() != SITE:
        raise ValueError('Unexpected music proxy path.')
    if Path('/etc/nginx/sites-enabled/Prod__DK__Lyrion.nginx').resolve() != SITE:
        raise ValueError('Unexpected enabled music proxy.')
    if run('systemctl', 'show', UNIT, '-p', 'WorkingDirectory', '--value').strip() != str(ROOT / 'server'):
        raise ValueError('Unit belongs to a different application.')
    if run('systemctl', 'is-active', UNIT).strip() != 'active':
        raise ValueError('Expected the existing running Rhythm Dock installation.')
    unit = Path('/etc/systemd/system') / UNIT
    lines = unit.read_text().splitlines()
    if 'EnvironmentFile=' + str(config) not in lines or any(re.match(r'Environment=.*\bPORT=', line) for line in lines):
        raise ValueError('Unit must take its port only from the private configuration.')
    environment, proxy = config.read_text(), SITE.read_text()
    aligned_env(environment)
    aligned_proxy(proxy)
    pid = run('systemctl', 'show', UNIT, '-p', 'MainPID', '--value').strip()
    for protocol in ('-ltnp', '-lunp'):
        listeners = run('ss', '-H', protocol, f'sport = :{NEW_PORT}').splitlines()
        for line in listeners:
            pids = set(re.findall(r'pid=(\d+)', line))
            if protocol == '-lunp' or pids != {pid} or f'127.0.0.1:{NEW_PORT}' not in line:
                raise ValueError('Candidate port is occupied by another listener.')
    # Check inactive proxy/unit reservations too, rather than reusing a port
    # merely because its service happens to be stopped.
    for folder in ('/etc/nginx', '/etc/systemd/system'):
        for path in Path(folder).rglob('*'):
            if not path.is_file() or path.resolve() == SITE:
                continue
            try:
                text = path.read_text(errors='replace')
            except PermissionError:
                if require_full:
                    raise ValueError('A reservation file was unreadable.')
                continue
            if re.search(r'(?<!\d)' + str(NEW_PORT) + r'(?!\d)', text):
                raise ValueError('Candidate port is already referenced by another proxy/unit.')
    # Docker inspect covers stopped containers as well, without exposing their
    # environment. Only root can perform this full reservation gate on this VPS.
    if require_full and shutil.which('docker'):
        ids = run('docker', 'ps', '-aq').split()
        for container_id in ids:
            bindings = json.loads(run('docker', 'inspect', '--format', '{{json .HostConfig.PortBindings}}', container_id))
            if any(str(item.get('HostPort')) == str(NEW_PORT)
                   for items in (bindings or {}).values() for item in (items or [])):
                raise ValueError('Candidate port is reserved by an existing container.')
    return environment, proxy


def healthy(address, origin=False):
    for _ in range(20):
        try:
            if origin:
                payload = run('curl', '-fkSs', '--max-time', '2', '--resolve',
                              'music.alibadiee.ir:443:127.0.0.1', address)
            else:
                with urllib.request.urlopen(address, timeout=2) as response:
                    payload = response.read(65536).decode()
            data = json.loads(payload)
            if data.get('ok') and data.get('persistenceEnabled') and data.get('storageHealthy'):
                return
        except (OSError, ValueError, RuntimeError):
            pass
        time.sleep(1)
    raise RuntimeError('Rhythm Dock readiness did not pass.')


def apply():
    if os.geteuid() != 0:
        raise ValueError('Run --apply with interactive sudo.')
    environment, proxy = preflight(require_full=True)
    run('nginx', '-t')
    before = other_nginx_hashes()
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    backup = ROOT / 'backups' / f'port-alignment-{stamp}-{os.getpid()}'
    if backup.parent.is_symlink() or backup.parent.resolve() != backup.parent:
        raise ValueError('Refusing a redirected backup directory.')
    backup.mkdir(mode=0o700)
    os.chmod(backup, 0o700)
    shutil.copy2(ROOT / '.env', backup / 'private.env')
    shutil.copy2(SITE, backup / 'nginx.conf')
    if (ROOT / 'state/rooms.json').exists():
        shutil.copy2(ROOT / 'state/rooms.json', backup / 'rooms.json')
    (backup / 'other-nginx.json').write_text(json.dumps(before))
    try:
        atomic_write(ROOT / '.env', aligned_env(environment))
        atomic_write(SITE, aligned_proxy(proxy))
        run('nginx', '-t')
        run('systemctl', 'restart', UNIT)
        healthy(f'http://127.0.0.1:{NEW_PORT}/healthz')
        run('systemctl', 'reload', 'nginx')
        healthy('https://music.alibadiee.ir/healthz', origin=True)
        if before != other_nginx_hashes():
            raise RuntimeError('Unrelated Nginx file hashes changed during the operation.')
    except Exception:
        atomic_write(ROOT / '.env', environment)
        atomic_write(SITE, proxy)
        run('nginx', '-t')
        run('systemctl', 'restart', UNIT)
        run('systemctl', 'reload', 'nginx')
        print('Port alignment failed; only the prior Rhythm Dock configuration was restored.')
        raise
    print(f'Aligned Rhythm Dock to 127.0.0.1:{NEW_PORT}; music domain proxy passed.')
    print('All other Nginx file hashes are unchanged. No firewall, Docker or other service changes.')
    print('Private rollback backup: ' + str(backup))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        if args.apply:
            apply()
        else:
            preflight()
            print(f'Non-root checks passed: native production candidate {NEW_PORT}.')
            print('Root apply rechecks listeners, inactive proxy/unit references and all container bindings.')
    except Exception as error:
        # Whitelisted validation messages contain no configuration or token URLs.
        if isinstance(error, ValueError):
            print(str(error))
        else:
            print('Scoped port operation failed; no credentials printed.')
        raise SystemExit(1)
