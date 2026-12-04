# Cloud library and shared listening

Updated 2026-11-04. This is the development plan for the requested cloud option:
send music from Telegram or upload it, invite friends, contribute to one queue,
and keep listening without keeping a desktop host online.

## Verified starting point

The latest remote source (`490cca2`) is the implementation baseline. The merge
keeps prior local commits in history but takes the remote source tree. Historical
checked tasks do not prove that the current source or deployment contains them.

The existing room service already supports desktop-hosted audio, a shared queue,
first/next/end contributions, controller/listener roles, HTTP byte ranges,
clock synchronization, reconnect, optional durable room snapshots, temporary
browser/desktop uploads and paired Telegram intake. Public protocol checks passed
on 2026-11-04; see [the deployment record](VPS-DEPLOYMENT.md).

The server currently forwards control intents to a desktop host and relays that
host's files. Pending uploads are temporary and disappear on restart. Persisting
a queue does not persist its audio. Telegram pairing needs a live host and expires
on restart. These are the main gaps between today's rooms and a cloud library.

The offline PWA has separate, implemented local-import/playback work through
Phase 6. Its phone acceptance is still open; rooms and Telegram were deliberately
deferred from that first release. Preserve that local experience and add cloud
as an explicit online mode. See [the PWA plan](../Rhythm%20Dock/docs/offline-pwa-plan.md)
and [Phase 6 evidence](../Rhythm%20Dock/docs/offline-pwa-phase-6.md).

## Product flow

1. An owner creates a private cloud room and invites friends with revocable access.
2. Friends add an uploaded file, a paired Telegram attachment, an existing cloud
   track or a supported direct HTTPS source. Each submission shows its progress,
   contributor, chosen queue placement and a useful failure/retry message.
3. Validated audio becomes a durable cloud-library item. Upload acceptance and
   playback readiness are separate states; queue only playable items by default.
4. Everyone sees the same queue and current song. Authorized friends can add,
   move, remove, play, pause, seek and skip; owners can restrict control.
5. The VPS owns the playback timeline and serves audio directly. Disconnecting
   the room creator does not end the room. Individual volume stays local.
6. Rejoining restores a current snapshot. Downloading for offline listening is
   a deliberate, optional action with a visible storage/remove control.

## Architecture decisions for implementation

Keep two explicit room modes: existing **desktop relay** and new **cloud**.
Do not silently move a user's local library to the server. Start cloud mode
with private VPS filesystem storage and a transactional catalog; keep a storage
interface so an S3-compatible backend can be added when capacity justifies it.
Do not put music in the web document root or serve arbitrary paths.

Cloud rooms need server-owned transport and queue operations, rather than a
fake connected desktop host. Represent queue entries with independent IDs so
the same song can appear twice. Keep track IDs, queue-entry IDs and submission
IDs distinct. Persist queue revisions and deduplicate retried operations.
Apply concurrent edits transactionally and broadcast the committed revision;
on a gap, clients request a new snapshot rather than guessing the order.

The playback record contains current queue-entry ID, anchored position,
server timestamp, playing/paused state, rate and revision. Use a monotonic clock
for in-process scheduling and persist a restart-safe snapshot. Start paused
after restart. Server scheduling advances tracks independently of browser timers;
keep repeat/end-of-queue behavior explicit. Clients synchronize against server
time and compensate drift within measured limits. Buffering, mobile autoplay,
Bluetooth latency and background suspension must remain visible constraints.

Keep original bytes plus validated metadata/checksum and optional normalized
playback derivatives. Probe formats before marking ready; metadata/file extensions
alone are not validation. Use bounded workers for probing/transcoding and atomic
file finalization. Model submissions as pending/downloading/processing/ready/failed/
cancelled, with a durable ledger and cleanup of abandoned partial files.

Use private owner/member credentials and per-room grants for cloud media,
including Range/HEAD requests. A room code locates a room; cloud mode should
require an invite/password or membership authorization. Do not treat possession
of a track URL or an old upload token as indefinite access. Revoke removed
members and pairings. Keep credentials out of URLs/logs where practical and
prevent shared-cache leakage of private streams.

## Delivery plan and acceptance gates

### C0 — Existing service and deployment baseline

- [x] Resolve the merge in favor of the remote and pull again.
- [x] Run the final remote app/server test suite, including database migrations.
- [x] Verify the existing VPS, non-secret configuration, persistent storage,
  public HTTPS/WSS, byte-range relay, roles, upload placement and reconnect.
- [x] Verify the configured Telegram Bot API and pairing-code issuance.
- [x] Refresh the existing service from the remote baseline plus authenticated
  owner-close/acceptance tooling; retain source/config/state backups and verify
  the independent PWA route. Deployed revision: `232a92f`.
- [ ] Complete a two-person listening session on separate networks, with actual
  Telegram messages and browser/desktop contributions. Protocol checks alone
  do not prove audible synchronization.

### C1 — Durable private cloud library

