'use strict';
// Phase 0 evidence generator. Run from any directory: node scripts/audit-pwa.js.
// This evaluates only preload bridge declarations with Electron stubbed; no app,
// IPC operation, network service, or user profile is started.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function files(directory) {
    return fs.readdirSync(path.join(root, directory), {withFileTypes: true}).flatMap(entry => {
        const file = `${directory}/${entry.name}`;
        return entry.isDirectory() ? files(file) : /\.js$/.test(file) ? [file] : [];
    });
}
const renderer = files('src/renderer').map(file => ({file, lines: read(file).split(/\r?\n/)}));
const main = files('src/main').map(file => ({file, lines: read(file).split(/\r?\n/)}));
const dispositions = new Map();
const groups = [];
function group(id, disposition, target, names) {
    groups.push({id, disposition, target});
    for (const name of names.split(/\s+/)) {
        if (dispositions.has(name)) throw new Error(`Duplicate classification: ${name}`);
        dispositions.set(name, {id, disposition});
    }
}
group('desktop-system', 'Desktop-only', 'Keep Electron implementation. No web control for system proxies, tray, OS paths, process tools, native windows, global shortcuts or overlays.', `getProxy setProxy midiToolsPick midiToolsCheck configureFileMenu mediaToolsPick mediaToolsCheck mediaToolsCancel mediaPrepare mediaAnalyse mediaAnalyseAlbum mediaExport mediaChapterTracks onMediaToolsProgress linkToolPick linkToolsCheck showFileInFolder pinWindow minimizeWindow closeWindow onSetOrientationClass setOpacity previewOpacity scanFolderPath libraryRoots libraryAddRoot libraryRemoveRoot libraryRescan libraryCancelScan onScanProgress onScanTruncated onScanComplete openPath openContainingFolder getExclusions toggleExclusion getMinimizeToTray setMinimizeToTray hideToTray getShortcuts setShortcuts testShortcut onShortcutConflicts lyricsInstalledFonts overlayToggle overlayIsOpen overlayUpdate overlayStyle onOverlayRequestState onOverlayClosed edgeDockToggle edgeDockStatus edgeDockExpand onEdgeDockChanged`);
group('storage', 'Web replacement', 'IndexedDB repositories keyed by stable track IDs; OPFS/Blob audio, availability reconciliation, local-only search, stats, playlists, likes, metadata and positions. Backups use validated portable files.', `getStoreValue setStoreValue getLyrics saveLyrics getMetadata librarySearch playlistFileStatus libraryTrackDetails libraryCatalog libraryArtists libraryTracksByArtist libraryGetTrack libraryResolveTrack onLibraryUpdated libraryStats libraryView librarySetRating bookPositionGet bookPositionSet playlistList playlistTracks playlistCreate playlistAdd playlistRemove playlistDelete playlistImportFile playlistExportFile libraryRecheckMissing libraryRecordPlay libraryRecordSkip libraryExport libraryImport deleteFile readTags writeTags lyricsSave lyricsGetOffset lyricsSetOffset lyricsGetConfig lyricsSetConfig`);
group('file-selection', 'Web replacement', 'Explicit file inputs and drag/drop File objects; durable app-owned copies. Folder scan replaced by import, OS paths never enter domain IDs. File/lyrics/image export uses browser downloads.', `lyricsImportFile exportLyrics openFiles openFolder processDroppedPaths getPathForFile onFilePathReceived onLaunchFiles onFileMoved pickCoverImage`);
group('web-ui', 'Web replacement', 'Web menus/dialogs, responsive in-app layouts, browser clipboard and Fullscreen capability checks. Media Session replaces native controls; interruptions are best effort. Version comes from web build; diagnostics export is local and opt-in.', `showNativePopup rendererReady diagnosticEvent diagnosticsExport sendPlaybackState copyToClipboard toggleOrientation selectViewMode getViewMode onMediaKey onAudioInterruption audioInterruptionStatus onAudioInterruptionStatus onRestoreState openGitHub openAuthorUrl getAppVersion setFullscreen isFullscreen onFullscreenChanged setActiveTab notify`);
group('shared', 'Shared', 'Reuse browser-safe presentation/domain behavior through platform interfaces; no Electron IPC in web. Lyrics display remains offline.', `toggleLyricsVisibility`);
group('recommendations', 'Deferred', 'Retain desktop; advanced recommendations, feedback and album discovery are outside the first web release. Core likes, ratings and local search remain included.', `libraryRecommendations libraryPreferences libraryPreferenceSet libraryPreferencesReset libraryAlbumRecommendations`);
group('remote-media', 'Deferred', 'Optional Phase 7; no remote downloader in initial local-import release. Browser implementation needs HTTPS/CORS/range/integrity checks and app-owned storage, never Node download tools.', `remoteAudioAdd remoteAudioDownload remoteAudioCancel remoteAudioSave onRemoteAudioProgress`);
group('online-lyrics', 'Online-only', 'Deferred from initial release. Provider fetching/translation needs a separate CORS and secret-handling design. Imported/manual/embedded lyrics remain local; cached results would use IndexedDB.', `getLanguages translateLyrics getTranslationConfig setTranslationConfig lyricsResolve`);
group('rooms', 'Online-only', 'Deferred from initial release. Future browser WebSocket/Fetch adapter must preserve protocol and map track IDs/bytes without Node fs or desktop host secrets.', `roomCreate roomJoin roomLeave roomStatus roomSavedHost roomResumeHost roomUploadSong roomTelegramPair roomPublishState roomPublishLibrary roomPublishLyrics roomPublishSettings roomControl roomSetRole roomKick onRoomEvent`);
group('timeline', 'Deferred', 'Desktop timeline/export tooling stays intact; evaluate browser text export separately after core player.', `timelineExport`);
group('roadmap', 'Mixed; see operation matrix', 'Every multiplexed roadmap-call operation is classified separately in offline-pwa-phase-0.md.', `roadmap`);

