# Offline PWA implementation plan

2026-11-04: [Cloud sharing](../../docs/CLOUD-SHARED-LISTENING.md) now has a separate
delivery plan for durable uploads, Telegram and server-owned listening rooms.
Add it as an explicit online mode; retain local-import/offline ownership and the
phone acceptance gates below. This update does not mark cloud mode implemented.

Status: Phases 0, 2, 4 and 5 implemented and desktop/HTTPS verified; Phase 6 playback implementation ready with desktop/HTTPS checks. Physical phone acceptance for Phases 1, 3 and 6 remains pending. User deferred phone testing and requested further phases. Phases 7–12 not started. Updated 2026-10-30.
Prepared: 2026-10-23.

Desktop prerequisite update (2026-10-30, before Phase 3): Next on a lone local-file queue discovers naturally sorted siblings first, begins the next track, then fills the queue recursively. Explicit saved playlists are not expanded. Folder-created queues scan beyond the former 12-level limit while retaining the 50,000-file cap, symlink protection and opt-out markers. Focused discovery/race/deep-scan tests and desktop Player/Playlist regressions pass. Phase 3 had not started at that prerequisite checkpoint.

## Phase progress

| Phase | Status | Evidence / decisions |
| --- | --- | --- |
| 0 — Audit and scope | Complete, 2026-10-26 | [Audit and capability/dependency matrices](offline-pwa-phase-0.md); [complete API/IPC inventory](offline-pwa-api-inventory.md). Samsung A54 / Android 16 / Chrome, approximately 1 GB; local imports first; `https://music.alibadiee.ir/` at `/` confirmed by the user. |
| 1 — Feasibility | Prototype ready; phone gate pending, 2026-10-26 | [Implementation, desktop results, staging/rollback and A54 procedure](offline-pwa-phase-1.md). Live at `https://music.alibadiee.ir/rhythm-phase1/` (user-approved isolated path); original root preserved. User deferred physical-phone tests. |
| 2 — Platform boundary and independent build | Complete, 2026-10-30 | [Interfaces, adapters, independent web shell and verification](offline-pwa-phase-2.md). Phase 1 phone gate remains pending. |
| 3 — Installable/offline shell | Implementation ready, 2026-10-30; phone acceptance pending | [Lifecycle, deployment, verification and limits](offline-pwa-phase-3.md). Live at `https://music.alibadiee.ir/rhythm-web/`; root and lab preserved. |
| 4 — Storage foundation | Complete, 2026-10-30 | [Repositories, migrations, recovery, source leases, manager and failure tests](offline-pwa-phase-4.md). A54-specific storage behavior remains unverified. |
| 5 — Local import and offline library | Complete for desktop/HTTPS acceptance, 2026-10-30 | [Import/worker, metadata/artwork, library/playlists/lyrics, limits and tests](offline-pwa-phase-5.md). Real A54 collection still pending. |
| 6 — Playback and phone integration | Implementation ready, 2026-10-30; A54 matrix pending | [Controller, Media Session, lifecycle/recovery and verification](offline-pwa-phase-6.md). Desktop/HTTPS checks do not certify phone screen-lock/headset behavior. |
| 7–12 | Not started | Preserve the checkpoints and release gates below. Phase 7 is deferred from the local-import first release. |

After each phase, update this table, check only verified work, record decisions/results/limitations in the corresponding phase report, and commit the phase changes. Baseline desktop checks include an existing UI smoke failure; see the Phase 0 report before using that command as a green gate.

## Objective

Create an installable, mobile-friendly web edition of Rhythm Dock that opens and plays previously imported/downloaded music without an internet connection. Preserve the Electron desktop edition and its existing abilities. Share browser-compatible code where practical, without forcing desktop functionality into browser restrictions.

The initial target is Android Chrome, both in a browser tab and installed as a standalone PWA. Other browsers and iOS require separate validation. Installation alone does not make the app offline: the shell, metadata and audio must each be stored deliberately.

