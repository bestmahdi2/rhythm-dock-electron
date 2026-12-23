# Rhythm Dock 1.8.7

- Redesigned Windows installer and uninstaller with consistent dark styling, compact scroll-free pages, clear progress and completion states.
- Fixed installation paths containing spaces and selected Program Files or Program Files (x86) according to the release and OS architecture for all-user installations.
- List existing registered installations with their versions, paths and scopes, with optional automatic removal before setup.
- Preserve databases, playlists, lyrics, backups and settings in AppData on standard uninstall and updates. Optional permanent data deletion requires an explicit confirmation, with data preservation selected by default.

- Correct Windows CI validation when the temporary directory uses an 8.3 short-path alias.

## Previous changes — 1.8.5

- Unified Settings typography, pill switches, right-aligned actions, validation feedback and save/delete notifications.

## Previous changes — 1.8.4

- Upgraded all 8 Settings categories with CSS container-query responsive multi-column grids (`1` column in compact Horizontal mode → `2–3` balanced columns in wide/Maximized windows) and capped input, select, and slider widths.
- Eliminated cross-page jump buttons across Settings: promoted **Getting started** to an inline sidebar item, added an inline track picker to **Tags & organizer** with shared selection state, and removed redundant jump buttons from **Custom styling** and **Library browser**.
- Consolidated fragmented Settings panes into cleaner, logical workflows: **Window & display**, **Outputs & delay**, **Playback audio & gain**, **Playback & window**, **Files & backups** (with 32 wrapping format chips), unified **Lyrics Typography** with a sticky preview, **Display & export**, and **Media engines & links**.
- Upgraded the 10-band **Equalizer** to a 5×2 console layout on wide screens and gave **Parametric EQ**, **Progress bar**, **App icon**, **Glass effect**, **Visualization**, and **Sleep & work timer** side-by-side preview + controls layouts.
- Replaced the Light/Dark toggle in **Appearance & layout → Window & display** with an interactive animated Day/Night sky switch (twinkling stars, shooting star, parallax clouds, and sun/moon knob).
- Added **Genres** browsing and direct **Play**, **+ Queue**, and **Select** actions on every Artist, Album, and Genre card in the Library browser, plus restored keyboard-accessible **Move up** / **Move down** actions in the queue menu.

## Previous changes — 1.8.3

- Reorganized Settings with a 35%/65% sidebar layout, full-width single-section pages, inline tool panes, and removed remaining section accordions.
- Replaced Full Screen mode with standard Minimize / Maximize / Restore / Close window controls, full-width maximized Playlist & Settings panels, non-movable maximized state with drag-to-Horizontal restore, and distinct Dock vs. Horizontal sizes.
- Added an auto-hiding floating tab bar with an Android-style bottom gesture handle to reclaim vertical content space across Player, Playlist, and Settings.
- Added dynamic **Playing App Icon** support (taskbar, dock, and system tray) with color presets, custom colors, custom images, and an optional live play badge under **Settings → Appearance & layout → App icon**.
- Added lyrics area mouse-wheel shortcuts: hold `Ctrl + Wheel` to zoom lyrics font size and `Shift + Wheel` to adjust lyrics sync offset in 0.1s steps.
- Fixed lyrics translation HTTP 400 errors on Persian and other non-ASCII songs by batching requests within URL-encoded size limits and surfacing provider error details.
- Added a 450ms hover-intent delay to album art cover previews to prevent accidental flashing, and fixed floating dropdown menus and `<select>` pickers reopening on a second click.
- Added the **What's Up** release notes dialog, update checker, and custom Windows installer UI.

## Previous changes — 1.8.2

- Fixed custom playback speed resetting to 1x after reopening the app or loading new tracks by syncing `defaultPlaybackRate` across startup, `load()`, `preloadNext()`, and crossfade.
- Added **Work Timer** mode alongside the Sleep Timer, featuring a repeating Web Audio alarm chime, mute/unmute toggle, live `-5m` / `+5m` adjustments, and a snooze dialog.
- Redesigned animated progress bars with Samsung-inspired **Aurora Pulse**, **Silk Ribbon**, and **Prism Flow** styles, color palette theming (preset, app theme, album art, custom colors), glow/speed sliders, and full-app animated progress fill in Stick mode.
- Fixed Stick mode glass backdrop transparency, matched the system tray icon to the main player icon, made Settings and embedded tool headers draggable, and added bundled format artwork as fallback cover art for tracks without embedded covers.
- Compacted Settings density, consolidated single-button sections, and redesigned embedded Appearance and Tags & Files tool pages.
- Promoted overflowing dropdown menus and `<select>` option lists to floating themed sub-windows that open over or beside the app window.
- Added tab-switching and feature shortcuts (`1`–`3`, `Ctrl+Tab`, `S`, `R`, `L`, `B`, `Q`, `T`, `O`), global wake-up and `Ctrl+Alt+Space` Quick Search, and a blurred Quick Search / file-and-folder path launcher modal.