let api;
vm.runInNewContext(read('src/preload/index.js'), {require: name => {
    if (name !== 'electron') throw new Error(`Unexpected preload dependency: ${name}`);
    return {contextBridge: {exposeInMainWorld: (_name, value) => {api = value;}}, ipcRenderer: {}, webUtils: {}};
}});
const names = Object.keys(api);
for (const name of names) if (!dispositions.has(name)) throw new Error(`Unclassified bridge: ${name}`);
for (const name of dispositions.keys()) if (!names.includes(name)) throw new Error(`Stale bridge classification: ${name}`);
const calls = new Map(names.map(name => [name, []]));
for (const {file, lines} of renderer) lines.forEach((line, index) => {
    // roadmap-tools aliases window.api as api; the other local api objects are
    // unrelated parser/EQ exports and are deliberately excluded.
    const expression = file.endsWith('/roadmap-tools.js') ? /\b(?:window\.)?api(?:\?\.|\.)(\w+)/g : /\bwindow\.api(?:\?\.|\.)(\w+)/g;
    for (const match of line.matchAll(expression)) {
        if (!calls.has(match[1])) throw new Error(`Unknown API ${match[1]} at ${file}:${index + 1}`);
        calls.get(match[1]).push(`${file}:${index + 1}`);
    }
});
const link = reference => {
    const match = /^(.*):(\d+)$/.exec(reference);
    return `[${reference}](../${match[1]}#L${match[2]})`;
};
const output = ['# Phase 0 preload and renderer API inventory', '',
    'Generated from the current tree by `node scripts/audit-pwa.js`. Regenerate after bridge changes. Static references include guarded calls and property checks; they are not runtime execution counts. Scope decisions are in [the Phase 0 audit](offline-pwa-phase-0.md).', '',
    `Exposed methods: **${names.length}**. Static renderer references: **${[...calls.values()].reduce((sum, rows) => sum + rows.length, 0)}**. Every method has an explicit disposition. Unused exposed methods are retained and listed.`, '',
    'Main-process locations below identify IPC handlers for requests, or channel senders/references for subscriptions; review the referenced service for delegated implementations. Line numbers describe this audit snapshot.', ''];