## Product contract

The first release must support:

- Installing from an HTTPS website and launching from a home-screen icon.
- Cold-launching offline after the first successful setup and shell download.
- Selecting local audio files and importing durable copies into app-owned storage.
- Offline library browsing, search, playlists, liked tracks, queue and settings.
- Offline playback, seeking, shuffle, repeat, volume and supported playback speeds.
- Local artwork and imported lyrics, including synchronized lyrics when available.
- Playback position and queue restoration after reopening; playback resumes only after a permitted user action.
- Media Session metadata and available headset, notification and lock-screen controls.
- A visible storage manager and explicit availability states for every track.
- Metadata backup/export, with a clear explanation of whether audio is included.

The first release must not claim:

- Unrestricted scanning or editing of the phone's music folders or Android media database.
- Guaranteed playback after force-stop, browser termination, reboot or every battery-management intervention.
- Native Bluetooth pairing, arbitrary device control or independent audio routing.
- Desktop codec parity, Electron APIs, Node modules or external downloader tools in the browser.
- That installing the PWA guarantees permanent storage or automatically saves every song offline.

## Recommended architecture

```text
Shared UI and browser-compatible domain logic
                    |
              Platform interface
             /                  \
Electron adapter                 Web adapter
preload / IPC                    browser APIs
filesystem / SQLite              IndexedDB / OPFS
native services                  HTMLAudioElement / Media Session
                    |
Web shell served over HTTPS + versioned service worker
```

Keep the existing Electron entry point working throughout. Suggested new locations, to confirm during the audit:

- `src/shared/`: platform-neutral models, playlist/queue rules and parsers.
- `src/renderer/js/platform/`: interface, Electron adapter and web adapter.
- `pwa/`: web entry, manifest, service worker and deployment assets.
- `tests/pwa/`: storage, offline, migration and browser integration checks.

Avoid copying the entire renderer into a second application. Extract bounded modules incrementally. An initial PWA can reuse styles and selected components without first refactoring the whole desktop app.

## Phase 0 — Audit and scope decisions

- [x] Inventory every `window.api` call and its preload/IPC implementation (160 methods, 298 static renderer references; separate overlay and 62 roadmap operations included).
- [x] Classify each capability as shared, web replacement, online-only, desktop-only or deferred.
- [x] Inspect `src/preload/index.js`, `src/renderer/js/renderer.js`, the audio modules and `src/main/services/`.
- [x] Identify browser-safe dependency candidates and define the web exclusion boundary for Node filesystem, Electron, `better-sqlite3`, native tagging and child-process tools; enforce it when the web build exists.
- [x] Audit `library-store.js`, `database.js`, `lyrics.js`, `media-metadata.js`, `remote-cache.js`, `remote-playlist.js`, `room-client.js` and `playlist-formats.js` for reusable logic.
- [x] Record target phones, Android versions, browsers and representative library sizes (Samsung A54 / Android 16 / Chrome; approximately 1 GB; exact build/count recorded during Phase 1).
- [x] Define a candidate format matrix and the device-test acceptance method; distinguish metadata parsing support from audio decoding support.
- [ ] Validate the advertised supported format list through physical-device tests (carried into Phase 1; no support claim yet).
- [x] Decide whether the initial release includes only imported music or also first-party downloadable remote files (local imports only; Phase 7 deferred).
- [x] Decide the deployment origin/base path before implementing caches (`https://music.alibadiee.ir/`, base `/`; DNS/TLS remain to be verified). Changing origins does not carry browser storage across automatically.
- [x] Record baseline desktop checks; preserve them after future shared-code changes. Player/Playlist/Settings and migration checks pass; broader UI smoke fails at `page flow chosen` before PWA implementation.

Deliverable: dependency/capability matrix and agreed first-release scope.
Exit criterion: every desktop capability has an explicit web disposition; no silent deletion of abilities.

