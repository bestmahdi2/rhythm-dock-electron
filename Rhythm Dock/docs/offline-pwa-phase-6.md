# Offline PWA — Phase 6 playback and phone integration

Implementation and desktop/HTTPS verification: **2026-10-30**. Staging: [music.alibadiee.ir/rhythm-web/](https://music.alibadiee.ir/rhythm-web/). **Physical A54 playback matrix remains pending**, consistent with the user's deferred phone tests. Do not interpret desktop tests or simulated visibility/lifecycle events as a screen-lock, headset, call or battery pass.

## Central playback ownership

`pwa/app/playback.js` supplies `RhythmPlayback`, the single owner of the production web audio element, source leases, Media Session state, lifecycle handling and playback saves. Library UI retains queue/library editing and asks the controller to load/play/pause/seek/stop/change speed. The audio element's actual events, currentTime, duration, paused, ended and error state drive the UI; there is no parallel playing boolean or foreground-timer queue advance.

Controls include native play/pause/seek/volume, explicit previous/next/Stop, 0.5/0.75/1/1.25/1.5/2× speed, queue repeat and shuffle. Playback rate and volume persist along with ordered track IDs, selected index and position. Playback restores **paused**, including a cached/offline process restart. A rejected autoplay request offers a user-action instruction; interruption never triggers a timer-based automatic resume.

Track selection uses a generation token and serialized source acquisition. Rapid next/previous requests discard and release stale leases before acquiring the current cross-tab playback lock. Stop releases audio/artwork Blob URLs and clears Media Session playback/position state so another player can take ownership. Queue edits/rechecks remove deleted references rather than reintroducing them on the next save. Missing/unsupported queued tracks are skipped on next; a nonrepeating queue stays finished at its end. Shuffle still chooses a different random available next entry; a complete shuffled-history cycle is not implemented.

## Media Session and lifecycle

- Feature-detected play, pause, stop, previous, next, seek-to, seek-forward and seek-backward handlers call the same controller/queue actions as the UI. Unsupported actions are independently ignored by the adapter; rejected async actions show an error rather than becoming unhandled promises.
- Track title/artist/album and local artwork populate Media Session metadata. Playback state follows actual audio state. Position state uses finite duration/current position/rate, is updated on relevant events and bounded playback ticks, and clears when there is no source. Seek offsets clamp to the valid duration; optional fastSeek is used only when requested/supported.
- Timeupdate persistence runs at most once per five seconds during ordinary playback. Pause/seek/volume/rate/source/lifecycle events request additional saves. Pending save requests coalesce to the latest snapshot while one transaction is in flight, avoiding a growing write queue. Snapshots bind position to the actual current source's ID/index, not a newly edited queue's unrelated track.
- Visibility changes save/reconcile state without pausing hidden audio. Native `ended` advances the queue even without a foreground animation loop. The app has no watchdog trying to restart audio after an interruption.
- `freeze` requests a bounded save; `resume` and visible-page restoration reconcile actual source/storage state. `pagehide` snapshots position, requests a save and releases audio. A BFCache-style `pageshow` restores the source **paused**. IndexedDB connections are no longer closed immediately on pagehide, which previously could race pending saves or break a restored page.
- Lifecycle events and async writes are best effort; the browser may terminate a page without delivering them. The periodic/event saves reduce loss but do not promise exact final-position persistence after force-stop, OS kill or reboot.
- Reconciliation checks that current bytes still exist and match recorded length. Missing bytes mark the track missing with reimport guidance, stop/release playback and never autoplay a replacement. Native decode/unsupported-source errors mark unsupported while retaining saved bytes; read/interruption errors receive distinct guidance. The next explicit user action can select/reimport another source.
- Lyrics line computation is skipped while hidden and catches up when visible. Artwork work is bounded per track; there is no continuous artwork animation, visualization, Web Audio graph or whole-file decode buffer in the controller.

## Phone behavior and product limits

The OS selects the audio output. This phase does not request microphone permission, pair Bluetooth devices, select arbitrary hardware or create multiple outputs. Browser/OS behavior determines audio focus, headphone disconnects and call interruptions; when the audio element pauses the app reflects/saves that state, without automatic resumption. Native guarantees unavailable to the browser are not simulated.

Gapless handoff, crossfade, equalizer, waveform, visualizer and advanced Web Audio processing are **not supported in this web edition**. They remain on desktop. Processing is deferred until physical background reliability, latency and battery measurements justify it. The Player includes these limitations and the need for A54 screen-lock testing in its visible help.

No service worker, timer or Media Session registration makes the page an always-running Android audio service. If the A54 consistently fails automatic locked-screen transitions, revisit the plan's Capacitor/native Media3 fallback before claiming reliable phone background playback.

## Verification

`npm run test:pwa-phase6` passed locally and at the real HTTPS staging URL in isolated desktop Chrome profiles with normal autoplay/TLS policies. It uses real native WAV playback and Media Session APIs, wrapping registered callbacks only to invoke software actions and observe position state. Tests include:

| Scenario | Result / evidence boundary |
| --- | --- |
| Paused queue/position/rate/volume restoration | PASS; actual element state and stored records |
| Media Session title/artist/artwork/playback state | PASS; native API values |
| Play/pause/stop/previous/next and three seek actions | PASS through software invocation of registered handlers; **not** physical headset/notification button testing |
| Playback speed and Media Session position state | PASS |
| Rapid competing source requests | PASS; final source plays without leaked playback lease |
| Hidden playback and automatic handoff | PASS with simulated visibility flag and **actual native ended events**; not physical screen lock |
| Queue end and repeat | PASS; no wrap until queue repeat enabled |
| Bounded tick saves | PASS; 100 immediate timeupdate events generate no more than one tick save after previous event commits drain |
| Lifecycle restoration | PASS with dispatched PageTransitionEvents; restores paused at saved position. This exercises handlers, not a guarantee that Android uses BFCache |
| Autoplay restriction | PASS with targeted NotAllowedError injection and subsequent manual/software recovery |
| Full Chrome process close/offline reopening | PASS; state/source restored paused, then playable |
| Source disappearance | PASS; deleted synthetic bytes are marked missing on visible reconciliation and playback stops |
| Native decode error | PASS; intentionally invalid stored bytes trigger actual element failure and unsupported state while originals remain stored |
| Stop and cross-tab ownership | PASS; Media Session clears and another adapter can acquire/release the source |

The 393 px Player screenshot was visually inspected. Phase 2–5 browser checks, desktop API audit, folder-next, Player/Playlist/Settings layout tests and database migrations also passed. Electron reported shortcut conflicts with another running application; assertions still passed. The prior broad UI-smoke failure remains documented in Phase 0 and was not used as a green baseline. No personal Chrome profile/user music was accessed by these tests.

Reproduce from `Rhythm Dock/` after `npm ci --prefix pwa`:

```text
npm run test:pwa-phase6
```

Use `PWA_PLAYWRIGHT_MODULE`/`PWA_CHROME` overrides as in previous reports. Set `PWA_REMOTE_URL=https://music.alibadiee.ir/rhythm-web/` for the same synthetic acceptance against approved staging. Full reports/screenshots remain in isolated OS-temp profiles. The remote test keeps audio local; no upload is performed.

## A54 release acceptance — still pending

Samsung A54 / Android 16 / Chrome: record exact browser build, battery settings and installed-versus-tab mode for each result. Test both modes separately and close the other player window so cross-tab ownership does not interfere.

| Physical test | Status |
| --- | --- |
| Lock screen through several real-track transitions and seek on lock screen | Pending — user deferred |
| Notification/headset play, pause, next, previous and available seek controls | Pending — user deferred |
| Wired/Bluetooth disconnects and OS output routing | Pending — user deferred |
| Incoming call/audio focus interruption, switching audio apps, return without surprise autoplay | Pending — user deferred |
| Background suspension/page restore under normal battery and battery-saver settings | Pending — user deferred |
| Long session, battery/latency observations with real collection | Pending — user deferred |
| Installed offline cold launch and queue continuation on phone | Pending from Phases 1/3 — user deferred |

Implementation and desktop/HTTPS checks are complete, but **Phase 6's target-phone playback exit criterion is not signed off**. Product help describes current limits instead of claiming native equivalence. Phase 7 remains optional/deferred from the first local-import release; no next phase is started by this commit.

## Deployment and compatibility

The locally bundled, digest-verified shell adds `playback.js`; the deploy archive allowlist includes that file. Existing music-domain root and Phase 1 lab remain unchanged. Worker updates wait until all old web-player windows close. Existing library v2/queue records migrate additively: absent rate/volume use 1×/100%; no database version bump or byte migration occurs. Old queues remain readable by the previous UI.

Final release: `/var/www/rhythm-web/releases/20261030T142232Z-FeEohG`; configuration backup: `/var/www/rhythm-web/backups/20261030T142232Z-site.conf`. Previous Phase 6 candidate: `/var/www/rhythm-web/releases/20261030T142008Z-mPAt5K`. Phase 5 rollback target: `/var/www/rhythm-web/releases/20261030T141231Z-w0vVzF`. Preserve library/OPFS data when rolling back; old Phase 5 UI can read the same queue IDs/position and ignore the new optional rate/volume fields. Do not clear origin data to update or roll back the shell.