## Previous changes — 1.7.5

- Fixed desktop overlay lyric updates while the player is minimized or hidden in the tray, and synchronized its play/pause icon with playback.
- Clear stale lyrics on track changes and show previous, current and next synchronized lines.
- Made overlay click-through locking recoverable from its toolbar and added a resize handle with remembered geometry.
- Added installed-font selection with pinned B Nazanin and IRANSansX shortcuts; typography preferences are stored in SQLite through a preserving schema migration.
- Fixed the progress slider thumb staying at the beginning by synchronizing its range and position with playback while preserving active scrubbing.
- Added overlay regression coverage, migration persistence checks and future offline PWA/repository improvement plans.

## Previous changes — 1.7.4

- Added Full Screen as a fifth view mode, with central lyrics and playback controls along the bottom.
- Added explicit mode selection and active-state indicators for Horizontal, Vertical, Dock, Stick and Full Screen.
- Brought menus over the app and added stable labels with visible switches for enabled options.
- Improved screen-edge controls with square buttons and support for docking to the top edge.
- Fixed dragging the window by the filename header in Playlist and Settings.

## Previous changes — 1.7.3

- Redesigned Player, Playlist and Settings for horizontal, vertical, compact dock and screen-edge layouts while retaining existing controls and behavior.
- Added eight Settings categories with back navigation, expandable sections and access to existing advanced tools.
- Improved playlist browsing, queue metadata and durations, filtering, sorting and accessible queue reordering.
- Removed obsolete artwork, PNG controls, the unused Howler bundle and the superseded standalone vertical page.
- Added layout and control-preservation checks for the three main tabs.

## Previous changes — 1.7.2

- Expanded architecture coverage: Windows x64/x86/ARM64; macOS Intel/Apple Silicon; Linux x64/ARM64.
- Fixed Linux package verification to use electron-builder's per-format architecture names.
- ARM build tools: Windows ARM64 packages are cross-built on Windows x64; Linux ARM64 uses native Ruby/FPM rather than the builder's bundled x86 executable.

- Guided Windows setup with installation-folder selection and a short getting-started guide.
- Installer and portable packages for Windows; DMG and ZIP for macOS Intel/Apple Silicon; DEB/RPM and AppImage/tar.gz for Linux.
- Existing library databases and settings remain outside the installation folder. Schema upgrades stop if their safety backup fails. Uninstall preserves user data.
- Faster progressive playback for large supported audio files, per-track resume, queue mode, playlist search/filter/sort, All Songs, and visible unavailable-track warnings.
- Lyrics export, selectable text, independent auto-scroll, theme-colored A–B ranges, and current-playlist context.
- Improved volume/artwork popovers, readable hover opacity, close-to-tray, platform playback controls and available interruption signals.
- Distinct labeled file icons for all supported formats.
- Cached YouTube/YouTube Music links through yt-dlp, Spotify track matching through spotDL, and tagged MP3 saving. External downloader tools are required.

## Packages

Windows: use **Setup** for guided installation and file associations, or **Portable** to run without installation. macOS: use the DMG to drag the app into Applications or unpack the ZIP. Linux: install DEB/RPM for desktop integration or run AppImage/extract tar.gz.

Builds are unsigned. macOS packages are not notarized. Database protections apply to installer operations and tested migrations; keep personal backups as usual.

Each platform includes a SHA256SUMS file. Every push produces workflow artifacts. A new version pushed to master publishes a GitHub Release only after all builds and validation pass. Existing release tags are never moved to a different commit.

The workflow reserves a new version tag before building, while the source commit is still the head of master. Publishing uses that existing tag (`--verify-tag`) so a later push cannot cause GitHub's workflow-file permission check to reject tagging the older build. Failed builds can leave a reserved tag without a release; rerun the same commit to retry, or bump the version for corrected source. The workflow never retargets a tag or publishes packages built from a different commit.

| OS | CPU | Packages |
| --- | --- | --- |
| Windows | x64, x86 (ia32), ARM64 | Guided Setup EXE + Portable EXE |
| macOS | Intel x64, Apple Silicon ARM64 | DMG + ZIP |
| Linux | x64, ARM64 | DEB + RPM + AppImage + tar.gz |

Linux 32-bit x86 and macOS 32-bit builds are not available in this Electron version. ARM64 builds require a 64-bit OS; 32-bit ARM/ARMv7 is not included in this matrix. Package names follow native conventions: x64 Linux DEBs use amd64 and RPM/AppImage use x86_64; ARM64 RPMs use aarch64. Other ARM64 packages use arm64.
