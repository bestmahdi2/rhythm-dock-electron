# Current VPS deployment

Verified 2026-11-04. This describes the existing room service, not completed
always-on cloud storage. See [the cloud development plan](CLOUD-SHARED-LISTENING.md).

| Item | Verified value |
|---|---|
| Public rooms | `https://music.alibadiee.ir` |
| SSH alias | `amirpark_vps` |
| Project | `/opt/prod/rythm_dock` |
| Source | `/opt/prod/rythm_dock/server` |
| Unit | `rythm-dock.service`, running as `parez`, enabled at boot |
| Listener | `127.0.0.1:8127` — preserve this existing allocation |
| Node | `v22.23.4` |
| Private configuration | `/opt/prod/rythm_dock/.env`, mode `0600` |
| Room state | `/opt/prod/rythm_dock/state/rooms.json`, seven-day retention |
| Telegram offset | `/opt/prod/rythm_dock/state/telegram-offset.json` |
| State directory | Mode `0700` |
| Bot | `https://t.me/rhythemmusicbot` |
| Separate offline PWA | `https://music.alibadiee.ir/rhythm-web/` |
| Deployed source | `232a92f785dd06808816820ff4b8206c12a4fda3` |
| Release backup | `/opt/prod/rythm_dock/backups/20261104T112523Z-232a92f7` |

The remote-based refresh completed on 2026-11-04. All 49 server checks passed
on the VPS, followed by the public acceptance checks below. The small owner-only
room-close endpoint was added after the incoming source proved to lack it; it
also accepts saved hashed host credentials. Bot API acceptance uses at most three
attempts for transient Telegram connectivity failures. Earlier activation failures
exercised source rollback successfully. Configuration, port and Nginx were preserved.

After cleanup/restart, local and public health both reported zero rooms/members,
persistence enabled and healthy storage; the offline PWA route returned HTTP 200.
The one synthetic room left by the first rollback was removed by its exact code,
creation time and synthetic track IDs, with a private pre-cleanup snapshot retained.

The service and public persistent-storage health passed. The pre-refresh deployed
build also reported Telegram enabled, polling and connected with healthy offset
storage. The incoming source has a smaller health response; absence of Telegram
fields is not proof that polling stopped. Public authenticated pairing additionally
checks that the real Bot API responds.

## Use it now

In desktop **Settings → Sharing**, set the server to `https://music.alibadiee.ir`.
Use the private room creation secret from the VPS configuration; never send it to
friends. Choose a separate room password, start a room, then share its join link.
Friends use the root browser client or join through the desktop app. Enable
controller access for friends who should contribute and manage the queue.

An owner can obtain the create secret privately over SSH. This PowerShell command
copies it to the clipboard without displaying it (do not paste it in chat):

```powershell
(ssh amirpark_vps "sed -n 's/^CREATE_SECRET=//p' /opt/prod/rythm_dock/.env").Trim() | Set-Clipboard
```

Choose **Pair Telegram chat**, open the bot and send `/pair CODE`. Send a supported
audio attachment (current code caps Telegram intake at 20 MB), or a direct HTTPS
audio/playlist link. Use `/first` or `/next` in the same message/caption for queue
placement; otherwise it appends. Browser/desktop uploads are capped at 30 MB.
The host must stay online. After a server restart, reconnect/resume the desktop
room and pair Telegram again. Cloud mode will remove that desktop dependency.

## Verify or refresh

```powershell
ssh amirpark_vps "systemctl is-active rythm-dock.service"
ssh amirpark_vps "curl -fsS http://127.0.0.1:8127/healthz"
ssh amirpark_vps "curl -fsS https://music.alibadiee.ir/healthz"
```

From a reviewed checkout, `python tools/deploy-rhythm-vps.py` stages only this
service, copies installed server dependencies, runs isolated server tests with bot
and production snapshot paths disabled, backs up source/config/state, switches
source, restarts only this unit and runs public acceptance. Failure during
activation restores the previous source. Private configuration/state remain at
their existing paths. The script does not change Nginx, ports, the static PWA,
firewall, packages or other services. Telegram pairings and unimported temporary
uploads are lost on restart; plan refreshes between listening sessions.

The public verifier can also run independently on the VPS:

```bash
cd /opt/prod/rythm_dock/server
node --env-file=/opt/prod/rythm_dock/.env deploy/verify-public.js
```

It creates one password-protected test room, uses synthetic WAV bytes, checks
HTTPS/WSS, two-controller queue/state fan-out, first/next/end uploads, private
retrieval/acknowledgement, exact range bytes, listener restrictions, Telegram
pairing-code issuance and reconnect, then removes its room. No private bot
messages or user songs are sent. This does not certify audible synchronization,
actual Telegram attachment delivery, phone screen-lock playback or cloud mode.

The latest remote source is authoritative for this refresh. Older deployments may
contain changes absent from that source; preserve the source backup instead of
silently mixing them back in. Record each deployed revision in `server/deployment.json`.
