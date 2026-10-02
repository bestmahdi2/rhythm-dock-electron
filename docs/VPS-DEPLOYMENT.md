# Rhythm Dock deployment

## Live installation — 2026-10-02

| Item | Value |
|---|---|
| Public server | `https://music.alibadiee.ir` |
| SSH alias | `amirpark_vps` |
| Project directory | `/opt/prod/rythm_dock` |
| Source | `/opt/prod/rythm_dock/server` |
| Service | `rythm-dock.service`, enabled at boot, running as `parez` |
| Listener | `127.0.0.1:8111` |
| Configuration | `/opt/prod/rythm_dock/.env`, mode `0600` |
| Room snapshots | `/opt/prod/rythm_dock/state/rooms.json`, seven-day retention |
| Telegram offset | `/opt/prod/rythm_dock/state/telegram-offset.json` |
| State and temporary directories | Project-local, mode `0700` |
| Limits | 512 MB memory, 64 tasks, 50 rooms |
| Telegram bot | `https://t.me/rhythemmusicbot` |

The [port allocation audit](VPS-PORTS.md) moved this native deployment from 8420
to 8111, matching the production web range, at 14:29 UTC on 2026-10-02. Deployment
templates now use native 8111 or optional Docker host 8307; Docker keeps its
internal 8420. Public HTTPS/WSS, Windows queue/relay/reconnect and Telegram Bot
API/pairing readiness passed again after migration. Telegram polling shares the
queue server process and opens no separate inbound listener. The migration
preserved all other Nginx file hashes and retained its private rollback backup.

The existing CDN provides verified public HTTPS. The music domain keeps its
existing self-signed origin certificate and HTTP/HTTPS origin listeners, which
also supports a CDN using HTTP upstream. Origin certificate verification is not
claimed; changing CDN TLS policy or replacing that certificate is separate work.
The proxy forwards WebSocket upgrades and byte ranges and disables buffering and
response caching. Public WSS and range requests passed acceptance.

Only `/etc/nginx/sites-available/Prod__DK__Lyrion.nginx` was replaced. Its existing
enabled symlink was retained. The prior Lyrion service/container was left running.
The installer backs up this proxy and verifies hashes of all other Nginx files.
It creates only Rhythm Dock's systemd unit and enablement link; it does not install
system packages, change firewall rules, edit global Nginx settings, or restart other
platforms. Reloading Nginx applies the domain replacement gracefully.

Successful activation backup:
`/opt/prod/rythm_dock/backups/20261002T112158Z-2920346`.
The first activation rolled back because old Nginx workers briefly returned the
old upstream's 404 after reload. The installer now waits for valid proxy health.
Existing warnings about other domains' listen protocol options were left unchanged.

## Use the desktop app

1. Open **Settings → Sharing** and enter `https://music.alibadiee.ir`.
2. Copy the private room creation secret to the Windows clipboard without printing
   it in the terminal:

   ```powershell
   (ssh amirpark_vps "sed -n 's/^CREATE_SECRET=//p' /opt/prod/rythm_dock/.env").Trim() | Set-Clipboard
   ```

3. Paste it into **Create secret**. Choose a separate room password if desired,
   then start the room. Friends need the room code/password, not the create secret.
4. Share the room link. Friends can use a phone browser or desktop app.
5. Keep the host computer online: it supplies the audio and applies queue changes.

For Telegram, choose **Pair Telegram chat**, open the bot and send `/pair CODE`.
Send audio up to 20 MB or a direct public HTTPS audio/playlist link. Add `/next` or
`/first` to the audio caption or before the link in the same message. The default
position is the end. `/unpair` revokes chat access. `/start` and `/help` explain setup.
Bare `/next` and `/first` explain how to submit the song; they do not change the
position of a future message. YouTube/Spotify page URLs require their separate
provider integrations.

