# Rhythm Dock — Feature Roadmap (Phase 7 onward)

Continues from `PHASES.md`, which ends at Phase 6 (streaming & shared rooms).
Updated 2026-10-02. Phases 7–8 and feasible pre-9 follow-ups now have local
implementations and tests. Phase 9 fixes and feasible Phase 10-16 features are
implemented in this pass; the tables below now show their actual scope. `TASKS.md` is the prioritized checklist and separates implementation
from deferred setup, hardware and installed-app acceptance.

---

## Current delivery summary

The status column describes implemented code within its stated limits. A checked
provider adapter still has an unchecked live-account acceptance task in
[the prioritized checklist](../TASKS.md). [LATER-PHASES.md](LATER-PHASES.md)
explains onboarding, optional tools, tests and remaining implementations.

Additional delivered items include the multi-cut/gain/fade editor with saved named projects, optional durable
room snapshots and encrypted desktop host resume, protected playing downloads, and
restricted settings transfer. Schema 15 adds cached audio fingerprints and tempo/key
estimates to the existing persistent library. Actual Electron/media/server-restart
tests pass. Local duplicate comparison, rating/ReplayGain sync, companion moves,
rendered editor preview, Linux autostart/MPRIS, MIDI synthesis, YouTube visible
playback/playlist discovery and HLS now have implementations and focused tests.
Desktop i18n, RTL/keyboard/accessibility code audits and scoped action packs are implemented.
Signed update code exists behind a disabled installer safety gate. Real assistive-tech,
hardware, account configuration and installer acceptance remain explicit tasks.

The 2026-10-02 [VPS deployment](VPS-DEPLOYMENT.md) now provisions private room/bot
configuration and durable snapshots at `/opt/prod/rythm_dock`, serving
`https://music.alibadiee.ir`. Public HTTPS/WSS protocol, actual Windows room-client
relay/reconnect and scoped systemd recovery passed. Telegram Bot API identity and
actual chat pairing, forwarded audio import/acknowledgement and HTTPS-link import
into both friends' queues passed. Real unpair revocation and human listening remain
separate acceptance tasks.

## How to read this

Each phase has a **theme**, and phases are ordered so that later ones can
assume earlier ones exist. Within a phase, features are roughly ordered by
value-per-effort.

Effort is rated relative to this codebase:

| | Meaning |
|---|---|
| **S** | A day or two. Contained in one or two files. |
| **M** | A week-ish. New module, some IPC, some UI. |
| **L** | Multi-week. New subsystem or a hard dependency. |
| **XL** | A project of its own. Consider whether you want it at all. |

Two honest warnings before the list:

**Scope is the enemy here.** Every feature below is defensible in isolation.
Shipped all together they produce a bloated player with a confused identity.
Rhythm Dock's current identity is *"a compact dock that gets out of the way"* —
Phases 7–10 protect and deepen that. Phases 11+ progressively turn it into a
full library manager, which is a different product. That is a legitimate choice,
but make it deliberately rather than by accretion.

**Phase 7 is foundational.** The persistent SQLite library, incremental worker
scan, folder watching, ratings, and art cache are now implemented. The in-memory
search index is still rebuilt from the saved roots on startup. Installed-app
acceptance for large libraries and upgrades remains in `TASKS.md`.

---

## Phase 7 — Persistent library

**Theme: give the app a memory.** The single highest-leverage phase in this
document, and the least visible to a user. Everything downstream depends on it.

| Feature | Effort | Description |
|---|---|---|
| SQLite library schema | M | Tracks, albums, artists, folders, and their relationships in the existing `better-sqlite3` database alongside the lyrics cache. Schema versioned and migrated, never recreated. |
| Incremental scanning | M | Implemented worker scan compares stored `mtime` + size and only re-parses new or changed files. Startup performance on very large libraries remains an acceptance budget. |
| Multiple library roots | S | Track more than one folder. Most people have music in at least two places. |
| Folder watching | M | `chokidar` or `fs.watch` picks up files added or deleted while the app is running, instead of requiring a manual rescan. |
| Missing-file handling | S | Tracks whose files have vanished are flagged rather than silently dropped, so a temporarily unmounted external drive does not erase half the library. |
| Play counts, last played, skip counts | S | Recorded per track. The raw material for "recently played", smart playlists, and any recommendation feature later. |
| Ratings | S | 0–5 stars, or a simple loved/neutral/disliked. Stored in the DB *and* optionally written to the file's tags so it survives a library reset. |
| Background scan worker | M | Move scanning and metadata parsing to a `worker_thread`. Currently a large scan blocks the main process, which stutters playback. |
| Thumbnail cache | M | Album art decoded once, resized, and cached to disk by content hash. Essential before any grid view — decoding 500 embedded JPEGs per scroll is not viable. |
| Library backup & restore | S | Export/import the DB. You have already been bitten once by an update wiping data. |

