# Offline PWA — Phase 3 installable shell and offline lifecycle

Implemented, verified in desktop Chrome and deployed **2026-10-30**. Physical A54 installed-app airplane-mode acceptance remains pending with the user's previously deferred phone tests. This phase makes **screens** available offline; it does not implement music storage/import or claim Android playback feasibility.

Staging: [music.alibadiee.ir/rhythm-web/](https://music.alibadiee.ir/rhythm-web/). The existing root application and `/rhythm-phase1/` lab remain unchanged. Production root migration has not occurred.

## Implementation

- A locally packaged manifest supplies name/short name, relative ID/start URL/scope, standalone display, theme/background colors and 192/512 PNG plus maskable icons. Relative URLs support both the eventual root and the staging subpath.
- `scripts/build-pwa.js` generates `sw.js` from `pwa/app/sw.template.js`. The worker version is derived deterministically from every shell asset hash **and** the worker template. Changing any shell asset produces a different cache version; `assets.json` also records the worker hash for deployment verification.
- Eleven shell assets (HTML, scripts, CSS, manifest and icons) are precached and verified against SHA-256 digests. Installation fails on a bad HTTP response, redirect, wrong HTML/JS/CSS MIME or digest mismatch, including an HTML error page disguised as an asset. The incomplete new cache is deleted; the previous active worker/cache is retained.
- Cache names are scoped by the registration path and version. Activation deletes only this shell's obsolete caches, never arbitrary origin caches, IndexedDB or audio storage. The worker claims pages after initial activation.
- Offline requests match declared shell assets or exact app navigation routes: the base, `index.html`, `player`, `library`, and `settings`. API/audio/unknown paths never receive an HTML fallback. Route entry selects the corresponding screen while ordinary tab navigation preserves preferences.
- `offline.js` registers the worker, verifies the controlling worker's complete shell and shows preparing, ready or failed states. “Ready” means shell entries are present, not that any audio exists. First-install/update errors are visible with reconnect/reload guidance.
- Updates install alongside the old working version and show a waiting-update message. There is **no** `skipWaiting`, forced page reload or activate-update button: close every web player window after finishing work to apply a waiting version. Compatibility policy for the present build is contract v1 + shell-preferences database v1, no schema migration. Future schema changes must preserve old-tab compatibility or add coordination before shipping.
- Settings offers the browser install prompt when available and menu/share instructions otherwise. The app explains that initial offline preparation requires a connection and that clearing site data removes saved app data.
- A completely new visitor with no cached shell and no network receives the browser's network-error page: no website can deliver its own never-downloaded offline page. Once reachable, the shell explains setup; partial initial downloads do not falsely report offline readiness. No claim of a custom zero-visit offline page is made.

There are no third-party runtime requests, external fonts or Node/Electron code in the web build. The Phase 1 lab's database/caches remain separate. Storage quota and user site-data deletion remain origin-wide; deleting site data can affect both sites and the lab. The service worker is not a background audio service.

## Verification

`npm run test:pwa-phase3` passed in isolated desktop Chrome profiles on Windows. It uses real service workers, Cache Storage and IndexedDB and covers:

| Scenario | Result |
| --- | --- |
| Manifest, icons, scope and cache headers | PASS |
| Verified shell readiness | PASS |
| Full browser process close/reopen with browser networking offline | PASS |
| Player/Library/Settings direct routes and offline reloads | PASS; preferences/theme retained |
| API/audio/unknown route requests offline | PASS; no shell HTML fallback |
| Corrupt update | PASS; hash mismatch rejects install, partial cache removed, previous offline version works |
| Two old tabs during a valid update | PASS; both keep their existing version, new version activates after all close |
| Cache cleanup | PASS; only own obsolete version removed, unrelated origin cache retained |
| Corrupt first install and retry | PASS; never reports ready, reconnect/reload repairs installation |

`npm run test:pwa-phase3:remote` passed at the real HTTPS/CDN staging path with normal certificate validation (no bypass). It checks manifest MIME, JS MIME, revalidation/scope headers, server-side route reloads, unknown API 404, root/lab availability, then closes Chrome completely and reopens offline to all core routes. The reviewed 393 px screenshot shows the offline state and installation instructions without horizontal overflow.

Root hosting is also covered by the updated `test:pwa-phase2` suite; registration works at `/`, the allowlisted build remains deterministic, navigation/settings/file selection/capability checks still pass, and there are no external/backend requests. Its original no-worker assertion was updated because Phase 3 now intentionally registers one.

Additional checks passed: `test:folder-next`, Player/Playlist/Settings layout suites, database migrations, and the API audit (160 methods, 301 renderer references, 62 roadmap operations). Existing shortcut-binding conflicts from another running app were logged; assertions passed. The Phase 0 broad UI-smoke failure remains documented and was not treated as a green result. Physical installation, TalkBack, other browsers/OSes and long phone sessions were not tested.

Raw test summaries/screenshots are in isolated OS-temp profiles. No user profile or music was read/uploaded. Reproduce from `Rhythm Dock/`:

```text
npm run web:build
npm run web:dev
npm run test:pwa-phase2
npm run test:pwa-phase3
npm run test:pwa-phase3:remote
```

Use `PWA_PLAYWRIGHT_MODULE` for an externally installed Playwright directory and `PWA_CHROME` for a different Chrome binary as documented in Phase 2. The remote command contacts staging explicitly. Local server defaults to localhost:4174; `PORT` may override it.

## Deployment and rollback

The new isolated staging location is configured by `deploy/pwa-web.nginx.conf`, included inside the existing music domain server. It does not replace root or lab locations, certificates, CDN account settings, DNS, Gitea or room services.

- Release: `/var/www/rhythm-web/releases/20261030T125144Z-xgovOc`, via `/var/www/rhythm-web/current`.
- Server configuration backup: `/var/www/rhythm-web/backups/20261030T125144Z-site.conf`.
- Helper: `scripts/deploy-pwa-web.sh`. It accepts only the thirteen expected build files, verifies hashes from `assets.json`, serializes deployments, retains old releases/configurations, and runs `nginx -t` before reload. Configuration failure restores the prior site configuration.
- Headers: correct manifest/JS/image types; `Cache-Control: no-cache, max-age=0, must-revalidate`; `Service-Worker-Allowed: /rhythm-web/`; nosniff, no-referrer, noindex and CSP. Navigation rewrites are restricted to the three declared routes. Public HTTPS behavior is tested independently of origin config.
- Original root SHA-256 before/after: `e83dfacbc70a783cc70d4c3ec6b705dae803834d39d8de08979db954669c4e99`.
- Phase 1 lab SHA-256 before/after: `9c8d76a014eafb21a964e3945a1e9a1a6b1705ae3525cad66db1e37da83ec58e`.

To disable the first shell deployment, restore the backed-up server config to its resolved original site file, validate Nginx and reload. Retain releases and browser data. Later rollbacks can restore the previous compatible release symlink; browser workers update only while online and naturally after their old clients close. Server rollback cannot remove an already installed offline shell from an offline phone. No origin-wide cache/data clearing is performed.

## Remaining acceptance and next work

On the A54, visit staging online, wait for **App shell ready offline**, install it, close every web-player window, enable airplane mode and launch from the installed icon. Verify all screens and preferences. Record exact Chrome/Android build and tab-versus-installed behavior. This physical scenario is still **pending**, not inferred from desktop headless tests. Phase 1 audio/headset/background acceptance remains pending too.

Implementation and desktop/HTTPS checks for Phase 3 are complete. The phase's physical installed-PWA exit criterion is not yet signed off. Phase 4 storage foundation has not started; music import/playback remain unavailable in this production-foundation shell until their planned phases.
