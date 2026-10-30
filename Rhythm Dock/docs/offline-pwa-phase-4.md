# Offline PWA — Phase 4 storage foundation

Implemented and verified **2026-10-30**. Staging: [music.alibadiee.ir/rhythm-web/](https://music.alibadiee.ir/rhythm-web/). Physical A54 checks remain deferred. Phase 5 import/library UI and Phase 6 playback UI are not included in this storage milestone.

## Data and repository boundary

`src/renderer/js/platform/storage.js` supplies `RhythmWebStorage.WebLibrary`. The web adapter now exposes real library reads, lyrics records, source leases and `platform.storage`. Unimplemented metadata parsing and portable backups still report unavailable; `localImport` remains false because the user-facing batch import workflow belongs to Phase 5.

Database: **`rhythm-web-library`, version 2**. Stores:

| Repository | Records / ownership |
| --- | --- |
| `tracks` | UUID, sourceType, originalName, MIME/container, byteSize, metadata, duration, storageKey/backend, availability, createdAt/updatedAt, optional fingerprint |
| `playlists`, `queue` | ID-keyed records; ordered `trackIds` reference stable track IDs |
| `lyrics`, `artwork` | Track-ID-keyed text/Blob records; deleting a track removes its related records |
| `settings` | ID-keyed library settings repository; existing shell theme/tab preferences remain in `rhythm-web-shell` so older shell builds retain their contract |
| `importJobs`, `downloadJobs` | Durable job state keyed by track/job ID; remote download execution remains optional Phase 7 |
| `media` | IndexedDB Blob fallback keyed by storage key; OPFS stores bytes in the dedicated `rhythm-web-audio` directory instead |

Version 1 is the baseline record-store schema; version 2 adds track indexes and migrates legacy `ready` to `ready-offline` with timestamps inside the upgrade transaction. The implementation never deletes/recreates the database to migrate. Version changes close older connections; blocked upgrades ask users to close old tabs and reload. Opening a newer unsupported database fails with update guidance rather than deleting it.

Availability is explicit: `importing`, `ready-offline`, `online-only`, `downloading`, `missing`, `failed`, `unsupported`. The storage layer validates states during recovery; the import/codec UI will set unsupported states in Phase 5. This phase validates bytes, **not audio decoding**. Fingerprinting, parser metadata/duration and complete file-type/corruption detection remain Phase 5 work; their fields exist without invented values.

Repository methods are internal APIs for trusted app modules, not a public arbitrary-record import format. Portable backup validation and full playlist/queue editing rules arrive in their planned phases. Never persist temporary Blob URLs as IDs; repository writes reject records containing them.

## Durable writes, recovery and coordination

- OPFS is selected only after an actual create/write/close/remove probe. Without it, imports write File/Blob values to IndexedDB. Existing OPFS records are not erased or declared missing merely because that API is temporarily unavailable; opening reports the problem and asks for a supported session.
- `importFile(file, {signal, onProgress})` acquires the origin-wide library write lock, checks quota safety margin, commits an importing track and writing job, copies bytes, verifies persisted byte length, then commits the ready track/completed job atomically. OPFS uses a stream pipeline; fallback stores the Blob directly. No whole-library audio buffer is assembled.
- Abort/write/quota errors remove partial bytes and leave failed metadata/jobs. If cleanup cannot complete, the job records cleanup pending. If metadata cannot be updated because storage is failing, the durable importing marker remains recoverable on the next open.
- Startup recovery runs under the same lock as mutations, so it cannot mistake an active import in another tab for a crashed job. It cleans interrupted writes, marks their jobs failed, reconciles ready records whose bytes are missing/wrong-sized, and removes unreferenced OPFS files/Blob keys. Orphan cleanup only touches this library's dedicated audio directory/fallback store, never user files, lab storage or shell caches.
- All mutating repositories use Web Locks. Browsers without Web Locks show that safe writes are unavailable and reject mutations; no unsafe successful fallback is reported. Schema upgrades also rely on IndexedDB's transaction/version coordination.
- `sources.open(id)` obtains a cross-tab playback lock and shared per-track lease, then returns a regenerated Blob URL and idempotent `release()`. One source owns playback; release URLs before switching tracks. Closing the library releases its leases; browser termination releases locks. The playback controller itself is Phase 6 work.
- Deletion takes an exclusive per-track lock, refusing while a source is leased. It marks deletion before byte removal so interruption can be recovered, then deletes related records and filters track IDs from playlists/queues in one metadata transaction. It never touches original user files.
- Estimate-based reservation retains at least **16 MiB or 10% of the incoming write**, whichever is larger. Quota estimates are advisory; actual write exceptions remain handled. Persistent-storage requests display the browser's actual granted state; refusal does not turn a saved file into a permanence guarantee.
- Artwork is limited to **2 MiB per entry / 32 MiB total**. The repository rejects excess rather than silently evicting audio. No optional remote-resource cache exists yet. Shell updates remove only their own obsolete shell caches and never imported audio.

## Storage manager

Settings now shows approximate audio/artwork totals, total origin usage, cache usage when the browser exposes usage details, quota, persistence state, backend and whether safe writes are supported. Estimates may include other same-origin applications. The manager offers explicit persistence request, saved-audio recheck/recovery, per-track availability/error text and per-track deletion confirmation. Filenames are rendered as text, including HTML-like strings.

Missing/failed records explain that the original must be reimported; the actual reimport picker and matching workflow arrive in Phase 5. Private browsing/site-data deletion warnings are visible. Storage denial/failure is reported in the shell instead of starting with an empty successful library. Actual private-mode retention on Android has not been tested.

## Verification

`npm run test:pwa-phase4` passed in real desktop Chrome with isolated temporary profiles and synthetic bytes:

- OPFS durable-byte validation, source leases, lyrics/playlists/queue/artwork repositories, literal filename rendering and cross-tab playback/deletion exclusion.
- Full Chrome process close and offline reopen preserve audio and records. Removal cleans related records and playlist/queue references.
- Injected `QuotaExceededError`, stream cancellation, interrupted jobs, missing bytes and orphaned files recover without falsely ready tracks.
- IndexedDB Blob fallback survives browser-close/offline reopen with OPFS deliberately unavailable.
- Real v1→v2 migration preserves IDs/history fields; reconciliation marks absent bytes missing. A deliberately aborted upgrade rolls back its deletion and version bump atomically.
- Recovery waits for a deliberately paused write; it does not fail a live import. Safety-margin rejection and missing-Web-Locks mutation rejection pass.
- Oversized artwork and persisted Blob URLs are rejected.

The fixtures validate persistence and bytes rather than codec support; Phase 1's separate audio tests remain the playback evidence. No actual disk exhaustion or OS crash was induced: quota/abort/partial-write paths use targeted failure injection. No production music is uploaded or read. Desktop headless results do not certify Android eviction, private browsing or phone playback behavior.

Phase 2 and Phase 3 browser suites passed after integration, including digest-verified shell readiness, failed updates, old tabs, full offline restart and responsive navigation. The live HTTPS/subpath regression also passed after deployment. Desktop API audit and folder-next checks passed. Player/Playlist/Settings and database migration regressions are recorded with this phase's verification run; the pre-existing broad UI-smoke failure remains outside the green baseline.

The storage manager screenshot at 393 px was visually inspected, including a literal `<img src=x>` filename. Full evidence remains in isolated OS-temp profiles; no personal Chrome profile is used. Reproduce from `Rhythm Dock/` with `npm run test:pwa-phase4`; use `PWA_PLAYWRIGHT_MODULE` and `PWA_CHROME` overrides as in earlier phase reports.

## Staging and rollback

Final release: `/var/www/rhythm-web/releases/20261030T130056Z-9GTW25`. Previous Phase 4 candidate: `/var/www/rhythm-web/releases/20261030T125846Z-ysbT0n`; Phase 3 rollback target: `/var/www/rhythm-web/releases/20261030T125144Z-xgovOc`. Final server configuration backup: `/var/www/rhythm-web/backups/20261030T130056Z-site.conf`. The deploy allowlist adds `platform/storage.js`; all fourteen packaged files and their build hashes are validated before Nginx reload. Root and Phase 1 locations are untouched.

The content-derived worker version changes automatically and waits for old windows to close. To roll back this UI to Phase 3, restore the previous compatible release symlink and validate/reload Nginx; leave the library database and OPFS directory intact. Phase 3 never accessed the new library database, so it leaves it preserved. Any future rollback to a library-aware older schema must pass compatibility checks; do not bypass VersionError or clear site data.

**Exit criterion met for the automated storage foundation:** interruption, migration, quota and missing-data checks leave recoverable records with no falsely offline-ready audio. Device-specific persistence/eviction behavior and the deferred A54 gates remain pending. Phase 5 is the next implementation phase, not started by this commit.
