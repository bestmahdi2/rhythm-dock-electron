# Offline PWA — Phase 0 audit and scope

Completed: 2026-10-26. Source baseline: `e64d1fb` (desktop 1.7.5, including proxy support).

Phase 0 is an audit, not a PWA implementation or phone compatibility certification. Desktop code and packaging are unchanged. Phase 1 must prove feasibility before a production port is approved. Every existing capability has an explicit disposition below or in the linked API inventory.

## Confirmed first-release decisions

The user confirmed these decisions during Phase 0:

| Decision | Agreed scope |
| --- | --- |
| Primary device | Samsung Galaxy A54, Android 16, Chrome; exact Chrome/OS build and available disk space to record on the physical device in Phase 1 |
| Usage modes | Android Chrome tab and installed standalone PWA; test both separately |
| Representative library | Approximately 1 GB of user-selected music; number of tracks depends on the supplied collection and remains to be measured |
| Media source | Local imports only for the first release; optional Phase 7 remote downloads deferred |
| Production origin | `https://music.alibadiee.ir/`, base path `/`; stable track storage must not depend on a temporary preview origin |
| Hosting | Existing VPS also hosts the app and Gitea. Plan an isolated static virtual host/document root; no change to existing services in this phase |
| Offline requirements | Complete shell plus durable audio copies and metadata; browse/search/play/seek/queue/likes/playlists/settings/lyrics/positions without a backend |
| Library edits | App-owned metadata and imported audio only; no rewriting the original phone files |
| Online extras | Rooms, Telegram, provider lyrics/translation, radio/podcasts, account scrobbling and provider lookups remain available on desktop; deferred from the initial PWA |
| Desktop preservation | Keep all desktop features, IPC contracts, native tools, release outputs and SQLite data independent |

The domain is selected, but DNS ownership/routing, TLS and the VPS web-server configuration have **not** been verified. SSH credentials are supplied by the user outside the repository; none are recorded here. No SSH connection, DNS change, deployment or public publication was performed during Phase 0. Inspect hosting read-only before staging setup; keep Gitea and the existing app outside the PWA service-worker scope.

## Inventory and coverage

- [Full bridge, IPC and renderer call-site inventory](offline-pwa-api-inventory.md): **160** `window.api` methods and **298** static renderer references, including the `api` alias in `roadmap-tools.js`. Every exposed method, including unused methods, is classified. Each row links preload declarations, main-process channel evidence and renderer call sites.
- The separate overlay preload exposes **8** methods, all desktop-only, recorded in that inventory.
- The `roadmap` bridge multiplexes **62** operations; every operation is classified in the operation matrix below, including operations reached through dynamic UI helpers.
- Regenerate the bridge evidence with `node scripts/audit-pwa.js`. It fails on unclassified/stale API methods, unknown renderer method references, missing literal IPC-channel evidence, or discrepancies between actual roadmap handler keys and the operation matrix. This is a source audit, not a runtime call graph; dynamic `onRoomEvent` channels require the explicit room disposition.

### Capability matrix

“Shared” means reusable browser-safe behavior; it does not mean the existing IPC service can execute in a browser. “Web replacement” means the feature remains in scope with a different implementation. “Online-only” features below are deferred from the initial local-import release.