---

## Phase 8 — Audio engine depth

**Theme: sound quality and playback correctness.** This is where a music player
earns credibility with people who care about audio.

| Feature | Effort | Description |
|---|---|---|
| **Pitch-preserving speed** | M | Implemented with Chromium media-element pitch preservation and a persisted option. Rate/pitch properties are tested; listening quality remains acceptance. A dedicated worklet would be a later quality improvement. |
| Gapless playback | M | Implemented next-track prebuffer reuse with two decks. It avoids a fresh load during handoff; native sample-exact continuity requires the separate output work below. |
| Crossfade | S | Configurable 0–12s overlap, with an option to disable it for gapless albums specifically. |
| ReplayGain / EBU R128 | L | Tag gain plus optional FFmpeg song/queue/album analysis, SQLite measurements and gain application are implemented. Track and shared album gain have true-peak protection. Optional tag writing remains Phase 12. |
| Output device selection | S | Pick the output device explicitly instead of following the system default. `devices.js` already exists; this exposes it. |
| Exclusive / bit-perfect output | XL | Investigation complete: this requires a separate native backend, format negotiation and effect bypass. Actual implementation moved to Phase 15; WebAudio does not supply it. |
| A–B repeat | S | Set two points and loop between them. Trivial to build, disproportionately loved by anyone learning an instrument or a language. |
| Skip silence | S | Detect and skip leading/trailing silence and long gaps. |
| Balance & channel mixer | S | L/R balance, mono downmix, channel swap. Accessibility feature as much as an audio one — genuinely important for users with single-sided hearing loss. |
| Wider format support | M | Optional FFmpeg preparation for APE/WavPack/DSF/DFF and MOD/XM/IT/S3M. WavPack has a real fixture test. Other decoders depend on the chosen build. MIDI synth/soundfont implementation moved to Phase 15. |
| CUE sheet support | M | Matching sidecar navigation and optional queued tagged FLAC sections; original album is preserved. |
| Chapters (m4b) | M | Audiobook chapter navigation, with per-book position memory. |

2026-10-02 verification: real generated M4B/CUE/WavPack fixtures pass, including
Nero chapter parsing, section export and loudness analysis. Schema v13 stores
measurements, album fingerprints and discovery feedback. See `AUDIO-TOOLS.md` for
setup/limits. Hardware sound quality and installed-app acceptance remain open.

---

## Pre-Phase-9 player gate — requested 2026-09-24

Phase 9 lyrics shipped earlier in v1.6.0. Before expanding that phase or calling
the intervening player work accepted, verify these seven requests. Engineering
code and real-device acceptance are separate; `TASKS.md` tracks the latter.

1. Edge-docked super-minimize: the wall strip, hover expansion, vertical movement,
   side switching, title scroll, and Ctrl+Alt+D are implemented. Installed-app
   visual and multi-monitor acceptance remains.
2. Theme mode: Settings uses a real switch control for light/dark, not a checkbox.
3. Simultaneous audio outputs: one shared WebAudio graph mirrors to extra outputs
   with per-device delay; the system-default alias is screened to avoid duplicate
   playback when device identity is available. **Priority gate:** test a wired
   device, speakers, and multiple Bluetooth earbuds together on the target OS.
   Delay is available for the main route and extras. The latest run exposed one
   physical endpoint; the prior 2026-09-24 headphones-plus-speakers run is retained.
4. Queue placement: local and room controls offer top, after-current, and end.
5. Lock: controls are blocked until unlock, including in the wall strip.
6. Recommendations: offline track and album suggestions use artist, album,
   genre, ratings, likes, plays, skips, manual mood labels and learned explicit
   feedback. Optional online enrichment and acoustic vibe inference remain Phase 14.