for (const entry of groups) output.push(`- **${entry.id} — ${entry.disposition}:** ${entry.target}`);
output.push('', '| API / preload declaration | IPC transport and channel | Main implementation / event evidence | Disposition | Renderer references |', '| --- | --- | --- | --- | --- |');
const preloadLines = read('src/preload/index.js').split(/\r?\n/);
for (const name of names) {
    const code = api[name].toString();
    const ipc = /ipcRenderer\.(invoke|send|on)\(\s*(?:'([^']+)'|(\w+))/.exec(code);
    const channel = ipc?.[2];
    const evidence = [];
    if (channel) for (const {file, lines} of main) lines.forEach((line, index) => {
        if (line.includes(`'${channel}'`) || line.includes(`"${channel}"`)) evidence.push(`${file}:${index + 1}`);
    });
    if (channel && !evidence.length) throw new Error(`Missing channel evidence: ${name} / ${channel}`);
    const line = preloadLines.findIndex(line => new RegExp(`^    ${name}:`).test(line)) + 1;
    output.push(`| ${link(`src/preload/index.js:${line}`)} · \`${name}\` | ${ipc ? `${ipc[1]} · \`${channel || `dynamic ${ipc[3]}`}\`` : 'webUtils.getPathForFile / File.path'} | ${evidence.map(link).join('<br>') || (name === 'onRoomEvent' ? 'Dynamic room events from services/room-client.js through index.js' : 'Preload-local')} | ${dispositions.get(name).id} | ${calls.get(name).map(link).join('<br>') || 'No static renderer reference'} |`);
}
output.push('', '## Overlay bridge', '', 'The separate `window.overlay` bridge in `src/preload/overlay.js` exposes onUpdate, onStyle, command, setClickThrough, ready, setInteractive, resize and close. All eight are **desktop-only**: the PWA renders lyrics in-app and does not create a floating system overlay. IPC channels are overlay:update, overlay:style, overlay:command, overlay:set-click-through, overlay:ready, overlay:interactive, overlay:resize and overlay:close; handlers live in main/index.js and main/windows/lyrics-overlay.js.', '');
fs.writeFileSync(path.join(root, 'docs/offline-pwa-api-inventory.md'), output.join('\n'));
// Inspect the actual dispatcher keys, with every require stubbed and an early
// return inserted before IPC registration/timers. Only handler declarations are
// evaluated; no handler, service, filesystem action or native module is invoked.
const dispatcher = read('src/main/services/roadmap-ipc.js');
const boundary = dispatcher.indexOf("    ipcMain.handle('roadmap-call'");
if (boundary < 0) throw new Error('Roadmap dispatcher boundary changed; review audit extraction.');
const stub = new Proxy(function () {}, {get: () => stub});
const sandbox = {module: {exports: {}}, require: () => stub};
vm.runInNewContext(dispatcher.slice(0, boundary) + '\nreturn Object.keys(handlers);\n}\nmodule.exports = {install};', sandbox);
const operations = Array.from(sandbox.module.exports.install({}));
const audit = read('docs/offline-pwa-phase-0.md');
const matrix = audit.split('### Multiplexed roadmap operation matrix')[1]?.split('## Dependency and module audit')[0];
if (!matrix) throw new Error('Missing roadmap operation matrix.');
const documented = [...matrix.matchAll(/`(\w+)`/g)].map(match => match[1]).filter(name => name !== 'handlers');
for (const name of operations) if (!documented.includes(name)) throw new Error(`Unclassified roadmap operation: ${name}`);
for (const name of documented) if (!operations.includes(name)) throw new Error(`Stale roadmap operation: ${name}`);
if (!audit.includes(`**${operations.length}** operations`)) throw new Error('Roadmap operation count is stale.');
console.log(`Audited ${names.length} API methods and ${[...calls.values()].reduce((sum, rows) => sum + rows.length, 0)} renderer references; all classified.`);
console.log(`Verified all ${operations.length} roadmap operation dispositions against actual handler declarations.`);