| Desktop capability | Web disposition | First-release behavior / boundary |
| --- | --- | --- |
| Play/pause, seek, next/previous, shuffle, repeat, speed | Shared rules + web playback adapter | One HTML audio controller; stable track IDs and regenerated Blob URLs; no autoplay on restore |
| Two-deck engine, gapless, crossfade, skip silence, ReplayGain, limiter, balance, mono/channel swap, multi-output/delay | Deferred processing; routing desktop-only | Start with plain element playback; measure background reliability before adopting Web Audio; no gapless/crossfade promise |
| Equalizer, parametric EQ, waveform, visualizer, AutoEQ | Deferred | Browser-safe DSP helpers are candidates after Phase 6 measurements; FFmpeg waveform generation stays desktop-only |
| Local file/folder open, drag/drop, recursive scanning, file associations | Web replacement; OS scanning/associations desktop-only | File inputs, multiple File objects and explicit imports; folder selection optional, no unrestricted phone scanning |
| Library catalog, artist/album groups, search/sort, missing files | Web replacement | IndexedDB queries, app-owned storage keys and explicit missing/unsupported/importing/ready states |
| Likes, ratings, play counts/history, positions, named playlists and queue edits | Shared rules + web repositories | Offline and durable; ID-based relations, bounded saves and browser-file backup |
| Smart playlists, advanced recommendations, feedback, duplicate analysis, bookmarks/practice A–B tools | Deferred | Keep desktop behavior; import duplicate detection itself is required for web storage integrity |
| LRC/plain/embedded lyrics, word timing, offsets, typography, manual scroll | Shared parser + web storage/import | Local text, metadata-parser output and IndexedDB; bound artwork/lyrics work while hidden |
| Tap-to-sync lyrics editor, advanced lyric export to audio tags | Deferred; native tag writing desktop-only | Initial manual/imported lyrics and downloadable text export; no sidecar filesystem discovery |
| Lyrics provider resolution and translation | Online-only, deferred | Desktop Electron net requests cannot be copied into the browser; import/manual lyrics remain usable offline |
| Desktop floating lyrics, installed font enumeration | Desktop-only | In-app lyrics, bundled/system CSS font stack; no floating over other apps |
| Tag read/write, cover replacement | Web replacement | Browser metadata parsing and app-library metadata edits; preserve original selected files |
| File organisation, rename/move, undo journals, folder exclusions | Desktop-only | Delete/manage only app-owned copies; never claim access to arbitrary phone paths |
| Playlist import/export and settings/library backup | Shared format ideas + web replacement | Versioned metadata backup excludes audio unless explicitly supported; desktop paths require unresolved-ID mapping |
| Remote links, cached downloads, remote playlists, yt-dlp/spotDL | Deferred (optional Phase 7); child-process tools desktop-only | No streaming/download UI in initial local-import edition |
| Room hosting/joining/control, relay, Telegram pairing/upload | Online-only, deferred | Future browser protocol adapter with CORS/WSS and ID/byte mapping; no Node fs/ws client in web |
| Radio, podcasts, remote discovery and cover lookup | Online-only, deferred | Retain desktop; do not precache third-party/account responses |
| Last.fm/ListenBrainz, AcoustID, Discord presence | Deferred online accounts; native Discord/fpcalc desktop-only | Never ship desktop credentials, API secrets or native IPC to web |
| Themes, lyrics styling, artwork accent, main tabs, long/RTL names | Shared styling/components + web layout | Touch-first Player/Library/Settings; safe areas, local assets, accessible controls |
| Dock/Stick, pin, opacity, tray, close/minimise, window presets | Desktop-only native behavior | Responsive in-app layout replaces window management; optional browser Fullscreen with feature checks |
| Keyboard/mouse shortcuts and native popup menus | Web replacement; global shortcuts desktop-only | Page-scoped keyboard actions and web menus/dialogs; no native popup dependency |
| Media keys, metadata, OS notifications, interruptions | Web replacement | Feature-detected Media Session; OS-selected device; physical headset/focus behavior must be measured |
| Bluetooth pairing, arbitrary device selection, multiple routed outputs | Desktop-only native control | Phone OS routes playback; no browser pairing or native interruption guarantee |
| Sleep timer and finish-current-track | Shared rules, background behavior deferred | Optional foreground feature after core playback; page timers are not an always-on Android service |
| Proxy settings, secure OS storage, launch at login, shell/file menus | Desktop-only | Browser follows browser/OS networking; no PWA proxy configuration or native secure-storage contract |
| Diagnostics, version, support links, clipboard | Web replacement | Build version, local opt-in diagnostics/export and browser APIs; no automatic music/filename upload |
| Timeline exports, chapter slicing, transcoding, loudness analysis, MIDI renderers | Deferred/native processing desktop-only | No FFmpeg/FluidSynth/TiMidity execution, native tagging or child processes in PWA |
| CLI, installers, portable builds, release/update machinery | Desktop-only | Independent web build/output, manifest/service-worker lifecycle and deployment rollback |