7. Online sources: direct HTTPS audio and M3U/PLS/XSPF playlists download into a
   two-day bounded cache and can be saved. Telegram accepts these links.
   YouTube/Spotify links and playlists need provider-specific
   discovery and a supported playable source; plan them in Phase 14. Do not label
   those sources implemented merely because direct media URLs work.

## Phase 9 — Lyrics, properly ✅ *shipped in v1.6.0*

Every row below has implementation; live provider and installed visual acceptance
remain separate. This pass fixes tag-write temporary extensions and repeated
enhanced-LRC word timing, with actual editor/FLAC/Persian-lyrics fixtures. Notes
on how, where it is not
obvious from the feature name:

- **Provider chain** lives in `src/main/services/lyrics.js` and runs in the main
  process, so no provider needs a `connect-src` entry in the renderer's CSP.
  Genius is used to *identify* a track (its API does not expose lyric bodies)
  and the corrected artist/title is re-queried against lrclib.
- **Sidecar `.lrc`** files are written next to the audio file, falling back to
  `<appData>/RhythmDock/lyrics/` when that directory is not writable — plenty of
  libraries sit on read-only media.
- **Per-track offset** and the `hasWordTiming` flag are schema v4
  (`lyrics_prefs`). The offset is a separate table so it survives a refetch.
- **Full screen** moves the live lyric element into the overlay rather than
  rendering a second copy, so there is one render path and one tick loop.
- **The desktop overlay** is a second `BrowserWindow` with its own minimal
  preload; all timing stays in the player, which already knows the current line.

**Theme: the feature you are already best at, taken further.** Lyrics are
Rhythm Dock's clearest differentiator. Deepening them is better positioning
than adding a tenth library view.

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Lyrics editor with tap-to-sync | M | Play the track, tap a key on each line, get a timed LRC. The single most requested feature in every lyrics-capable player, and nobody does it well. | [x] Tap editor; real parser/editor regression |
| Save LRC beside the file / embed in tags | S | Your work should survive a library reset or a move to another player. | [x] Sidecar + embed; actual tag/lyrics fixture |
| Multiple providers with fallback | S | lrclib → NetEase → Genius (unsynced) → embedded. Currently a single source is a single point of failure. | [x] Chain and offline fallback; live APIs pending |
| Word-level karaoke (enhanced LRC) | M | Highlight within the line, not just the line. Parse and render `<mm:ss.xx>` word tags. | [x] Repeated chorus word-time fix |
| Full-screen lyrics mode | S | Large type, blurred album art behind, no chrome. | [x] Existing overlay view |
| Desktop lyrics overlay | M | A borderless always-on-top strip that floats over other apps, showing only the current line. Extremely popular in Asian music players and largely absent in Western ones. | [x] Existing window; visual acceptance pending |
| Lyrics typography settings | S | Font, size, weight, alignment, line spacing. Matters a lot for CJK and RTL scripts. | [x] Existing font/RTL lyric controls |
| Manual offset saved per track | S | Persist the lyric offset per song and retain it across refetches. | [x] Persisted offset |
| Translation caching | S | Cache translated lines in the DB so a re-listen does not re-hit the API. | [x] Cache + mocked translation checks |

---

## Phase 10 — Interface & experience