## Phase 1 — Feasibility prototype and go/no-go gate

Build a disposable but measurable vertical slice before a large port:

- [x] Build the independent `pwa/phase1/` prototype and deploy it at the user-approved `/rhythm-phase1/` staging path without replacing the existing root site.
- [x] Play and seek generated local MP3, AAC-LC/M4A, raw AAC, WAV and FLAC samples in desktop Chrome using an HTML audio element; record desktop results separately from phone support.
- [ ] Validate those formats on the physical A54; advertised phone format support remains unconfirmed (user deferred).
- [x] Save selected tracks into app-owned OPFS and IndexedDB Blob fallback, fully close the desktop browser, reopen with browser networking offline and play/seek successfully.
- [x] Cache and validate the ten-asset shell; verify desktop process-close/offline launch locally and through the real HTTPS/CDN staging path. Test failed shell updates and recovery.
- [ ] Confirm physical-phone airplane-mode cold launch in installed and tab modes (user deferred).
- [x] Add Media Session handlers for play, pause, previous, next and supported seek actions; verify software dispatch in desktop Chrome. Physical buttons remain pending.
- [ ] Test a multi-track queue with the screen locked, including automatic transitions.
- [ ] Test wired/Bluetooth headset buttons, disconnects, incoming audio interruptions and switching audio apps.
- [ ] Test installed and browser-tab behavior separately on a real Android phone.
- [x] Instrument startup, optional JS heap, storage/persistence, imports, playback events and local notes/report export; measure desktop ~1 GiB synthetic import/reopen, storage overhead and actual desktop transition behavior.
- [ ] Measure phone startup time, memory where tooling allows, battery behavior and imported-audio storage overhead (user deferred).
- [ ] Run a long playback session with the phone's normal battery settings and document interruptions.
- [x] Rerun desktop API audit, Player/Playlist/Settings layouts, migration and proxy checks; all pass. No shared desktop modules changed.

Exit criterion: offline cold launch and queue playback meet agreed expectations on the target phone. **Not yet met: user deferred A54 testing.** Prototype work is committed with the gate explicitly pending; desktop checks do not authorize a phone feasibility claim. If screen-locked transitions fail consistently, evaluate Capacitor plus native Media3 playback before completing the port. A service worker cannot replace an always-running native playback service.

## Phase 2 — Platform boundary and independent web build

- [x] Define explicit interfaces for settings, library, audio sources, metadata, lyrics, import/export and media controls (contract v1 and two validated adapters).
- [x] Define ID-based domain descriptors and isolate desktop paths; the opt-in desktop adapter has instance-stable UUIDs. Persistent production track IDs/storage keys are implemented with Phase 4 repositories, not fabricated in this shell.
- [x] Keep desktop paths inside the Electron adapter; specify app-owned keys and transient source leases for future web tracks.
- [x] New shell uses only the adapter; existing desktop `window.api` contracts and entry remain intact, with no broad renderer rewrite.
- [x] Provide capability flags, explanatory UI and explicit unavailable errors rather than successful no-ops.
- [x] Use browser controls and implement browser File selection; durable import remains disabled until storage/import phases. No native popup reliance in web.
- [x] Ensure the web entry does not load Electron preload assumptions or Node-only modules; allowlisted build excludes the desktop adapter.
- [x] Add `web:build`, `web:dev` and `test:pwa-phase2` without changing desktop packaging outputs.
- [x] Package all six runtime assets locally; no third-party runtime/CDN/fonts or backend requests. Deterministic asset hashes recorded at build time.
- [x] Rerun desktop API audit, Player/Playlist/Settings layouts and migration checks; all pass. Opt-in adapters do not alter existing entry behavior.

Exit criterion: the web shell renders and core navigation works without Electron or an active backend. **Met 2026-10-30**, verified in desktop Chrome with persistent preferences and responsive navigation. Phase 1 physical-phone gate remains pending.