### Multiplexed roadmap operation matrix

Implementation: `src/main/services/roadmap-ipc.js` → `handlers` → `roadmap-call`. UI: `src/renderer/js/roadmap-tools.js`, plus `renderer.js` catalog calls. Grouped rows enumerate every operation rather than treating `roadmap()` as one capability.

| Operations | Disposition | Web action |
| --- | --- | --- |
| `catalog`, `groups` | Web replacement | Local indexed/paged library queries and artist/album grouping |
| `folders`, `folderChildren` | Desktop-only | OS directory trees stay desktop; imports may retain a display label only |
| `history`, `playlistReorder`, `playlistDuplicate` | Web replacement | ID-based offline records and playlist transactions |
| `smartList`, `smartSave`, `smartDelete`, `duplicates` | Deferred | Advanced library tools after initial player |
| `bookmark`, `bookmarks`, `bookmarkDelete` | Deferred | Practice/bookmark tools after core positions and queue |
| `waveform` | Deferred | Existing implementation shells out; future bounded browser analysis only after measurement |
| `diagnostics` | Web replacement | Local sanitized web diagnostics |
| `crashConfigGet`, `crashConfigSave`, `crashReportTest` | Deferred | No automatic web crash-report endpoint in first release |
| `appearanceGet`, `appearanceSave` | Shared schema ideas + web replacement | Local theme/typography subset; exclude desktop-only/custom CSS until reviewed |
| `layoutList`, `layoutSave`, `layoutApply`, `layoutDelete` | Desktop-only | Existing presets include native bounds and pinning |
| `settingsExport`, `settingsImport` | Web replacement | Validated browser-file transfer, no secrets |
| `loginGet`, `loginSet` | Desktop-only | PWA installation is separate from launch at OS login |
| `folderPick`, `filePreview`, `fileApply`, `fileUndo`, `fileJournals` | Desktop-only | No arbitrary filesystem editing; local import uses a new web interface |
| `tagPresetsGet`, `tagPresetSave` | Deferred | Future metadata-only preset subset |
| `musicBrainz`, `coverArt`, `similarArtists` | Online-only, deferred | Separate CORS/privacy review |
| `acoustID`, `fpcalcPick`, `acoustidSave` | Deferred/native processing desktop-only | No fpcalc binary in web |
| `radioSearch`, `radioList`, `radioSave`, `radioDelete` | Online-only feature, deferred | Saved station records alone do not make streams offline |
| `podcastList`, `podcastSubscribe`, `podcastRemove`, `podcastDownload`, `podcastPositionGet`, `podcastPositionSet` | Online-only feature, deferred | Download/storage design belongs to optional Phase 7 |
| `providerStatus`, `providerSave`, `providerDisconnect`, `lastfmStart`, `lastfmFinish`, `scrobbleFlush`, `scrobbleClear` | Online-only, deferred | Separate web auth/secret/delivery-queue architecture required |
| `discordGet`, `discordSave` | Desktop-only | Native Discord presence connection |
| `serverCheck` | Online-only, deferred | Local player must not require a room server |

## Dependency and module audit