**Theme: make the compact player excellent rather than merely small.**

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Waveform seek bar | M | Render a peak file per track (cached in the DB) so the progress bar shows the song's shape. Makes seeking to a chorus or a drop a single click. | [x] Optional FFmpeg; 512 cached peaks + keyboard seek |
| Now Playing full-screen view | M | Large art, blurred backdrop, lyrics, transport. The "put it on the second monitor" mode. | [x] Art, current lyric, transport; Escape restores |
| Visualizer | M | Spectrum analyser, oscilloscope, or a simple VU. WebAudio `AnalyserNode` makes this cheap; the work is making it look good rather than making it work. | [x] Spectrum/scope/VU; off by default |
| Accent colour from album art | S | Extract a dominant colour and drive `--accent` from it. Pairs naturally with the ten-theme token system already in place. | [x] Quantized dominant artwork color |
| Command palette | S | `Ctrl/Cmd+K` for every action. The fastest way to make a feature-dense app feel light, and it makes deep features discoverable without more chrome. | [x] Ctrl/Cmd+K searchable actions |
| Custom themes / user CSS | S | The theme system is already pure tokens. Let users drop a JSON palette in the config folder. Very low cost, high goodwill. | [x] Five colors + restricted local CSS |
| Virtualised lists | M | The library list will not survive 20,000 rows without windowing. Do this before the grid views in Phase 11, not after. | [x] SQL paging; 40-row track windows |
| Drag to reorder the queue | S | Move queued tracks directly while preserving the playing song. | [x] Actual drag/drop preserves playing song |
| Onboarding | S | An empty library offers music-folder selection and optional sharing-server setup. | [x] Folder + server health/save onboarding |
| Layout presets | S | Save and recall window size/position/mode combinations. | [x] Named geometry/layout/pin/edge presets |

---

## Phase 11 — Library management

**Theme: this is the fork in the road.** From here on, the app stops being a
dock and starts being a library manager. Worth pausing to decide.

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Playlists | M | Real, persistent, named playlists — distinct from the play queue. Reorder, duplicate, delete. | [x] Persistent, reorder, duplicate, delete |
| M3U / PLS / XSPF import & export | S | Interoperability with everything else the user owns. | [x] Existing round trips |
| Smart playlists | M | Rule-based: "rating ≥ 4 AND not played in 30 days AND genre is jazz". Only possible on Phase 7's schema. | [x] Saved AND rules, ratings/genre/unplayed/duration |
| Queue vs playlist separation | S | "Play next" and "Add to queue" as distinct actions from "play now". A surprisingly deep UX change, and the thing people miss most when moving from a mature player. | [x] Existing explicit insertion controls |
| Album / artist grid views | M | Art-first browsing. Needs Phase 7's thumbnail cache and Phase 10's virtualisation. | [x] 40 groups/page, 2000 group cap |
| Folder tree browser | S | Some libraries are organised by folder and no amount of tag inference beats just showing the tree. | [x] Lazy hierarchy and folder filtering |
| Sorting, filtering, multi-select | M | Column sorting, filter-as-you-type, shift/ctrl selection, bulk operations. | [x] Sort/search, checkbox/visible Shift and bulk |
| Play history | S | A chronological log. Cheap once play counts exist. | [x] 10000 retained; latest 200 shown |
| Duplicate detection | M | Tag/duration and optional Chromaprint candidates for review. | [x] Selected audio comparison with cached fingerprints, cancellation and actual cross-format fixtures |
| Recently added / recently played | S | Two queries against Phase 7 data. | [x] Existing added/recent views |

---

## Phase 12 — Tag & file management

**Theme: extend the tag editor you now have into a library-wide tool.**

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Batch tag editing | M | Select many tracks, edit shared fields, write once. The natural next step for the Phase 5 editor. | [x] Reviewed shared fields; preserved-byte undo |
| Tag from filename / filename from tag | M | Pattern-based, with a live preview: `%artist% - %title%`. Your `metadata.js` scoring already does the hard inference part. | [x] Previewed patterns in both directions |
| Auto-organise files | M | Move/rename into `Artist/Album/## Title.ext` by a user template. **Always dry-run first, always undoable** — this feature has destroyed more libraries than any other. | [x] Verified moves, hash-guarded undo, path updates; audio only |
| MusicBrainz lookup | L | Match an album against the MusicBrainz database and fill in tags, including cover art and release dates. | [x] Recording/release adapter; review required |
| AcoustID fingerprinting | L | Identify untagged files by their audio. The only real answer to a folder of `track01.mp3`. Needs `chromaprint`. | [x] fpcalc + lookup adapter; tool/key/live acceptance pending |
| Album art fetching | M | Download missing covers, embed or save as `folder.jpg`. | [x] Chosen-release PNG/JPEG cover fetch/embed |
| Tag presets & templates | S | Reusable field sets for a series or a bootleg collection. | [x] Named shared field sets |
| Format conversion | L | Implemented early via optional FFmpeg: full-song conversion, A–B trim/export and chapter/CUE split. Existing files are preserved; multi-cut/fade editing and optional pitch export now exist. | [x] Optional FFmpeg converter and multi-cut/fade editor |
| ReplayGain scan UI | S | Song/album/queue scan plus optional previewed tag export. | [x] Measured tag export and rating import/export with verified writes and original-byte undo |