## Phase 3 — Installable shell and offline lifecycle

- [x] Add a web app manifest: name, short name, relative start URL/scope/ID, standalone display, theme/background colors and local regular/maskable icons.
- [x] Serve the independent web shell over HTTPS at isolated staging `/rhythm-web/`; use localhost for development. Existing root remains intact; production root cutover is deferred.
- [x] Register a service worker with a scope matching the deployed app path.
- [x] Precache the complete eleven-asset shell; music remains separate and unimplemented in this edition.
- [x] Validate HTTP status, redirect, MIME and SHA-256 before reporting readiness; reject disguised error pages or corrupt assets.
- [x] Provide offline fallback only for exact app routes; API/audio/unknown routes never receive HTML.
- [x] Content-derived cache versions include the worker template. Document current schema compatibility and natural waiting lifecycle.
- [x] Visible preparing/ready/failure states and waiting-update notice; no forced activation/reload.
- [x] Install prompt plus menu/share instructions when no prompt exists.
- [x] Explain initial connection requirement and partial-install failure. A never-visited offline origin necessarily shows the browser network-error page; see phase report.
- [x] Verify actual HTTPS subpath, root-local build, direct route reloads, full desktop-browser-close offline relaunch, corrupt installs/updates and old/open tabs.
- [ ] Verify fully closed installed PWA relaunch in airplane mode on the physical A54 (phone tests deferred by user).

Exit criterion: a fully closed installed PWA can reopen in airplane mode and render all core screens. **Desktop browser-close/offline equivalent passes; physical A54 installed-app acceptance remains pending.** Implementation and automated verification are committed without claiming that phone result.

## Phase 4 — Storage foundation and migrations

Recommended starting design: IndexedDB for structured records; OPFS for large audio when supported, with an IndexedDB Blob fallback selected through testing. Cache Storage holds the shell and selected HTTP resources. Do not use localStorage for audio or the main library.

- [x] Define ID-keyed repositories for tracks, playlists, queue, lyrics, artwork, settings and import/download jobs; remote download execution remains deferred.
- [x] Define track fields including byte/storage identity, availability and timestamps; parser metadata, duration and fingerprints are filled by Phase 5 rather than invented.
- [x] Explicit availability states: importing, ready-offline, online-only, downloading, missing, failed, unsupported.
- [x] Regenerate Blob URL source leases and revoke/release them; reject persisted Blob URLs.
- [x] Version 2 database with transactional v1 migration, version-change coordination and unsupported-newer-schema guidance. Upgrade abort rollback tested.
- [x] Stage metadata/jobs before bytes, validate completion before readiness, recover interrupted writes/orphans and missing bytes on startup.
- [x] Cross-tab write, playback and per-track locks; IndexedDB upgrade coordination. Reject unsafe writes without Web Locks.
- [x] Show storage estimates and actual persistence status with explicit request action.
- [x] Handle quota/low-space failures, denied persistence status, OPFS fallback and unavailable API errors; warn about private-browsing/site-data retention. Physical Android/private-mode validation remains pending.
- [x] Settings storage manager with audio/artwork/cache estimates, recheck and per-track deletion.
- [x] Shell lifecycle never evicts imported or explicitly saved audio.
- [x] Reserve at least 16 MiB or 10% write headroom; enforce 2 MiB per-artwork / 32 MiB artwork budget. No optional remote cache exists yet.
- [x] Missing audio becomes a recoverable missing state with original-file/reimport guidance. Reimport picker/matching UI follows in Phase 5.

Exit criterion: interruption, migration and quota tests leave a recoverable library with no false offline-ready tracks. **Met in desktop Chrome failure/recovery tests, 2026-10-30.** Physical-device storage/persistence behavior remains unverified.

## Phase 5 — Local import and offline library