- [ ] Add versioned catalog/storage migrations, owners/room grants and quotas.
- [ ] Add an authenticated browser/desktop file-upload flow with progress,
  cancellation, duplicate detection, bounded upload concurrency and resumable
  transfer where needed. Enforce per-file, per-room and global storage limits.
- [ ] Validate/probe media, atomically commit bytes and metadata, and expose
  processing/readiness status. Bound worker CPU, memory, runtime and output size.
- [ ] Serve authorized cloud audio directly with correct MIME type, HEAD and
  bounded Range requests; test deleted tracks, invalid ranges and revoked access.
- [ ] Back up catalog and media consistently; rehearse restore, disk-full and
  interrupted-upload recovery. A metadata-only backup is not a music backup.

Exit: uploaded bytes remain playable after a service restart with all desktop
hosts offline; cross-room access and stale/revoked grants fail.

### C2 — Always-available room queue and playback

- [ ] Add explicit cloud room creation and server-owned transport transitions.
- [ ] Add transactional first/next/end, move/remove/clear, repeated-track entries,
  expected revisions and idempotency keys. Define remove-current and simultaneous
  skip/edit behavior and preserve contributor attribution.
- [ ] Persist queue/timeline; advance, repeat, pause, seek and skip on the server.
  Publish playback snapshots and synchronize newly joined/reconnected listeners.
- [ ] Add owner/controller/listener permissions, revocable invites, member removal
  and clear empty-room behavior. Pause when empty initially; retain the queue.
- [ ] Measure drift after joins, seeks, track changes and network recovery; start
  with a provisional target of <=150 ms median and <=300 ms p95 on good networks,
  reported separately from hardware output latency. Treat this as an acceptance
  target, not a current guarantee.

Exit: two friends contribute and control one queue, hear track transitions, and
continue after the creator disconnects. Restart restores a paused, coherent room.

### C3 — Durable Telegram and other intake

- [ ] Route paired Telegram attachments and direct HTTPS audio into C1's durable
  submission flow, then C2's queue. Keep pairing/revocation room-scoped and private.
- [ ] Persist permitted chat bindings and a submission ledger with unique update
  IDs. Retries must not add the same submission twice; report completion only
  after durable commit. Recover interrupted downloads after process failure.
- [ ] Add API/body deadlines, bounded retries and progress; explain attachment
  size limits and provide browser upload as an alternative for larger files.
  Recheck current Telegram limits against official documentation during coding.
- [ ] For remote links, validate DNS/IP and every redirect, block private/local
  destinations and embedded credentials, cap bytes/time/playlist expansion and
  define supported formats. Treat provider page links as separate integrations.
- [ ] Test actual pairing, audio/document uploads, first/next/end, retry, restart
  and `/unpair` revocation with the real bot. Do not run competing pollers/webhooks.

Exit: an authorized friend submits from Telegram while every desktop host is
offline, receives an accurate result, and both listeners can play the stored song.

### C4 — Desktop and PWA experience

- [ ] Add clear Local / Desktop room / Cloud room choices and capability discovery.
- [ ] Add cloud library browsing, upload/progress/retry, shared queue, invite/join,
  role management, now-playing, contributor labels and connection/sync status.
- [ ] Integrate the existing phone room client first; add the offline PWA adapter
  without changing its local-import ownership model or service-worker scope.
- [ ] Keep authenticated cloud responses out of generic shell caches. Offer
  explicit offline download and versioned availability states, then reconcile
  online queues when reconnecting. Never upload local audio automatically.
- [ ] Test Android Chrome tab and installed PWA, screen lock, call interruptions,
  headset controls, cellular/Wi-Fi changes, and autoplay recovery. A service
  worker cannot promise native background-audio behavior.

Exit: the complete invite/upload/queue/listen flow works on desktop and the target
phone, and existing local offline playback still works without the server.

### C5 — Private beta operations

- [ ] Stage the cloud service behind a feature flag with a scoped rollback and
  schema compatibility plan. Preserve current desktop rooms and static PWA routes.
- [ ] Monitor storage, queue delay, ingest failures, active listeners, stream
  bandwidth, synchronization and bot polling without private tags/tokens in logs.
- [ ] Add abuse/rate controls, retention/delete policy, tested backups, restore
  drills and disk/bandwidth alerts. Budget egress against measured listener usage.
- [ ] Verify process/VPS restarts, exhausted storage, expired sessions, malformed
  media, simultaneous edits, slow clients and failed external downloads.

Release gate: real friends pass the full flow, recovery is rehearsed, resource
limits are measured and the product accurately explains phone/browser limits.

## Priority

Implement C1 and C2 together as the first cloud milestone, then Telegram C3 and
client integration C4. Keep the offline PWA's original first-release acceptance
separate. Accounts across devices, public discovery, voting, chat, reactions,
recommendation sharing and external object storage can follow the private beta;
they are not prerequisites for friends sharing a reliable queue.