---

## Phase 13 — System & platform integration

**Theme: behave like a native app on all three OSes.** Several items here are
gaps rather than additions.

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| **MPRIS (Linux)** | M | Native desktop-widget transport, metadata, position, seek, rate and volume. | [x] Implemented and tested over a real WSL session bus; packaged desktop acceptance remains open |
| **macOS Now Playing** | M | Native helper publishes metadata/artwork/status and accepts transport, seek and speed commands. | [x] Source, protocol tests and Mac build hook implemented; Mac compilation and Control Centre acceptance pending |
| Auto-update | M | Ed25519-signed manifests, bounded size/hash-verified downloads, opt-in checking and pre-install data backup. | [x] Source and tamper/backup tests; release publishing and real installer preservation gate remain disabled/pending |
| Launch at login | S | Windows/macOS login settings; managed Linux desktop entry. | [x] Installed preference implemented on all three platforms; packaged desktop-login acceptance remains open |
| CLI arguments | S | `rhythm-dock /path/to/song.mp3 --play`. Also what makes "Open With" reliable. | [x] Multi-file --play/--enqueue/--hidden |
| Portable mode | S | Detect a marker file and keep all data beside the executable. | [x] Packaged marker + isolated data; installed test pending |
| Rich notifications | S | Track-change toasts with art and inline transport buttons. | [x] Opt-in art/toast/click; mac actions untested |
| macOS Touch Bar / Windows thumbnail toolbar | S | Small, native, and cheap once the transport is abstracted. | [x] Windows toolbar + mac Touch Bar code; mac test pending |
| Wayland compatibility pass | M | Always-on-top and window positioning behave differently under Wayland; worth testing explicitly since you target Fedora. | [ ] Real Wayland/platform pass remains |
| Single-instance + file queueing | S | Opening ten files from the file manager should enqueue ten tracks in one window, not open ten windows. | [x] Batched startup/second-instance/mac events |

---

## Phase 14 — Connected features

**Theme: the network features people actually ask for.**

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Last.fm scrobbling | M | The default expectation for any serious player. Uses browser account authorization and an offline scrobble queue. | [x] Signed authorization + persistent outbox; live setup pending |
| ListenBrainz scrobbling | S | Same shape, open API, no key negotiation. Often easier to ship first. | [x] Token adapter + persistent outbox; live setup pending |
| Discord Rich Presence | S | Shows what you are listening to. Trivial to implement, disproportionately good for word-of-mouth. | [x] Optional local IPC listening status; live ID/client acceptance pending |
| Internet radio | M | Stream URLs plus a directory (Radio Browser API). Reuses the whole playback path. | [x] Direct station + Radio Browser; live directory pending |
| Podcast support | L | RSS subscriptions, episode list, download management, per-episode resume. This is genuinely a second app inside your app — scope carefully. | [x] RSS/Atom follow/download/save/resume |
| Remote control web UI | M | Managed standalone trusted-LAN listener with private access secret, browser room controls, queue and audio relay. | [x] Actual server/browser/member startup and stop tests; phone/firewall acceptance remains |
| Chromecast / DLNA / AirPlay | L | DLNA discovery, local-file playback and speaker transport controls. | [x] DLNA route and local HTTP/SOAP tests; physical speaker acceptance pending. Chromecast/AirPlay remain separate |
| Recommendations | L | Offline recommendations and feedback/mood learning implemented early. Last.fm similar-artist enrichment is implemented with local-library matching; live setup remains. | [x] Offline + Last.fm similar-artist/local matching; live setup pending |

---

## Phase 15 — Musician & power-user tools