Bot setup verifies the supplied identity, refuses to replace an existing webhook,
and registers six private-chat commands and descriptions using the
[Telegram Bot API](https://core.telegram.org/bots/api#setmycommands).
It does not launch a second poller. Credentials are sent over SSH stdin and are
excluded from source, arguments and terminal output.

After a service restart, saved rooms restore paused. Desktop clients reconnect
and can reclaim the saved host. Chat pairing and pending guest uploads are
temporary; create a new Telegram pairing after restarting. Offset persistence
reduces repeated updates but cannot guarantee exactly-once delivery after a crash.

## Checks

```powershell
ssh amirpark_vps "systemctl is-active rythm-dock.service"
ssh amirpark_vps "curl -fsS https://music.alibadiee.ir/healthz"
ssh amirpark_vps "journalctl -q -u rythm-dock.service -n 30 --no-pager"
```

`ok`, `persistenceEnabled`, and `storageHealthy` describe the room service.
The updated health response also has `telegram.enabled`, `telegram.polling`,
`telegram.connected`, `telegram.downloading` and `telegram.storageHealthy`.
Connected means a successful poll within 90 seconds or an active download with
recent progress, without a subsequent polling failure; an unhealthy bot does not
stop shared rooms. These fields contain no token, chat identity or song metadata.
The VPS has intermittently failed outbound Telegram requests; the poller retries.
Successful `getMe` does not prove uninterrupted polling or actual chat delivery.
API calls now retry at most once, with 15-second attempt deadlines (45 seconds for
long polling). Audio streams have a five-minute total deadline, a one-minute idle
timeout after headers, and a running 20 MB size limit. Aborting
polling cancels its active request without retrying. Error logs omit token URLs.
Attachment download/delivery and link delivery have generic progress logs; they
contain no song names or chat IDs. The bot checks for an online host before
downloading an attachment.

Locked server dependencies and isolated server tests passed on the VPS. Actual
public acceptance passed HTTPS/WSS, unauthorized-create rejection, a host plus two
controllers, identical queues, control routing, password-protected byte-exact WAV
relay, first/next/end guest uploads, private retrieval/acknowledgement, listener
permissions, reconnect, real Bot API identity and pairing-code issuance.
Actual Windows `RoomClient` instances also passed public relay and host/friend
reconnect. These tests do not establish audible synchronization on two networks.
The main-process client now emits an application keepalive every 20 seconds even
while playback is paused, and preserves retries after a slow reconnect handshake.
Real-socket tests cover keepalive traffic, a ten-second delayed welcome, successful
subsequent reconnect and fatal-authentication retry termination.

Reproduce public protocol acceptance without printing credentials:

```powershell
ssh amirpark_vps "cd /opt/prod/rythm_dock/server && node --env-file=/opt/prod/rythm_dock/.env deploy/verify-live.js"
python tools/verify-desktop-vps.py
```

These create and delete only their own password-protected fixture rooms.
`DELETE /api/rooms/:code` requires the room's host token, including after a snapshot
restore. This is distinct from leaving a room, which retains its durable snapshot.
Restored host-token authentication is also covered for Telegram pairing and
guest-file retrieval/acknowledgement in the actual server-process restart test.

Interactive checks:

```powershell
python tools/verify-desktop-vps.py --telegram
python tools/verify-desktop-vps.py --restart
python tools/verify-desktop-vps.py --restart-auto
```

Telegram mode prints a fresh ten-minute pairing code and a temporary silent-WAV
link; send a small audio attachment with `/next`, then the link with `/first`.
It waits up to fifteen minutes, verifies delivery through the real desktop client,
publishes both additions to listeners, checks original relay bytes, and cleans up
its room/files. The expired first window did not verify attachment/link delivery.

If a Windows background test session goes offline during human interaction, use
`python tools/start-vps-telegram-acceptance.py`. It copies only the actual room-client,
remote-cache and acceptance script into the project's deployment directory and
starts a temporary independent VPS process; it does not start another Telegram
poller. Read its private `server/deploy/acceptance/telegram-test.log` for the fresh
pairing code and results. Its host and two listeners use the public HTTPS/WSS route.
The process has a fifteen-minute delivery window and cleans up its room/local imports.
After it exits, remove only the silent-WAV path recorded in
`server/deploy/acceptance/telegram-test-fixture.txt`. Real Telegram pairing was
confirmed by the user; missing submissions in earlier windows correctly reported
that those temporary hosts were offline. A real HTTPS Telegram link was imported
through the remote cache and published to the shared queue. The forwarded audio
hit the previous 45-second deadline; the streaming repair passed VPS tests and
was activated through a verified restart of only Rhythm Dock. The next real
Telegram download succeeded in about 87 seconds, but the acceptance host's
20-second retrieval deadline expired at the public proxy. Large attachment
retrieval in the verifier now allows five minutes; small protocol requests retain
their 20-second deadline. The subsequent real run passed attachment retrieval and
acknowledgement, HTTPS-link cache import, attachment end/link first placement,
publication to both friends' shared queue and original-byte relay. The user also
confirmed the bot's “The host imported your song” reply. This independent host
runs the actual desktop room-client/cache modules on Linux; actual Windows clients
passed the separate public relay/reconnect/restart checks above. Installed-app
interaction and audible listening on separate devices remain human acceptance.
Real `/unpair` acceptance remains unchecked. The final fixture room, its pending
upload and local imports were removed; the service stayed healthy with zero test
rooms/members. The public silent-WAV fixture was removed after process exit.

Restart mode waits up to five minutes for an operator to run
`sudo systemctl restart rythm-dock.service`, then verifies preserved queue, paused
restore, all-client reconnect, HTTP host authentication and relay.
The scoped `restart-acceptance.sh` additionally backs up state and removes only
the exact expired `AUQMA2` fixture identified by name and creation timestamp. It
preserves every other room, including the fresh restart fixture.

The first manual timed restart window did not complete its client acceptance;
automatic recovery subsequently passed against the actual deployed systemd unit.
`--restart-auto` verifies the SSH account owns the main process, its cwd is exactly
the project server directory, its arguments are the expected Node entry point,
the queue has reached durable storage, and the unit uses `Restart=on-failure`.
It signals only that process to test crash recovery. All three actual desktop
clients reconnected, the queue and paused welcome returned, restored HTTP host
authorization and byte relay passed, and its own fixture room was removed.
This check briefly interrupts this service; run it during an agreed test window.

## Deploy and recover

The SSH account requires interactive sudo; noninteractive `sudo -n` fails.
The operator created the project directory and ran activation from their SSH
terminal. Code/config staging and all non-root tests were performed automatically.

```bash
sudo install -d -o parez -g parez -m 0750 /opt/prod/rythm_dock
```

Then, from the Windows checkout:

```powershell
python tools/stage-rhythm-vps.py
```

The first-install tool prompts for the token with hidden input, generates a random
create secret on the VPS, uses `npm ci --ignore-scripts`, runs tests with live
credentials disabled, and configures the verified bot. It refuses to overwrite an
existing installation. `--refresh` is for pre-activation staging only and preserves
credentials/state; it refuses to refresh a running service.

Activate in the operator's SSH terminal:

```bash
sudo bash /opt/prod/rythm_dock/server/deploy/activate-vps.sh
```

The script refuses an occupied port belonging to another service, an unrelated
unit name, or a proxy containing any other domain. On activation failure, it
restores only its prior proxy/unit and service state. Backups stay under the project.
Do not rerun activation as a source rollback: its backup covers proxy/unit files,
not an older application release. Preserve a source release before later upgrades.
Keep `.env` and `state` outside any source replacement. Crash collection remains
disabled by default.