| Module / dependency | Finding | Reuse decision |
| --- | --- | --- |
| `src/preload/index.js`, `src/preload/overlay.js` | Electron IPC/webUtils; 160 main API and 8 overlay methods | Electron adapter only; no preload shim pretending every feature exists |
| `src/renderer/js/renderer.js` | Roughly 6,300 lines; eager API subscriptions, absolute-path playlist/current-song identity, settings persisted via IPC; already uses Media Session | Extract bounded rules/components gradually. Do not load this entire file as the web bootstrap |
| `src/renderer/js/audio/engine.js` | Browser APIs, but file URL conversion, two decks, Web Audio processing, timers and output routing are desktop-oriented | Reuse transport lessons and selected helpers; Phase 1 uses a minimal single audio element; explicit source resolver replaces file path identity |
| `audio/equalizer.js`, `audio/parametric.js`, `audio/devices.js` | Web Audio DSP is browser-shaped; output watcher uses best-effort device changes | Candidates after background/battery tests; no initial multi-device audio promise |
| `js/lyrics-parser.js`, `js/icons.js`, `js/art-accent.js` | Parser is standalone; icons are local SVG; accent uses browser rendering | Strong reuse candidates; bound artwork memory and avoid injecting untrusted markup |
| `js/settings-navigation.js`, `js/native-popups.js`, `js/roadmap-tools.js` | Existing DOM IDs/desktop controls; popup bridge and extensive API use | Reuse styling/component patterns; web-specific menus and capability-driven content required |
| `src/shared/media-formats.js` | Browser/CommonJS wrapper; direct/prepared lists describe Electron capabilities | Reuse extension helpers only; add a separate measured web support policy, never expose desktop list as web decoding guarantee |
| `services/library-store.js` | SQLite queries plus fs/path; track relations keyed by `filePath`; missing flags preserve history | Reuse model semantics, not module. Stable IDs/IndexedDB schema and app-owned bytes need new repositories |
| `services/database.js` | `better-sqlite3`, OS paths, forward migrations/backups; schema version 14 | Desktop-only implementation; preserve forward migration/recovery principles with IndexedDB transactions |
| `services/library-tools.js`, `library/index.js`, `library/metadata.js` | SQL and path dependencies; fuzzy search, scoring/normalization and smart-rule concepts are extractable | Port pure search/normalization selectively with meaningful tests; omit SQL/path dependencies |
| `services/lyrics.js` | fs/path/Node crypto/Electron net; sidecar discovery and provider chain | Extract pure text classification/validation if needed; web uses explicit imports and ID-based cache, provider requests deferred |
| `services/media-metadata.js` | `music-metadata.parseFile` and FFprobe fallback | New Blob/stream parser adapter; no Node parser entry or process fallback in web |
| Installed `music-metadata` 7.x | Desktop Node-oriented dependency; current upstream has browser Blob/stream entry points but is a different major/module contract | Evaluate/pin browser-compatible parser independently in Phase 2/5; do not upgrade desktop package or assume current docs describe installed 7.x |
| `services/remote-cache.js` | fs/Node streams/crypto, 100 MB file cap, 512 MB/2-day evictable cache | Do not reuse as offline-media storage; explicitly imported audio must not expire or be evicted by shell cleanup |
| `services/remote-playlist.js` | path/Buffer plus bounded downloads, HTTPS validation, rejects HLS | Pure playlist-entry rules can be extracted later; optional Phase 7 only |
| `services/room-client.js` | Node fs/path/crypto/ws, path-derived IDs, byte relay and reconnect | Protocol reference only; deferred browser WebSocket adapter must not expose arbitrary file reads |
| `services/playlist-formats.js` | M3U/PLS/XSPF lexical parsing mixed with node:path/node:url resolution and desktop extension list | Extract text parsing from path resolution; resolve imports against stable IDs and report unmatched/ambiguous entries |
| `services/settings-transfer.js`, `services/appearance.js` | Portable schema/validation ideas; settings transfer also requires a renderer EQ validator | Candidate shared validators after splitting native fields and checking dependency closure |
| `better-sqlite3`, `electron-store`, `node-taglib-sharp` | Native DB, Electron configuration, native tag writer | Exclude completely from web dependency graph |
| `ws`, `proxy-chain`, `proxy-agent` | Node sockets/proxies; web cannot set OS/custom proxies | Exclude; future rooms use browser WebSocket |
| `electron`, `@electron/rebuild`, `electron-builder`, `sharp`, `png2icons` | Desktop/runtime/native and build dependencies | Not browser runtime; optional asset generation remains build-time only |
| FFmpeg/FFprobe, yt-dlp/spotDL, fpcalc, MIDI renderers, workers/native helpers | Filesystem, processes or OS integration | Desktop-only; no wasm/native conversion project implied by PWA scope |
| `server/` (`express`, `ws`) | Existing room rendezvous/relay server | Keep independent. Static offline local player needs no running backend |
| Renderer HTML/CSS assets | Relative scripts/styles and local SVG icons; inspected CSS contains inline data SVG, no external font/CDN stylesheet dependency found | Build a complete local shell asset list; copied/extracted assets must be included in web precache audit. Provider/support hyperlinks are not shell dependencies |

