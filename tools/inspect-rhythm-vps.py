"""Read only Rhythm Dock status. Do not print its config, song tags or credentials."""
import subprocess

code = r'''
import json
from pathlib import Path
root = Path('/opt/prod/rythm_dock')
state = json.loads((root / 'state/rooms.json').read_text())
room = next((room for room in state['rooms'] if room['code'] == 'AUQMA2'), None)
print(json.dumps({'expiredAcceptanceRoomPresent': bool(room),
    'queueCount': len(room['library']['queue']) if room else 0,
    'createdAt': room['createdAt'] if room else None,
    'telegramOffsetFileExists': (root / 'state/telegram-offset.json').is_file()}))
'''
result = subprocess.run(['ssh', '-o', 'BatchMode=yes', 'amirpark_vps', 'python3 -'], input=code.encode(), capture_output=True)
if result.returncode:
    raise SystemExit('Scoped deployment status failed; no credentials printed.')
print(result.stdout.decode(), end='')
