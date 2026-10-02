# Rhythm Dock — prioritized task checklist

Updated **2026-10-02** after the source audit, local implementation/tests and scoped VPS deployment. This is the single backlog for the original requests, follow-ups, and unfinished roadmap phases.

**Checkbox meaning:** `[x]` = implemented within the stated scope, or a requested investigation has a recorded decision; `[ ]` = work remains. Acceptance tasks are separate so a working feature can be checked without pretending it was deployed or heard on every device. Room-server and Telegram configuration are now provisioned; remaining live/API/human checks stay explicit below. This pass covers Phase 9 and feasible work through Phase 16. Open implementation tasks explicitly say what still needs code. See [later-phase setup and limits](docs/LATER-PHASES.md).

## P0 — shared listening and data safety

- [x] Host-authoritative shared queue; authorized guests add at top/next/end, remove, reorder, and see the same queue. Persistent library catalog uses opaque IDs rather than exposing host paths. Exact local queue order is saved and restored, including shuffle order and an empty queue. Fixed first-song insertion into an empty queue.
- [x] Both friends contribute local audio. Authorized uploads are capped at 30 MB, retrieved only by the host, imported into stable app data, and acknowledged. Repeated retrieval can reuse an identical imported file; changing rooms during import cannot add it to the new room.
- [x] Desktop room reconnect, fresh welcome snapshots, host queue/settings/lyrics republishing, old-socket isolation, failed-login rejection, and connection timeout. An actual loopback server with a host and two desktop clients passes catalog, audio-byte relay, queue fan-out, and host/guest reconnect checks.
- [x] Automatic desktop reconnect continues after a slow handshake timeout; initial joins stay bounded and fatal authentication still stops retries. A real-socket regression intentionally withholds a welcome for ten seconds before allowing the next attempt. This fixes a gap discovered during public acceptance.
- [x] Main-process application keepalives every 20 seconds keep paused shared sessions active through CDNs. The real-socket regression verifies keepalive traffic and lifecycle cleanup.
- [x] Telegram private-chat pairing, supported attachments, HTTPS audio/playlist links, top/next/end placement, duplicate update suppression, and optional persisted polling offset. Mocked Bot API tests pass. Pairing code possession authorizes the private chat; `/unpair` revokes it. Pairings must be recreated after a server restart.
- [x] Stable data paths, additive schema migrations through v15, pre-migration backups, library export/merge restore, and paused session restoration. Fixed startup ordering so a newly created settings file cannot block legacy settings migration. Tests preserve lyrics, playlists, ratings, book positions, discovery preferences, measured loudness, smart playlists, history and bookmarks.
- [x] Bounded local diagnostics with predefined fields, export action, and one automatic renderer-crash recovery. Queue restores paused. URLs, file paths, and credential fields are excluded from diagnostic records. Crash uploading is disabled by default and requires explicit opt-in plus an endpoint.
- [x] Repeatable local tests for critical database, renderer, media, room, Telegram, cache, and output paths.

### Deferred setup and real-world acceptance — highest priority when access is ready

