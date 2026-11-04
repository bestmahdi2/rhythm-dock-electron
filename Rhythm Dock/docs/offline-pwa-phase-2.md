# Offline PWA — Phase 2 platform boundary and web build

Completed 2026-10-30. The user explicitly requested Phase 2 while Phase 1 physical-phone testing remains deferred. This completes the independent shell/boundary work; it does not certify phone background playback or close the Phase 1 feasibility gate.

## Delivered boundary

`src/shared/platform-contract.js` defines the version-1 service surface and validates both adapters. `CapabilityError` identifies unavailable operations; browser storage failures are shown to the user, not silently treated as successful saves.

| Service | Contract and ownership |
| --- | --- |
| `settings.get(key, fallback)`, `settings.set(key, value)` | Async reads/writes. Web supports validated `theme` and `activeTab` preferences in a dedicated IndexedDB database; desktop delegates to existing store IPC. Desktop's existing setter is send-based and does not acknowledge disk completion. |
| `library.list()`, `library.get(id)` | Async track descriptors: opaque ID, title/artist/album, duration, availability and source type. No absolute path in descriptors. Web rejects until Phase 4's repository exists. |
| `sources.open(id)` | Async `{url, release()}` lease; URLs are transport handles, never durable track IDs. Desktop resolves private paths inside the adapter. Web audio storage/Blob leases arrive in Phase 4. |
| `metadata.read(id)` | Async normalized metadata, no file paths. Desktop delegates to existing parser; browser parser remains unavailable until the import implementation. |
| `lyrics.get(id)`, `lyrics.save(id, text)` | ID-based access; desktop translates to existing path-keyed legacy storage. Web rejects until its repository exists. Existing renderer song-key behavior remains unchanged because it does not load this adapter. |
| `transfer.pickAudio()` | Native desktop dialog maps results to IDs; browser file input returns transient File objects for the future import job. Selection alone never means a track is offline-ready. Cancel returns an empty list. |
| `transfer.exportMetadata()` | Existing native library export on desktop; explicit unavailable capability in web until the portable backup implementation. |
| `media.setMetadata(value)`, `media.setActions(handlers)`, `media.setPosition(value)` | Browser Media Session boundary; optional actions are independently registered and reported. No OS-control/native-audio guarantee. |

`src/renderer/js/platform/electron.js` is **opt-in** and is not added to the existing Electron entry. It keeps a private path↔UUID map and emits IDs stable for that adapter instance. This avoids inventing a desktop identity migration during the shell phase: persistent desktop IDs require a later deliberate database migration if this adapter becomes the desktop entry. Cross-session desktop path/ID export is not supported by this draft adapter. Web persistent track IDs/storage keys belong to Phase 4; no fake web tracks or lab migration are created here.

`src/renderer/js/platform/web.js` has no Electron/Node/preload imports. Capability flags control actual UI availability. Unimplemented library, metadata, lyrics, audio leases and backup operations throw `CapabilityError`; they do not return empty successful collections. Browser file selection is implemented but the Import button remains disabled because durable import is unavailable. Native window/proxy controls and online services are not presented as working web settings.

No desktop `window.api` calls were replaced: the new web shell talks only to the adapter. This bounded approach preserves every current desktop contract and avoids loading the large desktop renderer or native popup menus in the browser.

## Independent build and UI

- `pwa/app/` is the production-foundation shell source, separate from the Phase 1 lab. Player, Library and Settings navigation, accessible current-page buttons, heading focus, dark/light theme and last-tab restoration work without Electron or any backend.
- Player and Library explain their pending implementation. No audio playback, ready-offline badge, install claim or service worker is introduced in this shell. Offline lifecycle remains Phase 3; the lab continues to supply Phase 1 playback testing.
- Browser controls (`select`, buttons and disclosure) replace native popup dependencies. The adapter uses a browser file input for future selection. No system path selector is exposed.
- `npm run web:build` uses `scripts/build-pwa.js` to copy an explicit six-asset dependency graph into **`dist/web/`**, producing deterministic SHA-256 `assets.json`. No third-party runtime library, font CDN, remote icon, Node polyfill or desktop adapter is included.
- The build rejects Node `require`, preload API references, external URL literals in runtime sources and unexpected leftover output files. The local server serves only known web outputs; it cannot serve repository/main-process files. The current build has no dynamic module loader. The allowlist plus browser request checks is the boundary audit; the literal check alone is not a general JavaScript security scanner.
- `npm run web:dev` builds and serves on **http://localhost:4174/**, distinct from the lab's port/path. `PORT` overrides the development port. `dist/web/` remains ignored. No desktop packaging settings or native dependencies changed.
- No production deployment performed. The approved live `/rhythm-phase1/` lab and original root app remain intact. The final root deployment will need a deliberate hosting change after later phases; localhost is the intended preview for this shell phase.

## Verification

`npm run test:pwa-phase2` passed using real desktop Chrome with an isolated temporary profile. It verifies deterministic output, path/ID isolation and unknown-ID rejection in the desktop adapter; browser navigation with no `window.api`; actual IndexedDB preference commit/reload; meaningful capability errors; browser File selection; no service-worker registration; no external asset/backend requests; strict 404 for repository source; and no horizontal overflow at 320, 393, 768 and 1280 px. The 393 px light-theme screenshot was visually inspected.

The test requires Playwright on Node's module path or `PWA_PLAYWRIGHT_MODULE` pointing to its module directory. `PWA_CHROME` overrides the default Chrome executable. No personal browser profile is attached, no music is uploaded and no server is contacted beyond the local static server.

Desktop checks rerun and passed:

- `npm run test:player-layout`
- `npm run test:playlist-layout`
- `npm run test:settings-layout`
- `npm run test:db-migration`
- `node scripts/audit-pwa.js` — all 160 API methods / 298 renderer references and 62 roadmap operations remain accounted for.

The running desktop session held some global shortcuts during tests; Electron logged binding conflicts, and the layout/migration assertions still passed. No attempt was made to close the user's desktop app or take its shortcuts. The earlier broad UI smoke failure remains recorded in Phase 0; it was not treated as a green baseline or rerun for these opt-in modules. Full test suite and physical-phone/accessibility checks were not run.

## Exit and next phase

Phase 2 exit criterion is met: the independent browser shell renders and its three core screens work with no Electron or active backend, with an explicit adapter boundary and locally packaged assets. Phase 3 can add manifest/install/offline-shell lifecycle to this build when requested. Production library/audio/lyrics/import/backup services remain explicitly unavailable until their planned phases. A54 feasibility, headset/locked-screen playback and long-session battery behavior remain pending from Phase 1.
