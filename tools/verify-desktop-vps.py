"""Run actual Windows desktop room clients against the public deployment.

This captures the private CREATE_SECRET from SSH without displaying or saving it.
With --telegram, it publishes one temporary silent WAV so the user can send a
real HTTPS link to the bot. Only that uniquely named file is removed afterward.
"""
import json
import os
from pathlib import Path
import secrets
import shlex
import struct
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def ssh(command, data=None):
    result = subprocess.run(['ssh', '-o', 'BatchMode=yes', 'amirpark_vps', command],
                            input=data, capture_output=True)
    if result.returncode:
        raise RuntimeError('Scoped remote operation failed')
    return result.stdout


def main():
    read_secret = "import json;from pathlib import Path;v=dict(line.split('=',1) for line in Path('/opt/prod/rythm_dock/.env').read_text().splitlines() if '=' in line);print(json.dumps({'secret':v['CREATE_SECRET']}))"
    secret = json.loads(ssh('python3 -c ' + shlex.quote(read_secret)))['secret']
    environment = {**os.environ, 'CREATE_SECRET': secret}
    if '--restart' in sys.argv:
        environment['RHYTHM_VERIFY_RESTART'] = '1'
    if '--restart-auto' in sys.argv:
        environment['RHYTHM_VERIFY_RESTART'] = 'automatic'
    fixture = None
    try:
        if '--telegram' in sys.argv:
            environment['RHYTHM_VERIFY_TELEGRAM'] = '1'
            name = 'acceptance-' + secrets.token_hex(12) + '.wav'
            fixture = '/opt/prod/rythm_dock/server/public/' + name
            audio = b'RIFF' + struct.pack('<I', 836) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, 16000, 32000, 2, 16) + b'data' + struct.pack('<I', 800) + bytes(800)
            write = f"import sys,os;data=sys.stdin.buffer.read();fd=os.open({fixture!r},os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600);os.write(fd,data);os.close(fd)"
            ssh('python3 -c ' + shlex.quote(write), audio)
            print('TELEGRAM_TEST_LINK=https://music.alibadiee.ir/' + name, flush=True)
        result = subprocess.run(['node', str(ROOT / 'Rhythm Dock/tests/live-room-acceptance.js')], env=environment)
        return result.returncode
    finally:
        if fixture:
            delete = f"from pathlib import Path;p=Path({fixture!r});assert p.parent==Path('/opt/prod/rythm_dock/server/public') and p.name.startswith('acceptance-') and p.suffix=='.wav';p.unlink(missing_ok=True)"
            ssh('python3 -c ' + shlex.quote(delete))


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception:
        raise SystemExit('Live acceptance did not finish. No credentials were printed.')