### Proposed platform boundary

Keep desktop entry/packaging untouched. Use the plan's `pwa/`, `src/shared/`, `src/renderer/js/platform/`, and `tests/pwa/` locations as the starting layout; Phase 1 is a disposable vertical slice, not a whole-renderer rewrite.

- Settings/library/lyrics/backup repositories expose asynchronous domain operations with stable IDs; Electron maps IDs to desktop paths internally, web maps IDs to OPFS/IndexedDB keys.
- Source handles are disposable playback URLs, never track IDs or stored Blob URLs. Import jobs commit bytes before marking a track ready.
- Metadata parsing accepts File/Blob/stream inputs in web; expensive parsing runs in a bounded worker, artwork has size limits.
- Playback owns one element, queue state, permitted user-gesture resume and Media Session integration. Storage does not depend on the service worker staying alive.
- Capability flags hide native-only actions or offer a useful browser alternative. Unsupported APIs must not silently return successful no-ops.
- Cache Storage is for the versioned shell; IndexedDB for records; OPFS for audio if the target tests pass, IndexedDB Blob fallback otherwise. No main library/audio in localStorage.
- Web build/dev commands and dependencies are separate from Electron packaging. No service worker registered by the desktop entry and no Node polyfill bundle as a shortcut.

## Target format and physical-device test matrix

No physical-device support claim is made in Phase 0. Metadata recognition is independent of successful audio decoding. `canPlayType()` is advisory; the format becomes supported only after import, reopen, offline play, seek and track transitions pass on the A54.

| Fixture | Phase 1 priority | Status |
| --- | --- | --- |
| MP3, representative CBR and VBR | Required | Device test pending |
| AAC-LC in M4A; raw ADTS AAC separately | Required | Device test pending; extension/container is not codec proof |
| PCM WAV | Required | Device test pending |
| FLAC | Required feasibility sample | Device test pending |
| Ogg Vorbis, Ogg Opus, WebM Opus | Additional candidates after core four | Device test pending |
| M4B/MP4 variants including ALAC; large/long audiobook | Separate codec/container/position case | Device test pending; no blanket M4A/M4B/MP4 support |
| WMA, AIFF, APE, WavPack, MPC, TTA, TAK, MKA, DSF/DFF, tracker and MIDI formats | Outside initial advertised support | Desktop preparation is not available; report unsupported unless a later measured browser path is approved |
| Corrupt/mislabeled audio, large artwork, LRC/enhanced LRC, RTL/long filenames | Required failure/content cases | Device test pending |

Record exact device/Android/Chrome build, install mode, normal battery settings, storage estimate/persistence result, actual track count/bytes and fixture codec parameters when Phase 1 starts. Use a small functional queue first, then the user's approximately 1 GB batch; include a long track and repeated transitions. Do not turn an arbitrary track-count assumption into an acceptance claim.

