# Offline PWA — Phase 5 local imports and offline library

Implemented **2026-10-30**. Staging: [music.alibadiee.ir/rhythm-web/](https://music.alibadiee.ir/rhythm-web/). Desktop Chrome and HTTPS tests pass. Physical A54 testing remains deferred; Android codec/background/persistence acceptance is not inferred from these results. Phase 6 has not started.

## User workflow

Library now supports explicit multi-file imports, search, title/recent sorting, availability filters, liked tracks, named playlists and per-track actions. Results are paged in groups of 40 with accessible buttons/status, bounding DOM size rather than rendering thousands of rows. The in-memory list contains metadata only, never the entire audio collection.

Import explains the extra app-owned copy, total selected MiB and the requirement to keep the page open. Each file receives a saved/possible-duplicate/failed-or-unsupported report. A progress bar tracks batch/byte progress. Cancel terminates the metadata worker or aborts a byte write, leaving completed files intact and staged failures recoverable. Quota failure stops the remaining batch; other per-item failures allow subsequent files to continue. Startup recovery remains Phase 4's storage behavior.

Files are limited to 5,000 per batch, 2 GiB per item, non-empty content, and the storage layer's estimated quota plus safety margin. Directory selection is deliberately omitted until phone compatibility is measured. No phone filesystem scanning, remote download, upload, native tagging or desktop path import occurs.

The worker parses real container/codec/duration information; the browser then probes the selected audio with a temporary HTML audio element. A successful probe is necessary before copying bytes. Misleading extensions/MIME do not establish support; invalid/unrecognized content is reported per file. Metadata and a short decode probe do not prove that every frame of a long file is uncorrupted or that its codec will work on another phone; later playback errors mark a stored track unsupported while retaining its bytes.

## Metadata, artwork, fingerprints and memory

- The web build has a separate locked toolchain in `pwa/package.json` / `pwa/package-lock.json`: **music-metadata 12.3.2** and **esbuild 0.28.2**. Electron's existing music-metadata 7.x dependency and packaging are unchanged. Run `npm ci --prefix pwa` before web builds on a fresh checkout.
- `metadata-worker.js` uses the parser's browser Blob entry via an esbuild `platform: browser` bundle. No Node file/parser entry or native runtime module is shipped. The bundled worker is local, hash-verified and included in the offline shell; dependency license notices are embedded in its output.
- One worker and one file are active per importing tab. A cross-tab batch Web Lock prevents simultaneous UI imports and the resulting duplicate-check race. Worker timeout is 30 seconds; audio metadata probe timeout is 15 seconds. Cancellation terminates the worker and releases the batch lock. No whole-library audio buffer is created.
- Extracted fields: title, artist, album, genre, container, duration and optional embedded lyrics. The first picture within the 2 MiB entry budget can be stored; Phase 4's total artwork budget remains 32 MiB. If artwork cannot be saved, audio import succeeds with an explicit warning. For files over 64 MiB, cover extraction is skipped and the report explains why. Large/malicious tag structures still depend on parser safeguards; physical-device memory profiling remains pending.
- Fingerprint policy **sample-v1**: SHA-256 over file byte length plus the first and last 1 MiB, at most ~2 MiB of samples plus a similarly bounded combined buffer. It is a **possible duplicate heuristic**, not a full-file identity proof: different files with identical size/start/end and changed middle bytes can collide under this policy.
- A ready track with matching size/fingerprint is explicitly reported and skipped; existing bytes/metadata are never overwritten. To deliberately keep both, change the source content or await a later explicit duplicate override; this build has no “keep both” override. Missing/failed/unsupported records do not block a fresh import. Track IDs remain UUIDs independent of paths/fingerprints.

## Offline library, recovery and playback slice

Likes and named playlist membership persist in the storage repositories. Users can create playlists, add/remove tracks, and queue tracks; the queue offers selection, removal and moving items up. Its visible portion is bounded to 40 items around the current track. Shuffle and repeat-queue preferences persist with ordered IDs, selected index and playback position. Audio uses one element and a released/recreated Blob source lease. Playback restores paused after reopening and starts only through a user action. Basic previous/next/ended handoff, native seek/pause/play controls and explicit Stop are provided so this phase's imported collection can be used offline. Stop releases the current source so Storage can delete its app-owned bytes.

The Phase 6 work remains separate: Media Session wiring, detailed lifecycle/audio-focus reconciliation, screen-off reliability, headset/call tests and battery/performance validation are not claimed by this slice. Shuffle chooses a different random next entry rather than maintaining a complete shuffled-history cycle. No gapless/crossfade/DSP/native routing promise is introduced.

Unavailable tracks expose **Reimport**, using explicit file selection and the same import validation. Successful reimport maps playlist/queue references to the newly imported ID, preserves a like and copies old lyrics if the new track has none. The old unavailable entry is retained for explicit removal in Storage; it is never silently overwritten/deleted. User-edited metadata is not blindly copied over the new file's freshly parsed tags. If the source is currently leased, stop it before deleting its old copy.

“Edit metadata” changes only app-library title/artist/album/genre. It never rewrites the selected original or embedded audio tags. Artwork and lyrics are shown in Player; the local shared LRC parser selects timed lines as playback advances. Plain/full lyrics remain available in a disclosure. Word-level karaoke layout is not part of this phase.

## Lyrics and playlist files

LRC/TXT import is capped at 1 MiB and always presents explicit track confirmation/selection. Matching stems narrow the choices; duplicate stems are labelled ambiguous, and unmatched files let the user choose manually. Imported/manual lyrics persist locally. Embedded plain lyrics and millisecond-based synchronized lyric tags are extracted by the parser; lyrics stored from large tags are bounded to 200,000 characters.

Playlist inputs: M3U/M3U8 (file list), PLS, XSPF and `rhythm-playlist` JSON, at most 1 MiB / 10,000 entries. Exact local IDs resolve first. A unique local basename may resolve a relative entry. Absolute desktop paths, remote links, missing names and ambiguous basenames are retained as **unresolved**, with visible text and a count rather than guessed phone filesystem access. Select the imported playlist to review unresolved names later. This is not an HLS downloader.

Selected named playlists export local IDs/original filenames and unresolved entries as JSON, explicitly without audio. Full portable library backup/merge is Phase 9 work. Exported path/name data should be reviewed before sharing. Untrusted filenames/tags/lyrics and unresolved paths use text rendering; XSPF is parsed as XML without executing markup.

## Verification

`npm run test:pwa-phase5` passes in isolated real desktop Chrome profiles, locally and against the live HTTPS path with normal certificate validation. It covers:

- Real WAV imports through worker → parser → browser audio probe → durable storage.
- Mixed valid/corrupt batch with partial success; explicit duplicate skip; cancellation; no upload requests.
- Likes, playlist membership, local metadata edit/search, manual lyric matching, desktop-path/missing playlist reporting.
- Actual audio playback/seek and full Chrome process close/offline reopen with saved queue, position, shuffle/repeat and library records; restore is paused.
- Optional fixtures (`PWA_AUDIO_FIXTURES`): actual MP3, AAC-LC/M4A, ADTS AAC and FLAC imports; tagged MP3 verifies title/artist, embedded artwork and USLT lyrics extraction.
- Optional `PWA_LARGE_LIBRARY=1`: **64 distinct synthetic 16 MiB WAV files / 1 GiB** imported through the full worker/probe/storage pipeline, then full browser-close/offline reopen. Observed import duration **6,985 ms** on desktop, not a phone performance promise. Synthetic bytes were removed afterwards using the storage API; reports/profiles remain isolated in OS temp.

The 393 px library/player screenshots were inspected; long metadata uses wrapped text and lists remain paged. This is not a TalkBack or physical-touch certification. Phase 2/3/4 suites, API audit, folder-next, Player/Playlist/Settings layouts and database migration checks also pass. Existing shortcut conflicts were logged by Electron without failing layout checks. The broad pre-existing UI smoke failure remains recorded in Phase 0 and is not represented as green.

`npm audit --prefix pwa --registry=https://registry.npmjs.org` reported **zero known vulnerabilities** for this separate locked toolchain at verification time. The configured mirror does not support npm's audit endpoint, so the official registry was used for that read-only check. This is not a guarantee against parser defects or a substitute for future dependency review.

Run from `Rhythm Dock/`:

```text
npm ci --prefix pwa
npm run web:build
npm run web:dev
npm run test:pwa-phase5
```

Playwright/Chrome overrides are unchanged from prior phases. `PWA_AUDIO_FIXTURES` optionally points to `tone.mp3`, `tone.m4a`, `tone.aac`, `tone.flac` and `tagged.mp3`; `PWA_LARGE_LIBRARY=1` needs temporary free space for the 1 GiB copy. Set `PWA_REMOTE_URL=https://music.alibadiee.ir/rhythm-web/` to run the same synthetic UI acceptance against approved staging; test audio remains local in that isolated browser profile.

## Hosting and remaining acceptance

The deploy archive now includes `library.js`, `lyrics-parser.js` and `metadata-worker.js`; the worker's dependency bundle joins the validated shell. No CDN runtime script/font is needed. Existing root/lab sites, Gitea and room services remain intact. Updating the web app follows Phase 3's natural waiting lifecycle: close all web player windows after finishing work to activate the new shell.

Final release: `/var/www/rhythm-web/releases/20261030T141231Z-w0vVzF`; configuration backup: `/var/www/rhythm-web/backups/20261030T141231Z-site.conf`. Previous Phase 5 candidate: `/var/www/rhythm-web/releases/20261030T140829Z-BVTdad`. Phase 4 rollback target: `/var/www/rhythm-web/releases/20261030T130056Z-9GTW25`. Preserve the library database and OPFS directory on rollback; Phase 4 can manage the same stored byte records even though it lacks the new import/player UI. No schema-version bump or destructive migration is needed for optional metadata/likes fields.

**Phase 5 implementation/desktop acceptance complete.** Users can import a batch, restart offline, find tracks and play without selecting originals again. The real approximately 1 GB A54 collection and phone codec/background behavior remain user-deferred acceptance, not replaced by synthetic desktop results. Phase 6 has not started.
