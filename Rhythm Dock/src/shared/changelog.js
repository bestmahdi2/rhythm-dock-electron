'use strict';

/**
 * Structured release history for What's Up (3 latest) and Update Logs (all versions).
 * Keep the newest version first.
 */
const RELEASES = [
    {
        version: '1.8.7',
        tag: 'Windows Installation',
        title: 'Modern Installer & Safe Uninstaller',
        summary: 'Redesigned Windows setup and removal, with architecture-aware installation folders and optional cleanup of previous versions.',
        highlights: [
            'Install for all users in the correct Program Files directory for the release architecture; paths containing spaces work correctly.',
            'Detect registered Rhythm Dock installations, display their versions and paths, and optionally remove other installations before setup.',
            'Keep the library database, playlists, lyrics, backups, and preferences in AppData during updates and standard uninstall.',
            'Offer a matching uninstaller with an unchecked data-deletion option and a separate confirmation before permanent deletion.',
            'Use compact, scroll-free setup and uninstall pages with clear progress and completion screens.',
            'Correct automated Windows installer validation when temporary directories use 8.3 short-path aliases.',
        ],
    },
    {
        version: '1.8.5',
        tag: 'Settings Polish',
        title: 'Settings Polish, Pill Switches & Right-Aligned Actions',
        summary: 'Unified typography, spacing, pill switches, right-aligned action rows, and toast feedback across Settings and Tools & support pages.',
        highlights: [
            'Aligned Window layouts, Custom styling, Parametric EQ, Practice, Audio editor, Radio & podcasts, Network proxy, Accounts, Getting started, and Preferences & logs typography and card framing with the Color theme scale.',
            'Converted checkboxes across Equalizer, Playback audio & gain, Sleep & work timer, Playback & window, Lyrics, App icon, Progress bar, Host a room, Network proxy, Accounts, and Preferences & logs into pill switches.',
            'Right-aligned action buttons across Settings and Tools & support cards, and moved Show waveform seek bar above the Visualizer preview.',
            'Added inline Theme JSON validation feedback and custom CSS override/fallback handling, plus toast notifications for Window layouts saves and deletions.',
        ],
    },
    {
        version: '1.8.4',
        tag: 'Multi-Column Settings',
        title: 'Responsive Multi-Column Settings, Day/Night Toggle & Library Group Queuing',
        summary: 'A comprehensive 12-phase Settings UX overhaul with responsive multi-column grids, capped control widths, zero cross-page jump buttons, an animated Day/Night toggle, and direct play/queue/select actions by Artist, Album, or Genre.',
        highlights: [
            'Upgraded all 8 Settings categories with CSS container-query responsive grids (1 column compact -> 2-3 balanced columns when wide/maximized) and capped input, select, and slider widths so controls never stretch awkwardly.',
            'Eliminated cross-page jump buttons across Settings: promoted Getting started to its own inline sidebar item, added an inline track picker inside Tags & organizer, and removed redundant jump buttons from Custom styling and Library browser.',
            'Consolidated fragmented Settings panes into cleaner workflows: Window & display, Outputs & delay, Playback audio & gain, Playback & window, Files & backups, unified Lyrics Typography with sticky preview, Display & export, and Media engines & links.',
            'Upgraded the 10-band Equalizer to a 5x2 studio-console layout on wide screens and gave Parametric EQ, Progress bar, App icon, Glass effect, Visualization, and Sleep & work timer side-by-side live preview layouts.',
            'Replaced the Light/Dark button in Window & display with an interactive animated Day/Night sky toggle featuring twinkling stars, shooting star, clouds, and a sun/moon cratered knob.',
            'Added Genres browsing and direct Play, + Queue, and Select actions on every Artist, Album, and Genre card in the Library browser, plus restored Move up / Move down queue reorder actions.',
        ],
    },
    {
        version: '1.8.3',
        tag: 'Sidebar Settings & Playing Icon',
        title: 'Sidebar Settings, Floating Tabs, Playing Icon & Lyrics Wheel Controls',
        summary: 'A major UX update introducing sidebar Settings navigation, standard Maximize window mode, auto-hiding floating tabs, dynamic playing app icons, lyrics wheel shortcuts, What\'s Up release logs, and a custom Windows installer.',
        highlights: [
            'Reorganized Settings with a 35%/65% sidebar layout, full-width single-section pages, inline tool panes, and removed remaining section accordions.',
            'Replaced Full Screen mode with standard Minimize / Maximize / Restore / Close window controls, full-width maximized Playlist & Settings panels, non-movable maximized state with drag-to-Horizontal restore, and distinct Dock vs. Horizontal sizes.',
            'Added an auto-hiding floating tab bar with an Android-style bottom gesture handle to reclaim vertical content space across Player, Playlist, and Settings.',
            'Added dynamic Playing App Icon support (taskbar, dock, and system tray) with color presets, custom colors, custom images, and an optional live play badge under Settings -> Appearance & layout -> App icon.',
            'Added lyrics area mouse-wheel shortcuts: hold Ctrl + Wheel to zoom lyrics font size and Shift + Wheel to adjust lyrics sync offset in 0.1s steps.',
            'Fixed lyrics translation HTTP 400 errors on Persian and other non-ASCII songs by batching requests within URL-encoded size limits and surfacing provider error details.',
            'Added a 450ms hover-intent delay to album art cover previews to prevent accidental flashing, and fixed floating dropdown menus and select pickers reopening on a second click.',
            'Added the What\'s Up release notes dialog, update checker, and custom Windows installer UI.',
        ],
    },
    {
        version: '1.8.2',
        tag: 'Work Timer & Progress Themes',
        title: 'Work Timer, Animated Progress Bars & Quick Search',
        summary: 'Introduced Work Timer mode, redesigned animated progress bars, floating menus, and faster keyboard navigation.',
        highlights: [
            'Fixed custom playback speed resetting to 1x after reopening the app or loading new tracks.',
            'Added Work Timer mode alongside Sleep Timer with repeating chime, mute toggle, live -5m/+5m adjustments, and snooze.',
            'Redesigned animated progress bars (Aurora Pulse, Silk Ribbon, Prism Flow) with palette theming, glow/speed sliders, and full-app fill in Stick mode.',
            'Promoted overflowing dropdown menus and select pickers to floating themed sub-windows.',
            'Added tab/feature shortcuts (1-3, Ctrl+Tab, S, R, L, B, Q, T, O) and Ctrl+Alt+Space Quick Search.',
        ],
    },
    {
        version: '1.7.5',
        tag: 'Desktop Overlay & Typography',
        title: 'Live Desktop Lyrics & Font Controls',
        summary: 'Reliable desktop lyrics even when minimized to tray, plus installed-font selection and synchronized scrubbing.',
        highlights: [
            'Fixed desktop overlay lyric updates while the player is minimized or hidden in the tray, and synchronized its play/pause icon with playback.',
            'Cleared stale lyrics on track changes and added previous, current, and next synchronized lines.',
            'Made overlay click-through locking recoverable from its toolbar and added a resize handle with remembered geometry.',
            'Added installed-font selection with pinned B Nazanin and IRANSansX shortcuts stored in SQLite.',
            'Fixed the progress slider thumb staying at the beginning by synchronizing range and position while preserving active scrubbing.',
        ],
    },
    {
        version: '1.7.4',
        tag: 'Full Screen & Modes',
        title: 'Full Screen Mode & Explicit View Switching',
        summary: 'Added a dedicated Full Screen listening view and clearer mode switching across all five window layouts.',
        highlights: [
            'Added Full Screen as a fifth view mode with central lyrics and playback controls along the bottom.',
            'Added explicit mode selection and active-state indicators for Horizontal, Vertical, Dock, Stick, and Full Screen.',
            'Brought menus over the app and added stable labels with visible switches for enabled options.',
            'Improved screen-edge controls with square buttons and support for docking to the top edge.',
            'Fixed dragging the window by the filename header in Playlist and Settings.',
        ],
    },
    {
        version: '1.7.3',
        tag: 'UI Redesign',
        title: 'Unified Player, Playlist & Settings Architecture',
        summary: 'Rebuilt the core interface across all layouts while keeping every control and shortcut intact.',
        highlights: [
            'Redesigned Player, Playlist, and Settings for horizontal, vertical, compact dock, and screen-edge layouts.',
            'Added eight Settings categories with back navigation and integrated access to advanced tools.',
            'Improved playlist browsing, queue metadata and durations, filtering, sorting, and drag-to-reorder.',
            'Removed obsolete artwork, PNG controls, the unused Howler bundle, and the standalone vertical page.',
        ],
    },
    {
        version: '1.7.2',
        tag: 'Multi-Platform & Media Links',
        title: 'Cross-Platform Packages & Online Audio Support',
        summary: 'Expanded installer/portable builds for Windows, macOS, and Linux alongside YouTube/Spotify link caching.',
        highlights: [
            'Expanded architecture coverage: Windows x64/x86/ARM64, macOS Intel/Apple Silicon, and Linux x64/ARM64.',
            'Added guided Windows setup with installation-folder selection and a getting-started guide.',
            'Kept library databases and settings outside the installation folder with safe schema upgrade backups.',
            'Added faster progressive playback, per-track resume, queue mode, playlist search/filter/sort, and unavailable-track warnings.',
            'Added lyrics export, selectable text, theme-colored A-B ranges, distinct format file icons, and cached YouTube/Spotify link support.',
        ],
    },
];

module.exports = {RELEASES};