- [x] Explicit multi-file selection; directory selection omitted pending Android compatibility testing.
- [x] Size/content/codec/duration parsing and browser probe; report unsupported/corrupt files individually. Extension alone is not support proof.
- [x] Copy bytes into OPFS/IndexedDB; offline reopening needs no original picker session.
- [x] Confirm batch count/size and extra-copy requirement; enforce estimated quota plus margin before import.
- [x] Browser metadata/artwork worker bundled locally with independent pinned dependencies; desktop parser unchanged.
- [x] One file/worker at a time, sampled bounded fingerprints, artwork/size/time budgets and paged DOM. Physical-device peak-memory profiling remains pending.
- [x] Progress, worker/stream cancellation, partial-success reporting and Phase 4 interrupted-write recovery.
- [x] Versioned size/start/end sampled fingerprint policy; explicit possible-duplicate skip and no overwrite. Heuristic collision limits documented.
- [x] Search/title-or-recent sorting, availability/liked/playlist filters, explicit reimport and bounded 40-row pagination (rather than an unbounded DOM).
- [x] LRC/TXT and embedded lyric import, explicit/manual confirmation, ambiguous-match choices and local timed-line display.
- [x] Named playlists, likes, queue selection/removal/up moves, shuffle/repeat and bounded position saves with paused offline restore. Phone lifecycle controls remain Phase 6.
- [x] M3U/PLS/XSPF/JSON playlist import maps exact IDs/unique relative basenames and retains unresolved desktop/remote/ambiguous entries.
- [x] App-library metadata edit dialog explicitly preserves original audio tags/files.

Exit criterion: users can import a representative batch, restart offline, find tracks and play them without selecting the originals again. **Met in desktop Chrome and HTTPS staging, including 1 GiB synthetic import/reopen; actual A54 collection acceptance remains deferred.**

## Phase 6 — Playback and phone integration

- [x] Centralize playback in `RhythmPlayback`, using actual HTML audio state/events as source of truth.
- [x] Play/pause/seek/next/previous/Stop, repeat, available-track shuffle, speed and differentiated decode/read error guidance.
- [x] User-action/autoplay-denial guidance; process/lifecycle restoration stays paused. Targeted rejection recovery tested.
- [x] Media Session metadata/artwork/playback/position state and supported action handlers; software invocation tested in real desktop Chrome.
- [ ] Validate track-to-track handoff with the screen off; avoid assumptions that UI timers keep running.
- [x] Implement visibility/resume/page restoration and missing-source reconciliation; simulated lifecycle and real source-loss tests pass. Physical suspension behavior remains pending.
- [x] Five-second playback tick saves plus event/lifecycle requests; coalesce pending writes. No unload/force-stop persistence guarantee.
- [ ] Test audio focus and headphone disconnection behavior; do not claim native interruption guarantees unavailable to the browser.
- [x] Use OS-selected output; expose no Bluetooth pairing or arbitrary routing UI.
- [x] Keep EQ/visualization deferred until physical reliability/battery/latency measurements; no Web Audio graph introduced.
- [x] Document gapless/crossfade as unsupported in this web edition; retain desktop behavior.
- [x] Skip lyric-line computation while hidden; bounded artwork per transition and no continuous visualization. Visibility itself never pauses native audio.

Exit criterion: the target-phone playback matrix passes and remaining browser limitations are described in the product. **Implementation and desktop/HTTPS tests complete; physical A54 screen-lock/headset/audio-focus/battery matrix remains pending.** Limitations are visible in Player help and the phase report.

## Phase 7 — Explicit remote downloads, if included

This phase is optional for the first local-file release. Offline local imports do not require a server.