- [x] Deploy the room server at `/opt/prod/rythm_dock` using `amirpark_vps`, private `CREATE_SECRET`, persistent room snapshots and `rythm-dock.service`. Public `https://music.alibadiee.ir` HTTPS/WSS, room passwords, two-controller queue/control fan-out, range relay, guest uploads/acknowledgement, permissions and reconnect passed. Actual Windows desktop room clients passed public relay and reconnect. Only the authorized music-domain proxy was replaced; all other Nginx file hashes stayed unchanged. See `docs/VPS-DEPLOYMENT.md`.
- [x] Audit the supplied port export and live allocations; align deployment templates with native production 8111 and optional Docker host 8307 (internal 8420). Bot polling, queue API, WebSocket and relay use one process; no extra bot listener is needed. Seven VPS port-planning/private-file/rollback tests and read-only preflight pass. See `docs/VPS-PORTS.md`.
- [x] Apply the scoped live port migration from 8420 to 8111. Root preflight checked all running/stopped container bindings; all other Nginx files stayed unchanged. Public HTTPS/WSS shared queues, private range relay, first/next/end imports, permissions, reconnect and real Telegram Bot API/pairing passed afterward. Actual Windows room clients passed queue/control/relay/reconnect. Credentials and durable room paths were preserved; pair Telegram again after the restart.
- [ ] Verify two friends on separate networks hear synchronized playback and can both add songs using the installed app/phone. Public protocol and byte checks do not establish human listening acceptance.
- [x] Configure the real `rhythemmusicbot`, private `TELEGRAM_BOT_TOKEN`, project-local `TELEGRAM_STATE_FILE`, six private-chat commands and bot descriptions. Live Bot API identity, absence of a webhook and authenticated pairing-code issuance passed. Offset storage is mode `0600`; `/start`/`/help` and bare queue-command guidance are implemented.
- [x] Actual private Telegram chat pairing confirmed by the bot's reply. Live acceptance exposed API/body waits; requests now have deadlines, bounded API retries, early offline-host feedback, and safe delivery-stage logs. Audio streams allow five minutes total and stop after one minute without body progress, with a running 20 MB cap. Tests cover progressing/stalled response bodies, transient failure retry and polling cancellation; VPS tests and scoped restart passed.
- [x] Actual Telegram HTTPS audio link reached the host, downloaded through the real remote cache and was published into the shared queue. The independent acceptance host uses the actual room-client/cache code over public HTTPS/WSS.
- [x] Actual forwarded Telegram audio downloaded, was retrieved and acknowledged by the host, and joined both friends' shared queue alongside the HTTPS link. End placement for the attachment and first placement for the link passed, with original-byte relay checks. The independent VPS test runs the actual room-client/cache code over public HTTPS/WSS; the user also confirmed “The host imported your song.” Re-pairing after the scoped service restart passed.
- [ ] Accept `/unpair` revocation in the real Telegram chat. Automated revocation is implemented; this human check remains open. The VPS has intermittent outbound Telegram fetch failures and real large-file transfers can take minutes. A crash between delivery and saving the offset can repeat an update; delivery is not exactly once.
- [ ] Accept a real old-to-new Windows installer upgrade with settings/library/lyrics and backup restore. Automated legacy import/reopen is complete. Keep auto-update blocked until this installer check passes.
- [ ] Listen through speakers plus headphones/earbuds, align delays, then add more outputs if available. A phone counts as a room listener unless Windows exposes it as an audio output. The 2026-09-24 two-output smoke pass remains recorded; the latest run exposed only Realtek speakers and skipped the real extra-output route.
- [ ] Check earbud disconnect on hardware. Removing an earbud from the ear while it stays connected requires device-specific wear detection; the implemented watcher reacts to output disappearance/default changes, not physical wear sensors.
- [ ] Accept vertical/docked layouts, hover/drag, monitor removal, A–B colors, Windows thumbnail/tray/file icons, lyric wrapping/fast skips, timer notification, and startup sound by using the packaged app. Automated geometry, control lock, transport and replay checks pass.
- [ ] Accept speed/pitch sound quality, audible gapless/crossfade boundaries, measured loudness, and Bluetooth latency by listening. HTML media prebuffer reuse is tested; sample-exact native output is not claimed.

## Completed local work before Phase 9

### Phases 1–6 — foundations and original 26 requests