**Theme: the reason a *developer who is into music* would use this over
Spotify.** This is the most distinctive phase in the document. If Rhythm Dock
is going to have a reason to exist alongside commercial players, it is probably
here.

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Practice mode | M | A–B loop + pitch-preserving slowdown + a count-in. Everything needed to learn a solo, in one screen. Depends on Phase 8. | [x] Existing loop/slowdown + four-click count-in |
| Pitch / key shift | M | Transpose in semitones without changing tempo. For singers and for transposing instruments. | [x] Offline export and shared live AudioWorklet; audible quality acceptance remains |
| BPM detection | M | Cached per-track estimate and tempo smart-playlist rules. | [x] Bounded worker analysis, silence/ambiguity handling, SQL filtering and sorting; real-song accuracy acceptance open |
| Key detection | L | Chroma/key-profile estimate for DJ-style sorting. | [x] Worker chroma analysis, cached estimates and key rules; uncertain results remain unset |
| Metronome / click track | S | Manual or reviewed detected tempo. | [x] Rate-aware click, estimated beat alignment and seek/rate re-alignment; human listening acceptance open |
| Spectrogram view | M | Frequency over time. Also the fastest way to spot a transcoded fake FLAC, which the audio-hoarder crowd cares about intensely. | [x] Optional analyser history visualizer |
| Bookmarks & cue points | S | Named positions within a track, with keyboard jumps. | [x] Named bookmarks, jump/delete, shortcut, backup |
| Parametric EQ | M | Beyond the current 10-band graphic EQ: arbitrary bands, Q control, a response curve display, and importable AutoEQ profiles for headphones. | [x] 16 bands/Q/preamp/curve + PK/LS/HS text import |
| Audio export of a selection | M | Implemented early: export the A–B region to a new audio file with optional FFmpeg. | [x] Existing selection export |
| Native exclusive output / MIDI | XL | Separate native output backend and optional MIDI synth/soundfont configuration. | [x] FluidSynth MIDI and managed mpv native bypass/format reporting; hardware fidelity acceptance open |
| Scriptable actions / plugin API | XL | Reusable declarative JSON action packs: preview/save, palette actions, view/rate/seek/final transport. | [x] Scoped extension API decision and implementation; arbitrary scripts/native plugins are outside this scope |

---

## Phase 16 — Quality, accessibility, trust

**Theme: not features, but the things that decide whether people keep using
it.** Do not leave this until last in practice, even though it is last in the
list — pull items forward continuously.

| Feature | Effort | Description | Current status (2026-10-02) |
|---|---|---|---|
| Crash recovery | S | Restore the queue, position and window state after an unclean exit. | [x] Existing paused renderer recovery |
| Structured logging & log viewer | S | A user reporting a bug should be able to hand you a file. | [x] Bounded logs, local viewer/export |
| Opt-in error reporting | M | Off by default, clearly explained, no telemetry beyond crashes. | [x] Opt-in sanitized sender + optional bounded receiver |
| Automated tests | M | The critical-path test suite now passes. Coverage includes pure logic — `metadata.js` scoring, LRC parsing, tag round-trips. Those are where silent regressions hide. | [x] Expanded real/offline integration suite |
| Screen reader support | M | Names for static/tool fields and controls, live statuses, modal background isolation and Chromium accessibility-tree checks. | [x] Code audit; actual screen-reader acceptance remains |
| Full keyboard navigation | S | Native library/tag fields, roving RTL tabs, dropdown entry/return, lyric-row activation, modal focus, text-field guards and wall-dock arrow movement. | [x] Real Electron input checks; packaged assistive-tech acceptance remains |
| Interface translation (i18n) | M | Shared catalogs for English, Persian, French and Arabic; saved interface language and RTL desktop layout. Song metadata stays unchanged. | [x] Desktop source, catalog parity and English regression; visual translation acceptance remains |
| Settings import/export | S | Move a configuration between machines. | [x] Allowlisted import/export; secrets/paths/routing excluded |
| Performance budget | M | Measure memory and CPU with a large library and hold a line. Electron players earn their reputation by ignoring this. | [x] Query/DOM regression budgets; full CPU/startup acceptance open |
| Documentation site | S | Even a single well-organised page beats a README section once the feature count triples. | [x] Local index + maintained guides; hosted publish optional |

---

## Suggested sequencing

If you want a short answer to "what next", this is it:

1. **Phase 7** — persistent library. Everything else is built on it.
2. **Phase 8's first three rows** — pitch-preserving speed, gapless, crossfade.
   The speed one is a bug fix in feature clothing.
3. **Phase 9's lyrics editor** — your strongest differentiator, and nobody else
   does it well.