- [ ] Accept only sources that can legally and technically be downloaded by the web app.
- [ ] Verify HTTPS, CORS, authentication, MIME types and byte-range behavior for every supported source.
- [ ] Separate remote streaming from saving a complete offline copy. Listening once does not establish offline availability.
- [ ] Implement progress, cancel, retries, integrity/length checks and safe partial-file cleanup.
- [ ] Offer resumable downloads only when server range support and validators make resumption safe.
- [ ] Do not depend on long-running background downloads on every browser; state when the app must remain open.
- [ ] Mark ready offline only after a complete file is validated and metadata committed.
- [ ] Ensure local-file playback and any service-worker audio responses handle seeking/range requests correctly.
- [ ] Make authentication failures and expired signed URLs recoverable without deleting valid offline copies.
- [ ] Keep provider secrets on a server; never embed credentials in the client bundle.
- [ ] Treat YouTube/Spotify integrations and desktop yt-dlp/spotDL/FFmpeg tooling as separate feasibility work. These tools cannot simply execute inside a PWA.

Exit criterion: saved tracks play and seek from cold launch in airplane mode, including after a failed/interrupted download.

## Phase 8 — Mobile UI and complete offline experience

- [ ] Design touch-first Player, Library/Playlist and Settings screens using existing branding and abilities where supported.
- [ ] Use central lyrics/artwork with bottom playback controls and comfortable touch targets.
- [ ] Support safe areas, dynamic viewport height, keyboard opening, portrait and landscape.
- [ ] Adapt desktop Dock/Stick/window controls into mobile layouts; do not promise floating over other Android apps.
- [ ] Explain unsupported capabilities and keep desktop-only settings out of misleading web flows.
- [ ] Show offline availability per track, import/download progress and storage status.
- [ ] Keep library/lyrics/playback available when online services fail; show contextual messages for online-only actions.
- [ ] Provide offline help, import instructions, storage warnings and supported-format information.
- [ ] Check contrast, reduced motion, screen readers, focus behavior, text scaling and long/RTL filenames.
- [ ] Provide light/dark themes and persist user choices offline.

Exit criterion: a user can install, import, disconnect, play and manage storage without developer instructions.

## Phase 9 — Backup, updates and data recovery

- [ ] Define a versioned portable export format for playlists, likes, settings, metadata and lyrics.
- [ ] State clearly that metadata-only backup does not include audio.
- [ ] Evaluate optional audio-inclusive export separately: large archives can exceed mobile memory/storage; prefer streaming or bounded batches where available.
- [ ] Validate imports and migrate supported older exports; preview conflicts before merging/replacing data.
- [ ] Keep the current working version during playback; offer an update when a new shell is ready.
- [ ] Avoid forced service-worker activation/reloads during playback, import or export.
- [ ] Make schema upgrades compatible with old open tabs, or require safe coordinated closure before upgrade.
- [ ] Clean obsolete shell caches only when safe; keep user media separate from shell cache cleanup.
- [ ] Provide repair actions for interrupted migrations, missing audio, failed updates and stale service workers.
- [ ] Test browser data deletion and origin changes; explain that clearing site data removes app-owned music and metadata.

Exit criterion: upgrading or recovering the app does not unexpectedly erase imported audio or strand the library.

## Phase 10 — Security, privacy and deployment

- [ ] Choose static HTTPS hosting with correct manifest MIME type and service-worker scope/headers.
- [ ] Use content-hashed assets; ensure update checks can discover a fresh service worker and entry document.
- [ ] Add an appropriate Content Security Policy and audit third-party scripts/dependencies.
- [ ] Render filenames, lyrics and metadata as untrusted text; sanitize any supported rich content.
- [ ] Keep user-selected audio local by default; require a deliberate action before any upload/sync.
- [ ] Do not put sensitive URLs, tokens, local filenames or lyrics into analytics/logs by default.
- [ ] Avoid indiscriminate caching of authenticated API responses and account data.
- [ ] Explain local data storage, removal and any network use in a concise privacy page.
- [ ] Build reproducibly and keep environment-specific server URLs out of shared domain logic.
- [ ] Document host rollback behavior and schema constraints; rolling back JavaScript must not break newer stored data.

Exit criterion: a staging deployment works at the intended URL with no secrets or unnecessary runtime network dependencies.