- [x] #1 Distinct MP3/filetype icons, deterministic icon generation, Windows/macOS/Linux packaging definitions and build workflows. Cross-platform installer execution remains acceptance work.
- [x] #2 Tag-first artist/title inference plus filename, folder and sibling evidence.
- [x] #3 Pause when an active/default/extra output disconnects; ignore removal of an unused device. Device watcher tests include default alias changes.
- [x] #4 Theme-aware Windows thumbnail icons and current-color in-app SVG buttons. Phase 10 includes selectable name/logo concepts; choosing a new packaged identity remains a release decision.
- [x] #5 Tray minimize/restore, configurable global shortcuts, and failure reporting for shortcuts owned by another app.
- [x] #6 Async track/lyric guards discard results from skipped tracks.
- [x] #7 Keep the database/settings on updates; tested legacy import, schema migration, backup and reopen.
- [x] #8 Recursive subfolder scanning and artist/library search.
- [x] #9–10 Active lyric font fitting and separate lyric/control layout.
- [x] #11/#21 End state returns transport to play; replay rewinds; lyrics reset. Real renderer audio-fixture tests pass.
- [x] #12 Readable vertical player (220px), wider vertical Playlist/Settings panels (340px), layout restoration and wall anchoring.
- [x] #13 File actions: reveal/open file/folder; copy filename, title/artist, absolute file path and folder path; delete to trash; persistent folder exclusion; playlist show/hide and named-list management. “File Path” is already the full absolute path.
- [x] #14 Player/Playlist/Settings tabs with three bottom dots; tags remain a separate file action returning to the previous tab.
- [x] #15 Persian/English/French/Arabic translation selection, button, cache and RTL presentation. Live provider acceptance remains deferred.
- [x] #16 Artist search and play-all; #17 liked-song queue.
- [x] #18 Streaming local-file startup. A sparse 159 MB, one-hour WAV became ready in 21–42 ms in Electron. Direct HTTPS file playback also starts progressively: the real fixture began after 6% arrived. Downloads into shared/local queues still finish their bounded cache import first.
- [x] #19/#23 Speed control and pitch-preservation setting (duplicate request consolidated).
- [x] #20 Full-window file drop; drops are ignored while controls are locked.
- [x] #22 Gain ramp on start and paused startup/session restore; rapid pause/resume cannot be stopped by a stale pause timer.
- [x] #24 Theme-aware progress track and padded wheel/middle-click seeking.
- [x] #25 Equalizer, presets and saved settings; #26 countdown stop/fade and work reminder.
- [x] Shared rooms, browser/desktop membership, clock projection, drift correction, listener permissions, host controls, byte-range relay and deployment templates. Live server acceptance is listed in P0 above.

### Phase 7 — persistent library

- [x] SQLite tracks/roots/missing flags/play and skip counts/recent and added views; JSON backup/merge restore.
- [x] Incremental mtime/size fingerprints; unchanged files avoid tag parsing.
- [x] Background worker scanning with progress/cancel; incomplete scans preserve prior missing flags.
- [x] Root watching with debouncing and fallback rescan.
- [x] Bounded embedded-art thumbnail cache.
- [x] Persistent 0–5 ratings independent of likes, included in backup and recommendations. Optional tag-writing is deferred to Phase 12.

### Phase 8 — audio depth

- [x] Playback speed with Chromium pitch preservation; prebuffered two-deck handoff and configurable crossfade. Fixed crossfade queue advancement reloading the incoming song and retiring the fading deck too early. Buffered paused loads now have a usable paused state.
- [x] Track/album ReplayGain tags and missing-tag loudness analysis. Optional FFmpeg scans a song, queue or indexed album, stores EBU R128 loudness/true peak, and applies bounded gain with peak protection. Changes to any analysed album file invalidate its album gain.
- [x] Primary output selection plus simultaneous extra outputs; common master graph, separate delays including **main-output delay**, duplicate physical/default alias prevention, failed-route cleanup and retry.
- [x] A–B repeat, skip silence, balance/mono/channel swap and equalizer paths.
- [x] CUE and M4B chapter navigation and per-book resume/backup. Added bounded Nero `chpl` parsing for real FFmpeg-produced M4B files.
- [x] Queue chapter/CUE sections as separately playable tagged FLAC tracks with optional FFmpeg; originals stay untouched. Real generated chapter/section fixtures pass.
- [x] Wider-format scope and decoder path: optional FFmpeg prepares APE, WavPack, DSF/DFF and MOD/XM/IT/S3M into a bounded two-day FLAC cache. Real WavPack decoding and app IPC playback preparation pass. Availability of the other decoders depends on the chosen FFmpeg build.
- [x] Exclusive/bit-perfect and MIDI feasibility decision recorded: these require a separate native output backend and soundfont/synth configuration respectively. Their actual implementation is explicitly queued in Phase 15 below, rather than promised by the WebAudio graph.

### Follow-ups promoted before Phase 9

