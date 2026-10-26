# Offline PWA — Phase 1 feasibility lab

Date: 2026-10-26. **Prototype implemented, desktop-tested and deployed. Physical-phone go/no-go gate remains pending.** The user explicitly deferred the A54 tests and requested completion of the other work. Do not mark those tests passed or start the full port on the strength of desktop results alone.

Test URL: **[music.alibadiee.ir/rhythm-phase1/](https://music.alibadiee.ir/rhythm-phase1/)**.

The user approved this staging subpath after inspection found an existing Lyrion/root application. The future production origin/base remains `https://music.alibadiee.ir/` at `/`; the disposable prototype has its own scope, cache prefix, database and audio directory. It is an unlisted, noindex test page, not an authenticated private site or a production release.

## What was built

Source: `pwa/phase1/`. This is an independent, dependency-free browser vertical slice, not a duplicated desktop renderer. Electron source, IPC contracts, SQLite schema and packaging file list remain unchanged.

- A touch-friendly import/queue/player screen, one native HTML audio element, previous/next, actual `ended`-driven transitions, queue repeat and 0.5–2× speed. Playback restoration never autoplays.
- Explicit multi-file imports, copied sequentially to OPFS after a write-capability probe. IndexedDB Blob storage is the fallback when OPFS is unavailable. The queue stores stable UUIDs, filenames, byte counts, backend and availability, not desktop paths or durable Blob URLs.
- Staged `importing` → byte write → size validation → `ready` records. Interrupted imports become failed entries and their partial audio is removed on reopen. Missing audio is marked missing when opened. Quota/write errors do not create falsely ready records. Cancellation stops after the current file.
- IndexedDB queue order via creation time, selected track/position, speed, repeat and local test notes. A Web Lock prevents simultaneous lab windows from importing/playing against the same state on supported browsers. Blob URLs are revoked when sources change.
- A manifest with regular/maskable PNG icons, install prompt/help, and a minimal ten-asset versioned service worker. A “Shell ready offline” badge appears only after the controlling worker confirms every shell entry is present. Audio is separate from shell caches.
- Strict shell URL matching; no API/audio/arbitrary-route HTML fallback. Failed shell installation deletes the incomplete new cache and leaves the previous worker usable. No forced worker activation or reload during playback.
- Feature-detected Media Session play/pause/stop/previous/next and seek-to/forward/backward actions, metadata and position state. Media actions are not a native background playback service.
- Visible origin usage/quota/persistence estimates, explicit persistence request, per-track removal, and an exportable local JSON report with session mode, user agent, startup/storage/heap measurements, import timing, actual playback/seek/error/action events and notes. Events and sessions are bounded. Reports can contain filenames and are only downloaded by an explicit action.
- No user music upload, account, analytics, provider calls or remote downloads. Imported music remains in the browser. The report does not contain audio and is not a library backup.

Phase 1 deliberately does not implement the full library, browser tag parser, artwork/lyrics UI, production migrations, comprehensive recovery, smart playlists, DSP or a production update experience. Those belong to later phases. Keep originals: this lab's imported copies are disposable and are not automatically migrated to the eventual production database.

## Automated verification and measurements

Environment: Windows desktop, **Chrome 155.0.8059.85**, headless, 393×852 viewport. This is a desktop browser with a narrow viewport, **not** an Android emulator or physical A54. No autoplay-policy override or TLS validation bypass was used.

| Check | Result |
| --- | --- |
| Real local WAV import, play, seek and speed | PASS; native element time advances |
| MP3, AAC-LC in M4A, raw ADTS AAC, FLAC | PASS in desktop Chrome; generated 3-second sine fixtures encoded with FFmpeg 6.1.1, played and sought individually |
| No uploads / no autoplay on import or restore | PASS; request count unchanged during local import and restored audio remains paused |
| Full browser process close, relaunch with browser networking offline | PASS; cached shell, imported audio, queue and saved position survive |
| Track completion → next track offline | PASS; actual `ended` event and new element playback, not a synthetic ended dispatch |
| Media Session registration and software action dispatch | PASS; play, pause, previous, next and three seek handlers drive the real audio element. This does not test physical buttons or Android OS integration |
| Second lab window | PASS; excluded by Web Lock; user sees an explanation |
| OPFS and IndexedDB Blob fallback | PASS; both survive browser close and offline relaunch with actual playback |
| Missing audio | PASS; entry changes to missing, with reimport guidance |
| Quota failure | PASS with injected `QuotaExceededError` at the actual byte-write boundary; no ready row |
| Interrupted staged import | PASS; partial audio removed and row becomes failed on reopen |
| Missing asset in a new service-worker version | PASS; incomplete cache removed, old shell/library still reopen offline |
| Unknown API route offline | PASS; request fails, rather than returning app HTML |
| Synthetic 1 GiB library | PASS; 64 sequential 16 MiB imports (repeated synthetic WAV content), browser close, offline reopen and playback |
| Public HTTPS/CDN staging | PASS in normal Chrome certificate validation; worker/application MIME types, cache/scope headers, strict 404, real local WAV import and full browser-close/offline relaunch |
| Existing root application | PASS; response SHA-256 unchanged before/after deployment, and HTTPS root still serves its original page |
| Mobile visual layout | Inspected full-page 393 px screenshot; no horizontal overflow observed; physical touch/TalkBack not tested |

Observed desktop measurements, not performance promises:

| Measurement | Observation / limit |
| --- | --- |
| 1 GiB batch | 1,073,741,824 audio bytes, 64 entries, 2,910 ms test elapsed including report extraction; synthetic content and desktop storage, not a representative phone collection |
| Storage after batch | Origin estimate 1,074,952,021 bytes; approximately 1.15 MiB above copied audio, including shell, records and report events; approximate browser accounting |
| Sampled peak JS heap during batch | 195,768,557 bytes (~187 MiB), sampled at 100 ms. Excludes native/browser-process memory, can miss peaks and is not a phone memory/battery result |
| Public-path initial hydrated UI / shell readiness | 55 / 286 ms measured **from app module execution**, excluding browser startup and earlier document/network load |
| Public-path cold offline hydrated UI / shell readiness | 54 / 57 ms, same measurement boundary; one isolated desktop sample |
| Persistence | Not granted in the isolated automated profiles; durable normal reopen still passed. No guarantee against eviction/user site-data deletion |

Automated results are retained in [the checked-in summary](offline-pwa-phase-1-results.json). Full browser profiles and raw exported reports remain in OS temp and use no personal Chrome profile. The optional large-library test removes its synthetic imported media through the lab storage API after measuring it, unless `PWA_KEEP_TEST_PROFILE=1` is set.

Reviewed layout: [393 px prototype screenshot](images/offline-pwa-phase1.png). The screenshot and sanitized result summary are retained in the repository; full browser profiles and raw exported reports remain local.

Desktop preservation checks rerun: API audit, Player/Playlist/Settings layouts, database migration and authenticated proxy tests all passed. No desktop shared-code extraction was necessary. The previously recorded broader UI smoke failure at `page flow chosen` is unchanged; that suite was not represented as green or rerun for this isolated prototype.

## Hosting and rollback

- DNS resolves through the existing ArvanCloud CDN. Public TLS succeeds in normal Chrome validation. Origin Nginx uses the site's existing origin certificate; no certificate, CDN account, DNS or Gitea setting was changed.
- Only the approved `/rhythm-phase1/` location was added through `/etc/nginx/snippets/rhythm-phase1.conf`, included by the existing `Prod__DK__Lyrion.nginx` server block. The root proxy and room API remain untouched.
- Static release: `/var/www/rhythm-pwa-lab/releases/20261026T200028Z-oa1kAg`, served through `/var/www/rhythm-pwa-lab/current`. Site backup: `/var/www/rhythm-pwa-lab/backups/20261026T200028Z-site.conf`.
- Reproducible configuration: `deploy/pwa-phase1.nginx.conf`; deployment helper: `scripts/deploy-pwa-phase1.sh`. It accepts only a ten-file shell archive, uses a deployment lock, keeps releases/backups and validates Nginx before reload. Failed validation restores the prior site configuration.
- Responses use `Cache-Control: no-cache, max-age=0, must-revalidate`, `Service-Worker-Allowed: /rhythm-phase1/`, correct script/manifest types, noindex and restrictive CSP. Public worker responses were observed as CDN `BYPASS`. Unknown paths return 404.
- Disable this first deployment by restoring the saved server config to the resolved original site file, then running `nginx -t` and reloading Nginx. For subsequent releases, restore the previous `current` symlink and compatible configuration. Keep browser data and releases intact when rolling back; do not clear the whole origin.
- A later shell change must change `VERSION` in `sw.js` and the cache name before deployment. Keep the default waiting lifecycle; close all lab windows after a session to activate a new version. Production update/schema compatibility remains later-phase work.

**Origin boundary:** service-worker scopes and database names isolate behavior, but browser quota, site-data deletion and trust are origin-wide. “Clear site data” can also remove the existing root application's browser data. Use per-track Remove for this lab; do not clear the origin to clean test audio. No origin-wide storage clear is used by automated staging checks.

## Run and verify locally

From `Rhythm Dock/`:

```text
npm run pwa:phase1
# Open http://localhost:4173/rhythm-phase1/
npm run pwa:phase1:icons
npm run test:pwa-phase1
npm run test:pwa-phase1:remote
```

There are no browser runtime dependencies. Icon generation uses the existing build-time `sharp`. Automated browser tests require Playwright and Chrome: set `PWA_PLAYWRIGHT_MODULE` to an external Playwright module directory if it is not on Node's module path, and optionally `PWA_CHROME` to a Chrome/Chromium executable. The tests use isolated temporary profiles; they never attach to personal Chrome. The remote command contacts the approved staging URL explicitly; `PWA_REMOTE_URL` may override it for another approved deployment.

The default local suite generates WAV fixtures without external tools. To include encoded formats, create `tone.mp3`, `tone.m4a` (AAC-LC), `tone.aac` (ADTS) and `tone.flac` with FFmpeg from a 3-second sine source, then set `PWA_AUDIO_FIXTURES` to that directory. Set `PWA_LARGE_LIBRARY=1` for the optional ~1 GiB storage test; reserve at least 2 GiB temporary free space. Fixture generation/conversion is test tooling only and is not shipped in the PWA.

## A54 acceptance procedure — user deferred

Target: Samsung A54 / Android 16 / Chrome; approximately 1 GB of actual music. No result below has been inferred from desktop tests. Exact Chrome/OS build, available space, headset model and battery settings still need recording.

1. Open the test URL in Chrome while online. Record the Chrome version and normal battery settings in Test notes. Wait for **Shell ready offline**. Import a small queue of real MP3, AAC/M4A, WAV and FLAC files; verify play and seek individually. Request persistent storage and record the actual result.
2. Install from the app button or Chrome menu. Test both tab mode and the installed app separately, closing the other mode first (the lab allows one owner window). Confirm the report records the correct standalone state.
3. Pause at a recognizable position. Close every lab tab/window without clearing site data; enable airplane mode, reopen from history/home icon and confirm shell, track list and position. Tap Play; verify seek, previous/next and automatic transitions. Do not count a warm tab as a cold launch.
4. In each mode, let at least two tracks finish with the screen locked. Check Media Session metadata, pause/play/previous/next and seek controls where Chrome exposes them. Record stalled transitions and whether manually reopening the app recovers.
5. Try wired/Bluetooth buttons and disconnects, an incoming call/audio interruption, switching to another audio app and returning. Record actual pause/resume behavior; do not expect automatic resume after a call.
6. Import the representative ~1 GB batch, noting track count/bytes/import time and storage estimates. Repeat the cold offline playback test and a long session (suggested minimum 60 minutes) with normal battery settings. Record elapsed time, battery before/after, charging state, screen lock time and every interruption. Optional heap values do not replace native-memory/battery observations.
7. Save notes and export the local report after each mode/session. It includes filenames/browser details; review before sharing. Remove test copies via per-track Remove; retain original music.

| Required phone result | Status |
| --- | --- |
| Exact Chrome/Android build and available storage | Pending — user deferred |
| Actual format decode/seek matrix | Pending — user deferred |
| Installed and tab cold airplane-mode launches | Pending — user deferred |
| Screen-locked automatic transitions | Pending — user deferred |
| Physical headset controls/disconnects and interruptions | Pending — user deferred |
| ~1 GB representative collection import/reopen | Pending — user deferred |
| Phone startup/storage/native-memory observations | Pending — user deferred |
| Long playback session / battery / interruptions | Pending — user deferred |

**Gate decision: pending physical-device evidence.** All independent implementation, desktop automation and staging work is ready for review. If locked-screen transitions consistently fail on the A54, evaluate Capacitor/native Media3 before committing to the full port. A service worker cannot keep the audio page alive indefinitely. Phases 2–12 have not started.

References rechecked during implementation: [service worker lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers), [OPFS writable files](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable), [Media Session actions](https://developer.mozilla.org/en-US/docs/Web/API/MediaSession/setActionHandler). These provide API contracts; they do not certify phone background reliability.