## Phase 11 — Verification and release gate

Automated checks should cover meaningful failure modes, not merely mirror implementation details.

- [ ] Unit/integration: queue rules, IDs, availability transitions, import cancellation, duplicate policy, migrations, interrupted writes and quota failures.
- [ ] Browser: offline navigation/cold start, shell updates, old tabs, imported media playback and recovery from missing storage.
- [ ] Audio: supported-format fixtures, corrupt files, seeking, long tracks and repeated queue transitions.
- [ ] Network: offline, slow/flaky connection, failed API requests, interrupted downloads and reconnect.
- [ ] Security: untrusted metadata/lyrics, invalid backup files, dependency audit and unintended uploads.
- [ ] Desktop: existing Player/Playlist/Settings layout checks and relevant playback regressions after shared changes.
- [ ] Real phone: installed PWA, screen lock, app switching, Bluetooth/wired controls, calls/interruptions, battery saver and low-storage conditions.
- [ ] Storage: persistence granted/denied, app reinstall behavior, site-data clearing and metadata backup restoration.
- [ ] Accessibility: keyboard where relevant, TalkBack, large text, contrast and RTL.
- [ ] Performance: document device/browser/build, startup timings, large-list responsiveness, peak import memory where measurable and long-session battery results.

Required scenario walkthrough:

1. Visit the HTTPS app and finish offline preparation.
2. Install it, import a representative music collection and create playlists.
3. Close the app completely, enable airplane mode and relaunch from its icon.
4. Search, play, seek, skip, view lyrics and change settings.
5. Lock the screen and verify automatic transitions and headset controls.
6. Reopen, confirm position/queue restoration and export a metadata backup.
7. Simulate a failed import/download and recover without damaging existing tracks.
8. Update the app and confirm all imported media and metadata remain available.

Release gate: all required scenarios pass on the agreed Android target matrix. Publish documented exceptions rather than general claims of native equivalence.

## Phase 12 — Rollout and future decisions

- [ ] Release to a private staging URL first; test on the user's phone before public rollout.
- [ ] Collect explicit feedback on installation, import friction, storage use and background reliability.
- [ ] Fix high-impact failures before expanding browser/device support.
- [ ] Publish a supported-browser/format matrix and offline limitations.
- [ ] Keep Electron releases independent and preserve their full desktop feature set.
- [ ] Consider Capacitor/native Media3 only if measured PWA limits block required behavior.
- [ ] Consider account sync, cloud libraries, share targets, Android store packaging and iOS as later projects with separate scope.

## Implementation order and checkpoints

| Checkpoint | Phases | Reviewable outcome |
| --- | --- | --- |
| A: feasibility | 0–1 | Installed prototype proves offline storage and background queue behavior |
| B: foundation | 2–4 | Independent web build, offline shell and recoverable storage |
| C: useful offline player | 5–6 | Local imports, library, queue, lyrics and media controls |
| D: polished mobile app | 8–10 | Mobile screens, backup/update safety and staging deployment |
| E: release | 11–12 | Real-phone acceptance results and controlled rollout |
| Optional remote media | 7 | Explicit verified offline downloads from supported sources |

Do not estimate the full port until Checkpoint A and the API inventory are complete. Record decisions and remaining limitations at each checkpoint. Review each major mobile screen before proceeding to the next, consistent with the desktop redesign workflow.

## Primary references and revalidation

Browser support and platform policies change. Recheck these sources when implementation begins rather than treating this plan as a permanent compatibility guarantee:

- [Offline caching and service workers](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching)
- [Offline and background operation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation)
- [Web app manifests](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest)
- [Storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
- [Origin private file system](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system)
- [User-selected local files](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications)
- [Media Session API](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API)
- [Chrome media controls](https://developer.chrome.com/blog/media-session)
- [Web Bluetooth limitations](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API)
- [Native Android background playback fallback](https://developer.android.com/media/media3/session/background-playback)