4. **Phase 13's MPRIS and macOS Now Playing** — you already ship for those
   platforms; right now the app is a second-class citizen on both.
5. **Phase 14's ListenBrainz + Discord** — a weekend each, and they are the two
   features that make people tell other people about a player.

Then decide, deliberately, whether you are building a dock (stop here, polish
via Phase 10 and 16) or a library manager (continue into 11 and 12).

---

## Things I would deliberately *not* build

Worth stating, because a roadmap is also a list of what you are declining:

- **A streaming-service client.** Spotify/Apple Music integration means API
  terms, DRM, and a permanent dependency on someone else's product decisions.
- **A social network.** Comments, follows, shared profiles. Your room feature
  already covers the genuinely social use case at the right scale.
- **AI playlist generation**, unless you have a specific idea that beats
  "shuffle by BPM". It is currently a checkbox feature that rarely survives
  contact with a real library.
- **A mobile app.** A different codebase, a different store, a different
  release cadence. The Phase 14 remote-control web UI gets you most of the
  value for a fraction of the cost.

---

## Phase 9.5 — Edge dock, discovery and streaming

### Request check-in (2026-10-02)

This section records the follow-up requests before planning more phases. Source-level
implementation is not a substitute for testing the installed app with real devices.

| Request | Current status / next action |
|---|---|
| Better button icons, app logo, and possible new name | Open design task for Phase 10. Produce a small set of names and visual concepts, check file-association and tray readability, then choose before changing the app ID or data path. |
| Bot connection to receive songs and put them in the queue | Pair-code authorized private chats send attachments or HTTPS audio/playlists at first/next/end. Mocked API/restart tests pass; real token/server acceptance remains P0. |
| Edge-docked super-minimize mode | Implemented with a 48px wall strip, hover expansion, vertical movement, wall switching, title scroll, and Ctrl+Alt+D. Installed-app and multi-monitor acceptance remain. |
| Dark/light switch | Already a visual switch in Settings (`.settings-action`), with the button toggling counterpart palettes. |
| Simultaneous wired, speaker, and Bluetooth outputs | Implemented in Settings and the audio engine. The 2026-09-24 pass prevents duplicate routing, cleans up failed outputs, and retries a stream after a playback gesture. Accept only after testing the actual device mix and adjusting per-output delay; operating-system Bluetooth limits still apply. |
| Queue at top / next / end | Implemented as actions on library rows. |
| Control lock | Implemented with lock button and Ctrl+L. Verify alongside edge mode in the installed app. |
| Offline/online recommendations | Offline songs/albums now include manual mood filters, learned More/Less feedback and reset. Last.fm similar-artist enrichment with local matching is implemented; live setup remains Phase 14 acceptance. |
| YouTube/Spotify URLs and playlists, temporary cache, saved imports | Progressive direct files, YouTube visible playback/playlist discovery and Spotify PKCE/Connect/owned-playlist browsing now have code. Spotify matches can queue reviewed local copies. Provider audio is separate from the local cache. |
| Missing “Controls” button | Permanent Show Lyrics Controls action added in Settings; lyrics menu retains Show/Hide Controls. |
| Highlight A–B range | Implemented in the player progress track on 2026-09-24; check theme contrast and narrow layouts. |
| Export A–B section | Implemented before Phase 9 with optional FFmpeg and WAV/FLAC/MP3/M4A/OGG output; original preservation and actual duration tested. |
| Audio editor and converter | A–B trim, conversion, chapter splitting, saved multi-cut/gain/fade projects, rendered effect/pitch preview and independent live pitch implemented; real-song sound acceptance remains open. |
| Recently added playlist/view | Already implemented as the “Added” library view, ordered from library added timestamps. |


Added after Phase 8 from user requests. Current implementation status is in
`TASKS.md`; the sections below retain the design background and future work.

### Edge-docked mini mode

**Implemented; installed-app acceptance open.** The main process manages window
geometry and a 48px collapsed strip. The renderer handles controls and title
scroll. Multi-monitor and display-disconnect behavior still need visual testing.

The following table and discussion are original design notes. The current
implementation is in `src/main/index.js` and `src/renderer/js/renderer.js`.

