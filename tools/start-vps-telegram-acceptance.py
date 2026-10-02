"""Keep the actual room-client acceptance alive independently on the VPS.

Only project directories and one uniquely named silent public fixture are used.
No token is copied to this PC or printed. The child cleans its own room on exit.
"""
from pathlib import Path
import shlex
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
REMOTE = '/opt/prod/rythm_dock/server/deploy/acceptance'
files = {
    'tests/live-room-acceptance.js': 'Rhythm Dock/tests/live-room-acceptance.js',
    'src/main/services/room-client.js': 'Rhythm Dock/src/main/services/room-client.js',
    'src/main/services/remote-cache.js': 'Rhythm Dock/src/main/services/remote-cache.js',
}
for destination, source in files.items():
    script = f"from pathlib import Path;import sys;p=Path({(REMOTE + '/' + destination)!r});p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(sys.stdin.buffer.read());p.chmod(0o600)"
    result = subprocess.run(['ssh', '-o', 'BatchMode=yes', 'amirpark_vps', 'python3 -c ' + shlex.quote(script)],
        input=(ROOT / source).read_bytes(), capture_output=True)
    if result.returncode:
        raise SystemExit('Acceptance upload failed; no credentials logged.')

script = r'''
from pathlib import Path
import os, secrets, struct, subprocess
root=Path('/opt/prod/rythm_dock')
run=root/'server/deploy/acceptance'
if (run/'telegram-test.pid').exists():
    pid=int((run/'telegram-test.pid').read_text())
    if Path('/proc',str(pid),'cmdline').exists(): raise SystemExit('Previous acceptance process still exists; inspect before starting another.')
if (run/'telegram-test-fixture.txt').exists():
    previous=Path((run/'telegram-test-fixture.txt').read_text())
    assert previous.parent==root/'server/public' and previous.name.startswith('acceptance-') and previous.suffix=='.wav'
    previous.unlink(missing_ok=True)
name='acceptance-'+secrets.token_hex(12)+'.wav'
fixture=root/'server/public'/name
audio=b'RIFF'+struct.pack('<I',836)+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,16000,32000,2,16)+b'data'+struct.pack('<I',800)+bytes(800)
with os.fdopen(os.open(fixture,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb') as output: output.write(audio)
log=run/'telegram-test.log'
with os.fdopen(os.open(log,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600),'wb') as output:
    child=subprocess.Popen(['/usr/bin/node','--env-file='+str(root/'.env'),str(run/'tests/live-room-acceptance.js')],
        cwd=root/'server',env={**os.environ,'RHYTHM_VERIFY_TELEGRAM':'1'},stdin=subprocess.DEVNULL,
        stdout=output,stderr=subprocess.STDOUT,start_new_session=True,close_fds=True)
(run/'telegram-test.pid').write_text(str(child.pid))
(run/'telegram-test-fixture.txt').write_text(str(fixture))
print('TELEGRAM_TEST_LINK=https://music.alibadiee.ir/'+name)
print('Independent acceptance process started; room credentials remain in memory.')
'''
result = subprocess.run(['ssh', '-o', 'BatchMode=yes', 'amirpark_vps', 'python3 -'], input=script.encode(), capture_output=True)
if result.returncode:
    raise SystemExit('VPS acceptance startup failed; no credentials printed.')
print(result.stdout.decode(), end='')