Phase 1 acceptance: a prepared shell and saved track cold-launch offline after all app tabs are closed; seek and multi-track transitions work in tab/installed modes; Media Session handlers work where exposed; screen-locked playback is measured under normal battery settings. Record headset buttons, Bluetooth/wired disconnect, incoming audio interruption, switching audio apps, startup time, memory where measurable, storage overhead and a long playback session. If reliable locked-screen transitions fail, evaluate Capacitor/Media3 before the full port. A desktop automated result cannot close a physical-phone checkbox.

## Desktop regression baseline

Run on Windows, 2026-10-26, before any PWA/shared-code implementation. The audit changes only docs and the inventory script. These results are the baseline, not a claim that the entire test suite is green.

| Command (from `Rhythm Dock/`) | Result |
| --- | --- |
| `npm run test:db-migration` | PASS: legacy import, schema 14 upgrade, backup/reopen and 20,000-song paged search |
| `npm run test:player-layout` | PASS: control preservation, dock/stick/fullscreen layouts and scrub behavior |
| `npm run test:playlist-layout` | PASS: seven views, options, reorder, bounds and shared-queue restrictions |
| `npm run test:settings-layout` | PASS: eight categories in four layouts, controls, values, embedded tools and navigation |
| `npm run test:ui-smoke` | **FAIL** at `tests/pre-phase9-ui-smoke.js:637`, assertion `page flow chosen` (per-song tags navigation). Earlier checks passed including 211 MB streamed playback, queue handoff, EQ, interruptions and local settings. Output also reported missing `source-short.mp3`. Failure observed on the pre-PWA tree during this audit; root cause is not established |
| `node tests/formats-support.test.js` | PASS |
| `node tests/playback-open.test.js` | PASS |
| `node tests/platform-audio.test.js` | PASS |
| `node tests/platform-controls.test.js` | PASS |
| `node tests/audio-interruptions.test.js` | PASS |
| `node tests/playlist-formats.test.js` | PASS |
| `node tests/remote-cache.test.js` | PASS |
| `node tests/remote-playlist.test.js` | PASS |
| `node tests/roadmap-logic.test.js` | PASS |
| `node tests/room-client-integration.test.js` | PASS |
| `npm run test:proxy` | PASS: authenticated HTTP/SOCKS5 routing and settings |
| `node scripts/audit-pwa.js` | PASS: bridge classification and source evidence generation |

Preservation rule: rerun relevant unit/integration checks plus Player/Playlist/Settings layouts and database migration after shared extractions. Investigate the existing UI smoke failure before using that command as a clean regression gate; do not weaken/skip its assertion or call it a PWA regression without evidence. Full `npm test`, media-tool integrations, other OSes and physical-phone tests were not run as part of this audit.

## References revalidated for the audit

Reviewed 2026-10-26; recheck version-sensitive behavior during implementation:

- [MDN offline/background operation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation): service workers can be stopped; they are not a persistent playback service.
- [MDN storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria): persistence is a request, estimates are approximate, quota failures and user deletion need recovery.
- [MDN OPFS](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system): origin-private storage in a secure context; not the user's public music folder.
- [MDN Media Session](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API): metadata/actions require feature checks and device validation.
- [MDN canPlayType](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/canPlayType): reported likelihood is not a successful fixture playback test.
- [music-metadata upstream](https://github.com/Borewit/music-metadata): current Blob/web-stream parsing is a candidate for an independently pinned browser dependency; installed desktop 7.x remains unchanged.

## Phase 0 exit and next step

**Phase 0 complete:** the capability/dependency matrix, full bridge inventory, agreed initial scope/origin/device/size, format-validation policy and desktop baseline are recorded. No first-release capability is silently removed from Electron.

**Phase 1 may start next:** build the disposable local audio/storage/offline-shell/Media Session prototype and prepare measurable A54 test steps. Exact browser build, actual collection count and device measurements are execution evidence for Phase 1; they are not fabricated to close this audit. DNS/TLS inspection and isolated staging hosting must precede testing at the selected HTTPS origin. No feasibility pass or total-port estimate is claimed yet.