| Piece | Description |
|---|---|
| Magnetic snapping | Drag near a screen edge and the window latches to it. `screen.getDisplayNearestPoint()` gives the work area; the snap itself is a threshold check on `will-move`. |
| Collapsed strip | ~28px wide against the wall: play/pause, next, and the title scrolling vertically. Everything else hides. |
| Hover expansion | Pointer enters, the window animates out to full vertical mode, still anchored to the wall. Leaves, it collapses again — with a delay, or it flickers as the cursor crosses it. |
| Vertical drag along the wall | Free movement on Y, locked on X. |
| Wall switching | Drag past the midpoint and it re-latches to the opposite edge. |
| Shortcut | Toggle in and out of edge mode from the keyboard. |
| Multi-monitor | Which display's edge? The one the window is on, not the primary. This is where most implementations break. |

**The hard part is hover.** An Electron window only receives mouse events inside
its own bounds, so a 28px strip cannot detect a cursor approaching it. Two
options, and the choice shapes everything else:

1. **Keep the window full-size and transparent**, painting only the strip. Hover
   works natively. Costs: a large always-on-top transparent window, and
   `setIgnoreMouseEvents` juggling so clicks pass through the invisible part.
2. **Genuinely resize to 28px** and poll `screen.getCursorScreenPoint()` at
   ~60ms while docked. Cheap and reliable; a timer runs whenever docked.

Option 2 is the more honest fit for a lightweight dock. Option 1 gives smoother
animation. Worth prototyping both before committing.

macOS caveat: an always-on-top window over a full-screen Space needs
`setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true})`, or the dock
vanishes exactly when a user in full-screen video most wants it.

### Recommendations

**Effort: L–XL.** Feasible, but only after Phase 7 has accumulated real history —
a recommender with no play counts has nothing to recommend from.

| Piece | Description |
|---|---|
| Offline similarity | Artist, genre, year, BPM and key (Phase 15) as a feature vector; nearest-neighbour over the local library. No network, no accounts. |
| Learned weighting | Skips are the strongest signal available and the most underused: a track skipped twice in its first 30 seconds should stop appearing. Weight the vector from play/skip ratios per feature. |
| Session radio | "Keep playing things like this" — build a rolling queue instead of a static list. |
| Online enrichment | Last.fm or ListenBrainz similar-artists to reach beyond what is already owned. Optional, off by default. |
| Explanation | Say *why* a track was picked ("similar tempo, same era"). Unexplained recommendations feel broken when they miss. |

Start with the offline version. It is a few hundred lines over data Phase 7
already stores, it works with no account and no network, and it is genuinely
useful before any of the clever parts exist.

### Streaming from URLs

**Effort: XL, and partly not possible as described.** Worth being precise about
which parts are which, because the three services behave very differently.

| Source | Status |
|---|---|
| **Direct audio URLs** and podcast/radio streams | **Buildable now, cleanly.** The playback path already streams; it needs URL sources in the queue, a disk cache, and an expiry sweep. This is the honest version of the feature. |
| **YouTube** | Playlist discovery and playback through a visible [IFrame player](https://developers.google.com/youtube/iframe_api_reference) are viable separate integrations. [YouTube's developer policies](https://developers.google.com/youtube/terms/developer-policies) prohibit extracting, downloading, or caching its audio without authorization, so the requested two-day audio cache and local audio graph cannot be used for YouTube content. |
| **Spotify** | A [Premium Spotify Connect player](https://developer.spotify.com/documentation/web-playback-sdk) can play with user authorization as a separate integration. It cannot supply decoded audio to this app's WebAudio graph, so the local EQ, crossfade, and multiple-output path cannot be promised for Spotify playback. Playlist discovery requires OAuth and is subject to [current Web API access limits](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide); do not promise arbitrary public-playlist import or offline audio caching. |

If the goal is "play a link a friend sent me", the achievable shape is: accept
direct audio URLs and podcast feeds, and for the rest, resolve the *metadata*
from the link (artist and title) and offer to play the matching local file. That
is genuinely useful and does not put a ToS violation inside a distributed
binary.

**Cache design**, whichever sources are supported: content-addressed by URL hash,
a size ceiling as well as the two-day expiry (a ceiling is what actually stops a
cache filling a disk), swept on startup rather than on a timer, and "keep this
one" promoting a file out of the cache into the library.