- [x] Wall-docked mini mode, vertical scrolling title, hover expansion, vertical movement, left/right switching and Ctrl+Alt+D; no middle-screen resting position. Expanded panels remain wall anchored.
- [x] Real light/dark switch with switch role and accessible state.
- [x] Multiple local outputs with main/extra delay alignment controls (priority request #3).
- [x] Add at top / after current / end from library and shared-room controls.
- [x] Lock button and Ctrl+L; only unlock remains interactive, including in the wall strip.
- [x] Offline song/album recommendations from artist/genre/likes/ratings/plays/skips; opt-in next-song radio, manual mood labels/filters, learned “More/Less like this” feedback, explanation and reset. Feedback survives rescans, restart and backup.
- [x] Public HTTPS audio and M3U/M3U8/PLS/XSPF playlists, partial-failure reporting, preserved insertion order, cache reuse, two-day expiry, 100 MB/file and 512 MB/cache caps, explicit save. HLS and provider pages are not treated as audio files.
- [x] Permanent “Show Lyrics Controls” action in Settings, in addition to the lyrics menu.
- [x] Theme-colored A–B selection plus export to a new WAV/FLAC/MP3/M4A/OGG file; full-track conversion and chapter splitting. Optional FFmpeg executable picker/check, progress and cancellation; existing files/originals are preserved.
- [x] “Added” library view and named playlist create/add/remove/play/import/export/delete.

## Validation evidence

- The complete Node test chain, isolated Electron database migration/reopen and local server suite passed: parser, appearance/settings validation, filename patterns, preview/apply/undo and interrupted-copy recovery, signed provider requests, Discord IPC framing/privacy, geometry/cache/scan/output tests, actual loopback desktop rooms, server-process restart/host reclaim, v1→v15 preservation, mocked provider retry/Telegram and persistence/privacy/expiry checks, including **49 server checks**. Electron commands used `--no-sandbox --disable-gpu` in this test environment.
- Current schema v15 migration/reopen preserves user data. Database fixture: 20,000 songs, bounded paged search **20–35 ms** after musical-estimate joins; tempo/key rules reject stale cached values. This is a query budget, not a whole-app CPU benchmark.
- `npm run test:ui-smoke` passed with optional `FFMPEG_TEST_BINARY`: prior critical paths plus first-run onboarding, enhanced-LRC editor round trip, 10,000-song library/queue with **40 DOM rows**, actual queue drag/drop handlers, command palette, custom appearance rejection, parametric EQ insertion/bypass, full-screen Now Playing/Escape, podcast position persistence, paused batch launch and direct radio fixture through the real engine. Organizer IPC preserves library roots/bookmarks/live queue and restores original bytes. Waveform generation/cache, server health, opt-in crash delivery/privacy and encrypted saved-host/Leave checks pass. Physical extra-output routing was skipped because only one real device was connected.
- `npm run test:media-integration` passed with FFmpeg: actual FLAC metadata/embedded Persian lyrics, byte-exact tag undo, streaming 512-bin waveform, multi-cut/fade/+12-semitone export with preserved duration/originals, loudness, CUE, M4B and WavPack fixtures.
- Tests use isolated app data, temporary media and loopback servers. On 2026-10-02, the locked server dependencies and 49 server checks plus persistence/Telegram/setup/deployment-verifier suites also passed on the VPS with live credentials disabled. Separate public HTTPS/WSS protocol and actual Windows `RoomClient` checks passed against `music.alibadiee.ir`. Actual Telegram attachment/link import, queue placement, acknowledgements and byte relay subsequently passed; their exact test rooms/media were cleaned up. Packaged-platform/hardware acceptance and human listening remain open. See `docs/VPS-DEPLOYMENT.md`, `docs/AUDIO-TOOLS.md` and `docs/LATER-PHASES.md` for reproducible commands.
- This development pass added real WSL Chromaprint cross-format comparison, FluidSynth MIDI synthesis, MP3/FLAC/OGG rating/ReplayGain round trips, editor effect rendering and offline feature-analysis tests. Native MPRIS calls passed over a real isolated Linux session bus. HLS passed actual Electron demux/play/seek/unload with generated segments. The full existing Node logic/room suites, local server suite (49 checks), schema migration and repeated real Electron regression runs passed. The current Electron run also routed to the connected M-Audio extra output; audible synchronization remains unaccepted.
- Final source pass: independent live pitch, actual Spotify loopback PKCE with fixture APIs, native mpv decode/transport (WSL null sink), signed-update tamper/backup gates, full desktop catalogs, action-pack guards/persistence/UI and 20,000-track profiling pass. Persian/French/Arabic real-Electron checks cover every tool page's control names, RTL containment, actual keyboard input and Chromium accessibility-tree labels. Final English player smoke passes; only Realtek was connected, so its extra physical-output route was skipped. Async fixture cleanup and bounded worklet-parameter waiting resolve Windows test timing failures. No production deployment or push was performed in this source pass.

## Phase 9 onward — implemented code and remaining work

### Phase 9 — lyrics

- [x] Existing v1.6 lyrics editor/tap sync, sidecar/embed/providers, karaoke timing, full screen/desktop overlay, typography, per-track offset and translation cache. Keep its API and installed-app regression checks in P0 acceptance.
- [x] Repeated enhanced-LRC chorus lines shift word timestamps correctly; offsets and untimed lines survive the real editor round trip.
- [x] Tag writes keep the audio extension in their temporary filename, fixing embedded lyric/tag saves; real FLAC and Persian lyric fixtures pass.
- [x] Provider fallback after failure, bounded 2 MB lyric/translation responses, unique per-path application-data sidecars and legacy mirror fallback; offline provider and translation-cache regression checks.
- [ ] Accept actual configured lyrics/translation APIs and overlay typography with real songs; code and offline fixtures are ready.

### Phase 10 — interface

- [x] Optional FFmpeg waveform generation into 512 cached peaks; click/keyboard seek with a slider label and file-change invalidation.
- [x] Now Playing full screen with artwork, live lyric, transport and Escape restoration; spectrum/scope/VU visualizers, disabled by default and paused when hidden.
- [x] Dominant album-art accent; editable five-color theme JSON and restricted user CSS without remote imports/resources.
- [x] Searchable Ctrl/Cmd+K command palette.
- [x] SQLite catalog paging/search/sort, 40-row library/large-queue windows and queue drag-to-reorder preserving current playback.
- [x] Empty-library folder/server onboarding, server health check and saved named window layout presets.
- [x] Three selectable player identities with vector logo previews: Rhythm Dock, Cadence and Vibe Dock, saved in Appearance. Window naming and the tools mark update while the installed identity and app data directory remain stable.
- [ ] Human selection/visual acceptance of the identity options; changing the packaged product identity remains a separate release decision.
- [ ] Human visual acceptance of later tools at compact sizes, reduced motion, light/dark themes and multiple monitors.

### Phase 11 — library management

- [x] Named playlists and M3U/PLS/XSPF round trips; recent/added views; explicit queue insertion and exact session order.
- [x] Named playlist duplicate and validated exact reorder; queue remains separate from saved playlists.
- [x] Persistent AND-rule smart playlists: artist/album/genre, minimum rating, unplayed days and duration limit; backup/merge restore.
- [x] Artist/album artwork grids (40 groups per page, 2,000 groups maximum), lazy folder-tree browsing and folder filtering.
- [x] Checkbox/visible-range Shift selection, play/queue/batch-tag actions, sorting and filter-as-you-type.
- [x] Chronological play/skip history capped at 10,000 records (latest 200 shown), and tag/duration duplicate candidates for manual review.
- [x] Optional durable room identity/queue/settings snapshots, paused restore, hashed host credentials, bounded seven-day default retention and unhealthy-storage reporting.
- [x] Encrypted desktop host credential and explicit Resume hosted room action; fresh-client host reclaim tested. Explicit Leave forgets the credential. Requires OS secure storage and optional server persistence.
- [x] Configure `ROOM_STATE_FILE` and seven-day retention on the VPS; public health confirms persistence and healthy storage. Corrected restored host-token HTTP authentication for Telegram pairing and guest-file download/acknowledgement; actual local server-process restart regression passes.
- [x] Accept real VPS/systemd recovery with the host and two actual Windows desktop room clients: durable queue, paused welcome, all-client reconnect, restored HTTP host authorization and original-byte relay passed. The automatic verifier checks process owner, exact project cwd/entry point and restart policy before signalling only Rhythm Dock. Pending uploads and Telegram pairing remain temporary; pair again after server restart.
- [x] Optional local Chromaprint duplicate comparison for 2–50 selected library songs; bounded cancellable execution, unchanged-file cache and conservative duration/alignment matching. Real WSL fpcalc tests pass for WAV/MP3 matches, unrelated audio and constant-tone rejection. Results remain review candidates.
- [ ] Full catalog/grid performance acceptance budget across supported devices.

### Phase 12 — tags and files

- [x] Audio converter, A–B trim/export and chapter/CUE splitting were promoted before Phase 9. FFmpeg is optional, not bundled.
- [x] Organizer move/undo also updates saved companion lyric paths and preserves derived fingerprint/tempo/key caches; real database/renderer regression tested.
- [x] Partial lyric preferences default a new song's timing offset to zero and preserve existing offsets when omitted; migration/reopen regression tested.
- [x] Shared batch tags and filename→tag patterns; mandatory preview, preserved-byte backups and hash-guarded undo.
- [x] Tag→filename/folder organization with collision checks, copy verification, interrupted-copy rollback and library/root/queue path updates. Optional matching LRC and UTF-8 single-file CUE moves use the same preview/journal/undo; CUE filenames are rewritten and original bytes backed up. Shared or unrelated CUE references are rejected.
- [x] User-reviewed MusicBrainz recording/release matching, AcoustID/fpcalc adapter, Cover Art Archive fetch/embed and named tag presets.
- [x] Multi-cut editor: add/reorder/remove sections, gain/fades, 50-step session undo, selected-section loop preview, optional FFmpeg export/cancel preserving originals.
- [ ] Configure AcoustID key/fpcalc and accept live metadata/cover lookup. Optional tool/API adapters and real WSL fpcalc fixtures pass; configured desktop/live provider results remain unaccepted.
- [x] Persisted named audio-editor projects: save/update/load/delete cuts, gain, fades and pitch; validate against measured file duration; follow organizer moves/undo. Limit 100 projects; persistence/reopen and real editor/organizer/recovery tests pass.
- [x] Optional previewed library↔file rating sync and measured ReplayGain track gain/peak plus valid album gain export for MP3/FLAC/OGG/Opus. Temporary-file verification, backups and guarded undo preserve originals; real MP3/FLAC/OGG round trips pass. MP3 uses a separate Rhythm Dock POPM owner; Vorbis ratings use 0–100. Player-specific interoperability remains an acceptance check.
- [x] Rendered editor effect preview through optional FFmpeg: cuts, gain, fades and independent pitch before export; bounded to three minutes/100 MB, cancellable and cleaned on close/navigation. Actual render duration/source/cancellation tests and Electron regression suite pass. Preview uses the system default output, separate from the shared-room/multi-output player.
- [x] Live +/-12 semitone pitch preview uses a shared AudioWorklet without changing tempo; synthetic frequency/duration/bypass/reset and actual Electron graph tests pass.

### Phase 13 — desktop integration

- [x] Windows thumbnail toolbar and single-instance/open-file paths.
- [x] Multiple launch files, `--play`, `--enqueue`, `--hidden`, second-instance queueing and batched macOS open-file handling; actual paused batch IPC tested.
- [x] Installed Windows/macOS launch-at-login preference and packaged-only portable marker/data directory logic.
- [x] Opt-in silent track notifications with artwork/click-to-restore, macOS notification transport actions and Touch Bar transport code.
- [x] Native Linux MPRIS metadata, playback status/position, transport, seek, rate, volume and raise controls; stale-track seeks rejected, renderer lock respected. Real isolated WSL session-bus calls and Electron regression tests pass.
- [ ] Accept MPRIS controls in packaged Linux desktop widgets and media-key environments.
- [x] macOS Now Playing native helper, bounded private stdin/stdout bridge, seek/rate commands and architecture-specific packaging hook implemented; Windows protocol tests pass.
- [ ] Compile/sign the helper on a Mac and accept Control Centre metadata, artwork and transport in the packaged application.
- [x] Installed Linux desktop-entry autostart, including AppImage path, XDG config directory, quoted executable, background launch and safe removal of only the managed entry. Windows and real Linux filesystem tests pass.
- [ ] Accept Linux desktop login actually launching the packaged application on a desktop session.
- [x] Signed release checks, opt-in automatic checking/notification, bounded hash-verified/cancellable downloads, pre-install database/settings backup and explicit installer opening implemented. Bundled platform safety policy keeps installation disabled.
- [ ] Publish a signed release with an offline Ed25519 key, configure the bundled update policy, pass the real installer preservation/restore gate and enable installation for accepted platforms. Portable installs stay excluded.
- [ ] Accept installed startup/portable/file association/notification behavior on Windows and macOS; macOS Touch Bar and Wayland positioning need real-platform testing.

### Phase 14 — connected features

- [x] Offline recommendations, shared queues and direct audio/playlist intake were promoted before Phase 9.
- [x] Encrypted account configuration with explicit enable/disconnect; Last.fm browser authorization/session signing and ListenBrainz token adapter.
- [x] Persistent scrobble outbox: qualified listens, original start timestamps, disabled-by-default submission, acknowledged removal, bounded retries/30-day expiry, pending clear and path-free payloads.
- [x] Opt-in Last.fm similar-artist lookup with local-library matching; existing offline recommendations continue without network accounts.
- [x] Direct radio streams through the audio engine, saved stations and Radio Browser search adapter; radio is local playback and cannot host a shared file room.
- [x] RSS/Atom podcasts: follow/remove, bounded episode lists, download/save via existing cache and separate resume positions (saved every five seconds).
- [x] Protect active/next downloaded audio from cache pruning while playing.
- [x] Optional Discord listening status through local IPC: configurable application ID, fragmented-frame/handshake handling, ping/pong, bounded deduplicated updates and clearing on pause/disable/quit. Disabled by default; publishes title/artist only.
- [x] YouTube video/playlist link validation, isolated visible official player window and paged playlist discovery through optional securely stored Data API key. Bounded discovery and window permission/navigation tests pass; provider audio stays outside the local cache/output graph.
- [ ] Configure/accept live YouTube playlist API and visible playback with the installed application; account sign-in and provider availability remain external acceptance.
- [x] Spotify browser PKCE sign-in with temporary loopback callback, encrypted tokens/refresh, current playlist-items API, local-copy matching and authorized Spotify Connect playback controls implemented and fixture tested.
- [ ] Configure Spotify client ID/redirect/app access and accept real sign-in, owned/collaborative playlists and Premium Connect playback. The official Spotify player supplies audio; desktop effects/shared relay do not process it.
- [x] HTTPS `.m3u8` HLS radio playback through pinned hls.js and the existing audio engine. Main-process requests pin a public IPv4 DNS result, validate redirects, bound manifests/segments/time/concurrency and support cancellation. Real Electron generated-segment decode, play, seek and unload tests pass; streams remain outside shared file rooms.
- [ ] Accept public live HLS stations and their codec/encryption/CDN behavior; this loader requires public HTTPS and IPv4 connectivity.
- [x] Standalone LAN room server launched as an owned subprocess from desktop Setup, using an OS-assigned port, one-room capacity and rotated creation secret; Telegram/persistence/reporting are disabled. Existing browser/desktop room controls and relay are reused. Copy link uses a LAN address. Actual subprocess/auth/room/member/browser/stop/restart tests pass.
- [ ] Accept packaged LAN startup, Windows firewall/network access and real phone listening/control on the same trusted network. LAN sessions use HTTP, without VPS TLS.
- [x] Direct HTTPS audio Play now action starts progressive browser buffering without waiting for cache completion; separate Download into queue action preserves the existing complete-file cache/share/save route. A throttled real Electron WAV test began playback after 6% of the file transferred. Browser-compatible codec and server CORS/range support are required; progressive playback is local and is not relayed into a shared room.
- [x] DLNA speaker discovery, selected local-file casting, pause/resume/stop and token-protected range relay implemented; real local HTTP/SOAP fixture tests pass.
- [ ] Accept DLNA discovery/audio formats/firewall access on a physical speaker. Chromecast and AirPlay protocols are separate future routes.
- [ ] Configure/accept live Last.fm, ListenBrainz, MusicBrainz, Radio Browser, podcast feeds and Discord application/client visibility. Fixture/API-shape/IPC tests and direct-stream playback are complete; service connectivity remains deferred.

### Phase 15 — musician/native tools

- [x] Optional managed mpv native backend requests exclusive output, enumerates platform devices, reports source/output format negotiation and provides pause/resume/seek/volume/stop. Separate bypass path excludes effects/multi-output/shared relay; actual mpv null-output decoding/IPC tested.
- [ ] Accept WASAPI/CoreAudio/direct ALSA hardware exclusivity and original-level sample fidelity with matching device formats. Drivers can reject or ignore exclusive requests; format display and code tests do not prove bit-perfect hardware output.
- [x] Optional MIDI/MID playback preparation through selected FluidSynth and SF2/SF3 SoundFont, cached WAV output, source/font cache invalidation, cancellation and render size/time limits. Real WSL synthesis/cache tests pass; no synthesizer or SoundFont is bundled.
- [ ] Accept configured MIDI playback on packaged Windows/macOS/Linux and its audible SoundFont quality; MIDI-specific editing/export remains outside the playback renderer.
- [x] Practice mode with slowdown/A–B and four-click count-in; rate-aware manual-tempo WebAudio metronome with pause/end/unload cancellation.
- [x] Offline ±12-semitone pitch-shift export with preserved duration through optional FFmpeg; real fixture passes.
- [x] Optional spectrogram visualizer, named bookmark save/jump/delete, Ctrl+Shift+B and backup restore.
- [x] Up to 16 parametric EQ bands, frequency/Q/gain/preamp controls, response curve, PK/LS/HS AutoEQ text import and graphic-EQ bypass integration.
- [x] Bounded offline BPM/key estimates through optional FFmpeg plus a worker, cached with source invalidation; silence/uncertainty handling, BPM/key sorting and smart rules. Reviewable detected-tempo application aligns metronome starts and re-aligns after seek/rate changes. Synthetic known-tempo/key, real decode, worker cancellation and SQLite filter/stale-cache tests pass.
- [ ] Accept live pitch sound quality/delay, music-estimate accuracy and audible detected-beat alignment with real songs.
- [ ] Accept audible metronome alignment, pitch-render sound quality and AutoEQ response with real headphones; native hardware tools remain separate implementations.
- [x] A–B audio export promoted to the pre-9 work.
- [x] Scoped extension API implemented as reviewed, reusable JSON action packs: views, speed, bounded seek and final transport; preview/save/delete and command-palette integration, persistence, lock/room/source-change guards. Arbitrary scripts/native plugins remain outside this extension API.

### Phase 16 — quality and accessibility

- [x] Bounded local logs, crash recovery and automated critical-path suite promoted before Phase 9.
- [x] Local diagnostic viewer/export and optional sanitized crash sender; server receiver is disabled by default, rate/size/storage limited and expires reports after 30 days.
- [x] Validated settings import/export with confirmation and restart guidance; account credentials, local paths, output routing and queue are excluded.
- [x] Dialog navigation/status labels, waveform keyboard seek, palette keyboard access and missing button title→ARIA labels.
- [x] Query/DOM performance regression budgets at 20,000/10,000 songs and expanded offline/real-Electron/real-media/server-restart suites.
- [x] Repeatable isolated large-catalog startup/idle CPU/process-memory profiler with adjustable 10–3600-second sampling and visible/hidden modes. Windows synthetic 20,000-track, 20-second run: 584 ms source-main startup, 40 catalog rows, mean idle CPU 0.094%; private process memory 251→234 MiB. It excludes Electron bootstrap, migration, scanning, artwork and playback; it does not close real-library or long-session acceptance.
- [x] Local documentation site and maintained setup/testing/limits guide (`docs/index.html`, `docs/LATER-PHASES.md`).
- [ ] Configure and accept opt-in reporting over real HTTPS; publish the documentation site if desired.
- [x] Externalize desktop interface messages and system dialogs into complete English/Persian/French/Arabic catalogs; settings language selection, restart persistence, RTL layouts and translated overlay controls. Catalog/placeholder/browser parity tests and English Electron regression pass.
- [x] Audit static and every tool-page control name; name fields/EQ bands, roving RTL-aware tabs, menu arrow entry/escape, lyric-row activation/focus retention, modal focus/inert background, typing/shortcut separation and keyboard wall-dock movement. Real Electron locale/keyboard/Chromium accessibility-tree checks pass.
- [ ] Accept translations/RTL visually with real content and use a screen reader in the packaged application; automated names/keyboard checks do not establish assistive-technology acceptance.
- [ ] Measure whole-app startup/idle CPU/long-session memory on real large libraries and each platform; current query/DOM budgets do not close that acceptance task.
