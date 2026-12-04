const {contextBridge, ipcRenderer, webUtils} = require('electron');

contextBridge.exposeInMainWorld('api', {
    showAlbumPreview: request => ipcRenderer.send('album-preview-show', request),
    hideAlbumPreview: () => ipcRenderer.send('album-preview-hide'),
    getProxy: () => ipcRenderer.invoke('proxy-get'),
    testProxy: value => ipcRenderer.invoke('proxy-test', value),
    setProxy: value => ipcRenderer.invoke('proxy-set', value),
    midiToolsPick: kind => ipcRenderer.invoke('midi-tools-pick',kind),
    midiToolsCheck: () => ipcRenderer.invoke('midi-tools-check'),
    lyricsImportFile: () => ipcRenderer.invoke('lyrics-import-file'),
    showNativePopup: request => ipcRenderer.invoke('native-popup', request),
    exportLyrics: payload => ipcRenderer.invoke('lyrics-export', payload),
    configureFileMenu: enabled => ipcRenderer.invoke('file-menu-configure', enabled),
    fileMenuStatus: () => ipcRenderer.invoke('file-menu-status'),
    roadmap: (operation, value) => ipcRenderer.invoke('roadmap-call', operation, value),
    timelineSource: filePath => ipcRenderer.invoke('timeline-source', filePath),
    timelineWaveform: filePath => ipcRenderer.invoke('timeline-waveform', filePath),
    timelineExport: options => ipcRenderer.invoke('timeline-export',options),
    onFileMoved: callback => ipcRenderer.on('file-moved',(_event,value)=>callback(value)),
    onLaunchFiles: callback => ipcRenderer.on('launch-files',(_event,value)=>callback(value)),
    // Renderer to Main
    rendererReady: () => ipcRenderer.send('renderer-ready'),
    diagnosticEvent: (event, details) => ipcRenderer.send('diagnostic-event', event, details),
    diagnosticsExport: () => ipcRenderer.invoke('diagnostics-export'),
    sendPlaybackState: (state) => ipcRenderer.send('playback-state-changed', state), // <-- ADD THIS LINE
    getMetadata: (filePath) => ipcRenderer.invoke('get-metadata', filePath),
    mediaToolsPick: () => ipcRenderer.invoke('media-tools-pick'),
    mediaToolsCheck: () => ipcRenderer.invoke('media-tools-check'),
    mediaToolsCancel: () => ipcRenderer.invoke('media-tools-cancel'),
    mediaPrepare: (filePath) => ipcRenderer.invoke('media-prepare', filePath),
    mediaAnalyse: (files) => ipcRenderer.invoke('media-analyse', files),
    mediaAnalyseAlbum: (filePath) => ipcRenderer.invoke('media-analyse-album', filePath),
    mediaExport: (options) => ipcRenderer.invoke('media-export', options),
    mediaChapterTracks: (filePath) => ipcRenderer.invoke('media-chapter-tracks', filePath),
    onMediaToolsProgress: (callback) => ipcRenderer.on('media-tools-progress', (_e, value) => callback(value)),
    openFiles: () => ipcRenderer.invoke('open-files'),
    openFolder: () => ipcRenderer.invoke('open-folder'),
    processDroppedPaths: (paths) => ipcRenderer.invoke('process-dropped-paths', paths),
    // File.path was removed from the renderer in Electron 32+. webUtils is the
    // supported replacement; the optional chaining keeps this working on 31 too.
    getPathForFile: (file) => {
        try {
            return webUtils?.getPathForFile ? webUtils.getPathForFile(file) : file.path;
        } catch (_) {
            return file.path;
        }
    },
    copyToClipboard: (text) => ipcRenderer.invoke('copy-to-clipboard', text),
    showFileInFolder: (filePath) => ipcRenderer.invoke('show-file-in-folder', filePath),
    toggleOrientation: (isVertical) => ipcRenderer.invoke('toggle-orientation', isVertical),
    selectViewMode: mode => ipcRenderer.invoke('select-view-mode', mode),
    getViewMode: () => ipcRenderer.invoke('get-view-mode'),
    pinWindow: () => ipcRenderer.invoke('pin-window'),
    minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
    closeWindow: () => ipcRenderer.invoke('close-window'),
    getStoreValue: (key, fallback) => ipcRenderer.invoke('get-store-value', key, fallback),
    setStoreValue: (key, value) => ipcRenderer.send('set-store-value', key, value),
    getLyrics: (songKey) => ipcRenderer.invoke('get-lyrics', songKey),
    saveLyrics: (songKey, lyricsText, details) => ipcRenderer.send('save-lyrics', songKey, lyricsText, details),
    onFilePathReceived: (callback) => ipcRenderer.on('open-file-path', (_event, filePath) => callback(filePath)),
    onMediaKey: (callback) => ipcRenderer.on('media-key-event', (_event, command) => callback(command)),
    onAudioInterruption: callback => ipcRenderer.on('audio-interruption', (_event,value)=>callback(value)),
    audioInterruptionStatus: () => ipcRenderer.invoke('audio-interruption-status'),
    onAudioInterruptionStatus: callback => ipcRenderer.on('audio-interruption-status',(_event,value)=>callback(value)),
    onRestoreState: (callback) => ipcRenderer.on('restore-state', (_event, state) => callback(state)),
    onSetOrientationClass: (callback) => ipcRenderer.on('set-orientation-class', (_event, isVertical) => callback(isVertical)),
    setOpacity: (value) => ipcRenderer.send('set-opacity', value),
    previewOpacity: value => ipcRenderer.send('preview-opacity',value),
    openGitHub: () => ipcRenderer.send('open-github'),
    openAuthorUrl: () => ipcRenderer.send('open-author-url'),
    toggleLyricsVisibility: (isVisible) => ipcRenderer.send('toggle-lyrics-visibility', isVisible), // <-- ADD THIS LINE
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),

    // --- Library (#16, #17) ---
    librarySearch: (query) => ipcRenderer.invoke('library-search', query),
    playlistFileStatus: files => ipcRenderer.invoke('playlist-file-status',files),
    libraryTrackDetails: files => ipcRenderer.invoke('library-track-details', files),
    libraryCatalog: () => ipcRenderer.invoke('library-catalog'),
    libraryArtists: () => ipcRenderer.invoke('library-artists'),
    libraryTracksByArtist: (artistKey) => ipcRenderer.invoke('library-tracks-by-artist', artistKey),
    libraryGetTrack: (filePath) => ipcRenderer.invoke('library-get-track', filePath),
    libraryResolveTrack: (filePath) => ipcRenderer.invoke('library-resolve-track', filePath),
    scanFolderPath: (dirPath, options) => ipcRenderer.invoke('scan-folder-path', dirPath, options),
    onLibraryUpdated: (callback) => ipcRenderer.on('library-updated', (_e, payload) => callback(payload)),
    onScanProgress: (callback) => ipcRenderer.on('scan-progress', (_e, payload) => callback(payload)),
    onScanMetadataProgress: callback => ipcRenderer.on('scan-metadata-progress', (_e, payload) => callback(payload)),
    onScanTruncated: (callback) => ipcRenderer.on('scan-truncated', (_e, payload) => callback(payload)),
    onScanComplete: (callback) => ipcRenderer.on('scan-complete', (_e, payload) => callback(payload)),

    // --- Persistent library & play statistics (Phase 7) ---
    libraryRoots: () => ipcRenderer.invoke('library-roots'),
    libraryStats: () => ipcRenderer.invoke('library-stats'),
    libraryView: (view, limit) => ipcRenderer.invoke('library-view', view, limit),
    onlineDiscovery: (seed) => ipcRenderer.invoke('online-discovery', seed),
    openDiscoverySearch: (query) => ipcRenderer.invoke('open-discovery-search', query),
    libraryRecommendations: (options) => ipcRenderer.invoke('library-recommendations', options),
    libraryPreferences: () => ipcRenderer.invoke('library-preferences'),
    libraryPreferenceSet: (filePath, preference) => ipcRenderer.invoke('library-preference-set', filePath, preference),
    libraryPreferencesReset: () => ipcRenderer.invoke('library-preferences-reset'),
    libraryAlbumRecommendations: (options) => ipcRenderer.invoke('library-album-recommendations', options),
    librarySetRating: (filePath, rating) => ipcRenderer.invoke('library-set-rating', filePath, rating),
    bookPositionGet: (filePath) => ipcRenderer.invoke('book-position-get', filePath),
    bookPositionSet: (filePath, seconds) => ipcRenderer.invoke('book-position-set', filePath, seconds),
    remoteAudioStream: url => ipcRenderer.invoke('remote-audio-stream', url),
    remoteAudioAdd: (url) => ipcRenderer.invoke('remote-audio-add', url),
    remoteAudioDownload: filePath => ipcRenderer.invoke('remote-audio-download', filePath),
    remoteAudioCancel: () => ipcRenderer.invoke('remote-audio-cancel'),
    linkToolPick: tool => ipcRenderer.invoke('link-tool-pick', tool),
    linkToolsCheck: () => ipcRenderer.invoke('link-tools-check'),
    remoteAudioSave: (filePath) => ipcRenderer.invoke('remote-audio-save', filePath),
    onRemoteAudioProgress: (callback) => ipcRenderer.on('remote-audio-progress', (_e, value) => callback(value)),
    playlistList: () => ipcRenderer.invoke('playlist-list'),
    playlistTracks: (id) => ipcRenderer.invoke('playlist-tracks', id),
    playlistCreate: (name, paths) => ipcRenderer.invoke('playlist-create', name, paths),
    playlistAdd: (id, filePath) => ipcRenderer.invoke('playlist-add', id, filePath),
    playlistRemove: (id, filePath) => ipcRenderer.invoke('playlist-remove', id, filePath),
    playlistDelete: (id) => ipcRenderer.invoke('playlist-delete', id),
    playlistImportFile: () => ipcRenderer.invoke('playlist-import-file'),
    playlistExportFile: (id) => ipcRenderer.invoke('playlist-export-file', id),
    libraryAddRoot: () => ipcRenderer.invoke('library-add-root'),
    libraryRemoveRoot: (rootId) => ipcRenderer.invoke('library-remove-root', rootId),
    libraryRescan: (rootId) => ipcRenderer.invoke('library-rescan', rootId ?? null),
    libraryCancelScan: () => ipcRenderer.invoke('library-cancel-scan'),
    libraryRecheckMissing: () => ipcRenderer.invoke('library-recheck-missing'),
    libraryRecordPlay: (filePath, listenedMs, startedAt) => ipcRenderer.send('library-record-play', filePath, listenedMs, startedAt),
    libraryRecordSkip: (filePath, listenedMs, startedAt) => ipcRenderer.send('library-record-skip', filePath, listenedMs, startedAt),
    libraryExport: () => ipcRenderer.invoke('library-export'),
    libraryImport: () => ipcRenderer.invoke('library-import'),

    // --- File operations for the file dropdown (#13) ---
    openPath: (filePath) => ipcRenderer.invoke('open-path', filePath),
    openContainingFolder: (filePath) => ipcRenderer.invoke('open-containing-folder', filePath),
    deleteFile: (filePath) => ipcRenderer.invoke('delete-file', filePath),
    getExclusions: (directory) => ipcRenderer.invoke('get-exclusions', directory),
    toggleExclusion: (filePath) => ipcRenderer.invoke('toggle-exclusion', filePath),

    // --- Tray & global shortcuts (#5) ---
    getMinimizeToTray: () => ipcRenderer.invoke('get-minimize-to-tray'),
    setMinimizeToTray: (enabled) => ipcRenderer.invoke('set-minimize-to-tray', enabled),
    hideToTray: () => ipcRenderer.invoke('hide-to-tray'),
    getShortcuts: () => ipcRenderer.invoke('get-shortcuts'),
    setShortcuts: (bindings) => ipcRenderer.invoke('set-shortcuts', bindings),
    testShortcut: (accelerator) => ipcRenderer.invoke('test-shortcut', accelerator),
    onShortcutConflicts: (callback) => ipcRenderer.on('shortcut-conflicts', (_e, list) => callback(list)),

    // --- Translation (#15) ---
    getLanguages: () => ipcRenderer.invoke('get-languages'),
    translateLyrics: (payload) => ipcRenderer.invoke('translate-lyrics', payload),
    getTranslationConfig: () => ipcRenderer.invoke('get-translation-config'),
    setTranslationConfig: (config) => ipcRenderer.invoke('set-translation-config', config),

    // --- Lyrics (Phase 9) ---
    lyricsResolve: (request) => ipcRenderer.invoke('lyrics:resolve', request),
    lyricsSave: (payload) => ipcRenderer.invoke('lyrics:save', payload),
    lyricsGetOffset: (songKey) => ipcRenderer.invoke('lyrics:get-offset', songKey),
    lyricsSetOffset: (songKey, offsetMs) => ipcRenderer.invoke('lyrics:set-offset', {songKey, offsetMs}),
    lyricsGetConfig: () => ipcRenderer.invoke('lyrics:get-config'),
    lyricsSetConfig: (config) => ipcRenderer.invoke('lyrics:set-config', config),

    // --- Window / full-screen lyrics (Phase 9) ---
    setFullscreen: (enabled) => ipcRenderer.invoke('window:set-fullscreen', enabled),
    isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
    onFullscreenChanged: (callback) => ipcRenderer.on(
        'window:fullscreen-changed', (_e, enabled) => callback(enabled)
    ),

    // --- Desktop lyrics overlay (Phase 9) ---
    lyricsInstalledFonts: () => ipcRenderer.invoke('lyrics:installed-fonts'),
    overlayToggle: (enabled) => ipcRenderer.invoke('overlay:toggle', enabled),
    overlayIsOpen: () => ipcRenderer.invoke('overlay:is-open'),
    overlayUpdate: (payload) => ipcRenderer.send('overlay:update', payload),
    overlayStyle: (payload) => ipcRenderer.send('overlay:style', payload),
    onOverlayRequestState: (callback) => ipcRenderer.on('overlay:request-state', () => callback()),
    onOverlayClosed: (callback) => ipcRenderer.on('overlay:closed', () => callback()),

    // --- Tag editor ---
    readTags: (filePath) => ipcRenderer.invoke('read-tags', filePath),
    writeTags: (payload) => ipcRenderer.invoke('write-tags', payload),
    pickCoverImage: () => ipcRenderer.invoke('pick-cover-image'),

    // --- Tabs (#14) ---
    setActiveTab: (tab) => ipcRenderer.invoke('set-active-tab', tab),

    // --- Notifications (#26) ---
    notify: (payload) => ipcRenderer.invoke('notify', payload),

    // --- Rooms / streaming ---
    roomCreate: (options) => ipcRenderer.invoke('room-create', options),
    roomJoin: (options) => ipcRenderer.invoke('room-join', options),
    roomLeave: () => ipcRenderer.invoke('room-leave'),
    roomStatus: () => ipcRenderer.invoke('room-status'),
    roomSavedHost: () => ipcRenderer.invoke('room-saved-host'),
    roomResumeHost: () => ipcRenderer.invoke('room-resume-host'),
    roomUploadSong: (position) => ipcRenderer.invoke('room-upload-song', position),
    roomTelegramPair: () => ipcRenderer.invoke('room-telegram-pair'),
    edgeDockToggle: () => ipcRenderer.invoke('edge-dock-toggle'),
    edgeDockStatus: () => ipcRenderer.invoke('edge-dock-status'),
    edgeDockExpand: (expanded) => ipcRenderer.send('edge-dock-expand', expanded),
    onEdgeDockChanged: (callback) => ipcRenderer.on('edge-dock-changed', (_e, state) => callback(state)),
    roomPublishState: (state) => ipcRenderer.send('room-publish-state', state),
    roomPublishLibrary: (payload) => ipcRenderer.send('room-publish-library', payload),
    roomPublishLyrics: (payload) => ipcRenderer.send('room-publish-lyrics', payload),
    roomPublishSettings: (settings) => ipcRenderer.send('room-publish-settings', settings),
    roomControl: (action, value) => ipcRenderer.send('room-control', {action, value}),
    roomSetRole: (memberId, role) => ipcRenderer.send('room-set-role', {memberId, role}),
    roomKick: (memberId) => ipcRenderer.send('room-kick', {memberId}),
    onRoomEvent: (event, callback) => ipcRenderer.on(event, (_e, payload) => callback(payload)),
});
