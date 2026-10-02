# VPS port allocation — Rhythm Dock

Audited 2026-10-02 against the supplied `SysArch_Export_2026-10-02.md`, live
TCP/UDP listeners, enabled and readable inactive Nginx/systemd configuration,
and readable production/staging Compose files on `amirpark_vps`.

The export stops after port 8082 and concatenates several multi-port entries
(for example Lyrion's `348390009090`). It is an inventory, not a complete
allocation policy. The live audit supplies the missing app ranges.

## Observed numbering pattern

| Range | Observed use | Examples |
|---|---|---|
| 80 / 443 | Shared public Nginx ingress | All proxied domains |
| 81xx | Production native/web app upstreams | ParkIndex 8100, CompFinder 8101, ProxyPark 8102, ChatBotPark 8103, noUP 8104, multiphaseflow 8105, monitor 8107, FileBrowser 8108, AutoUploader 8110, Raaido 8141 |
| 82xx | Staging and additional native app allocations | 8200, IdeaLab 8211–8213, PolyTalk 8214–8215, Namaa 8216, staging AutoUploader 8220, staging Raaido 8241 |
| 83xx | Docker web upstreams | Overleaf 8300, Gitea 8301, Mastodon 8302–8303, Movie 8304, Film 8305, RocketChat 8306; meeting services 8320–8321 |
| Other service ports | Existing protocol/infrastructure allocations | SSH 22, mail ports, database/cache ports, TURN, mailcow 8080/8443, miniapps 8081/8082, vertical agent 12731/12732, legacy Lyrion 9000/9090 |

These are observed conventions with exceptions, not a claim that every app
already follows one strict production/staging rule. In particular, 8304 and
8305 remain reserved by proxies even when their services are stopped. Port 8443
belongs to mailcow; a general `84xx = Docker staging` rule was not established.

## Rhythm Dock allocation

| Component | Allocation | Role |
|---|---|---|
| Current native production deployment | `127.0.0.1:8111` | Next free ordinary production web slot after 8110 |
| REST queue/room API, WebSocket, audio relay, guest import | Same `8111` listener | Routes in the same Node process |
| Telegram bot polling | No inbound listener | Outbound HTTPS to Telegram on remote TCP 443; local source ports are OS assigned |
| Public browser/desktop connection | `music.alibadiee.ir:443` | Shared Nginx/CDN ingress; clients keep the same URL |
| Alternate Docker deployment template | `127.0.0.1:8307` host → `8420` container | Next free Docker web slot after 8306; optional, not started on this VPS |

Both candidate host ports passed bind checks and had no references in the
readable proxy/unit/Compose files. Docker daemon inspection needs interactive
sudo on this host. The root migration rechecks all running/stopped container
bindings for the actual native target 8111 before writing anything. Before
activating the optional Docker alternative, separately check all container
bindings for 8307. Use one deployment mode for the room/bot process.

`8420` remains a valid internal container/development port; separate containers
have separate network namespaces. It will no longer be Rhythm Dock's native
production host listener after migration. No additional bot port, database,
Redis, firewall opening or Docker service is needed for the existing queue/bot.

## Apply the scoped migration

The currently running installation used `127.0.0.1:8420` when this migration was
prepared. Apply from the SSH terminal:

```bash
sudo python3 /opt/prod/rythm_dock/server/deploy/align-vps-ports.py --apply
```

The helper checks listener ownership, inactive unit/proxy reservations, all
container port bindings, the exact project unit and the music-only proxy. It
backs up the private configuration, proxy and room snapshot under the project,
preserves file permissions/ownership, changes only `PORT` and that upstream,
restarts only `rythm-dock.service`, then reloads Nginx. Failed readiness restores
the prior own configuration. Other Nginx file hashes must remain identical.

The existing domain-specific proxy filename is retained; its contents now
belong only to the authorized music domain. Other apps, service names, Docker
maps, firewall rules and database/cache ports are outside this migration.

Regression checks:

```powershell
python server/test/port-alignment.test.py
ssh amirpark_vps 'python3 /opt/prod/rythm_dock/server/test/port-alignment.test.py'
```

Seven VPS tests cover unchanged secrets/state paths, unknown/duplicate configuration
rejection, domain/upstream isolation, idempotent planning, private file mode/owner
preservation, symlink rejection and rollback after failed readiness. Three POSIX
file tests skip on Windows.
The read-only VPS preflight and activation shell syntax check also passed.

## Live migration acceptance

Applied **2026-10-02 14:29 UTC**. The operator's root preflight checked all running
and stopped container bindings, then moved only Rhythm Dock to 8111. All other
Nginx file hashes stayed unchanged. Private rollback backup:
`/opt/prod/rythm_dock/backups/port-alignment-20261002T142906Z-3934022`.

After migration, public HTTPS/WSS passed: create authorization, host plus two
controllers, identical queue/playback snapshots, both-friend queue intents,
password-protected byte-exact range relay, first/next/end guest imports and
private acknowledgements, listener permissions, reconnect, real Telegram Bot
API identity and authenticated pairing-code issuance. Actual Windows room
clients also passed shared queue/control, relay and automatic reconnect.
The public domain stayed the same; client URL configuration needs no change.
Earlier real Telegram attachment/link delivery remains recorded in
`VPS-DEPLOYMENT.md`; changing the port did not change that intake code. Pair a
new chat code after the migration's service restart.
