// --- State Variables ---
// The engine instance. `currentSound` remains as an alias so the many existing call
// sites that do currentSound.seek()/.duration()/.play()/.pause() keep working — the
// engine deliberately exposes a Howler-compatible surface for those four methods.
const audio = window.RhythmAudio.engine;
const AUDIO_STATE = window.RhythmAudio.STATE;
window.addEventListener('error', () => window.api.diagnosticEvent('renderer:error', {reason: 'script-error'}));
window.addEventListener('unhandledrejection', () => window.api.diagnosticEvent('renderer:error', {reason: 'unhandled-promise'}));

let currentSound = null;
let currentSongData = null;
let activePlaybackFilePath = null;
let playlist = [];
let originalPlaylist = [];
let currentPlaylistName = 'Queue';
let neighborDiscovery = null;

// Read this directory first, start its successor, then fill in the recursive
// queue. Never let a late scan replace a queue the user opened or edited.
async function discoverNextFromFolder() {
    if (neighborDiscovery) return;
    const current = playlist[currentIndex];
    if (playlist.length !== 1 || originalPlaylist.length !== 1 || currentPlaylistName !== 'Queue' ||
        !current || /^(https?|blob|data):/i.test(current)) return;
    const directory = current.replace(/[\\/][^\\/]*$/, '');
    if (directory === current) return;
    const token = {};
    neighborDiscovery = token;
    let expectedQueue = playlist;
    let expectedContents = [...playlist];
    let expectedCurrent = current;
    const valid = () => neighborDiscovery === token && playlist === expectedQueue &&
        playlist.length === expectedContents.length && playlist.every((file,index) => file === expectedContents[index]) &&
        playlist[currentIndex] === expectedCurrent &&
        !(room.connected && !room.isHost);
    const filter = async files => {
        const excluded = new Set();
        for (const dir of new Set(files.map(file => file.replace(/[\\/][^\\/]*$/, ''))))
            for (const file of await window.api.getExclusions(dir)) excluded.add(file);
        return files.filter(file => !excluded.has(file));
    };
    let started = false;
    const apply = files => {
        if (!valid()) return false;
        const merged = [...new Set([...playlist, ...files])];
        playlist = merged; originalPlaylist = [...merged];
        expectedQueue = playlist; expectedContents = [...playlist];
        updateNextTrackHint(); publishRoomLibrary();
        if (isPlaylistVisible) renderActiveLibraryView();
        return true;
    };
    try {
        const siblings = await filter(await window.api.scanFolderPath(directory, {shallow:true}));
        if (!valid()) return;
        const index = siblings.indexOf(current);
        // Preserve the current file's natural position among its siblings.
        if (index >= 0 && index + 1 < siblings.length) {
            if (!apply(siblings.slice(index + 1))) return;
            started = true;
            const expectedRequest = playRequest + 1;
            await playTrack(1);
            if (playRequest !== expectedRequest) return;
            expectedCurrent = playlist[currentIndex];
        }
        const all = await filter(await window.api.scanFolderPath(directory));
        if (!valid()) return;
        const remaining = all.filter(file => !playlist.includes(file));
        // Subfolders come before earlier siblings when the current file was the
        // last song in its directory; retain earlier songs in the complete queue.
        remaining.sort((a,b) => Number(a.replace(/[\\/][^\\/]*$/, '') === directory) -
            Number(b.replace(/[\\/][^\\/]*$/, '') === directory));
        if (!apply(remaining)) return;
        if (!started && playlist.length > 1) playTrack(1);
        else if (!started) setPlaylistStatus('No next song found in this folder or its subfolders.');
    } catch (error) { if (valid()) setPlaylistStatus(`Could not discover nearby songs: ${error.message}`); }
    finally { if (neighborDiscovery === token) neighborDiscovery = null; }
}
function updateCurrentPlaylistLabel(){
    const button=document.getElementById('current-playlist');
    document.getElementById('current-playlist-name').textContent=currentPlaylistName;
    button.title=`${currentPlaylistName} — open current queue`;
    button.setAttribute('aria-label',`Current playlist: ${currentPlaylistName}. Open queue.`);
}
function selectedPlaylistName(){
    const select=document.getElementById('named-playlist-select');
    return select?.selectedOptions[0]?.textContent.replace(/ \(\d+\)$/,'')||'Playlist';
}
let currentIndex = -1;
let isPlaying = false;
let timeDisplayMode = 'remaining';
let isMuted = false;
let loopMode = 'none';
let isShuffled = false;
let lyrics = {isSynced: false, hasWordTiming: false, lines: []};
let favoritesPlaylist = [];
let isMagnifierEnabled = true;
let lastActiveLyricIndex = -1;
let lastActiveWordIndex = -1;
let lyricsOffsets = {};
let lyricsConfig = null;
// The lyric exactly as the provider gave it. The editor and the .lrc exporter need the
// original text; our parsed form has already thrown away the stamps.
let rawLyricsText = null;
let lyricsSource = null;
let isLyricsFullscreen = false;
// Editor state. `editorLines` is the single source of truth for both modes:
// [{text, time}] where time is null until the line has been tapped.
let isLyricsOverlayOpen = false;
// The last line pushed to the overlay, so the per-frame loop can skip the IPC hop when
// nothing has changed. At 60fps an unconditional send would be 60 messages a second to
// render one unchanged line.
let lastOverlayLine = null;
let isLyricsEditorOpen = false;
let editorMode = 'text';
let editorLines = [];
let editorCursor = 0;
let editorClockTimer = null;
let editorReturnTab = 'player';
// Where the lyric strip lives when it is not in full screen, so it can be put back
// exactly where it came from rather than appended to a guess.
let lyricsHomeParent = null;
let lyricsHomeNextSibling = null;
let offsetSaveTimer = null;
let loadTicket = 0;
let currentLyricsOffset = 0;
let playbackVolume = 1.0;
let areLyricsVisible = true;
let areLyricsControlsVisible = true;
let isManualScrollEnabled = false;
let lyricsSelectable = false;
let queueMode = false;
let playbackRate = 1.0;
let isSeeking = false;
let isPlaylistVisible = false;
let currentExclusions = [];
let searchDebounce = null;
let minimizeToTray = false;
let activeTab = 'player';
let savedWindowOpacity=0.85;
let opacityHovered=false;
let opacityDragging=false;
function refreshWindowOpacity(){
    const visibleOpacity=!isLocked&&opacityHovered&&!opacityDragging&&savedWindowOpacity<0.8?0.85:savedWindowOpacity;
    window.api.previewOpacity(visibleOpacity);
}

// Feature modules built on the Phase 2 audio graph.
const equalizer = new window.RhythmEQ.Equalizer(audio);
const sleepTimer = new window.RhythmTimer.SleepTimer({
    engine: audio,
    onTick: (remaining) => renderTimer(remaining),
    onFinish: (reason, meta) => onTimerFinished(reason, meta),
});
const workAlarm = new window.RhythmTimer.WorkAlarm();
const outputWatcher = new window.RhythmDevices.OutputDeviceWatcher({
    isPlaying: () => audio.isPlaying() || audio.isBusy(),
    activeOutputs: () => [audio.outputDeviceId || 'default', ...audio.listOutputs().map((item) => item.deviceId)],
    getContext: () => audio.ctx,
    onDisconnect: () => {
        pauseForInterruption('headphones');
    },
});
const interruptionWatcher=new window.RhythmDevices.AudioInterruptionWatcher({
    getContext:()=>audio.ctx,isPlaying:()=>audio.isPlaying()||audio.isBusy(),onInterrupt:pauseForInterruption,
});
function pauseForInterruption(reason){
    window.roadmapTools?.stopPracticeClick();
    window.roadmapTools?.stopEditorPreview();
    if(!audio.isPlaying()&&!audio.isBusy())return;
    audio.interrupt();
    const messages={headphones:'Paused — active headphones disconnected',communication:'Paused — a call started',
        sleep:'Paused — computer going to sleep','audio-focus':'Paused — system audio interruption','media-pause':'Paused by the system or headphones'};
    setPlaylistStatus(messages[reason]||'Paused by the system');
    savePlaybackState();
}
window.api.onAudioInterruption(({reason})=>pauseForInterruption(reason));
function renderInterruptionStatus(status) {
    const messages = {
        ready: 'Windows call detection is active.',
        starting: 'Starting Windows call detection…',
        unavailable: 'Windows call detection is unavailable. Media-pause and audio-focus events can still pause playback.',
        disabled: 'Call and audio-interruption detection is off.',
        'platform-events': 'Listening for system audio-interruption events on this device.',
    };
    document.getElementById('interruption-status').textContent = messages[status.native] || '';
}
window.api.onAudioInterruptionStatus(renderInterruptionStatus);

// Translation state for the currently displayed lyrics.
let translationLanguage = 'en';
let showTranslation = false;
let translationRequest = 0;
let lyricLookup = 0;
let translatedLines = null;

// Room / streaming state.
let room = {connected: false, isHost: false, code: null, serverUrl: null,
            members: [], role: 'listener', remoteLibrary: {tracks: [], queue: []}};
let roomPublishTimer = null;

// --- Get references to ALL UI elements (Single Source of Truth) ---
const containerEl = document.getElementById('container');
const albumArtEl = document.getElementById('album-art');
const filenameEl = document.getElementById('filename');
const titleEl = document.getElementById('title');
const artistEl = document.getElementById('artist');
const progressBar = document.getElementById('progress-bar');
const playPauseBtn = document.getElementById('play-pause-btn');
const playIcon = document.getElementById('play-icon');
const pauseIcon = document.getElementById('pause-icon');
const prevBtn = document.getElementById('prev-btn');
const nextBtn = document.getElementById('next-btn');
const volumeBtn = document.getElementById('volume-btn');
const volumeIcon = document.getElementById('volume-icon');
const volumeMuteIcon = document.getElementById('volume-mute-icon');
const volumeSlider = document.getElementById('volume-slider');
const openFileBtn = document.getElementById('open-file-btn');
const openFolderBtn = document.getElementById('open-folder-btn');
const timeCurrentEl = document.getElementById('time-current');
const timeRemainingEl = document.getElementById('time-remaining');
const pinBtn = document.getElementById('pin-btn');
const minimizeBtn = document.getElementById('minimize-btn');
const closeBtn = document.getElementById('close-btn');
const shuffleBtn = document.getElementById('shuffle-btn');
const loopBtn = document.getElementById('loop-btn');
const loopOffIcon = document.getElementById('loop-off-icon');
const loopAllIcon = document.getElementById('loop-all-icon');
const loopOneIcon = document.getElementById('loop-one-icon');
const likeBtn = document.getElementById('like-btn');
const copyPathBtn = document.getElementById('copy-path-btn');
const showFileBtn = document.getElementById('show-file-btn');
const lyricsContainer = document.getElementById('lyrics-container');
const lyricsOffsetMinusBtn = document.getElementById('lyrics-offset-minus-btn');
const lyricsOffsetPlusBtn = document.getElementById('lyrics-offset-plus-btn');
const lyricsOffsetDisplay = document.getElementById('lyrics-offset-display');
const lightModeBtn = document.getElementById('light-mode-btn');
const lightModeLabel = document.getElementById('light-mode-label');
const orientationBtn = document.getElementById('orientation-btn');
const orientationLabel = document.getElementById('orientation-label');
const volumeBoostBtn = document.getElementById('volume-boost-btn');
const volumeBoostLabel = document.getElementById('volume-boost-label');
const settingsDrawer = document.getElementById('settings-drawer');
const openTransparencyBtn = document.getElementById('settings-transparency-btn');
const closeDrawerBtn = document.getElementById('close-settings-drawer-btn');
const goToGithubBtn = document.getElementById('go-to-github-btn');
const aboutMeBtn = document.getElementById('about-me-btn');
const transparencySlider = document.getElementById('transparency-slider');
const transparencyValue = document.getElementById('transparency-value');
const versionMenuDisplay = document.getElementById('version-menu-display');
const toggleLyricsBtn = document.getElementById('toggle-lyrics-section-btn');
const toggleLyricsLabel = document.getElementById('toggle-lyrics-label');
const toggleControlsBtn = document.getElementById('toggle-lyrics-controls-btn');
const toggleControlsLabel = document.getElementById('toggle-lyrics-controls-label');
const toggleManualScrollBtn = document.getElementById('toggle-manual-scroll-btn');
const manualScrollLabel = document.getElementById('manual-scroll-label');
const refetchLyricsBtn = document.getElementById('refetch-lyrics-btn');
const toggleMagnifierBtn = document.getElementById('toggle-magnifier-btn');
const toggleMagnifierLabel = document.getElementById('toggle-magnifier-label');
const lyricsControls = document.querySelector('.lyrics-controls');
const progressWrapper = document.getElementById('progress-wrapper');
const progressBuffered = document.getElementById('progress-buffered');
const speedBtn = document.getElementById('speed-btn');
const speedLabel = document.getElementById('speed-label');
const speedMenu = document.getElementById('speed-dropdown-menu');
const playlistPanel = document.getElementById('playlist-panel');
const playlistResults = document.getElementById('playlist-results');
const playlistStatus = document.getElementById('playlist-status');
const librarySearchInput = document.getElementById('library-search-input');
const closePlaylistBtn = document.getElementById('close-playlist-btn');
const togglePlaylistBtn = document.getElementById('toggle-playlist-btn');
const togglePlaylistLabel = document.getElementById('toggle-playlist-label');
const playFavoritesBtn = document.getElementById('play-favorites-btn');
const copyFilenameBtn = document.getElementById('copy-filename-btn');
const copyTagsBtn = document.getElementById('copy-tags-btn');
const copyFolderPathBtn = document.getElementById('copy-folder-path-btn');
const openFileExternalBtn = document.getElementById('open-file-external-btn');
const openFolderExternalBtn = document.getElementById('open-folder-external-btn');
const deleteFileBtn = document.getElementById('delete-file-btn');
const excludeTrackBtn = document.getElementById('exclude-track-btn');
const excludeTrackLabel = document.getElementById('exclude-track-label');
const minimizeTrayBtn = document.getElementById('minimize-tray-btn');
const minimizeTrayLabel = document.getElementById('minimize-tray-label');
const hideToTrayBtn = document.getElementById('hide-to-tray-btn');
const tabPager = document.getElementById('tab-pager');
const settingsTab = document.getElementById('tab-settings');
const eqEnabledEl = document.getElementById('eq-enabled');
const eqPresetEl = document.getElementById('eq-preset');
const eqBandsEl = document.getElementById('eq-bands');
const eqPreampEl = document.getElementById('eq-preamp');
const eqBandStatusEl = document.getElementById('eq-band-status');
const timerReadoutEl = document.getElementById('timer-readout');
const timerStatusEl = document.getElementById('timer-status');
const timerProgressEl = document.getElementById('timer-progress');
let timerWasWaiting = false;
let timerMode = window.RhythmTimer.MODES.SLEEP;
let workSnoozeMinutes = 5;
const timerPresetsEl = document.getElementById('timer-presets');
const timerCustomEl = document.getElementById('timer-custom');
const timerStartBtn = document.getElementById('timer-start');
const timerCancelBtn = document.getElementById('timer-cancel');
const timerMinus5Btn = document.getElementById('timer-minus-5');
const timerPlus5Btn = document.getElementById('timer-plus-5');
const timerModeSleepBtn = document.getElementById('timer-mode-sleep');
const timerModeWorkBtn = document.getElementById('timer-mode-work');
const timerWorkMessageRow = document.getElementById('timer-work-message-row');
const timerWorkMessageEl = document.getElementById('timer-work-message');
const timerFinishTrackEl = document.getElementById('timer-finish-track');
const timerIndicatorBtn = document.getElementById('timer-indicator');
const workTimerModal = document.getElementById('work-timer-modal');
const workTimerMessageEl = document.getElementById('work-timer-message');
const workTimerSnoozeMinusBtn = document.getElementById('work-timer-snooze-minus');
const workTimerSnoozePlusBtn = document.getElementById('work-timer-snooze-plus');
const workTimerSnoozeValueEl = document.getElementById('work-timer-snooze-value');
const workTimerSnoozeBtn = document.getElementById('work-timer-snooze-btn');
const workTimerMuteBtn = document.getElementById('work-timer-mute-btn');
const workTimerDismissBtn = document.getElementById('work-timer-dismiss-btn');
const translateLanguageEl = document.getElementById('translate-language');
const translateProviderEl = document.getElementById('translate-provider');
const translateEndpointEl = document.getElementById('translate-endpoint');
const translateToggleBtn = document.getElementById('translate-toggle-btn');
const lyricsFontSizeEl = document.getElementById('lyrics-font-size');
const lyricsFontSizeValueEl = document.getElementById('lyrics-font-size-value');
const lyricsLineHeightEl = document.getElementById('lyrics-line-height');
const lyricsLineHeightValueEl = document.getElementById('lyrics-line-height-value');
const lyricsFontWeightEl = document.getElementById('lyrics-font-weight');
const lyricsAlignEl = document.getElementById('lyrics-align');
const lyricsFontFamilyEl = document.getElementById('lyrics-font-family');
const lyricsGeniusTokenEl = document.getElementById('lyrics-genius-token');
const lyricsAutosaveEl = document.getElementById('lyrics-autosave-lrc');
const lyricsSourceValueEl = document.getElementById('lyrics-source-value');
const fullscreenLyricsBtn = document.getElementById('fullscreen-lyrics-btn');
const editLyricsBtn = document.getElementById('edit-lyrics-btn');
const lyricsOverlayBtn = document.getElementById('lyrics-overlay-btn');
const lyricsOverlayLabel = document.getElementById('lyrics-overlay-label');
const lyricsEditorEl = document.getElementById('lyrics-editor');
const lyricsEditorTitleEl = document.getElementById('lyrics-editor-title');
const lyricsEditorArtistEl = document.getElementById('lyrics-editor-artist');
const lyricsEditorCloseBtn = document.getElementById('lyrics-editor-close');
const lyricsEditorModeTextBtn = document.getElementById('lyrics-editor-mode-text');
const lyricsEditorModeSyncBtn = document.getElementById('lyrics-editor-mode-sync');
const lyricsEditorTextPane = document.getElementById('lyrics-editor-text-pane');
const lyricsEditorSyncPane = document.getElementById('lyrics-editor-sync-pane');
const lyricsEditorTextarea = document.getElementById('lyrics-editor-textarea');
const lyricsEditorLinesEl = document.getElementById('lyrics-editor-lines');
const lyricsEditorTapBtn = document.getElementById('lyrics-editor-tap');
const lyricsEditorPlayBtn = document.getElementById('lyrics-editor-play');
const lyricsEditorBackBtn = document.getElementById('lyrics-editor-back');
const lyricsEditorUndoBtn = document.getElementById('lyrics-editor-undo');
const lyricsEditorRestartBtn = document.getElementById('lyrics-editor-restart');
const lyricsEditorClockEl = document.getElementById('lyrics-editor-clock');
const lyricsEditorStatusEl = document.getElementById('lyrics-editor-status');
const lyricsEditorSaveBtn = document.getElementById('lyrics-editor-save');
const lyricsEditorWriteLrcEl = document.getElementById('lyrics-editor-write-lrc');
const lyricsEditorEmbedEl = document.getElementById('lyrics-editor-embed');
const lyricsFullscreenEl = document.getElementById('lyrics-fullscreen');
const lyricsFullscreenBodyEl = document.getElementById('lyrics-fullscreen-body');
const lyricsFullscreenBackdropEl = document.getElementById('lyrics-fullscreen-backdrop');
const lyricsFullscreenArtEl = document.getElementById('lyrics-fullscreen-art');
const lyricsFullscreenTitleEl = document.getElementById('lyrics-fullscreen-title');
const lyricsFullscreenArtistEl = document.getElementById('lyrics-fullscreen-artist');
const lyricsFullscreenCloseBtn = document.getElementById('lyrics-fullscreen-close');
const pauseOnUnplugEl = document.getElementById('pause-on-unplug');
const songMoodEl = document.getElementById('song-mood');
const songMoodStatus = document.getElementById('song-mood-status');
let songMoodRequest = 0;
let resettingDiscovery = false;
const roomStatusEl = document.getElementById('room-status');
const roomFeedbackEl = document.getElementById('room-feedback');
const roomTelegramCodeEl = document.getElementById('room-telegram-code');
let roomReconnecting = false;
const roomSetupEl = document.getElementById('room-setup');
const roomActiveEl = document.getElementById('room-active');
const roomServerEl = document.getElementById('room-server');
const roomSecretEl = document.getElementById('room-secret');
const roomNameEl = document.getElementById('room-name');
const roomPasswordEl = document.getElementById('room-password');
const roomHostPasswordEl = document.getElementById('room-host-password');
const roomEveryoneControlsEl = document.getElementById('room-everyone-controls');
const roomHostBtn = document.getElementById('room-host-btn');
const roomJoinCodeEl = document.getElementById('room-join-code');
const roomJoinBtn = document.getElementById('room-join-btn');
const roomCodeValueEl = document.getElementById('room-code-value');
const roomCopyLinkBtn = document.getElementById('room-copy-link');
const roomMembersEl = document.getElementById('room-members');
const roomLeaveBtn = document.getElementById('room-leave-btn');

/**
 * Renders the transport state onto the UI. This is the ONLY place the play/pause icon
 * and the `isPlaying` flag are updated, which is what stops them desynchronising from
 * actual playback (#11).
 */
function renderTransport() {
    isPlaying = audio.isPlaying();
    progressWrapper.classList.toggle('progress-moving', isPlaying);
    updatePlayPauseIcon();
    refreshOverlay();
    reportPlaybackState();

    containerEl.classList.toggle('is-loading', audio.state === AUDIO_STATE.LOADING);
    containerEl.classList.toggle('is-ended', audio.state === AUDIO_STATE.ENDED);
}

/**
 * Updates the speed control label and the tick beside the active preset.
 */
function updateSpeedUI() {
    if (speedLabel) speedLabel.textContent = `${playbackRate.toFixed(2).replace(/0$/, '')}x`;
    if (speedBtn) speedBtn.classList.toggle('active', playbackRate !== 1.0);
    if (!speedMenu) return;
    speedMenu.querySelectorAll('[data-rate]').forEach((item) => {
        item.classList.toggle('active', parseFloat(item.dataset.rate) === playbackRate);
    });
}

function setPlaybackRate(rate) {
    playbackRate = audio.setRate(rate);
    updateSpeedUI();
    window.api.setStoreValue('playbackRate', playbackRate);
}

/**
 * Updates the text and active state of the app settings dropdown menu items.
 * This function should be called on startup and whenever a setting changes.
 */
function updateAppSettingsMenu() {
    // 1. Check for Light Mode
    const isLightMode = containerEl.classList.contains('light-mode');
    lightModeLabel.textContent = 'Light mode';
    lightModeBtn.classList.toggle('active', isLightMode);
    lightModeBtn.setAttribute('aria-checked', String(isLightMode));
    const dnState = lightModeBtn.querySelector('.dn-state-text');
    if (dnState) dnState.textContent = isLightMode ? 'Day' : 'Night';

    // 2. Check for Vertical Orientation
    const isVertical = containerEl.classList.contains('vertical-mode');
    orientationLabel.textContent = 'Vertical';
    refreshViewModeSelection();

    // 3. Check for Volume Boost
    const isVolumeBoosted = parseFloat(volumeSlider.max) > 1.0;
    volumeBoostLabel.textContent = 'Volume boost';
    volumeBoostBtn.setAttribute('aria-pressed', String(isVolumeBoosted));
    volumeBoostBtn.classList.toggle('active', isVolumeBoosted);
}

function updateMagnifierUI() {
    toggleMagnifierLabel.textContent = 'Album art preview on hover';
    toggleMagnifierBtn.setAttribute('aria-pressed', String(isMagnifierEnabled));
    toggleMagnifierBtn.classList.toggle('active', isMagnifierEnabled);
    if (!isMagnifierEnabled) window.api.hideAlbumPreview();
}

function defaultCoverForFile(filePath) {
    const clean = String(filePath || '').split(/[?#]/)[0];
    const match = /\.([a-z0-9]{1,8})$/i.exec(clean);
    if (match) {
        const ext = match[1].toLowerCase();
        const known = window.RhythmFormats?.openable || [];
        if (known.includes(`.${ext}`)) return `../assets/images/formats/${ext}.png`;
    }
    return '../assets/images/placeholder.png';
}

const albumArtWrapper = document.getElementById('album-art-wrapper');
const ALBUM_PREVIEW_DELAY_MS = 450;
let albumArtHovered = false;
let albumArtPreviewOpen = false;
let albumArtPreviewTimer = null;
function showAlbumArtPreview() {
    if (!albumArtHovered || !isMagnifierEnabled || activeTab !== 'player') return;
    albumArtPreviewOpen = true;
    const anchor = albumArtWrapper.getBoundingClientRect().toJSON();
    const source = albumArtEl.currentSrc || albumArtEl.src;
    const formatMatch = /\/assets\/images\/formats\/([a-z0-9]{1,8})\.png$/i.exec(source);
    window.api.showAlbumPreview({
        anchor,
        source: formatMatch
            ? `format:${formatMatch[1].toLowerCase()}`
            : source.endsWith('/placeholder-video.png') ? 'video' : source,
    });
}
albumArtWrapper.addEventListener('mouseenter', () => {
    albumArtHovered = true;
    clearTimeout(albumArtPreviewTimer);
    if (!isMagnifierEnabled || activeTab !== 'player') return;
    albumArtPreviewTimer = setTimeout(() => {
        albumArtPreviewTimer = null;
        showAlbumArtPreview();
    }, ALBUM_PREVIEW_DELAY_MS);
});
function hideAlbumArtPreview() {
    albumArtHovered = false;
    albumArtPreviewOpen = false;
    clearTimeout(albumArtPreviewTimer);
    albumArtPreviewTimer = null;
    window.api.hideAlbumPreview();
}
albumArtWrapper.addEventListener('mouseleave', hideAlbumArtPreview);
albumArtWrapper.addEventListener('pointerdown', hideAlbumArtPreview);
albumArtEl.addEventListener('load', () => {
    if (albumArtPreviewOpen) showAlbumArtPreview();
});

// --- Helper Functions ---
function updateLyricsDropdownMenu() {
    // 1. Show/Hide Lyrics Section
    toggleLyricsLabel.textContent = 'Lyrics';
    toggleLyricsBtn.setAttribute('aria-checked', String(areLyricsVisible));
    toggleLyricsBtn.setAttribute('role', 'menuitemcheckbox');
    toggleLyricsBtn.classList.toggle('active', areLyricsVisible);

    // 2. Show/Hide Lyrics Controls
    toggleControlsLabel.textContent = 'Lyrics controls';
    toggleControlsBtn.setAttribute('aria-checked', String(areLyricsControlsVisible));
    toggleControlsBtn.setAttribute('role', 'menuitemcheckbox');
    toggleControlsBtn.classList.toggle('active', areLyricsControlsVisible);

    // 3. Enable/Disable Manual Scroll
    manualScrollLabel.textContent = 'Auto scroll';
    toggleManualScrollBtn.setAttribute('aria-pressed', String(!isManualScrollEnabled));
    toggleManualScrollBtn.classList.toggle('active', !isManualScrollEnabled);
    toggleManualScrollBtn.setAttribute('role', 'menuitemcheckbox');
}

function showVolumeFeedback(volume) {
    window.RhythmToasts.show('Volume ' + Math.round(volume * 100) + '%', {
        key: 'volume', icon: volume ? 'volume' : 'mute', duration: 1800, announce: false,
    });
}

function showToast(message, ms = 2600, tone = 'info') {
    window.RhythmToasts.show(message, {duration: ms, tone});
}

/**
 * Updates the loop button's icon, tooltip, and active state based on the current loopMode.
 */
function updateLoopButtonUI() {
    if (!loopBtn || !loopOffIcon || !loopAllIcon || !loopOneIcon) return;

    loopOffIcon.style.display = loopMode === 'none' ? 'block' : 'none';
    loopAllIcon.style.display = loopMode === 'all' ? 'block' : 'none';
    loopOneIcon.style.display = loopMode === 'one' ? 'block' : 'none';

    loopBtn.classList.toggle('active', loopMode !== 'none');
    loopBtn.title = `Loop: ${loopMode.charAt(0).toUpperCase() + loopMode.slice(1)}`;
}

/**
 * Updates the like button's UI state based on whether the current song is in the favorites list.
 */
function updateLikeButtonUI() {
    if (!likeBtn || currentIndex < 0) {
        likeBtn.classList.remove('active');
        return;
    }
    const currentPath = playlist[currentIndex];
    const isFavorite = favoritesPlaylist.includes(currentPath);
    likeBtn.classList.toggle('active', isFavorite);
}

function saveFavorites() {
    window.api.setStoreValue('favoritesPlaylist', favoritesPlaylist);
}

function formatTime(secs) {
    const minutes = Math.floor(secs / 60) || 0;
    const seconds = Math.floor(secs - minutes * 60) || 0;
    return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

/**
 * Shrinks the active lyric line until it fits its container without clipping (#9).
 *
 * Long lines wrapped to two or three rows and overflowed the 60px lyrics strip, so the
 * bottom of the text was cut off. Rather than shrink every line (which makes short ones
 * look tiny), only the active line is measured, and only when it actually overflows.
 *
 * The tiers are applied as classes rather than inline font sizes so the CSS transition
 * still animates and the light/dark rules stay in one place.
 */
const FIT_TIERS = ['fit-sm', 'fit-xs', 'fit-xxs'];

function fitActiveLyric(lineEl) {
    if (!lineEl || !lyricsContainer) return;

    FIT_TIERS.forEach((tier) => lineEl.classList.remove(tier));

    // Compare against the container, not the line's own box: the line grows to fit its
    // wrapped text, so scrollHeight > clientHeight is never true on the line itself.
    const available = lyricsContainer.clientHeight;
    if (!available) return;

    for (const tier of FIT_TIERS) {
        if (lineEl.offsetHeight <= available) return;
        lineEl.classList.add(tier);
        // Reading offsetHeight forces a synchronous reflow, so the next iteration sees
        // the effect of the class we just added.
        void lineEl.offsetHeight;
        FIT_TIERS.filter((t) => t !== tier).forEach((t) => lineEl.classList.remove(t));
    }
}

/**
 * Paints a lyrics payload.
 *
 * `ticket` is the engine load ticket that was current when the caller began its work.
 * If a newer track has since started loading the payload is dropped. Without this, a
 * slow lyrics fetch for a track the user already skipped past would land a moment later
 * and paint itself over the current track — the "flash" in request #6.
 */
function displayLyrics(data, ticket) {
    if (!lyricsContainer) return;
    if (ticket !== undefined && ticket !== audio.ticket) return;

    lastActiveLyricIndex = -1;
    lastActiveWordIndex = -1;
    lyricsContainer.innerHTML = '';
    lyricsContainer.classList.toggle('scrolling', !data.isSynced);
    lyricsContainer.classList.toggle('karaoke', Boolean(data.hasWordTiming));
    if (data.lines.length > 0) {
        const wrapper = (data.isSynced) ? document.createDocumentFragment() : document.createElement('div');
        if (!data.isSynced) wrapper.className = 'lyrics-scroll-wrapper';
        data.lines.forEach(line => {
            const lineEl = document.createElement('p');
            lineEl.className = 'lyrics-line';

            if (line && Array.isArray(line.words) && line.words.length) {
                // One span per timed segment, so the tick loop can light them up
                // individually without re-rendering the line.
                line.words.forEach((word, index) => {
                    const wordEl = document.createElement('span');
                    wordEl.className = 'lyrics-word';
                    wordEl.dataset.index = String(index);
                    wordEl.textContent = word.text;
                    lineEl.appendChild(wordEl);
                });
            } else {
                // textContent, not innerHTML: lyric text is third-party data and has
                // no business being parsed as markup.
                lineEl.textContent = typeof line === 'string' ? line : line.text;
            }

            wrapper.appendChild(lineEl);
        });
        lyricsContainer.appendChild(wrapper);
    } else {
        const noLyricsEl = document.createElement('p');
        noLyricsEl.className = 'lyrics-line';
        noLyricsEl.textContent = 'No lyrics available.';
        lyricsContainer.appendChild(noLyricsEl);
    }
};

/**
 * Word-level (karaoke) highlight within the active line.
 *
 * Runs on the same rAF tick as the line highlight but only touches the DOM when the
 * word actually changes, which on a typical line is a few times a second rather than
 * sixty. Line-level highlighting alone tells you *which* line; on a slow ballad with
 * an eight-second line that is not much help.
 */
function highlightWords(lineIndex, seek) {
    if (!lyrics.hasWordTiming || lineIndex < 0) return;

    const line = lyrics.lines[lineIndex];
    if (!line || !line.words) return;

    let wordIndex = -1;
    for (let i = line.words.length - 1; i >= 0; i--) {
        if (seek >= line.words[i].time + currentLyricsOffset) {
            wordIndex = i;
            break;
        }
    }
    if (wordIndex === lastActiveWordIndex) return;

    const lineEl = lyricsContainer.children[lineIndex];
    if (!lineEl) return;

    const wordElements = lineEl.querySelectorAll('.lyrics-word');
    wordElements.forEach((el, index) => {
        el.classList.toggle('sung', index <= wordIndex);
        el.classList.toggle('singing', index === wordIndex);
    });

    lastActiveWordIndex = wordIndex;
}

/**
 * Applies the user's lyric typography to the CSS custom properties the stylesheet
 * reads. Kept as variables rather than inline styles so the themes, the fit tiers and
 * the RTL rules all keep working on top of it.
 *
 * This matters far more than it sounds: the defaults are tuned for Latin text, and CJK
 * and Arabic scripts need noticeably more size and line spacing to stay legible.
 */
function applyLyricsTypography(typography) {
    if (!typography) return;
    const root = document.documentElement.style;

    // The overlay is a separate window with its own stylesheet, so it cannot inherit
    // these and has to be told.
    if (isLyricsOverlayOpen) window.api.overlayStyle(typography);

    root.setProperty('--lyric-font-family', typography.fontFamily || 'inherit');
    root.setProperty('--lyric-font-size', `${typography.fontSize || 15}px`);
    root.setProperty('--lyric-font-weight', String(typography.fontWeight || 600));
    root.setProperty('--lyric-line-height', String(typography.lineHeight || 1.4));
    root.setProperty('--lyric-align', typography.align || 'center');
    updateLyricsFit();
}

/** Loads the persisted lyric settings once at startup. */
async function loadLyricsConfig() {
    try {
        lyricsConfig = await window.api.lyricsGetConfig();
        applyLyricsTypography(lyricsConfig.typography);
        renderLyricsSettings();
    } catch (error) {
        console.error('Could not load lyric settings:', error);
    }
    return lyricsConfig;
}

/** Mirrors the stored lyric settings into the settings panel controls. */
function renderLyricsSettings() {
    if (!lyricsConfig) return;
    const typography = lyricsConfig.typography || {};

    if (lyricsFontSizeEl) lyricsFontSizeEl.value = typography.fontSize ?? 15;
    if (lyricsFontSizeValueEl) lyricsFontSizeValueEl.textContent = `${typography.fontSize ?? 15}px`;
    if (lyricsLineHeightEl) lyricsLineHeightEl.value = typography.lineHeight ?? 1.4;
    if (lyricsLineHeightValueEl) lyricsLineHeightValueEl.textContent = String(typography.lineHeight ?? 1.4);
    if (lyricsFontWeightEl) lyricsFontWeightEl.value = String(typography.fontWeight ?? 600);
    if (lyricsAlignEl) lyricsAlignEl.value = typography.align || 'center';
    if (lyricsFontFamilyEl) lyricsFontFamilyEl.value = typography.fontFamily || '';
    if (lyricsGeniusTokenEl) lyricsGeniusTokenEl.value = lyricsConfig.geniusToken || '';
    if (lyricsAutosaveEl) lyricsAutosaveEl.checked = Boolean(lyricsConfig.autoSaveLrc);
    renderLyricsSourceOrder();
}

const LYRIC_SOURCE_LABELS = {
    sidecar: 'Lyric file',
    embedded: 'File tags',
    lrclib: 'LRCLIB',
    netease: 'NetEase',
    genius: 'Genius-assisted search',
    user: 'Edited',
    cache: 'Cached',
};

function renderLyricsSourceOrder() {
    const select = document.getElementById('lyrics-preferred-source');
    select.value = lyricsConfig.preferredSource || '';
    const order = [...new Set([select.value, ...lyricsConfig.providerOrder])].filter(Boolean);
    const labels = order.map(source => LYRIC_SOURCE_LABELS[source] || source);
    document.getElementById('lyrics-source-order').textContent =
        `Search order: ${labels.join(' → ')}. Search again to skip the cached copy.`;
}

function renderLyricsSource(status) {
    lyricsSourceValueEl.textContent = status || LYRIC_SOURCE_LABELS[lyricsSource] || 'No lyrics loaded';
    document.getElementById('settings-export-lyrics').disabled = !rawLyricsText;
    document.getElementById('settings-copy-lyrics').disabled = !rawLyricsText;
}

/**
 * Repaints a typography change immediately and persists it shortly after.
 *
 * The preview has to be instantaneous to be worth anything, but a slider emits an
 * event per pixel of travel, and each one would otherwise be a settings write.
 */
let typographySaveTimer = null;

function updateLyricsTypography(patch) {
    const typography = {...(lyricsConfig?.typography || {}), ...patch};
    if (lyricsConfig) lyricsConfig.typography = typography;
    applyLyricsTypography(typography);

    clearTimeout(typographySaveTimer);
    typographySaveTimer = setTimeout(async () => {
        try {
            lyricsConfig = await window.api.lyricsSetConfig({typography});
        } catch (error) {
            console.error('Could not save lyric typography:', error);
        }
    }, 300);
}

/* ==========================================================================
   Desktop lyrics overlay
   Independent timer reads the audio clock while the main window is hidden.
   ========================================================================== */

/** The text of a line, whether it came from the parser or a translation. */
function lyricLineText(index) {
    if (index < 0 || index >= lyrics.lines.length) return '';
    if (showTranslation && translatedLines && translatedLines[index]) return translatedLines[index];
    const line = lyrics.lines[index];
    return typeof line === 'string' ? line : (line?.text || '');
}

/**
 * Pushes the current line to the overlay, if it is open and the line has changed.
 * `force` bypasses the equality check, for the case where the window has just opened
 * and has never been told anything.
 */
function pushOverlayLine(index, force = false) {
    if (!isLyricsOverlayOpen) return;

    const payload = {
        line: lyricLineText(index),
        previous: lyricLineText(index - 1),
        next: lyricLineText(index + 1),
        title: currentSongData?.title || '',
        artist: currentSongData?.artist || '',
        isPlaying,
        rtl: Boolean(showTranslation && lyricsContainer?.classList.contains('rtl')),
    };
    const signature = JSON.stringify(payload);
    if (!force && signature === lastOverlayLine) return;
    lastOverlayLine = signature;
    window.api.overlayUpdate(payload);
}

// Animation frames stop when minimized/hidden. Read the audio clock independently.
function refreshOverlay() {
    if (!isLyricsOverlayOpen) return;
    let index = lyrics.lines.length && !lyrics.isSynced ? 0 : -1;
    if (lyrics.isSynced) {
        const seek = audio.seek() || 0;
        for (let i = lyrics.lines.length - 1; i >= 0; i--) {
            if (seek >= lyrics.lines[i].time + currentLyricsOffset) { index = i; break; }
        }
    }
    pushOverlayLine(index);
}
setInterval(refreshOverlay, 100);

/** Opens or closes the overlay and reflects the state in the Lyrics menu. */
async function toggleLyricsOverlay(enabled) {
    isLyricsOverlayOpen = await window.api.overlayToggle(enabled);
    renderOverlayMenuState();

    if (isLyricsOverlayOpen) {
        window.api.overlayStyle(lyricsConfig?.typography || {});
        pushOverlayLine(lastActiveLyricIndex, true);
    } else {
        lastOverlayLine = null;
    }
}

function renderOverlayMenuState() {
    if (lyricsOverlayLabel) {
        lyricsOverlayLabel.textContent = 'Desktop overlay';
    }
    lyricsOverlayBtn?.classList.toggle('active', isLyricsOverlayOpen);
    lyricsOverlayBtn?.setAttribute('aria-checked', String(isLyricsOverlayOpen));
    lyricsOverlayBtn?.setAttribute('role', 'menuitemcheckbox');
}

/* ==========================================================================
   Lyrics editor with tap-to-sync (Phase 9)

   Every lyrics-capable player can show an LRC. Almost none can make one, which
   is why so many tracks have lyrics that are three seconds out and stay that
   way forever. The model here is deliberately small: a list of lines, each with
   an optional time, and one operation that stamps the current line with the
   playhead and advances.

   Timestamps live on the line objects rather than inside the textarea text, so
   switching to Text mode to fix a typo cannot destroy an hour of syncing.
   ========================================================================== */

// A tap lands *after* the singer starts the line: the user hears the words, then
// reacts. Subtracting a fixed reaction allowance puts the stamp where the line
// actually begins. 180ms is a conservative middle of the usual 150-250ms range.
const TAP_LATENCY_COMPENSATION = 0.18;

/** `[mm:ss.xx]` for an LRC file. Two-digit centiseconds is what every player reads. */
function formatLrcStamp(seconds) {
    const safe = Math.max(0, seconds || 0);
    const minutes = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const centis = Math.floor((safe - Math.floor(safe)) * 100);
    return `[${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        + `.${String(centis).padStart(2, '0')}]`;
}

/**
 * Builds the editor's line model from LRC text.
 *
 * Deliberately *not* processLyrics: that one is built for playback and, the moment it
 * sees a single timestamp, returns only the timed lines. In the editor that is data
 * loss - a half-synced lyric would come back with its untimed lines silently deleted,
 * which is exactly the file someone opens the editor to finish.
 *
 * So this walks line by line and keeps everything: timed lines carry their time,
 * untimed lines carry null, and ID tags are dropped since they are file metadata
 * rather than lyrics. Word-level stamps inside a line are left in the text - the
 * editor works a line at a time and has no business discarding a finer-grained sync
 * somebody else made.
 */
function buildEditorLines(text) {
    if (!text) return [];

    const lines = [];
    const offsets=[...String(text).matchAll(/^\[offset:([+-]?\d+)]\s*$/gmi)];
    const offset=offsets.length?-Number(offsets.at(-1)[1])/1000:0;

    for (const rawLine of String(text).split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || LRC_ID_TAG.test(line)) continue;

        LRC_LINE_STAMP.lastIndex = 0;
        const stamps = [];
        let match;
        while ((match = LRC_LINE_STAMP.exec(line)) !== null) {
            const start = match.index;
            const expected = stamps.length ? stamps[stamps.length - 1].end : 0;
            if (start !== expected) break;
            stamps.push({
                time: stampToSeconds(match[1], match[2], match[3]),
                end: start + match[0].length,
            });
        }

        const body = stamps.length ? line.slice(stamps[stamps.length - 1].end).trim() : line;
        if (!body) continue;

        if (!stamps.length) {
            lines.push({text: body, time: null});
            continue;
        }

        // A repeated-chorus line carries several stamps; each is its own occurrence,
        // and collapsing them would drop every repeat after the first.
        for (const stamp of stamps) {
            const shift=stamp.time-stamps[0].time+offset;
            const words=shift?body.replace(LRC_WORD_STAMP,(_match,m,s,f)=>formatLrcStamp(stampToSeconds(m,s,f)+shift)
                .replace('[','<').replace(']','>')):body;
            lines.push({text:words,time:Math.max(0,stamp.time+offset)});
        }
    }

    lines.sort((a, b) => {
        if (a.time == null || b.time == null) return 0;
        return a.time - b.time;
    });

    return lines;
}

/** Serialises the line model back to LRC. Unstamped lines are written bare. */
function editorLinesToLrc(lines) {
    return lines
        .map((line) => (
            line.time == null ? line.text : `${formatLrcStamp(line.time)}${line.text}`
        ))
        .join('\n');
}

function setEditorStatus(message, kind = '') {
    if (!lyricsEditorStatusEl) return;
    lyricsEditorStatusEl.textContent = message || '';
    lyricsEditorStatusEl.classList.toggle('error', kind === 'error');
    lyricsEditorStatusEl.classList.toggle('success', kind === 'success');
}

/** Repaints the sync-mode line list and scrolls the pending line into view. */
function renderEditorLines() {
    if (!lyricsEditorLinesEl) return;

    lyricsEditorLinesEl.innerHTML = '';

    if (!editorLines.length) {
        const empty = document.createElement('div');
        empty.className = 'lyrics-editor-row';
        empty.textContent = 'No lines yet - add them in Text mode first.';
        lyricsEditorLinesEl.appendChild(empty);
    }

    editorLines.forEach((line, index) => {
        const row = document.createElement('div');
        row.className = 'lyrics-editor-row';
        row.classList.toggle('stamped', line.time != null);
        row.classList.toggle('current', index === editorCursor);

        const stamp = document.createElement('span');
        stamp.className = 'lyrics-editor-stamp';
        stamp.textContent = line.time == null ? '--:--' : formatLrcStamp(line.time).slice(1, -1);

        const text = document.createElement('span');
        text.className = 'lyrics-editor-row-text';
        text.textContent = line.text;

        row.appendChild(stamp);
        row.appendChild(text);

        // Clicking a line moves the cursor there and seeks to its stamp, which is how
        // you fix one bad line without redoing the whole song.
        row.addEventListener('click', () => {
            editorCursor = index;
            if (line.time != null) audio.seek(Math.max(0, line.time));
            renderEditorLines();
        });

        lyricsEditorLinesEl.appendChild(row);
    });

    const currentRow = lyricsEditorLinesEl.children[editorCursor];
    currentRow?.scrollIntoView({block: 'center', behavior: 'smooth'});

    if (lyricsEditorTapBtn) {
        lyricsEditorTapBtn.disabled = editorCursor >= editorLines.length;
    }
    if (lyricsEditorUndoBtn) {
        lyricsEditorUndoBtn.disabled = editorCursor === 0;
    }
}

/** Stamps the current line with the playhead and advances. */
function tapSyncCurrentLine() {
    if (editorCursor >= editorLines.length) return;

    const time = Math.max(0, (audio.seek() || 0) - TAP_LATENCY_COMPENSATION);
    editorLines[editorCursor].time = time;
    editorCursor += 1;

    lyricsEditorTapBtn?.classList.add('tapping');
    setTimeout(() => lyricsEditorTapBtn?.classList.remove('tapping'), 110);

    renderEditorLines();
    setEditorStatus(
        editorCursor >= editorLines.length
            ? 'Every line is timed. Save when you are happy with it.'
            : `${editorCursor} of ${editorLines.length} lines timed.`
    );
}

/**
 * Undoes the last tap: steps back one line, clears its stamp, and rewinds the audio
 * to just before it. Rewinding is the part that makes this usable - without it you
 * undo a line and the song has already moved past the moment you needed.
 */
function undoLastTap() {
    if (editorCursor === 0) return;

    editorCursor -= 1;
    const line = editorLines[editorCursor];
    if (line.time != null) audio.seek(Math.max(0, line.time - 1));
    line.time = null;

    renderEditorLines();
    setEditorStatus(`${editorCursor} of ${editorLines.length} lines timed.`);
}

/** Text mode -> sync mode keeps stamps for lines whose text has not changed. */
function syncEditorModelFromTextarea() {
    if (!lyricsEditorTextarea) return;

    const previous = new Map();
    editorLines.forEach((line) => {
        if (line.time != null && !previous.has(line.text)) previous.set(line.text, line.time);
    });

    const rebuilt = buildEditorLines(lyricsEditorTextarea.value);
    for (const line of rebuilt) {
        if (line.time == null && previous.has(line.text)) line.time = previous.get(line.text);
    }
    editorLines = rebuilt;

    // Resume at the first line still missing a stamp rather than at the top.
    const firstUnstamped = editorLines.findIndex((line) => line.time == null);
    editorCursor = firstUnstamped === -1 ? editorLines.length : firstUnstamped;
}

function setEditorMode(mode) {
    if (mode === 'sync') syncEditorModelFromTextarea();
    else if (lyricsEditorTextarea) lyricsEditorTextarea.value = editorLinesToLrc(editorLines);

    editorMode = mode;
    lyricsEditorTextPane?.classList.toggle('hidden', mode !== 'text');
    lyricsEditorSyncPane?.classList.toggle('hidden', mode !== 'sync');
    lyricsEditorModeTextBtn?.classList.toggle('active', mode === 'text');
    lyricsEditorModeSyncBtn?.classList.toggle('active', mode === 'sync');

    if (mode === 'sync') {
        renderEditorLines();
        lyricsEditorLinesEl?.focus();
    }
}

function updateEditorClock() {
    if (lyricsEditorClockEl) lyricsEditorClockEl.textContent = formatTime(audio.seek() || 0);
    if (lyricsEditorPlayBtn) lyricsEditorPlayBtn.textContent = isPlaying ? 'Pause' : 'Play';
}

/** Opens the editor over the whole window, seeded with the current lyric. */
async function openLyricsEditor(importedText) {
    if (!lyricsEditorEl || !currentSongData) return;

    editorLines = buildEditorLines(typeof importedText === 'string' ? importedText : (rawLyricsText || ''));
    const firstUnstamped = editorLines.findIndex((line) => line.time == null);
    editorCursor = firstUnstamped === -1 ? 0 : firstUnstamped;

    if (lyricsEditorTextarea) lyricsEditorTextarea.value = editorLinesToLrc(editorLines);
    if (lyricsEditorTitleEl) lyricsEditorTitleEl.textContent = currentSongData.title || '';
    if (lyricsEditorArtistEl) lyricsEditorArtistEl.textContent = currentSongData.artist || '';
    if (lyricsEditorWriteLrcEl) lyricsEditorWriteLrcEl.checked = Boolean(lyricsConfig?.autoSaveLrc);

    setEditorStatus(editorLines.length
        ? `${editorLines.filter((l) => l.time != null).length} of ${editorLines.length} lines timed.`
        : 'Paste the lyrics to get started.');
    setEditorMode(editorLines.length ? 'sync' : 'text');

    lyricsEditorEl.classList.remove('hidden');
    isLyricsEditorOpen = true;

    // The dock is 180px tall; the editor needs the same room the settings tab gets.
    editorReturnTab = activeTab;
    await window.api.setActiveTab('settings');

    clearInterval(editorClockTimer);
    editorClockTimer = setInterval(updateEditorClock, 200);
    updateEditorClock();
}

async function closeLyricsEditor() {
    if (!isLyricsEditorOpen) return;

    lyricsEditorEl?.classList.add('hidden');
    isLyricsEditorOpen = false;
    clearInterval(editorClockTimer);
    editorClockTimer = null;

    await window.api.setActiveTab(editorReturnTab);
}

/**
 * Writes the edited lyric out: always to the database, plus an .lrc file and/or the
 * file's own tags when asked. The result is reported per destination, because
 * embedding can fail on an unsupported container while the .lrc succeeded, and
 * "Saved" would then be a lie about half of it.
 */
async function saveLyricsFromEditor() {
    if (editorMode === 'text') syncEditorModelFromTextarea();
    if (!editorLines.length) {
        setEditorStatus('There is nothing to save.', 'error');
        return;
    }

    const text = editorLinesToLrc(editorLines);
    setEditorStatus('Saving...');

    try {
        const result = await window.api.lyricsSave({
            songKey: getSongIdentifier(),
            filePath: currentSongData?.filePath,
            text,
            saveSidecar: Boolean(lyricsEditorWriteLrcEl?.checked),
            embed: Boolean(lyricsEditorEmbedEl?.checked),
            artist: currentSongData?.artist,
            title: currentSongData?.title,
        });

        if (!result || !result.ok) {
            setEditorStatus(result?.error || 'Could not save the lyrics.', 'error');
            return;
        }

        const failures = [];
        if (result.sidecar && !result.sidecar.ok) failures.push(`.lrc: ${result.sidecar.error}`);
        if (result.embedded && !result.embedded.ok) failures.push(`tags: ${result.embedded.error}`);

        // Repaint the live view from what was just saved, so the user can hear the
        // result immediately instead of reloading the track to check.
        lyricLookup++;
        resetTranslation();
        rawLyricsText = text;
        lyricsSource = 'user';
        lyrics = processLyrics(text);
        displayLyrics(lyrics, audio.ticket);
        renderLyricsSource();
        publishRoomLyrics();

        setEditorStatus(
            failures.length ? `Saved, but ${failures.join('; ')}` : 'Saved.',
            failures.length ? 'error' : 'success'
        );
    } catch (error) {
        console.error('Saving lyrics failed:', error);
        setEditorStatus(error.message || 'Could not save the lyrics.', 'error');
    }
}

/**
 * Enters or leaves full-screen lyrics (Phase 9).
 *
 * The lyric element is *moved* between the dock and the overlay rather than being
 * duplicated. A second copy would need its own render call, its own scroll maths and
 * its own place in the tick loop, and the two would drift apart the first time either
 * changed. Moving a live node keeps `lyricsContainer` pointing at the same element, so
 * every existing code path carries on working untouched.
 *
 * Window full-screen is requested alongside, because the dock is 180px tall and an
 * overlay inside it would not be full-screen in any sense the user means.
 */
async function setLyricsFullscreen(enabled) {
    if (!lyricsFullscreenEl || !lyricsContainer || enabled === isLyricsFullscreen) return;

    if (enabled) {
        // Remember the exact position, not just the parent: the strip has siblings
        // (the offset chip, the controls) and order matters to the layout.
        lyricsHomeParent = lyricsContainer.parentElement;
        lyricsHomeNextSibling = lyricsContainer.nextSibling;

        lyricsFullscreenBodyEl.appendChild(lyricsContainer);
        lyricsFullscreenEl.classList.remove('hidden');
        document.body.classList.add('lyrics-fullscreen-open');
        renderFullscreenLyricsHeader();

        isLyricsFullscreen = true;
        await window.api.setFullscreen(true);
    } else {
        if (lyricsHomeParent) {
            lyricsHomeParent.insertBefore(lyricsContainer, lyricsHomeNextSibling);
        }
        lyricsFullscreenEl.classList.add('hidden');
        document.body.classList.remove('lyrics-fullscreen-open');

        isLyricsFullscreen = false;
        await window.api.setFullscreen(false);
    }

    // The container's height changed, so the cached fit tier and the scroll offset for
    // the active line are both stale. Forcing a re-evaluation on the next tick is
    // cheaper and more reliable than recomputing them here.
    lastActiveLyricIndex = -1;
    lastActiveWordIndex = -1;
}

/** Fills the full-screen header from the current track. */
function renderFullscreenLyricsHeader() {
    if (!lyricsFullscreenEl) return;

    const artSrc = albumArtEl?.src || '../assets/images/placeholder.png';
    if (lyricsFullscreenArtEl) lyricsFullscreenArtEl.src = artSrc;
    if (lyricsFullscreenBackdropEl) {
        // CSS.escape is not applicable to a url() value; quoting is what keeps a path
        // containing brackets or spaces from breaking the declaration.
        lyricsFullscreenBackdropEl.style.backgroundImage = `url("${artSrc}")`;
    }
    if (lyricsFullscreenTitleEl) {
        lyricsFullscreenTitleEl.textContent = currentSongData?.title || 'No song loaded';
    }
    if (lyricsFullscreenArtistEl) {
        lyricsFullscreenArtistEl.textContent = currentSongData?.artist || '';
    }
}

function shuffleArray(array) {
    // Make a copy to avoid modifying the original array reference
    const newArray = [...array];
    for (let i = newArray.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
    }
    return newArray;
}

function reportPlaybackState() {
    updateSystemMediaSession();
    // Title/artist ride along so the tray tooltip can show what is playing.
    window.api.sendPlaybackState({
        isPlaying,
        title: currentSongData ? currentSongData.title : null,
        artist: currentSongData ? currentSongData.artist : null,
        trackId:currentSongData?.filePath,
        nextPath:playlist[currentIndex+1],
        cover:currentSongData?.cover,
    });
}

/**
 * LRC parser (Phase 9).
 *
 * Replaces a parser that handled exactly one shape: `[mm:ss.xx]text`, one stamp per
 * line, two-digit minutes only. Real .lrc files in the wild are messier, and the
 * enhanced format the karaoke highlight needs was not understood at all. This handles:
 *
 *   - Multiple stamps on one line: `[00:12.00][01:44.00]same chorus line`, which is how
 *     most databases store a repeated chorus. The old parser kept only the first, so
 *     the chorus highlighted once and then went dead for the rest of the song.
 *   - One, two or three digit minutes and two or three digit fractions.
 *   - The `[offset:±ms]` ID tag, which shifts every stamp. Honouring it is the whole
 *     point of the tag, and ignoring it is why some files felt uniformly early.
 *   - Enhanced (word-level) stamps: `[00:12.00]<00:12.00>Hello <00:12.40>world`.
 *   - Other ID tags (`[ar:]`, `[ti:]`, `[by:]`), which are metadata, not lyrics, and
 *     were previously rendered as if they were the first line of the song.
 *
 * Returns `{isSynced, hasWordTiming, lines}`. For a synced lyric each line is
 * `{time, text, words}`, where `words` is null unless the line carried word stamps.
 */
const {processLyrics, stampToSeconds, parseWordStamps,LRC_LINE_STAMP,LRC_WORD_STAMP,LRC_ID_TAG} = window.RhythmLyrics;

function sanitizeForApiSearch(artist, title) {
    const junkRegex = /\[.*?\]|\(.*?\)|official|lyric|video|audio|h[dq]|\s*:.*|\s*-.*|ft\..*|feat\..*/gi;
    const cleanArtist = artist.replace(junkRegex, '').trim();
    const cleanTitle = title.replace(junkRegex, '').trim();
    return {artist: cleanArtist, title: cleanTitle};
}

function updateTimeDisplay() {
    if (!currentSound) return;
    const seek = audio.seek() || 0;
    const duration = audio.duration() || 0;
    timeCurrentEl.textContent = formatTime(seek);
    timeRemainingEl.textContent = timeDisplayMode === 'remaining' ? `-${formatTime(duration - seek)}` : formatTime(duration);
}

function getSongIdentifier() {
    if (!currentSongData) return null;
    const duration = Math.round(audio.duration());
    return `${currentSongData.artist} - ${currentSongData.title} - ${duration}`;
}

function updateOffsetDisplay() {
    if (!lyricsOffsetDisplay) return;
    lyricsOffsetDisplay.textContent = `${currentLyricsOffset >= 0 ? '' : ''}${currentLyricsOffset.toFixed(1)}s`;
}

/**
 * Paints the filled portion of the progress bar.
 *
 * A native range input renders its track in a single flat colour, which in dark mode
 * was near-invisible against the background (#24). We drive an explicit gradient stop
 * from JS so the elapsed portion is always brand green with real contrast.
 */
const progressStyles = new Set(['wave', ...Object.keys(window.ProgressLiquid.styles)]);
const progressPreview = document.getElementById('progress-theme-preview');
let lastProgressPercent = 0;

function applyProgressStyle(enabled, style, options = {}) {
    const theme = progressStyles.has(style) ? style : 'wave';
    const nextConfig = window.ProgressLiquid.setConfig(options || {});
    document.getElementById('animated-progress-enabled').checked = enabled;
    document.getElementById('progress-theme').value = theme;

    const colorModeEl = document.getElementById('progress-color-mode');
    const customColorsEl = document.getElementById('progress-custom-colors');
    const primaryColorEl = document.getElementById('progress-primary-color');
    const secondaryColorEl = document.getElementById('progress-secondary-color');
    const glowEl = document.getElementById('progress-glow');
    const glowValEl = document.getElementById('progress-glow-value');
    const speedEl = document.getElementById('progress-speed');
    const speedValEl = document.getElementById('progress-speed-value');
    const stickBgEl = document.getElementById('progress-stick-bg');

    if (colorModeEl) colorModeEl.value = nextConfig.colorMode;
    if (customColorsEl) customColorsEl.hidden = nextConfig.colorMode !== 'custom';
    if (primaryColorEl) primaryColorEl.value = nextConfig.primaryColor;
    if (secondaryColorEl) secondaryColorEl.value = nextConfig.secondaryColor;
    if (glowEl) glowEl.value = String(Math.round(nextConfig.glow * 100));
    if (glowValEl) glowValEl.textContent = `${Math.round(nextConfig.glow * 100)}%`;
    if (speedEl) speedEl.value = String(nextConfig.speed);
    if (speedValEl) speedValEl.textContent = `${nextConfig.speed.toFixed(1)}x`;
    if (stickBgEl) stickBgEl.checked = nextConfig.stickFullBg;

    progressWrapper.dataset.progressTheme = enabled ? theme : 'standard';
    progressPreview.dataset.progressTheme = theme;
    containerEl.dataset.progressStyle = theme;
}

function updateProgressFill(seek, duration) {
    const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const position = Math.max(0, Math.min(total, Number.isFinite(seek) ? seek : 0));
    // The fill uses a percentage, but the native thumb uses value/max. A load or
    // delayed duration event can leave max at zero even while the fill advances.
    progressBar.max = total || 1;
    if (!isSeeking) progressBar.value = position;
    const percent = total > 0 ? (position / total) * 100 : 0;
    lastProgressPercent = percent;
    progressBar.style.setProperty('--progress-percent', `${percent}%`);
    progressWrapper.style.setProperty('--progress-percent', `${percent}%`);

    if (progressBuffered) {
        const bufferedPercent = duration > 0 ? Math.min(100, (audio.buffered() / duration) * 100) : 0;
        progressBuffered.style.width = `${bufferedPercent}%`;
    }
}

// --- UI Update Functions ---
function updatePlayPauseIcon() {
    playIcon.style.display = isPlaying ? 'none' : 'block';
    pauseIcon.style.display = isPlaying ? 'block' : 'none';
    const edgePlay = document.getElementById('edge-play');
    if (edgePlay) window.DockIcons.set(edgePlay, isPlaying ? 'pause' : 'play');
}

function updateVolumeUI() {
    const currentVolume = isMuted ? 0 : playbackVolume;
    volumeIcon.style.display = currentVolume === 0 ? 'none' : 'block';
    volumeMuteIcon.style.display = currentVolume === 0 ? 'block' : 'none';
    volumeSlider.value = currentVolume;
}

function updateUI(now) {
    window.ProgressLiquid.update(
        containerEl.dataset.activeTab === 'settings' ? progressPreview : progressWrapper,
        now, isPlaying, audio.analyser
    );
    window.ProgressLiquid.updateStick(
        containerEl, now, isPlaying, audio.analyser, lastProgressPercent
    );
    // `isSeeking` is set while the user drags the progress bar. Writing to
    // progressBar.value during a drag fights the pointer and makes the thumb stutter.
    if (currentSound && isPlaying && !isSeeking) {
        const seek = audio.seek() || 0;
        const duration = audio.duration() || 0;
        progressBar.value = seek;
        updateProgressFill(seek, duration);
        updateTimeDisplay();

        if (lyricsContainer && lyrics.lines.length > 0) {
            if (lyrics.isSynced) {
                let currentLyricIndex = -1;
                for (let i = lyrics.lines.length - 1; i >= 0; i--) {
                    if (seek >= (lyrics.lines[i].time + currentLyricsOffset)) {
                        currentLyricIndex = i;
                        break;
                    }
                }

                if (currentLyricIndex !== lastActiveLyricIndex) {
                    const lineElements = lyricsContainer.children;
                    if (lastActiveLyricIndex > -1 && lineElements[lastActiveLyricIndex]) {
                        lineElements[lastActiveLyricIndex].classList.remove('active');
                    }
                    if (currentLyricIndex > -1 && lineElements[currentLyricIndex]) {
                        const activeLineEl = lineElements[currentLyricIndex];
                        activeLineEl.classList.add('active');
                        lastActiveWordIndex = -1;
                        // Fit before measuring, or the scroll position is computed from
                        // the pre-shrink height and lands slightly off centre.
                        fitActiveLyric(activeLineEl);
                        const containerHeight = lyricsContainer.clientHeight;
                        if (!isManualScrollEnabled) lyricsContainer.scrollTop =
                            activeLineEl.offsetTop - (containerHeight / 2) + (activeLineEl.offsetHeight / 2);
                    }
                    lastActiveLyricIndex = currentLyricIndex;
                    pushOverlayLine(currentLyricIndex);
                }

                highlightWords(currentLyricIndex, seek);
            } else {
                const scrollWrapper = lyricsContainer.firstChild;
                if (scrollWrapper && !isManualScrollEnabled) {
                    const progress = seek / duration;
                    const totalScrollHeight = scrollWrapper.scrollHeight - lyricsContainer.clientHeight;
                    if (totalScrollHeight > 0) {
                        scrollWrapper.style.transform = `translateY(-${progress * totalScrollHeight}px)`;
                    }
                }
            }
        }
    }

    // Accrues listened time for the play/skip decision in finishListen().
    tickListen(isPlaying);

    requestAnimationFrame(updateUI);
}

// --- State Persistence ---
function savePlaybackState() {
    if (room.connected && !room.isHost) return;
    // A finished track restarts from the top next launch rather than resuming at the
    // very end, which would immediately re-trigger the 'ended' path.
    const duration = audio.duration();
    const seek = audio.hasEnded() || (duration > 0 && audio.seek() >= duration - 2)
        ? 0 : (audio.seek() || 0);
    const state = {
        playlist: originalPlaylist,
        queue: [...playlist],
        lastPlayedPath: playlist[currentIndex] || null,
        seek,
        isShuffled: isShuffled,
        loopMode: loopMode,
        playbackRate,
        playlistName: currentPlaylistName,
    };
    window.api.setStoreValue('lastPlaybackState', state);
    persistTrackPosition();
}

function persistTrackPosition() {
    const filePath = currentSongData?.filePath;
    if (filePath && filePath === activePlaybackFilePath && currentSound && !audio.isBusy()) {
        const seek = audio.seek() || 0;
        const duration = audio.duration();
        window.api.bookPositionSet(filePath,
            audio.hasEnded() || duration < 300 || seek <= 10 || duration - seek <= 10 ? 0 : seek);
    }
}

function chapterIndexAt(seconds) {
    const chapters = currentSongData?.chapters || [];
    let index = 0;
    for (let i = 0; i < chapters.length; i++) {
        if (chapters[i].start > seconds + 0.2) break;
        index = i;
    }
    return index;
}

function renderChapterNavigation() {
    const host = document.getElementById('chapter-nav');
    const select = document.getElementById('chapter-select');
    if (!host || !select) return;
    const chapters = currentSongData?.chapters || [];
    host.hidden = chapters.length < 2;
    select.replaceChildren();
    chapters.forEach((chapter, index) => select.add(new Option(chapter.title, String(index))));
    if (chapters.length) select.value = String(chapterIndexAt(audio.seek()));
}

function goToChapter(index) {
    const chapters = currentSongData?.chapters || [];
    if (index < 0 || index >= chapters.length) return;
    audio.seek(chapters[index].start);
    document.getElementById('chapter-select').value = String(index);
    savePlaybackState();
}

/**
 * Persists the current track's lyric offset.
 *
 * The offset now lives in the database, keyed per track (Phase 9), rather than in a
 * single settings blob that grew without bound and was lost with the settings file.
 * Writes are debounced because the offset control repeats while held, and each repeat
 * would otherwise be its own round trip and its own row write.
 */
function saveLyricsOffsets() {
    const songId = getSongIdentifier();
    if (!songId) return;

    // Kept in memory too, so the value survives a track change and back within a
    // session even if the write has not landed yet.
    lyricsOffsets[songId] = currentLyricsOffset;

    clearTimeout(offsetSaveTimer);
    offsetSaveTimer = setTimeout(() => {
        window.api.lyricsSetOffset(songId, Math.round(currentLyricsOffset * 1000));
    }, 250);
}

/**
 * Resolves and paints lyrics for a track.
 *
 * The fetch() call to lrclib that used to live here is gone: resolution now happens in
 * the main process, behind a chain of sources (sidecar .lrc, embedded tags, lrclib,
 * NetEase, Genius). That removes the provider from the renderer's CSP, and means one
 * provider being down no longer reads to the user as "this song has no lyrics".
 *
 * `rawLyricsText` is kept alongside the parsed form because the editor and the LRC
 * exporter need the original text, not our reconstruction of it.
 */
async function searchAndDisplayOnlineLyrics(songData, forceRefetch = false, ticket = audio.ticket) {
    if (!lyricsContainer) return;
    if (ticket !== audio.ticket) return;

    const lookup = ++lyricLookup;
    renderLyricsSource('Searching for lyrics…');

    try {
        const songId = getSongIdentifier();
        if (!songId) {
            throw new Error('Cannot generate a song identifier to use the database.');
        }

        const {artist: cleanArtist, title: cleanTitle} = sanitizeForApiSearch(songData.artist, songData.title);

        const result = await window.api.lyricsResolve({
            songKey: songId,
            filePath: songData.filePath,
            artist: cleanArtist || songData.artist,
            title: cleanTitle || songData.title,
            album: songData.album || '',
            durationSeconds: Math.round(songData.durationSeconds || audio.duration() || 0),
            // The file's own tags are a source in their own right, and only the
            // renderer has already paid to read them.
            embedded: songData.lyrics || null,
            forceRefetch,
        });

        if (ticket !== audio.ticket || lookup !== lyricLookup) return;

        if (result?.ok && result.text) {
            if (rawLyricsText !== result.text) resetTranslation();
            lyrics = processLyrics(result.text);
            rawLyricsText = result.text;
            lyricsSource = result.source || null;

            if (Number.isFinite(result.offsetMs) && result.offsetMs !== 0) {
                currentLyricsOffset = result.offsetMs / 1000;
                lyricsOffsets[songId] = currentLyricsOffset;
                updateOffsetDisplay();
            }
            if (!showTranslation) displayLyrics(lyrics, ticket);
            if (result.fileUpdate?.metadata) {
                currentSongData = {...currentSongData, ...result.fileUpdate.metadata};
                titleEl.textContent = currentSongData.title;
                artistEl.textContent = currentSongData.artist;
            }
            renderLyricsSource(result.fileUpdate?.ok === false ? 'Lyrics saved in library. File update failed.' : undefined);
            if (forceRefetch && result.fileUpdate?.ok === false) showToast(result.fileUpdate.error, 4200, 'error');
        } else {
            renderLyricsSource(rawLyricsText ? undefined : result?.offline ? 'Offline · no saved lyrics for this track' : 'No lyrics found');
        }
    } catch (error) {
        if (ticket !== audio.ticket || lookup !== lyricLookup) return;
        console.error('An error occurred during lyric search:', error);
        renderLyricsSource(rawLyricsText ? undefined : 'Lyrics search failed');
    }
}

// --- Rooms / streaming ----------------------------------------------------------

function renderRoomUI() {
    if (!roomStatusEl) return;

    roomStatusEl.textContent = roomReconnecting ? 'Reconnecting…' : room.connected
        ? (room.isHost ? 'Hosting' : 'Joined ' + room.code)
        : 'Offline';
    roomStatusEl.classList.toggle('running', room.connected);

    roomSetupEl.classList.toggle('hidden', room.connected || roomReconnecting);
    roomActiveEl.classList.toggle('hidden', !room.connected && !roomReconnecting);
    const roomOfflineNote = document.getElementById('room-offline-note');
    if (roomOfflineNote) roomOfflineNote.hidden = room.connected || roomReconnecting;
    if (room.connected && window.settingsNavigation?.active === 'sharing') {
        window.settingsNavigation.selectControl('sharing', 'room-active');
    }
    roomCopyLinkBtn.disabled = !room.connected;
    document.querySelectorAll('.named-playlist-controls').forEach((element) =>
        element.classList.toggle('hidden', room.connected && !room.isHost));
    document.querySelectorAll('.remote-audio-controls').forEach((element) =>
        element.classList.toggle('hidden', room.connected && !room.isHost));
    document.getElementById('room-upload-controls')?.classList.toggle('hidden',
        !room.connected || room.isHost || room.role !== 'controller');
    document.getElementById('room-telegram-controls')?.classList.toggle('hidden', !room.connected || !room.isHost);
    if (roomCodeValueEl) roomCodeValueEl.textContent = room.code || '------';

    if (!roomMembersEl) return;
    roomMembersEl.innerHTML = '';

    for (const member of room.members) {
        const row = document.createElement('div');
        row.className = 'room-member';

        const label = document.createElement('span');
        label.className = 'room-member-name';
        label.textContent = member.name + (member.isHost ? ' (host)' : '');
        row.appendChild(label);

        // Only the host may change roles, and never its own.
        if (room.connected && room.isHost && !member.isHost) {
            const toggle = document.createElement('button');
            toggle.className = 'chip';
            const isListener = member.role === 'listener';
            toggle.textContent = isListener ? 'Listen only' : 'Can control';
            toggle.title = 'Click to change';
            toggle.addEventListener('click', () => {
                window.api.roomSetRole(member.id, isListener ? 'controller' : 'listener');
            });
            row.appendChild(toggle);

            const kick = document.createElement('button');
            kick.className = 'chip danger';
            kick.textContent = 'Remove';
            kick.addEventListener('click', () => window.api.roomKick(member.id));
            row.appendChild(kick);
        } else {
            const badge = document.createElement('span');
            badge.className = 'room-member-role';
            badge.textContent = member.isHost ? 'host' : member.role;
            row.appendChild(badge);
        }

        roomMembersEl.appendChild(row);
    }
}

/**
 * Publishes playback state to the room.
 *
 * Throttled to about 2Hz: the state is self-describing (position + timestamp + rate),
 * so members extrapolate between updates rather than needing a high update rate. Sending
 * on every timeupdate would be ~4x the traffic for no added accuracy.
 */
function publishRoomState() {
    if (!room.connected || !room.isHost) return;

    window.api.roomPublishState({
        trackId: playlist[currentIndex] ? hashPath(playlist[currentIndex]) : null,
        title: currentSongData ? currentSongData.title : '',
        artist: currentSongData ? currentSongData.artist : '',
        album: currentSongData ? currentSongData.album : '',
        durationMs: Math.round(audio.duration() * 1000),
        positionMs: Math.round(audio.seek() * 1000),
        playing: audio.isPlaying(),
        rate: playbackRate,
        queueIndex: currentIndex,
        shuffle: isShuffled,
        loop: loopMode,
    });
}

/**
 * Must match trackIdFor() in src/main/room-client.js. Computed in main and echoed here
 * only for the state message; the authoritative mapping lives in main.
 */
let trackIdCache = new Map();
let roomLibraryRevision = 0;

function hashPath(filePath) {
    return trackIdCache.get(filePath) || null;
}

/** Publishes the queue, and refreshes the local id cache from what main assigned. */
async function publishRoomLibrary() {
    if (!room.connected || !room.isHost) return;

    const revision = ++roomLibraryRevision;
    const catalog = await window.api.libraryCatalog();
    const byPath = new Map(catalog.map((track) => [track.filePath, track]));

    const info = {};
    for (const filePath of playlist) {
        const track = byPath.get(filePath) || await window.api.libraryGetTrack(filePath);
        info[filePath] = {title: track?.title, artist: track?.artist, album: track?.album,
            playbackPath: preparedAudio.get(filePath) || filePath};
    }

    if (revision !== roomLibraryRevision || !room.connected || !room.isHost) return;
    window.api.roomPublishLibrary({queue: [...playlist], info, catalog});
}

/** Mirrors theme, lyric offset and playback shape so members match the host. */
function publishRoomSettings() {
    if (!room.connected || !room.isHost) return;

    window.api.roomPublishSettings({
        theme: containerEl.classList.contains('light-mode') ? 'light' : 'dark',
        colorTheme: currentThemeId,
        accent: '#1db954',
        lyricsOffsetMs: Math.round(currentLyricsOffset * 1000),
        lyricsVisible: areLyricsVisible,
        translationLanguage: showTranslation ? translationLanguage : null,
        rate: playbackRate,
        equalizer: equalizer.enabled ? equalizer.toJSON() : null,
    });
}

function publishRoomLyrics() {
    if (!room.connected || !room.isHost) return;

    const source = lyrics && lyrics.lines ? lyrics.lines : [];
    const lines = lyrics && lyrics.isSynced
        ? source.map((line) => ({timeMs: Math.round(line.time * 1000), text: line.text}))
        : source.map((line) => (typeof line === 'string' ? line : line.text));

    window.api.roomPublishLyrics({
        trackPath: playlist[currentIndex] || null,
        lines,
        isSynced: Boolean(lyrics && lyrics.isSynced),
        translation: translatedLines
            ? {lines: translatedLines, language: translationLanguage,
               rtl: ['fa', 'ar'].includes(translationLanguage)}
            : null,
    });
}

// --- Member mode: following someone else's room ---------------------------------
//
// The desktop app can join a room as a member, in which case it plays the HOST's audio
// over the relay instead of local files. The engine already accepts an http(s) URL, so
// this is mostly a matter of pointing it at the stream endpoint and correcting drift.

const SYNC_DEADBAND_MS = 60;
const SYNC_HARD_SEEK_MS = 1500;
const SYNC_MAX_TRIM = 0.04;

let remoteState = null;
let remoteTrackId = null;
let clockOffsetMs = 0;

const serverNow = () => Date.now() + clockOffsetMs;

function projectRemotePosition(state, now) {
    if (!state || !state.playing) return state ? state.positionMs : 0;
    const elapsed = Math.max(0, now - state.atServerTime);
    const projected = state.positionMs + elapsed * (state.rate || 1);
    return state.durationMs > 0 ? Math.min(projected, state.durationMs) : projected;
}

/** Applies a state snapshot received as a room member. */
function applyRemoteState(state) {
    if (!state || room.isHost) return;
    remoteState = state;

    if (state.trackId !== remoteTrackId) {
        remoteTrackId = state.trackId;
        if (state.trackId) {
            refreshSongMood();
            const query = room.password ? `?password=${encodeURIComponent(room.password)}` : '';
            const url = `${room.serverUrl}/api/rooms/${room.code}/stream/${encodeURIComponent(state.trackId)}${query}`;
            audio.load(url, {autoplay: state.playing});
        } else {
            audio.unload();
        }
    }

    titleEl.textContent = state.title || 'Nothing playing';
    artistEl.textContent = state.artist || '';
    progressBar.max = (state.durationMs || 0) / 1000;

    audio.setRate(state.rate || 1);
    if (state.playing && !audio.isPlaying()) audio.play();
    if (!state.playing && audio.isPlaying()) audio.pause();
}

/**
 * Drift correction. Nudges playback rate for small errors and only seeks for large
 * ones, because a seek is audible and a 4% rate change is not.
 */
function correctRemoteDrift() {
    if (!remoteState || room.isHost || !room.connected) return;
    if (!audio.duration()) return;

    const targetMs = projectRemotePosition(remoteState, serverNow());
    const drift = targetMs - audio.seek() * 1000;

    if (Math.abs(drift) > SYNC_HARD_SEEK_MS) {
        audio.seek(targetMs / 1000);
        audio.setRate(remoteState.rate || 1);
        return;
    }
    if (!remoteState.playing || Math.abs(drift) < SYNC_DEADBAND_MS) {
        audio.setRate(remoteState.rate || 1);
        return;
    }

    const trim = Math.max(-SYNC_MAX_TRIM, Math.min(SYNC_MAX_TRIM, drift / 8000));
    audio.setRate((remoteState.rate || 1) * (1 + trim));
}

/** Mirrors the host's theme and lyric settings onto this window. */
function applyRemoteSettings(settings) {
    if (!settings || room.isHost) return;

    if (settings.colorTheme) {
        applyTheme(settings.colorTheme, false);
    } else if (settings.theme) {
        containerEl.classList.toggle('light-mode', settings.theme === 'light');
    }
    if (typeof settings.lyricsOffsetMs === 'number') {
        currentLyricsOffset = settings.lyricsOffsetMs / 1000;
        updateOffsetDisplay();
    }
}

/** Renders lyrics pushed by the host, including its translation if one is active. */
function applyRemoteLyrics(payload) {
    if (!payload || room.isHost) return;

    const source = payload.translation && payload.translation.lines
        ? payload.translation.lines
        : payload.lines;

    if (payload.isSynced) {
        lyrics = {
            isSynced: true,
            lines: (payload.lines || []).map((line, index) => ({
                time: (line.timeMs || 0) / 1000,
                text: (source && source[index] && source[index].text) || source[index] || line.text,
            })),
        };
    } else {
        lyrics = {isSynced: false, lines: source || []};
    }

    lyricsContainer.classList.toggle('rtl', Boolean(payload.translation && payload.translation.rtl));
    displayLyrics(lyrics, audio.ticket);
}

/** Applies a control intent forwarded from a member. Host only. */
function applyRoomControl({action, value}) {
    if (!room.connected || !room.isHost) return;
    switch (action) {
        case 'play':     audio.play(); break;
        case 'pause':    audio.pause(); break;
        case 'toggle':   audio.toggle(); break;
        case 'next':     nextBtn.click(); break;
        case 'previous': prevBtn.click(); break;
        case 'seek':     audio.seek((value || 0) / 1000); break;
        case 'rate':     setPlaybackRate(value); break;
        case 'select':   if (value >= 0 && value < playlist.length) playTrack(value); break;
        case 'shuffle':  shuffleBtn.click(); break;
        case 'queue:add': {
            const trackId = typeof value === 'object' && value?.trackId;
            const filePath = [...trackIdCache.entries()].find(([, id]) => id === trackId)?.[0];
            if (!filePath) return; // Only tracks in the host-published catalog.
            const position = [QUEUE_POSITIONS.FIRST, QUEUE_POSITIONS.NEXT, QUEUE_POSITIONS.END]
                .includes(value.position) ? value.position : QUEUE_POSITIONS.END;
            enqueue(filePath, position);
            break;
        }
        case 'queue:remove': {
            const index = playlist.findIndex((filePath) => hashPath(filePath) === value?.trackId);
            if (index < 0) return;
            removeFromQueue(index);
            break;
        }
        case 'queue:move': {
            const from = playlist.findIndex((filePath) => hashPath(filePath) === value?.trackId);
            const direction = value?.direction;
            if (from < 0 || !['up', 'down'].includes(direction)) return;
            const to = from + (direction === 'up' ? -1 : 1);
            if (to < 0 || to >= playlist.length) return;
            moveQueueItem(from, to);
            break;
        }
        default: return;
    }
    // Answer immediately rather than waiting for the next throttled tick, so the
    // member who pressed the button sees it respond at once.
    publishRoomState();
}

// --- Audio engine settings (Phase 8) ---------------------------------------------
//
// These all map one-to-one onto AudioEngine setters. They live together here so
// that loading them at startup and persisting them on change is one loop rather
// than a dozen scattered listeners.

const AUDIO_SETTINGS = [
    {key: 'crossfadeMs',       fallback: 0,     apply: (v) => audio.setCrossfade(v)},
    {key: 'gapless',           fallback: true,  apply: (v) => audio.setGapless(v)},
    {key: 'preservePitch',     fallback: true,  apply: (v) => audio.setPreservePitch(v)},
    {key: 'limiterEnabled',    fallback: true,  apply: (v) => audio.setLimiter(v)},
    {key: 'replayGainEnabled', fallback: true,  apply: (v) => audio.setReplayGainEnabled(v)},
    {key: 'skipSilence',       fallback: false, apply: (v) => audio.setSkipSilence(v)},
    {key: 'monoMix',           fallback: false, apply: (v) => audio.setMonoMix(v)},
    {key: 'swapChannels',      fallback: false, apply: (v) => audio.setSwapChannels(v)},
    {key: 'audioBalance',      fallback: 0,     apply: (v) => audio.setBalance(v)},
    {key: 'outputDeviceId',    fallback: '',    apply: (v) => audio.setOutputDevice(v)},
    {key: 'primaryDelayMs', fallback: 0, apply: (v) => audio.setPrimaryDelay(v)},
];

/** Which ReplayGain value to prefer. Album is the better default -- see below. */
let replayGainMode = 'album';

async function loadAudioSettings() {
    for (const setting of AUDIO_SETTINGS) {
        const stored = await window.api.getStoreValue(setting.key);
        const value = stored === undefined || stored === null ? setting.fallback : stored;
        try {
            await setting.apply(value);
        } catch (error) {
            console.warn(`[audio] Could not apply ${setting.key}:`, error);
        }
    }
    replayGainMode = (await window.api.getStoreValue('replayGainMode')) || 'album';
}

function saveAudioSetting(key, value) {
    window.api.setStoreValue(key, value);
}

/**
 * Applies the ReplayGain carried in the track's tags.
 *
 * Album gain is preferred over track gain because normalising every track of an
 * album independently flattens the dynamics between them -- the quiet interlude
 * before the loud finale is *meant* to be quiet. Track gain is the right choice
 * for shuffled playlists, so it is a setting rather than a constant.
 */
function applyReplayGainFor(songData) {
    const gain = songData?.replayGain;
    if (!gain) {
        audio.setReplayGain((replayGainMode === 'album' ? songData?.analysis?.albumGainDb : null) ?? songData?.analysis?.gainDb ?? 0);
        return;
    }
    const preferred = replayGainMode === 'track'
        ? (gain.track ?? gain.album)
        : (gain.album ?? gain.track);
    audio.setReplayGain(Number.isFinite(preferred) ? preferred :
        ((replayGainMode === 'album' ? songData?.analysis?.albumGainDb : null) ?? songData?.analysis?.gainDb ?? 0));
}

const NEEDS_DECODER = {test: file => window.RhythmFormats.needsPreparation(file)};
const preparedAudio = new Map();

function initMediaTools() {
    const report = (text, status) => {
        if (status) status.textContent = text;
        showToast(text);
    };
    const bind = (id, handler, statusId) => document.getElementById(id)?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const status = statusId && document.getElementById(statusId);
        const previous = status?.textContent;
        const showResult = text => report(text, status);
        button.disabled = true;
        if (status) status.textContent = 'Checking…';
        try {
            await handler(showResult);
            if (status?.textContent === 'Checking…') status.textContent = previous;
        } catch (error) {
            showResult(error.message);
        } finally {
            button.disabled = false;
        }
    });
    bind('ffmpeg-pick', async showResult => {
        const result = await window.api.mediaToolsPick();
        if (!result.cancelled) showResult(result.ok ? 'FFmpeg ready · ' + result.version : result.error);
    }, 'ffmpeg-status');
    bind('ffmpeg-check', async showResult => {
        const result = await window.api.mediaToolsCheck();
        showResult(result.ok ? 'FFmpeg ready · ' + result.version : result.error);
    }, 'ffmpeg-status');
    for (const [id, kind] of [['midi-synth-pick', 'synth'], ['midi-font-pick', 'soundfont']]) {
        bind(id, async showResult => {
            const result = await window.api.midiToolsPick(kind);
            if (!result.cancelled) showResult(result.ok ? 'Selected ' + result.name + '. Check MIDI setup to verify playback dependencies.' : result.error);
        }, 'midi-tools-status');
    }
    bind('midi-tools-check', async showResult => {
        const result = await window.api.midiToolsCheck();
        showResult(result.ok ? 'FluidSynth and ' + result.name + ' are ready.' : result.error);
    }, 'midi-tools-status');
    for (const [id, tool] of [['link-tool-ytdlp', 'ytdlp'], ['link-tool-spotdl', 'spotdl']]) {
        bind(id, async showResult => {
            const result = await window.api.linkToolPick(tool);
            if (result.canceled) return;
            document.getElementById('link-tools-results').hidden = true;
            showResult(result.ok ? 'Executable selected. Check link tools to verify all dependencies.' : result.error);
        }, 'link-tools-status');
    }
    bind('link-tools-check', async showResult => {
        const result = await window.api.linkToolsCheck();
        const list = document.getElementById('link-tools-results');
        list.replaceChildren(...result.tools.map(({name, ready}) => {
            const item = document.createElement('li');
            item.textContent = name + (ready ? ' · Ready' : ' · Missing or could not start');
            return item;
        }));
        list.hidden = false;
        showResult(result.tools.every(tool => tool.ready) ? 'All link tools are ready.' : 'Some link dependencies need attention.');
    }, 'link-tools-status');

    const loudnessStatus = document.getElementById('loudness-tools-status');
    const conversionStatus = document.getElementById('media-tools-status');
    const loudnessCancel = document.getElementById('cancel-loudness');
    const conversionCancel = document.getElementById('media-cancel');
    let activeStatus = null;
    const runOperation = async (status, action) => {
        if (activeStatus) return report('An audio operation is already running.', status);
        activeStatus = status;
        const cancel = status === loudnessStatus ? loudnessCancel : conversionCancel;
        cancel.disabled = false;
        try {
            await action(text => report(text, status));
        } catch (error) {
            report(error.message, status);
        } finally {
            cancel.disabled = true;
            activeStatus = null;
        }
    };
    for (const button of [loudnessCancel, conversionCancel]) {
        button.addEventListener('click', async () => {
            try {
                const cancelled = await window.api.mediaToolsCancel();
                if (cancelled && activeStatus) activeStatus.textContent = 'Cancelling…';
            } catch (error) { report(error.message, activeStatus); }
        });
    }
    bind('import-lyrics-btn',async()=>{
        if(!currentSongData)return report('Open a song before importing its lyrics.');
        const source=currentSongData.filePath;
        const result=await window.api.lyricsImportFile();
        if(result.cancelled)return;
        if(!result.ok)return report(result.error);
        if(currentSongData?.filePath!==source)return report('The song changed. Import the lyrics again.');
        await openLyricsEditor(result.text);
    });
    bind('diagnostics-export', async () => {
        const result = await window.api.diagnosticsExport();
        if (!result.cancelled) report(result.ok ? 'Diagnostics exported without URLs or credentials.' : result.error);
    });
    bind('lyrics-controls-setting', () => {
        areLyricsControlsVisible = true;
        containerEl.classList.remove('lyrics-controls-hidden');
        updateLyricsDropdownMenu();
        showToast('Lyrics controls shown.');
    });
    const analyse = files => runOperation(loudnessStatus, async showResult => {
        if (!files.length) return showResult('Open a song or prepare a queue first.');
        showResult('Analysing loudness…');
        const result = await window.api.mediaAnalyse(files);
        if (!result.ok) return showResult(result.error);
        const current = result.results.find(row => row.filePath === playlist[currentIndex]);
        if (current && currentSongData?.filePath === current.filePath) {
            currentSongData.analysis = current;
            applyReplayGainFor(currentSongData);
        }
        showResult('Loudness saved for ' + result.results.length + ' song(s).');
    });
    bind('analyse-current', () => analyse(playlist[currentIndex] ? [playlist[currentIndex]] : []));
    bind('analyse-album', () => runOperation(loudnessStatus, async showResult => {
        const filePath = playlist[currentIndex];
        if (!filePath) return showResult('Open an album song first.');
        showResult('Analysing the album…');
        const result = await window.api.mediaAnalyseAlbum(filePath);
        if (!result.ok) return showResult(result.error);
        if (currentSongData?.filePath === filePath) {
            currentSongData.analysis = result.analysis;
            applyReplayGainFor(currentSongData);
        }
        showResult('Album loudness saved.');
    }));
    bind('analyse-queue', () => analyse(playlist));

    const exportAudio = selection => runOperation(conversionStatus, async showResult => {
        const filePath = playlist[currentIndex];
        if (!filePath) return showResult('Open a song first.');
        if (selection && (audio.loopStart === null || audio.loopEnd === null)) {
            return showResult('Set both A and B before exporting a range.');
        }
        conversionStatus.textContent = 'Choose where to save the exported audio…';
        const result = await window.api.mediaExport({filePath,
            start: selection ? audio.loopStart : 0, end: selection ? audio.loopEnd : null,
            extension: document.getElementById('export-format').value});
        showResult(result.cancelled ? 'Export cancelled.' : result.ok ? 'Audio exported to a new file.' : result.error);
    });
    bind('export-current', () => exportAudio(false));
    bind('export-ab', () => exportAudio(true));
    bind('chapter-queue', () => runOperation(conversionStatus, async showResult => {
        if (!playlist[currentIndex]) return;
        showResult('Preparing chapter tracks…');
        const result = await window.api.mediaChapterTracks(playlist[currentIndex]);
        if (!result.ok) return showResult(result.error);
        await loadPlaylistAndPlay(result.files);
        showResult(result.files.length + ' chapter tracks queued.');
    }));
    window.api.onMediaToolsProgress(({seconds, index, total}) => {
        if (activeStatus) activeStatus.textContent = index ? 'Processing ' + index + ' of ' + total + '…' :
            'Processed ' + Math.floor(seconds || 0) + ' seconds…';
    });
}

/**
 * Tells the engine what is coming next, so it can buffer it before the current
 * track ends. Without this, gapless and crossfade have nothing to fade into.
 */
function updateNextTrackHint() {
    if (sleepTimer.waitingForTrackEnd || !playlist.length) {
        audio.setNextTrack(null);
        return;
    }
    if (loopMode === 'one') {
        // Repeating one track needs no handoff, and preloading it would waste a
        // descriptor on a file that is already open.
        audio.setNextTrack(null);
        return;
    }

    const nextIndex = currentIndex + 1;
    const hint = (filePath) => NEEDS_DECODER.test(filePath) ? preparedAudio.get(filePath) || null : filePath;
    if (nextIndex < playlist.length) {
        audio.setNextTrack(hint(playlist[nextIndex]));
    } else if (loopMode === 'all' && playlist.length > 1) {
        audio.setNextTrack(hint(playlist[0]));
    } else {
        audio.setNextTrack(null);
    }
}

// --- A-B repeat ------------------------------------------------------------------

const abButton = document.getElementById('ab-repeat-btn');
const abLabel = document.getElementById('ab-repeat-label');

// null -> waiting for A -> waiting for B -> looping -> null
let pendingLoopStart = null;

function renderAbState() {
    if (!abButton) return;
    const {start, end} = audio.getLoop();
    const looping = start != null && end != null;

    const range = document.getElementById('ab-range');
    if (range) {
        const duration = audio.duration();
        const marked = looping || pendingLoopStart != null;
        range.classList.toggle('visible', marked && duration > 0);
        range.classList.toggle('pending', !looping);
        if (marked && duration > 0) {
            range.style.left = `${Math.max(0, Math.min(100, (looping ? start : pendingLoopStart) / duration * 100))}%`;
            range.style.width = looping ? `${Math.max(0, Math.min(100, (end - start) / duration * 100))}%` : '2px';
        }
    }

    abButton.classList.toggle('active', looping || pendingLoopStart != null);
    if (abLabel) {
        abLabel.textContent = looping ? 'A-B' : (pendingLoopStart != null ? 'A' : 'A-B');
    }
    abButton.title = looping
        ? `Looping ${formatTime(start)}-${formatTime(end)}. Click to clear.`
        : (pendingLoopStart != null
            ? `Loop starts at ${formatTime(pendingLoopStart)}. Click again to set the end.`
            : 'A-B repeat: click to set the loop start');
}

function clearAbRange() {
    pendingLoopStart = null;
    audio.clearLoop();
    renderAbState();
}

function markAbStart() {
    pendingLoopStart = audio.seek();
    audio.clearLoop();
    renderAbState();
}

function markAbEnd() {
    const end = audio.seek();
    if (pendingLoopStart == null || end <= pendingLoopStart + 0.5) return false;
    const start = pendingLoopStart;
    pendingLoopStart = null;
    audio.setLoop(start, end);
    return true;
}

/** One player button cycles through setting A, setting B, and clearing. */
function cycleAbRepeat() {
    if (audio.getLoop().start != null) clearAbRange();
    else if (pendingLoopStart == null) markAbStart();
    else if (!markAbEnd()) clearAbRange();
}

// --- Output devices ----------------------------------------------------------------

/**
 * Populates the output picker.
 *
 * Device *labels* are only exposed once the page has been granted media
 * permission, which a music player never asks for. So unlabelled devices are
 * shown positionally rather than hidden -- an unhelpful name still beats an
 * empty list.
 */
let outputPickerRevision = 0;
async function populateOutputDevices() {
    const select = document.getElementById('output-device');
    const status = document.getElementById('output-device-status');
    const ticket = ++outputPickerRevision;
    try {
        const [devices, saved] = await Promise.all([
            navigator.mediaDevices?.enumerateDevices() ?? [],
            window.api.getStoreValue('outputDeviceId'),
        ]);
        if (ticket !== outputPickerRevision) return;
        const outputs = devices.filter(device => device.kind === 'audiooutput' && device.deviceId && device.deviceId !== 'default');
        const options = [new Option('System default', '')];
        for (const [index, device] of outputs.entries()) {
            options.push(new Option(device.label || `Output ${index + 1}`, device.deviceId));
        }
        const missing = saved && !outputs.some(device => device.deviceId === saved);
        if (missing) {
            const unavailable = new Option('Saved device (unavailable)', saved);
            unavailable.disabled = true;
            options.push(unavailable);
        }
        select.replaceChildren(...options);
        select.value = saved || '';
        status.textContent = missing ? 'Choose System default or another available device.' :
            saved && audio.outputDeviceId !== saved ? 'The saved output could not be opened. Choose an available device.' : '';
    } catch (error) {
        if (ticket !== outputPickerRevision) return;
        status.textContent = 'Could not list audio devices.';
        console.warn('[audio] Could not enumerate output devices:', error);
    }
}

// --- Simultaneous outputs ----------------------------------------------------------
//
// The list of extra devices to mirror onto, plus each one's delay. The engine
// keeps the audio itself aligned; these numbers exist purely to compensate for
// the different latencies of the devices themselves.

/** Renders the checkbox + delay row for every available output device. */
async function renderExtraOutputs() {
    const host = document.getElementById('extra-outputs');
    if (!host) return;
    const showEmpty = message => {
        const empty = document.createElement('p');
        empty.className = 'settings-hint audio-output-empty';
        empty.textContent = message;
        host.replaceChildren(empty);
    };
    let devices;
    try {
        devices = await navigator.mediaDevices?.enumerateDevices() ?? [];
    } catch {
        showEmpty('Could not list additional outputs.');
        return;
    }
    const allOutputs = devices.filter(device => device.kind === 'audiooutput');
    const primary = audio.outputDeviceId;
    const primaryGroup = allOutputs.find(device => device.deviceId === (primary || 'default'))?.groupId;
    const groups = new Set();
    const outputs = allOutputs.filter(device => {
        if (!device.deviceId || ['default', 'communications', primary].includes(device.deviceId)) return false;
        if (device.groupId && (device.groupId === primaryGroup || groups.has(device.groupId))) return false;
        if (device.groupId) groups.add(device.groupId);
        return true;
    });
    const active = new Map(audio.listOutputs().map(output => [output.deviceId, output.delayMs]));

    if (!outputs.length) {
        showEmpty('No additional output devices found.');
        return;
    }
    host.replaceChildren();
    outputs.forEach((device, index) => {
        const row = document.createElement('div');
        row.className = 'output-row';

        const label = document.createElement('label');
        label.className = 'settings-check output-row-check';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = active.has(device.deviceId);

        const name = document.createElement('span');
        name.textContent = device.label || `Output ${index + 1}`;

        label.append(checkbox, name);

        const delay = document.createElement('input');
        delay.type = 'range';
        delay.min = '0';
        delay.max = '500';
        delay.step = '10';
        delay.value = String(active.get(device.deviceId) ?? 0);
        delay.className = 'output-delay';
        delay.setAttribute('aria-label', `Delay for ${name.textContent} in milliseconds`);
        delay.disabled = !checkbox.checked;

        const readout = document.createElement('span');
        readout.className = 'settings-value';
        readout.textContent = `${delay.value} ms`;

        checkbox.addEventListener('change', async () => {
            if (checkbox.checked) {
                const result = await audio.addOutput(device.deviceId, {
                    delayMs: Number(delay.value),
                });
                if (!result.ok) {
                    checkbox.checked = false;
                    showToast(result.error || 'Could not open that device.', 2500);
                }
            } else {
                audio.removeOutput(device.deviceId);
            }
            delay.disabled = !checkbox.checked;
            persistExtraOutputs();
        });

        delay.addEventListener('input', () => {
            readout.textContent = `${delay.value} ms`;
            audio.setOutputDelay(device.deviceId, Number(delay.value));
        });
        delay.addEventListener('change', persistExtraOutputs);

        const timing = document.createElement('div');
        timing.className = 'output-row-delay';
        const caption = document.createElement('span');
        caption.textContent = 'Delay';
        timing.append(caption, delay, readout);
        row.append(label, timing);
        host.appendChild(row);
    });
}

function persistExtraOutputs() {
    window.api.setStoreValue('extraOutputs', audio.listOutputs());
}

/**
 * Reconnects the extra outputs saved last session.
 *
 * Device ids are not stable across reboots on every platform, so a saved output
 * that no longer resolves is dropped quietly rather than reported -- an unplugged
 * speaker is not an error worth interrupting startup for.
 */
async function restoreExtraOutputs() {
    const saved = await window.api.getStoreValue('extraOutputs');
    if (!Array.isArray(saved) || !saved.length) return;

    for (const entry of saved) {
        if (!entry?.deviceId) continue;
        await audio.addOutput(entry.deviceId, {delayMs: entry.delayMs || 0});
    }
}

// --- Lock ---------------------------------------------------------------------------
//
// Blocks every control except the lock button itself, so the dock can sit under a
// cursor -- or on a screen edge -- without a stray click changing the track. The
// blocking is done in CSS with pointer-events, which is both simpler and more
// complete than trying to intercept every handler.

let isLocked = false;

function setLocked(locked) {
    isLocked = Boolean(locked);
    if (isLocked) window.roadmapTools?.stopPracticeClick();
    if (isLocked) window.roadmapTools?.stopEditorPreview();
    refreshWindowOpacity();
    containerEl.classList.toggle('locked', isLocked);

    const button = document.getElementById('lock-btn');
    button?.classList.toggle('active', isLocked);
    button?.setAttribute('title', isLocked ? 'Unlock the controls (Ctrl+L)' : 'Lock the controls (Ctrl+L)');

    const open = document.getElementById('lock-open-icon');
    const shut = document.getElementById('lock-closed-icon');
    if (open) open.style.display = isLocked ? 'none' : 'block';
    if (shut) shut.style.display = isLocked ? 'block' : 'none';
    const edgeLock = document.getElementById('edge-lock');
    if (edgeLock) {
        window.DockIcons.set(edgeLock, isLocked ? 'lock' : 'unlock');
        edgeLock.title = isLocked ? 'Unlock controls' : 'Lock controls';
    }

    window.api.setStoreValue('isLocked', isLocked);
    showToast(isLocked ? 'Controls locked' : 'Controls unlocked');
}

// CSS blocks pointers; capture handlers also block keyboard activation and
// synthetic clicks while keeping both unlock buttons usable.
document.addEventListener('click', (event) => {
    if (isLocked && !event.target.closest('#lock-btn, #edge-lock')) {
        event.preventDefault(); event.stopImmediatePropagation();
    }
}, true);
document.addEventListener('keydown', (event) => {
    if (!isLocked || (event.ctrlKey && event.key.toLowerCase() === 'l') ||
        event.target.closest('#lock-btn, #edge-lock')) return;
    event.preventDefault(); event.stopImmediatePropagation();
    document.getElementById(containerEl.classList.contains('edge-docked') ? 'edge-lock' : 'lock-btn')?.focus();
}, true);

/** Wires the audio card. Called once from the DOM-ready block. */
function initAudioPanel() {
    const bind = (id, event, handler) =>
        document.getElementById(id)?.addEventListener(event, handler);
    bind('primary-delay', 'change', (event) => {
        event.target.value = audio.setPrimaryDelay(Number(event.target.value));
        window.api.setStoreValue('primaryDelayMs', audio.primaryDelayMs);
    });

    const crossfade = document.getElementById('crossfade-slider');
    const crossfadeValue = document.getElementById('crossfade-value');
    if (crossfade) {
        const render = () => {
            const ms = Number(crossfade.value);
            if (crossfadeValue) crossfadeValue.textContent = ms < 120 ? 'Off' : `${(ms / 1000).toFixed(1)}s`;
        };
        crossfade.addEventListener('input', () => {
            audio.setCrossfade(Number(crossfade.value));
            render();
        });
        crossfade.addEventListener('change', () => saveAudioSetting('crossfadeMs', Number(crossfade.value)));
        render();
    }

    const balance = document.getElementById('balance-slider');
    const balanceValue = document.getElementById('balance-value');
    if (balance) {
        const render = () => {
            const value = Number(balance.value);
            if (!balanceValue) return;
            balanceValue.textContent = Math.abs(value) < 0.02
                ? 'Centre'
                : `${value < 0 ? 'L' : 'R'} ${Math.round(Math.abs(value) * 100)}%`;
        };
        balance.addEventListener('input', () => {
            audio.setBalance(Number(balance.value));
            render();
        });
        balance.addEventListener('change', () => saveAudioSetting('audioBalance', Number(balance.value)));
        render();
    }

    const toggles = [
        ['gapless-toggle', 'gapless', (v) => audio.setGapless(v)],
        ['preserve-pitch-toggle', 'preservePitch', (v) => audio.setPreservePitch(v)],
        ['limiter-toggle', 'limiterEnabled', (v) => audio.setLimiter(v)],
        ['replaygain-toggle', 'replayGainEnabled', (v) => audio.setReplayGainEnabled(v)],
        ['skip-silence-toggle', 'skipSilence', (v) => audio.setSkipSilence(v)],
        ['mono-toggle', 'monoMix', (v) => audio.setMonoMix(v)],
        ['swap-toggle', 'swapChannels', (v) => audio.setSwapChannels(v)],
    ];

    for (const [id, key, apply] of toggles) {
        bind(id, 'change', (event) => {
            apply(event.target.checked);
            saveAudioSetting(key, event.target.checked);
        });
    }

    bind('replaygain-mode', 'change', (event) => {
        replayGainMode = event.target.value;
        saveAudioSetting('replayGainMode', replayGainMode);
        applyReplayGainFor(currentSongData);
    });

    bind('output-device', 'change', async (event) => {
        const picker = event.target;
        const requested = picker.value;
        outputPickerRevision++;
        picker.disabled = true;
        try {
            if (await audio.setOutputDevice(requested)) {
                saveAudioSetting('outputDeviceId', requested);
                persistExtraOutputs();
            } else {
                showToast('Could not switch audio output.', 2500);
            }
            await populateOutputDevices();
            await renderExtraOutputs();
        } finally {
            picker.disabled = false;
        }
    });

    abButton?.addEventListener('click', cycleAbRepeat);
    audio.on('loopchange', renderAbState);
    renderAbState();

    document.getElementById('lock-btn')?.addEventListener('click', () => setLocked(!isLocked));

    const refreshDevices = () => {
        audio.removePrimaryAliases().then(() => {
            persistExtraOutputs();
            renderExtraOutputs();
        });
        populateOutputDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    refreshDevices();
}

/** Reflects the loaded settings into the controls. */
async function syncAudioPanelControls() {
    document.getElementById('primary-delay').value = audio.primaryDelayMs;
    const set = (id, prop, value) => {
        const el = document.getElementById(id);
        if (el) el[prop] = value;
    };

    set('crossfade-slider', 'value', audio.crossfadeMs);
    set('balance-slider', 'value', audio.balance);
    set('gapless-toggle', 'checked', audio.gapless);
    set('preserve-pitch-toggle', 'checked', audio.preservePitch);
    set('limiter-toggle', 'checked', audio.limiterEnabled);
    set('replaygain-toggle', 'checked', audio.replayGainEnabled);
    set('skip-silence-toggle', 'checked', audio.skipSilence);
    set('mono-toggle', 'checked', audio.monoMix);
    set('swap-toggle', 'checked', audio.swapChannels);
    set('replaygain-mode', 'value', replayGainMode);

    document.getElementById('crossfade-slider')?.dispatchEvent(new Event('input'));
    document.getElementById('balance-slider')?.dispatchEvent(new Event('input'));
}

// --- Listening statistics (Phase 7) ----------------------------------------------
//
// A play count is only worth having if it means something. Letting twenty
// seconds run while hunting for another track is not a play, and neither is
// scrubbing to the end. So a listen is recorded as:
//
//   played   - reached the end, or heard >= 50% / >= 4 minutes of it
//   skipped  - left early, having heard at least 5 seconds
//   ignored  - anything shorter, which is almost always mis-clicking
//
// The thresholds mirror Last.fm's scrobbling rules, so the counters here will
// agree with a scrobbler if one is ever added (roadmap Phase 14).

const PLAY_THRESHOLD_RATIO = 0.5;
const PLAY_THRESHOLD_MS = 4 * 60 * 1000;
const SKIP_FLOOR_MS = 5000;

// The track currently being measured, and how much of it has actually elapsed.
let statsTrackPath = null;
let statsListenedMs = 0;
let statsLastTick = 0;
let statsRecorded = false;
let statsStartedAt = 0;

/** Starts measuring a new track, closing off the previous one as a skip. */
function beginListen(filePath) {
    finishListen({reason: 'switch'});
    statsTrackPath = filePath || null;
    statsListenedMs = 0;
    statsLastTick = Date.now();
    statsStartedAt = statsLastTick;
    statsRecorded = false;
}

/**
 * Accumulates elapsed wall-clock time while playing. Called from the UI loop.
 * Wall clock rather than `audio.seek()` because seeking backwards to replay a
 * chorus should add to the listened time, not subtract from it.
 */
function tickListen(isPlaying) {
    const now = Date.now();
    if (isPlaying && statsTrackPath && statsLastTick) {
        const delta = now - statsLastTick;
        // A delta larger than a couple of seconds means the machine slept or the
        // loop stalled; counting it would inflate the total.
        if (delta > 0 && delta < 2000) statsListenedMs += delta;
    }
    statsLastTick = now;
}

/** Closes off the current track and records it as a play, a skip, or nothing. */
function finishListen({reason = 'end', durationMs = 0} = {}) {
    if (!statsTrackPath || statsRecorded) return;

    const path = statsTrackPath;
    const listened = statsListenedMs;
    const total = durationMs || (audio.duration() * 1000) || 0;

    const qualifies = reason === 'end'
        || listened >= PLAY_THRESHOLD_MS
        || (total > 0 && listened >= total * PLAY_THRESHOLD_RATIO);

    if (qualifies) {
        window.api.libraryRecordPlay(path, listened, statsStartedAt);
    } else if (listened >= SKIP_FLOOR_MS) {
        window.api.libraryRecordSkip(path, listened, statsStartedAt);
    }

    statsRecorded = true;
    statsTrackPath = null;
    statsListenedMs = 0;
}

// --- Library management UI (Phase 7) ---------------------------------------------

const libraryRootsEl = document.getElementById('library-roots');
const libraryStatsEl = document.getElementById('library-stats');
const libraryStatusEl = document.getElementById('library-status');

const libraryScanProgressEl = document.getElementById('library-scan-progress');
const libraryProgressBar = document.getElementById('library-progress-bar');
const libraryCancelScan = document.getElementById('library-cancel-scan');
let libraryScanBusy = false;
let libraryScanStarted = false;
let hasLibraryFolders = false;

function updateLibraryScanControls() {
    document.getElementById('library-add-root').disabled = libraryScanBusy;
    document.getElementById('library-rescan-all').disabled = libraryScanBusy || !hasLibraryFolders;
    document.getElementById('library-recheck').disabled = libraryScanBusy || !hasLibraryFolders;
    for (const button of libraryRootsEl.querySelectorAll('button')) button.disabled = libraryScanBusy;
    libraryScanProgressEl.hidden = !libraryScanBusy || !libraryScanStarted;
    libraryCancelScan.disabled = !libraryScanBusy || !libraryScanStarted;
}

function setLibraryStatus(message, kind = '') {
    if (!libraryStatusEl) return;
    libraryStatusEl.textContent = message || '';
    libraryStatusEl.className = `settings-hint ${kind}`.trim();
}

/** Renders the roots list and the counters. */
async function renderLibraryPanel() {
    if (!libraryRootsEl) return;

    const [roots, stats] = await Promise.all([
        window.api.libraryRoots(),
        window.api.libraryStats(),
    ]);

    hasLibraryFolders = roots.length > 0;
    libraryRootsEl.replaceChildren();

    if (!roots.length) {
        const empty = document.createElement('div');
        empty.className = 'library-root-empty';
        const message = document.createElement('strong');
        message.textContent = 'No music folders yet';
        const hint = document.createElement('p');
        hint.textContent = 'Add a folder to index its tracks and subfolders in All Songs.';
        empty.append(message, hint);
        libraryRootsEl.appendChild(empty);
    }

    for (const root of roots) {
        const row = document.createElement('div');
        row.className = 'library-root';

        const text = document.createElement('div');
        text.className = 'library-root-text';

        const name = document.createElement('span');
        name.className = 'library-root-path';
        name.textContent = root.path.split(/[\\/]/).filter(Boolean).at(-1) || root.path;
        name.title = root.path;

        const meta = document.createElement('span');
        meta.className = 'library-root-meta';
        meta.textContent = root.lastScanAt
            ? `${root.liveCount} ${root.liveCount === 1 ? 'track' : 'tracks'} · scanned ${new Date(root.lastScanAt).toLocaleDateString()}`
            : `${root.liveCount} ${root.liveCount === 1 ? 'track' : 'tracks'} · never scanned`;

        const location = document.createElement('span');
        location.className = 'library-root-location';
        location.textContent = root.path;
        text.append(name, meta, location);

        const rescan = document.createElement('button');
        rescan.className = 'settings-button';
        rescan.setAttribute('aria-label', `Rescan ${root.path}`);
        rescan.textContent = 'Rescan';
        rescan.addEventListener('click', () => rescanLibrary(root.id));

        const remove = document.createElement('button');
        remove.className = 'settings-button';
        remove.setAttribute('aria-label', `Remove ${root.path}`);
        remove.textContent = 'Remove';
        remove.title = 'Forget this folder. Play counts and ratings are kept.';
        remove.addEventListener('click', async () => {
            await window.api.libraryRemoveRoot(root.id);
            renderLibraryPanel();
        });

        const controls = document.createElement('div');
        controls.className = 'library-source-actions';
        controls.append(rescan, remove);
        row.append(text, controls);
        libraryRootsEl.appendChild(row);
    }

    if (libraryStatsEl) {
        libraryStatsEl.textContent = `${roots.length} ${roots.length === 1 ? 'folder' : 'folders'} · ${stats.tracks.toLocaleString()} tracks`
            + (stats.missing ? ` · ${stats.missing} missing` : '');
    }
    updateLibraryScanControls();
}

async function runLibraryScan(operation, startingMessage) {
    if (libraryScanBusy) return;
    libraryScanBusy = true;
    libraryScanStarted = false;
    updateLibraryScanControls();
    setLibraryStatus(startingMessage);
    try {
        const result = await operation();
        await renderLibraryPanel();
        if (!result) setLibraryStatus('');
        else if (result.cancelled) setLibraryStatus('Scan cancelled.');
        else setLibraryStatus(`Scan complete · ${result.seen} files` +
            (result.restored ? ` · ${result.restored} found again` : '') +
            (result.missing ? ` · ${result.missing} now missing` : '') +
            (result.incomplete ? ' · Some folders could not be fully scanned' : ''), 'ok');
    } catch (error) {
        setLibraryStatus(error.message || 'Could not scan this folder.', 'error');
    } finally {
        libraryScanBusy = false;
        updateLibraryScanControls();
    }
}

function rescanLibrary(rootId) {
    return runLibraryScan(() => window.api.libraryRescan(rootId), 'Starting scan…');
}

/** Wires the library card. Called once from the DOM-ready block. */
function initLibraryPanel() {
    let cancelling = false;
    libraryCancelScan.addEventListener('click', async () => {
        cancelling = true;
        libraryCancelScan.disabled = true;
        setLibraryStatus('Cancelling scan…');
        try {
            if (!await window.api.libraryCancelScan()) setLibraryStatus('Finishing scan…');
        } catch { setLibraryStatus('Could not cancel the scan.', 'error'); }
    });
    document.getElementById('library-add-root').addEventListener('click', () =>
        runLibraryScan(() => window.api.libraryAddRoot(), 'Choose a music folder…'));
    window.api.onScanProgress(({interactive, found}) => {
        if (!libraryScanBusy || !interactive) return;
        if (!libraryScanStarted) {
            cancelling = false;
            libraryScanStarted = true;
            updateLibraryScanControls();
        }
        if (cancelling) return;
        libraryProgressBar.removeAttribute('value');
        setLibraryStatus(`Finding audio files · ${found} found`);
    });
    window.api.onScanMetadataProgress(({interactive, done, total}) => {
        if (!libraryScanBusy || !interactive || cancelling) return;
        libraryProgressBar.max = Math.max(1, total);
        libraryProgressBar.value = done;
        setLibraryStatus(`Reading track details · ${done} of ${total}`);
    });

    document.getElementById('library-rescan-all')?.addEventListener('click', () => rescanLibrary(null));

    document.getElementById('library-recheck')?.addEventListener('click', async () => {
        const restored = await window.api.libraryRecheckMissing();
        await renderLibraryPanel();
        setLibraryStatus(
            restored ? `${restored} track(s) found again.` : 'No missing tracks were found.',
            restored ? 'ok' : ''
        );
    });

    const exportBackup = document.getElementById('library-export');
    const importBackup = document.getElementById('library-import');
    const backupStatus = document.getElementById('library-backup-status');
    async function runBackup(restore) {
        if (exportBackup.disabled || importBackup.disabled) return;
        exportBackup.disabled = importBackup.disabled = true;
        backupStatus.textContent = restore ? 'Choose a backup to restore…' : 'Choose where to save the backup…';
        try {
            const result = await (restore ? window.api.libraryImport() : window.api.libraryExport());
            if (!result) {
                backupStatus.textContent = '';
                return;
            }
            if (!result.ok) throw new Error(result.error);
            if (restore) {
                backupStatus.textContent = `Backup merged · ${result.imported.toLocaleString()} track records processed.`;
                await Promise.all([renderLibraryPanel(), refreshNamedPlaylists()]);
                if (isPlaylistVisible) renderActiveLibraryView();
            } else {
                backupStatus.textContent = `Backup saved · ${result.tracks.toLocaleString()} track records.`;
            }
        } catch (error) {
            backupStatus.textContent = error.message || (restore ? 'Restore failed.' : 'Backup failed.');
        } finally {
            exportBackup.disabled = importBackup.disabled = false;
        }
    }
    exportBackup.addEventListener('click', () => runBackup(false));
    importBackup.addEventListener('click', () => runBackup(true));

    window.api.onScanComplete?.(({total, reparsed, missing}) => {
        if (libraryScanBusy) return;
        renderLibraryPanel();
        setLibraryStatus(
            `${total} files · ${reparsed} re-read`
            + (missing ? ` · ${missing} now missing` : ''),
            'ok'
        );
    });

    renderLibraryPanel();
}

// --- Tag editor ------------------------------------------------------------------
//
// Everything here is explicit and uncommitted until Save: this is the one screen
// that rewrites the user's files. Fields mark themselves dirty as they diverge
// from what was read, Revert restores that snapshot, and the status line always
// names the outcome rather than silently succeeding.

const tagsTab = document.getElementById('tab-tags');
let tagsReturnTab = 'player';
let tagsTargetPath = null;
let tagsReadTicket = 0;
let tagsOriginalCover = null;
const tagsForm = document.getElementById('tags-form');
const tagsEmpty = document.getElementById('tags-empty');
const tagsStatus = document.getElementById('tags-status');
const tagsFormat = document.getElementById('tags-format');
const tagsFilename = document.getElementById('tags-filename');
const tagsCover = document.getElementById('tags-cover');
const tagsSaveBtn = document.getElementById('tags-save');
const tagsRevertBtn = document.getElementById('tags-revert');
const tagsPickCoverBtn = document.getElementById('tags-pick-cover');
const tagsClearCoverBtn = document.getElementById('tags-clear-cover');

// Field id -> tag key. One map drives read, dirty-check, revert and write, so
// adding a field is a one-line change.
const TAG_FIELDS = new Map([
    ['tag-title', 'title'],
    ['tag-artist', 'artist'],
    ['tag-album-artist', 'albumArtist'],
    ['tag-album', 'album'],
    ['tag-track', 'track'],
    ['tag-track-count', 'trackCount'],
    ['tag-disc', 'disc'],
    ['tag-year', 'year'],
    ['tag-genre', 'genre'],
    ['tag-comment', 'comment'],
]);

// The snapshot as read from disk, and the pending cover change.
let tagsOriginal = null;
let tagsLoadedPath = null;
// undefined = untouched, null = remove, {data, mimeType} = replace.
let pendingCover;

function setTagsStatus(message, kind = '') {
    if (!tagsStatus) return;
    tagsStatus.textContent = message || '';
    tagsStatus.className = `tags-status ${kind}`.trim();
}

/** Repaints the dirty markers and enables Save only when there is work to do. */
function refreshTagsDirtyState() {
    if (!tagsOriginal) return;
    let dirty = pendingCover !== undefined;

    TAG_FIELDS.forEach((key, id) => {
        const input = document.getElementById(id);
        if (!input) return;
        const changed = input.value.trim() !== (tagsOriginal[key] || '');
        input.classList.toggle('dirty', changed);
        if (changed) dirty = true;
    });

    if (tagsSaveBtn) tagsSaveBtn.disabled = !dirty;
    if (tagsRevertBtn) tagsRevertBtn.disabled = !dirty;
}

/** Writes a snapshot into the form. */
function fillTagsForm(tags) {
    TAG_FIELDS.forEach((key, id) => {
        const input = document.getElementById(id);
        if (input) input.value = tags[key] || '';
    });
    refreshTagsDirtyState();
}

/** Reads the currently playing file's tags straight from disk. */
async function loadTagsForCurrentTrack() {
    const filePath = tagsTargetPath || currentSongData?.filePath || null;
    const ticket = ++tagsReadTicket;

    if (!filePath) {
        tagsForm?.classList.add('hidden');
        tagsEmpty?.classList.remove('hidden');
        if (tagsFormat) tagsFormat.textContent = '';
        setTagsStatus('');
        tagsOriginal = null;
        tagsLoadedPath = null;
        return;
    }

    // Re-entering the tab on the same track keeps whatever was typed, so a tab
    // switch mid-edit is not destructive.
    if (tagsLoadedPath === filePath && tagsOriginal) {
        refreshTagsDirtyState();
        return;
    }

    setTagsStatus('Reading...');
    const result = await window.api.readTags(filePath);
    if (ticket !== tagsReadTicket) return;
    tagsOriginalCover = result.cover || (filePath === currentSongData?.filePath ? currentSongData.cover : null);

    tagsLoadedPath = filePath;
    pendingCover = undefined;
    tagsEmpty?.classList.add('hidden');
    tagsForm?.classList.remove('hidden');

    if (tagsFilename) tagsFilename.textContent = result.basename || '';
    if (tagsCover) {
        tagsCover.src = tagsOriginalCover || defaultCoverForFile(filePath);
    }

    if (tagsFormat) {
        const extension = (result.basename || '').split('.').pop().toUpperCase();
        const bits = [extension];
        if (result.bitrate) bits.push(`${Math.round(result.bitrate)} kbps`);
        tagsFormat.textContent = bits.filter(Boolean).join(' · ');
    }

    if (!result.ok) {
        tagsOriginal = null;
        fillTagsForm({});
        setTagsStatus(result.error || 'Could not read this file.', 'error');
        if (tagsSaveBtn) tagsSaveBtn.disabled = true;
        return;
    }

    tagsOriginal = result.tags;
    fillTagsForm(result.tags);

    if (result.writable) {
        setTagsStatus('');
    } else {
        // Read-only formats still display, so the user can see what is stored
        // rather than being told nothing at all.
        setTagsStatus('This format is read-only in Rhythm Dock.', 'error');
        if (tagsSaveBtn) tagsSaveBtn.disabled = true;
    }
}

/** Commits the form to disk. */
async function saveTags() {
    if (!tagsLoadedPath || !tagsOriginal) return;

    const values = {};
    TAG_FIELDS.forEach((key, id) => {
        const input = document.getElementById(id);
        if (input) values[key] = input.value.trim();
    });

    setTagsStatus('Saving...');
    const result = await window.api.writeTags({
        filePath: tagsLoadedPath,
        tags: values,
        cover: pendingCover,
    });

    if (!result.ok) {
        setTagsStatus(result.error || 'Save failed.', 'error');
        return;
    }

    tagsOriginal = {...values};
    pendingCover = undefined;
    refreshTagsDirtyState();
    setTagsStatus('Saved.', 'ok');

    // The header still shows the old title until the player re-reads the file.
    if (currentSongData && currentSongData.filePath === tagsLoadedPath) {
        if (values.title) {
            currentSongData.title = values.title;
            titleEl.textContent = values.title;
        }
        if (values.artist) {
            currentSongData.artist = values.artist;
            artistEl.textContent = values.artist;
        }
    }
}

/** Restores the snapshot that was read from disk. */
function revertTags() {
    if (!tagsOriginal) return;
    pendingCover = undefined;
    fillTagsForm(tagsOriginal);
    if (tagsCover) {
        tagsCover.src = tagsOriginalCover || defaultCoverForFile(tagsLoadedPath);
    }
    setTagsStatus('Reverted.', '');
}

/** Wires the editor. Called once from the DOM-ready block. */
function initTagEditor() {
    document.getElementById('tags-close')?.addEventListener('click', () => setActiveTab(tagsReturnTab));
    document.getElementById('edit-tags-btn')?.addEventListener('click', () => openTagsEditor());
    TAG_FIELDS.forEach((_key, id) => {
        document.getElementById(id)?.addEventListener('input', refreshTagsDirtyState);
    });

    tagsSaveBtn?.addEventListener('click', saveTags);
    tagsRevertBtn?.addEventListener('click', revertTags);

    tagsPickCoverBtn?.addEventListener('click', async () => {
        const picked = await window.api.pickCoverImage();
        if (!picked) return;
        pendingCover = {data: picked.data, mimeType: picked.mimeType};
        if (tagsCover) tagsCover.src = picked.dataUrl;
        refreshTagsDirtyState();
        setTagsStatus('Artwork replaced — press Save to write it.', '');
    });

    tagsClearCoverBtn?.addEventListener('click', () => {
        pendingCover = null;
        if (tagsCover) tagsCover.src = defaultCoverForFile(tagsLoadedPath);
        refreshTagsDirtyState();
        setTagsStatus('Artwork will be removed on Save.', '');
    });

    refreshTagsDirtyState();
}

// --- Themes ----------------------------------------------------------------------
//
// Ten palettes, five dark and five light. Each is a full token set in the
// stylesheet, selected with data-theme on <html>. The preview colours below are
// duplicated here on purpose: a swatch has to paint the palette it *applies*,
// not the palette currently active, so it cannot read the live tokens.
//
// .light-mode stays in sync on the container because the tray-icon logic in the
// main process and the room sync both still key off it.

const THEMES = [
    {id: 'midnight', name: 'Midnight', mode: 'dark',  bg: '#111214', accent: '#1ed760', text: '#f2f3f5'},
    {id: 'graphite', name: 'Graphite', mode: 'dark',  bg: '#18181a', accent: '#e8e8ea', text: '#f4f4f5'},
    {id: 'ocean',    name: 'Ocean',    mode: 'dark',  bg: '#0d1520', accent: '#38bdf8', text: '#eaf2fb'},
    {id: 'plum',     name: 'Plum',     mode: 'dark',  bg: '#18111e', accent: '#c084fc', text: '#f4ecfb'},
    {id: 'ember',    name: 'Ember',    mode: 'dark',  bg: '#1c130f', accent: '#fb923c', text: '#fbeee6'},
    {id: 'daylight', name: 'Daylight', mode: 'light', bg: '#fafafb', accent: '#12a54c', text: '#14161a'},
    {id: 'paper',    name: 'Paper',    mode: 'light', bg: '#f8f5ef', accent: '#b45309', text: '#221c14'},
    {id: 'sky',      name: 'Sky',      mode: 'light', bg: '#f4f8fd', accent: '#0284c7', text: '#0f1c2e'},
    {id: 'sand',     name: 'Sand',     mode: 'light', bg: '#f5f3ee', accent: '#4d7c0f', text: '#1e1d18'},
    {id: 'rose',     name: 'Rose',     mode: 'light', bg: '#fcf5f7', accent: '#be123c', text: '#2b1119'}
];

const DEFAULT_DARK_THEME = 'ocean';
const DEFAULT_LIGHT_THEME = 'daylight';

let currentThemeId = DEFAULT_DARK_THEME;

/** Looks a palette up by id, falling back to the dark default. */
function findTheme(id) {
    return THEMES.find((theme) => theme.id === id)
        || THEMES.find((theme) => theme.id === DEFAULT_DARK_THEME);
}

/**
 * Applies a palette. `persist` is false when the theme arrives from a room host,
 * so a guest's own saved preference is not overwritten by the session.
 */
function applyTheme(id, persist = true) {
    const theme = findTheme(id);
    currentThemeId = theme.id;

    document.documentElement.setAttribute('data-theme', theme.id);
    containerEl.classList.toggle('light-mode', theme.mode === 'light');

    if (persist) {
        window.api.setStoreValue('colorTheme', theme.id);
        // The legacy key still drives the tray icon and the room payload.
        window.api.setStoreValue('theme', theme.mode);
    }

    renderThemeGrid();
    updateAppSettingsMenu();
}

/** Builds the swatch grid once, then only refreshes the selected state. */
function renderThemeGrid() {
    const grid = document.getElementById('theme-grid');
    if (!grid) return;

    if (grid.childElementCount === 0) {
        const palettes = new Map();
        for (const [mode, title] of [['dark', 'Dark palettes'], ['light', 'Light palettes']]) {
            const group = document.createElement('fieldset');
            group.className = 'theme-palette';
            const legend = document.createElement('legend');
            legend.textContent = title;
            const options = document.createElement('div');
            options.className = 'theme-palette-options';
            group.append(legend, options);
            grid.appendChild(group);
            palettes.set(mode, options);
        }
        THEMES.forEach((theme) => {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = 'theme-swatch';
            swatch.dataset.theme = theme.id;
            swatch.title = `${theme.name} (${theme.mode})`;
            swatch.style.setProperty('--swatch-bg', theme.bg);
            swatch.style.setProperty('--swatch-accent', theme.accent);
            swatch.style.setProperty('--swatch-text', theme.text);

            const preview = document.createElement('span');
            preview.className = 'theme-swatch-preview';

            const name = document.createElement('span');
            name.className = 'theme-swatch-name';
            name.textContent = theme.name;

            swatch.append(preview, name);
            swatch.addEventListener('click', () => applyTheme(theme.id));
            palettes.get(theme.mode).appendChild(swatch);
        });
    }

    grid.querySelectorAll('.theme-swatch').forEach((swatch) => {
        const selected = swatch.dataset.theme === currentThemeId;
        swatch.classList.toggle('active', selected);
        swatch.setAttribute('aria-pressed', String(selected));
    });
}

// --- Dropdown menus ------------------------------------------------------------
// The desktop app uses native popup surfaces outside the window. The DOM menu
// definitions retain their actions and provide a fallback without the bridge.

/** The menu that is currently open, and the button that opened it. */
let openMenuTrigger = null;
let openMenuEl = null;

const DROPDOWNS = new Map([
    ['speed-btn', 'speed-dropdown-menu'],
    ['file-dropdown-btn', 'file-dropdown-menu'],
    ['lyrics-dropdown-btn', 'lyrics-dropdown-menu'],
    ['app-dropdown-btn', 'app-dropdown-menu']
]);

/** Window-edge inset and the gap between a trigger and its menu, in px. */
const MENU_MARGIN = 6;
const MENU_GAP = 4;

/** Focusable rows inside a menu, in visual order. */
function menuItems(menu) {
    return Array.from(menu.querySelectorAll('.dropdown-item:not(.version-display)'))
        .filter((item) => !item.disabled && item.offsetParent !== null);
}

/** Places `menu` against `trigger`, clamped to the window on all four sides. */
function positionMenu(menu, trigger) {
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    // Reset before measuring: a stale max-height from a previous open would
    // otherwise be mistaken for the natural height.
    menu.classList.remove('flip-up');
    menu.style.maxHeight = '';
    menu.style.maxWidth = `${Math.max(120, viewportW - MENU_MARGIN * 2)}px`;
    menu.style.left = '0px';
    menu.style.top = '0px';
    menu.style.right = 'auto';

    const triggerRect = trigger.getBoundingClientRect();
    let rect = menu.getBoundingClientRect();

    const roomBelow = viewportH - triggerRect.bottom - MENU_GAP - MENU_MARGIN;
    const roomAbove = triggerRect.top - MENU_GAP - MENU_MARGIN;

    // Flip up only when doing so genuinely buys more room, so menus stay in the
    // predictable place whenever they fit there.
    const flip = rect.height > roomBelow && roomAbove > roomBelow;
    const room = flip ? roomAbove : roomBelow;

    menu.style.maxHeight = `${Math.max(72, Math.floor(room))}px`;
    rect = menu.getBoundingClientRect();

    // Right-align to the trigger, then pull inside the window.
    let left = triggerRect.right - rect.width;
    left = Math.min(left, viewportW - MENU_MARGIN - rect.width);
    left = Math.max(MENU_MARGIN, left);

    let top = flip ? triggerRect.top - MENU_GAP - rect.height
                   : triggerRect.bottom + MENU_GAP;
    top = Math.min(top, viewportH - MENU_MARGIN - rect.height);
    top = Math.max(MENU_MARGIN, top);

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.right = 'auto';
    menu.classList.toggle('flip-up', flip);
}

/** Captures the active theme CSS variables so floating popup sub-windows match the app. */
function capturePopupTheme() {
    const styles = getComputedStyle(document.documentElement);
    const keys = [
        '--bg-solid', '--surface-2', '--surface-3', '--line', '--line-strong',
        '--text', '--text-2', '--text-3', '--accent', '--accent-soft', '--on-accent', '--danger',
    ];
    const theme = {};
    for (const key of keys) {
        const value = styles.getPropertyValue(key).trim();
        if (value) theme[key] = value;
    }
    return theme;
}

/** Serializes a DOM dropdown menu into items for the floating sub-window. */
function serializeDropdownMenu(menu) {
    const items = [];
    const actions = [];
    for (const child of Array.from(menu.children)) {
        if (child.hidden || getComputedStyle(child).display === 'none') continue;
        if (child.tagName === 'HR') {
            items.push({type: 'divider'});
            continue;
        }
        if (child.classList.contains('menu-label')) {
            items.push({type: 'label', label: child.textContent.trim()});
            continue;
        }
        if (child.classList.contains('version-display')) {
            const keyEl = child.querySelector('.menu-key');
            const shortcut = keyEl ? keyEl.textContent.trim() : '';
            const label = child.textContent.replace(shortcut, '').trim();
            items.push({type: 'note', label, shortcut});
            continue;
        }
        if (child.classList.contains('dropdown-item')) {
            const index = actions.length;
            actions.push(child);
            const keyEl = child.querySelector('.menu-key');
            const shortcut = keyEl ? keyEl.textContent.trim() : '';
            const textSpan = Array.from(child.querySelectorAll('span')).find(s => !s.classList.contains('menu-key'));
            const label = textSpan
                ? textSpan.textContent.trim()
                : child.textContent.replace(shortcut, '').trim();
            const icon = child.querySelector('svg[data-icon]')?.dataset.icon || '';
            const role = child.getAttribute('role') || 'menuitem';
            let checked;
            if (role === 'menuitemcheckbox' || role === 'menuitemradio') {
                const ariaChecked = child.getAttribute('aria-checked');
                const ariaPressed = child.getAttribute('aria-pressed');
                checked = ariaChecked === 'true' || ariaPressed === 'true';
            }
            items.push({
                type: 'item',
                index,
                label,
                shortcut,
                icon,
                role,
                checked,
                active: child.classList.contains('active'),
                danger: child.classList.contains('danger'),
                disabled: Boolean(child.disabled),
            });
        }
    }
    return {items, actions};
}

let floatingMenuOpen = false;
let floatingMenuToken = 0;
let lastClosedMenuTrigger = null;
let lastClosedMenuAt = 0;

/** Opens a menu and marks its trigger, promoting to a floating sub-window if it does not fit. */
function openMenu(menu, trigger) {
    if (isLocked) return;
    // Measured while hidden and unanimated: a rect read mid-transform reports
    // the scaled size and the menu lands a few pixels off.
    menu.style.visibility = 'hidden';
    menu.style.animation = 'none';
    menu.style.maxHeight = '';
    menu.classList.add('show');

    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const triggerRect = trigger.getBoundingClientRect();
    const naturalRect = menu.getBoundingClientRect();
    const roomBelow = viewportH - triggerRect.bottom - MENU_GAP - MENU_MARGIN;
    const roomAbove = triggerRect.top - MENU_GAP - MENU_MARGIN;
    const fitsInside = naturalRect.height <= Math.max(roomBelow, roomAbove)
        && naturalRect.width <= (viewportW - MENU_MARGIN * 2);

    if (!fitsInside && typeof window.api?.showMenuPopup === 'function') {
        const {items, actions} = serializeDropdownMenu(menu);
        menu.classList.remove('show');
        menu.style.animation = '';
        menu.style.visibility = '';
        if (!items.length) return;

        trigger.parentElement?.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        openMenuTrigger = trigger;
        openMenuEl = menu;
        floatingMenuOpen = true;
        const menuToken = ++floatingMenuToken;

        window.api.showMenuPopup({
            anchor: triggerRect.toJSON(),
            items,
            width: Math.ceil(naturalRect.width),
            height: Math.ceil(naturalRect.height),
            kind: 'menu',
            dir: getComputedStyle(menu).direction,
            align: 'end',
            theme: capturePopupTheme(),
        }).then(selectedIndex => {
            if (menuToken !== floatingMenuToken) return;
            floatingMenuOpen = false;
            if (!Number.isInteger(selectedIndex)) {
                lastClosedMenuTrigger = trigger;
                lastClosedMenuAt = Date.now();
            }
            if (openMenuTrigger === trigger) {
                trigger.setAttribute('aria-expanded', 'false');
                trigger.parentElement?.classList.remove('open');
                openMenuTrigger = null;
                openMenuEl = null;
            }
            if (Number.isInteger(selectedIndex) && actions[selectedIndex] && !actions[selectedIndex].disabled) {
                actions[selectedIndex].click();
            }
        }).catch(() => {
            if (menuToken !== floatingMenuToken) return;
            floatingMenuOpen = false;
            closeAllMenus();
        });
        return;
    }

    positionMenu(menu, trigger);

    menu.style.animation = '';
    menu.style.visibility = '';

    trigger.parentElement?.classList.add('open');
    openMenuTrigger = trigger;
    openMenuEl = menu;
    trigger.setAttribute('aria-expanded', 'true');
}

/** Closes every open menu. */
function closeAllMenus() {
    floatingMenuToken++;
    if (floatingMenuOpen) {
        floatingMenuOpen = false;
        window.api?.hideMenuPopup?.();
    }
    openMenuTrigger?.setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.dropdown-menu.show').forEach((menu) => {
        menu.classList.remove('show');
        menu.classList.remove('flip-up');
    });
    document.querySelectorAll('.dropdown.open').forEach((wrapper) => {
        wrapper.classList.remove('open');
    });
    openMenuTrigger = null;
    openMenuEl = null;
}

function updateLyricsFit() {
    if (containerEl.dataset.activeTab !== 'player' || containerEl.classList.contains('lyrics-hidden')) {
        containerEl.classList.remove('lyrics-too-short');
        return;
    }

    const line = lyricsContainer.querySelector('.lyrics-line');
    const styles = getComputedStyle(line || lyricsContainer);
    const lineHeight = line ? parseFloat(styles.lineHeight) :
        parseFloat(styles.getPropertyValue('--lyric-font-size')) * parseFloat(styles.getPropertyValue('--lyric-line-height'));
    // Keep at least one full line clear of both fade edges.
    const minimumHeight = 32 + Math.ceil(lineHeight || 22);
    const tooShort = lyricsContainer.clientHeight < minimumHeight;
    if (tooShort && openMenuTrigger?.id === 'lyrics-dropdown-btn') closeAllMenus();
    if (!tooShort && containerEl.classList.contains('lyrics-too-short')) lastActiveLyricIndex = -1;
    containerEl.classList.toggle('lyrics-too-short', tooShort);
}

new ResizeObserver(updateLyricsFit).observe(lyricsContainer);

// Resizing or moving the window while a menu is open would leave it detached
// from its trigger, or hanging outside the new window rectangle.
window.addEventListener('resize', () => {
    updateLyricsFit();
    if (openMenuEl && openMenuTrigger && openMenuEl.classList.contains('show')) {
        positionMenu(openMenuEl, openMenuTrigger);
    }
});

// --- Tabs (request #14) ---------------------------------------------------------

function canOpenSettingsForCurrentMode() {
    const mode = containerEl?.classList.contains('app-fullscreen')
        ? 'fullscreen'
        : containerEl?.classList.contains('edge-docked')
            ? 'stick'
            : containerEl?.classList.contains('vertical-mode')
                ? 'vertical'
                : 'horizontal';
    return mode === 'horizontal' || mode === 'dock' || mode === 'fullscreen';
}

function updateSettingsAvailabilityUI() {
    const allowed = canOpenSettingsForCurrentMode();
    const settingsDot = tabPager?.querySelector('.tab-dot[data-tab="settings"]');
    if (settingsDot) {
        settingsDot.hidden = !allowed;
        settingsDot.disabled = !allowed;
        settingsDot.setAttribute('aria-disabled', String(!allowed));
    }
    if (openTransparencyBtn) {
        openTransparencyBtn.hidden = !allowed;
        openTransparencyBtn.disabled = !allowed;
    }
    const inSettings = activeTab === 'settings';
    document.querySelectorAll('[data-view-mode]').forEach(btn => {
        const blocked = inSettings && !['horizontal', 'dock', 'fullscreen'].includes(btn.dataset.viewMode);
        btn.disabled = blocked;
        btn.setAttribute('aria-disabled', String(blocked));
    });
    const fullscreenBtn = document.getElementById('fullscreen-mode-btn');
    if (fullscreenBtn) {
        fullscreenBtn.disabled = false;
        fullscreenBtn.setAttribute('aria-disabled', 'false');
    }
}

/**
 * Switches tabs. The playlist tab reuses the existing slide-over panel rather than
 * duplicating the queue UI, so there is one implementation of the list.
 */
function setActiveTab(tab, {resizeWindow = true} = {}) {
    if (tab === 'settings' && !canOpenSettingsForCurrentMode()) {
        showToast('Settings is only available in Horizontal, Dock, or Full screen mode.');
        return;
    }
    if (activeTab !== tab) {
        window.roadmapTools?.unmount?.();
    }
    if (tab !== 'player' && albumArtHovered) hideAlbumArtPreview();
    activeTab = tab;
    containerEl.dataset.activeTab = tab;
    containerEl.scrollLeft = 0;
    containerEl.scrollTop = 0;
    document.getElementById('tab-playlist-options')?.classList.toggle('show', tab === 'playlist-options');
    if (tab === 'playlist-options') updatePlaylistOptionsState();

    containerEl.classList.toggle('tab-settings-active', tab === 'settings');
    settingsTab?.classList.toggle('show', tab === 'settings');
    tagsTab?.classList.toggle('show', tab === 'tags');
    togglePlaylistPanel(tab === 'playlist');

    // Tags are read from disk, not from the in-memory metadata, because the
    // player's copy is a *resolved* guess (see library/metadata.js) rather than
    // what is actually stored in the file.
    if (tab === 'tags') loadTagsForCurrentTrack();

    tabPager?.querySelectorAll('.tab-dot').forEach((dot) => {
        dot.classList.toggle('active', dot.dataset.tab === (tab === 'playlist-options' ? 'playlist' : tab === 'tags' ? (tagsReturnTab === 'playlist-options' ? 'playlist' : tagsReturnTab) : tab));
        dot.setAttribute('aria-selected', String(dot.dataset.tab === (tab === 'playlist-options' ? 'playlist' : tab === 'tags' ? (tagsReturnTab === 'playlist-options' ? 'playlist' : tagsReturnTab) : tab)));
    });

    if (typeof window.__peekTabBar === 'function') window.__peekTabBar(1800);
    updateSettingsAvailabilityUI();

    // The main process resizes the window: a settings panel does not fit in a 180px dock.
    if (resizeWindow) window.api.setActiveTab(tab === 'playlist-options' ? 'playlist' : tab);
}

function openTagsEditor(filePath = currentSongData?.filePath) {
    if (typeof filePath !== 'string' || !filePath || /^https?:/i.test(filePath)) return;
    tagsTargetPath = filePath;
    tagsReturnTab = activeTab === 'tags' ? tagsReturnTab : activeTab;
    setActiveTab('tags');
}

// --- Equalizer (request #25) ----------------------------------------------------

/** Wires the dynamic playing app icon settings under Appearance & layout. */
function initPlayingIconSettings() {
    const enabledEl = document.getElementById('playing-icon-enabled');
    const styleEl = document.getElementById('playing-icon-style');
    const colorRow = document.getElementById('playing-icon-color-row');
    const colorEl = document.getElementById('playing-icon-color');
    const imageRow = document.getElementById('playing-icon-image-row');
    const imageNameEl = document.getElementById('playing-icon-image-name');
    const pickBtn = document.getElementById('playing-icon-pick-btn');
    const clearBtn = document.getElementById('playing-icon-clear-btn');
    const badgeRow = document.getElementById('playing-icon-badge-row');
    const badgeEl = document.getElementById('playing-icon-badge');
    const idlePreview = document.getElementById('playing-icon-preview-idle');
    const activePreview = document.getElementById('playing-icon-preview-active');
    if (!enabledEl || !styleEl || !window.api?.getPlayingIconConfig) return;

    const paint = ({config, previews} = {}) => {
        if (!config) return;
        enabledEl.checked = Boolean(config.enabled);
        styleEl.value = config.style || 'amber';
        if (colorEl && config.customColor) colorEl.value = config.customColor;
        if (badgeEl) badgeEl.checked = Boolean(config.showPlayBadge);

        const disabled = !config.enabled;
        styleEl.disabled = disabled;
        if (colorEl) colorEl.disabled = disabled;
        if (pickBtn) pickBtn.disabled = disabled;
        if (clearBtn) clearBtn.disabled = disabled || !config.customImagePath;
        if (badgeEl) badgeEl.disabled = disabled;

        if (colorRow) colorRow.hidden = config.style !== 'custom-color';
        if (imageRow) imageRow.hidden = config.style !== 'custom-image';
        if (badgeRow) badgeRow.hidden = config.style === 'custom-image';
        if (imageNameEl) {
            const filename = config.customImagePath ? config.customImagePath.split(/[\\/]/).at(-1) : '';
            imageNameEl.textContent = filename ? `Selected: ${filename}` : 'No custom image selected.';
            imageNameEl.title = config.customImagePath || '';
        }
        if (previews) {
            if (idlePreview && previews.idle) idlePreview.src = previews.idle;
            if (activePreview && previews.playing) activePreview.src = config.enabled ? previews.playing : previews.idle;
        }
    };

    const update = async patch => {
        try {
            paint(await window.api.setPlayingIconConfig(patch));
        } catch (error) {
            console.warn('Could not save playing icon settings:', error);
        }
    };

    enabledEl.addEventListener('change', () => update({enabled: enabledEl.checked}));
    styleEl.addEventListener('change', () => update({style: styleEl.value}));
    colorEl?.addEventListener('input', () => update({style: 'custom-color', customColor: colorEl.value}));
    colorEl?.addEventListener('change', () => update({style: 'custom-color', customColor: colorEl.value}));
    badgeEl?.addEventListener('change', () => update({showPlayBadge: badgeEl.checked}));
    pickBtn?.addEventListener('click', async () => {
        try {
            const result = await window.api.pickPlayingIconImage();
            if (result?.config) paint(result);
        } catch (error) {
            console.warn('Could not choose playing icon image:', error);
        }
    });
    clearBtn?.addEventListener('click', () => update({customImagePath: '', style: 'amber'}));

    window.api.getPlayingIconConfig().then(paint).catch(error => {
        console.warn('Could not load playing icon settings:', error);
    });
}

/** Builds the ten band sliders once. */
function buildEqualizerUI() {
    if (!eqBandsEl || eqBandsEl.childElementCount > 0) return;

    const {PRESETS, BANDS, MIN_GAIN, MAX_GAIN} = window.RhythmEQ;
    for (const [key, preset] of Object.entries(PRESETS)) {
        eqPresetEl.add(new Option(preset.label, key));
    }
    const custom = new Option('Custom', 'custom');
    custom.disabled = true;
    eqPresetEl.add(custom);

    const groups = new Map([
        [0, 'Low & low-mid (32 Hz – 500 Hz)'],
        [5, 'Mid & high (1 kHz – 16 kHz)'],
    ]);
    let group;
    BANDS.forEach((frequency, index) => {
        if (groups.has(index)) {
            const fieldset = document.createElement('fieldset');
            fieldset.className = 'eq-band-group';
            const legend = document.createElement('legend');
            legend.textContent = groups.get(index);
            group = document.createElement('div');
            group.className = 'eq-band-grid';
            fieldset.append(legend, group);
            eqBandsEl.append(fieldset);
        }

        const band = document.createElement('div');
        band.className = 'eq-band';
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.id = `eq-band-${index}`;
        slider.className = 'eq-slider';
        slider.min = String(MIN_GAIN);
        slider.max = String(MAX_GAIN);
        slider.step = '0.5';
        slider.dataset.band = String(index);

        const label = document.createElement('label');
        label.htmlFor = slider.id;
        label.textContent = frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
        const readout = document.createElement('output');
        readout.htmlFor.add(slider.id);
        readout.setAttribute('aria-hidden', 'true');

        slider.addEventListener('input', () => {
            equalizer.setBandGain(index, slider.valueAsNumber);
            drawEqualizerGain(slider, equalizer.gains[index]);
            eqPresetEl.value = equalizer.presetName;
            persistEqualizer();
        });
        band.append(label, slider, readout);
        group.append(band);
    });
    renderEqualizer();
}

function drawEqualizerGain(slider, db) {
    slider.value = String(db);
    const formatted = db === 0 ? '0' : `${db < 0 ? '−' : '+'}${Math.abs(db).toFixed(Number.isInteger(db) ? 0 : 1)}`;
    const readout = `${formatted} dB`;
    slider.nextElementSibling.value = readout;
    slider.setAttribute('aria-valuetext', readout);
    const position = (db - Number(slider.min)) / (Number(slider.max) - Number(slider.min)) * 100;
    slider.style.setProperty('--eq-fill-start', `${Math.min(50, position)}%`);
    slider.style.setProperty('--eq-fill-end', `${Math.max(50, position)}%`);
}

/** Pushes engine state back onto the sliders. */
function renderEqualizer() {
    if (!eqBandsEl) return;
    for (const slider of eqBandsEl.querySelectorAll('.eq-slider')) {
        drawEqualizerGain(slider, equalizer.gains[slider.dataset.band]);
    }
    for (const group of eqBandsEl.querySelectorAll('.eq-band-group')) {
        group.disabled = !equalizer.enabled;
    }
    drawEqualizerGain(eqPreampEl, equalizer.preampDb);
    eqEnabledEl.checked = equalizer.enabled;
    eqPresetEl.value = equalizer.presetName;
    eqBandStatusEl.textContent = equalizer.enabled ? '' : 'Turn on the equalizer to adjust individual bands.';
}

function persistEqualizer() {
    window.api.setStoreValue('equalizer', equalizer.toJSON());
}

// --- Sleep & Work timer --------------------------------------------------------

function setTimerMode(mode) {
    timerMode = mode === window.RhythmTimer.MODES.WORK
        ? window.RhythmTimer.MODES.WORK
        : window.RhythmTimer.MODES.SLEEP;
    const isWork = timerMode === window.RhythmTimer.MODES.WORK;
    if (timerModeSleepBtn) timerModeSleepBtn.setAttribute('aria-pressed', String(!isWork));
    if (timerModeWorkBtn) timerModeWorkBtn.setAttribute('aria-pressed', String(isWork));
    if (timerWorkMessageRow) timerWorkMessageRow.hidden = !isWork;
    renderTimer(sleepTimer.remainingMs);
}

function renderTimer(remainingMs, idleStatus = 'No timer running') {
    const active = sleepTimer.active;
    const waiting = sleepTimer.waitingForTrackEnd;
    const activeWork = active && sleepTimer.mode === window.RhythmTimer.MODES.WORK;
    const message = waiting
        ? 'Waiting for the current track to finish'
        : active
            ? (activeWork ? 'Work timer remaining' : 'Time remaining')
            : idleStatus;
    if (timerStatusEl.textContent !== message) timerStatusEl.textContent = message;
    timerReadoutEl.hidden = !active || waiting;
    timerProgressEl.hidden = !active || waiting;
    timerCancelBtn.hidden = !active;
    if (timerMinus5Btn) timerMinus5Btn.hidden = !active || waiting;
    if (timerPlus5Btn) timerPlus5Btn.hidden = !active || waiting;

    const isWorkMode = timerMode === window.RhythmTimer.MODES.WORK;
    const action = active
        ? (isWorkMode ? 'Restart work timer' : 'Restart timer')
        : (isWorkMode ? 'Start work timer' : 'Start timer');
    if (timerStartBtn.textContent !== action) timerStartBtn.textContent = action;

    if (active && !waiting) {
        const countdown = window.RhythmTimer.formatRemaining(remainingMs);
        if (timerReadoutEl.textContent !== countdown) timerReadoutEl.textContent = countdown;
        timerProgressEl.max = sleepTimer.totalMs;
        timerProgressEl.value = sleepTimer.totalMs - remainingMs;
        if (timerIndicatorBtn) {
            const pillText = `${activeWork ? 'Work' : 'Timer'} ${countdown}`;
            if (timerIndicatorBtn.textContent !== pillText) timerIndicatorBtn.textContent = pillText;
            timerIndicatorBtn.classList.toggle('is-work', activeWork);
            timerIndicatorBtn.hidden = false;
        }
    } else if (timerIndicatorBtn) {
        if (waiting) {
            timerIndicatorBtn.textContent = 'Ending track';
            timerIndicatorBtn.classList.toggle('is-work', activeWork);
            timerIndicatorBtn.hidden = false;
        } else {
            timerIndicatorBtn.hidden = true;
        }
    }

    if (timerWasWaiting !== waiting) {
        timerWasWaiting = waiting;
        updateNextTrackHint();
    }
}

function updateWorkSnoozeUI() {
    if (workTimerSnoozeValueEl) workTimerSnoozeValueEl.textContent = `${workSnoozeMinutes} min`;
    if (workTimerSnoozeBtn) workTimerSnoozeBtn.textContent = `Snooze ${workSnoozeMinutes} min`;
    if (workTimerSnoozeMinusBtn) workTimerSnoozeMinusBtn.disabled = workSnoozeMinutes <= 5;
    if (workTimerSnoozePlusBtn) workTimerSnoozePlusBtn.disabled = workSnoozeMinutes >= 60;
}

function updateWorkMuteUI() {
    if (!workTimerMuteBtn) return;
    workTimerMuteBtn.textContent = workAlarm.muted ? 'Unmute alarm' : 'Mute alarm';
    workTimerMuteBtn.setAttribute('aria-pressed', String(workAlarm.muted));
    workTimerMuteBtn.classList.toggle('active', workAlarm.muted);
}

function openWorkTimerModal(message) {
    workSnoozeMinutes = 5;
    if (workTimerMessageEl) {
        workTimerMessageEl.textContent = message || window.RhythmTimer.DEFAULT_WORK_MESSAGE;
    }
    updateWorkSnoozeUI();
    workAlarm.start();
    updateWorkMuteUI();
    if (workTimerModal) {
        workTimerModal.classList.remove('hidden');
        workTimerDismissBtn?.focus();
    }
}

function closeWorkTimerModal() {
    workAlarm.stop();
    updateWorkMuteUI();
    if (workTimerModal) workTimerModal.classList.add('hidden');
}

function onTimerFinished(reason, meta = {}) {
    // Invalidate automatic playback that is still being prepared.
    playRequest++;
    if (meta.mode === window.RhythmTimer.MODES.WORK) {
        const reminder = meta.message || window.RhythmTimer.DEFAULT_WORK_MESSAGE;
        renderTimer(0, 'Work timer finished.');
        window.api.notify({title: 'Time to work!', body: reminder});
        setPlaylistStatus('Work timer finished. Playback paused.');
        openWorkTimerModal(reminder);
        return;
    }
    renderTimer(0, 'Sleep timer finished.');
    window.api.notify({title: 'Sleep timer finished', body: 'Playback paused.'});
    setPlaylistStatus('Sleep timer finished. Playback paused.');
}

// --- Translation (request #15) --------------------------------------------------

/**
 * Translates the current lyrics and repaints them.
 *
 * Only the text is sent; timestamps stay local, so the synced-scroll logic is untouched
 * and a translated lyric still highlights in time with the music.
 */
function setTranslationStatus(message = '') {
    document.getElementById('settings-translation-status').textContent = message;
    document.getElementById('settings-translate-lyrics').textContent =
        showTranslation ? 'Show original lyrics' : 'Translate current lyrics';
    translateToggleBtn?.classList.toggle('active', showTranslation);
    translateToggleBtn?.setAttribute('aria-pressed', String(showTranslation));
}

function resetTranslation(message) {
    translationRequest++;
    showTranslation = false;
    translatedLines = null;
    lyricsContainer.classList.remove('rtl');
    setTranslationStatus(message);
}

let translationConfigWrite = Promise.resolve();

async function toggleTranslation() {
    if (showTranslation) {
        resetTranslation('Showing original lyrics.');
        displayLyrics(lyrics, audio.ticket);
        return;
    }
    if (!rawLyricsText || !lyrics.lines.length) {
        setTranslationStatus('Load a track with lyrics to translate them.');
        return;
    }

    const request = ++translationRequest;
    const ticket = audio.ticket;
    const targetLanguage = translationLanguage;
    const sourceLines = lyrics.lines.map(line => typeof line === 'string' ? line : line.text);
    showTranslation = true;
    setTranslationStatus('Translating…');
    try {
        await translationConfigWrite;
        if (ticket !== audio.ticket || request !== translationRequest) return;
        const result = await window.api.translateLyrics({
            songKey: getSongIdentifier(),
            lines: sourceLines,
            targetLanguage,
        });
        if (ticket !== audio.ticket || request !== translationRequest) return;
        if (!result.ok) throw new Error(result.reason);

        translatedLines = result.lines;
        lyricsContainer.classList.toggle('rtl', Boolean(result.rtl));
        const merged = lyrics.isSynced
            ? {isSynced: true, lines: lyrics.lines.map((line, i) => ({
                time: line.time, text: translatedLines[i] || line.text,
            }))}
            : {isSynced: false, lines: translatedLines};
        displayLyrics(merged, ticket);
        setTranslationStatus(result.cached ? 'Showing cached translation.' : 'Showing translated lyrics.');
    } catch (error) {
        if (ticket !== audio.ticket || request !== translationRequest) return;
        const message = 'Translation failed: ' + error.message;
        resetTranslation(message);
        showToast(message);
    }
}

// --- Playlist Panel & Library Search (requests #16, #17) ------------------------

/** Brief transient message under the results list. */
function setPlaylistStatus(message) {
    const detailStatus = document.getElementById('playlist-options-status');
    if (detailStatus) detailStatus.textContent = message || '';

    if (playlistStatus) playlistStatus.textContent = message || '';
}

function updatePlaylistBrowseHeading() {
    const remote = room.connected && !room.isHost;
    const label = document.getElementById('playlist-view-label');
    if (label) label.textContent = remote ? 'Shared queue' : activeLibraryView === 'named'
        ? selectedPlaylistName() : activeLibraryView === 'queue' ? 'Current queue'
            : LIBRARY_VIEWS.find(view => view.id === activeLibraryView)?.label || 'Songs';
    const hint = document.getElementById('playlist-reorder-hint');
    if (hint) hint.hidden = remote || activeLibraryView !== 'queue' || browseControlsActive();
    const toggle = document.getElementById('playlist-browse-toggle');
    if (toggle) {
        toggle.hidden = remote;
        toggle.classList.toggle('active', browseControlsActive());
        toggle.title = browseControlsActive() ? 'Browse and sort — filters or search active' : 'Browse and sort';
    }
    if (remote) {
        const panel = document.getElementById('playlist-browse-panel');
        if (panel) panel.hidden = true;
        toggle?.setAttribute('aria-expanded', 'false');
    }
}

function togglePlaylistPanel(force) {
    isPlaylistVisible = force === undefined ? !isPlaylistVisible : Boolean(force);
    playlistPanel.classList.toggle('show', isPlaylistVisible);
    if (togglePlaylistLabel) {
        togglePlaylistLabel.textContent = 'Playlist';
        document.getElementById('toggle-playlist-btn').setAttribute('aria-checked', String(isPlaylistVisible));
        document.getElementById('toggle-playlist-btn').setAttribute('role', 'menuitemcheckbox');
    }
    if (isPlaylistVisible) {
        renderLibraryViewChips();
        renderActiveLibraryView();
        // Deferred so the CSS transition has started before focus scrolls the panel.
        setTimeout(() => librarySearchInput?.focus(), 60);
    }
}

/**
 * Builds one row. Rows are plain buttons rather than a list + delegation because each
 * needs its own secondary actions, and the counts here are small.
 */
// --- Queue manipulation --------------------------------------------------------
//
// Three insert positions, because "add to queue" alone is not enough: you want a
// track next without losing what you queued, or you want it at the very front.
// Both lists are kept in step -- `playlist` is what plays, `originalPlaylist` is
// the pre-shuffle order that un-shuffling restores -- or the queue would silently
// revert the moment shuffle was toggled.

const QUEUE_POSITIONS = {
    NEXT: 'next',
    END: 'end',
    FIRST: 'first',
};

function enqueueFiles(files, repeatCurrent = false) {
    // Reverse insertion at "next" keeps a multi-file selection in its given order.
    for (const file of [...files].reverse()) enqueue(file, QUEUE_POSITIONS.NEXT, repeatCurrent);
}

function applyLyricsInteraction() {
    containerEl.classList.toggle('manual-scroll-enabled', isManualScrollEnabled);
    const selection = document.getElementById('settings-lyrics-selection');
    const autoScroll = document.getElementById('settings-lyrics-autoscroll');
    selection.checked = lyricsSelectable;
    autoScroll.checked = !isManualScrollEnabled;
    lyricsContainer.classList.toggle('lyrics-selectable', lyricsSelectable);
    lyricsContainer.classList.toggle('lyrics-manual-scroll', isManualScrollEnabled);
    const button = document.getElementById('toggle-lyrics-selection-btn');
    button.textContent = 'Text selection';
    button.setAttribute('role', 'menuitemcheckbox');
    button.setAttribute('aria-pressed', String(lyricsSelectable));
    if (isManualScrollEnabled && !lyrics.isSynced && lyricsContainer.firstChild) {
        lyricsContainer.firstChild.style.transform = '';
    }
    updateLyricsDropdownMenu();
}

function enqueue(filePath, position = QUEUE_POSITIONS.END, repeatCurrent = false) {
    if (!filePath) return;

    // A track already queued is moved rather than duplicated: two copies of the
    // same file in a queue is almost never what anyone meant.
    const existing = repeatCurrent
        ? playlist.findIndex((path, index) => path === filePath && index !== currentIndex)
        : playlist.indexOf(filePath);
    if (existing !== -1 && existing === currentIndex) return;
    if (existing !== -1 && existing !== currentIndex) {
        playlist.splice(existing, 1);
        if (existing < currentIndex) currentIndex--;
    }

    let index;
    if (position === QUEUE_POSITIONS.FIRST) {
        index = 0;
    } else if (position === QUEUE_POSITIONS.NEXT) {
        index = playlist.length ? currentIndex + 1 : 0;
    } else {
        index = playlist.length;
    }

    playlist.splice(index, 0, filePath);
    if (index <= currentIndex && playlist.length > 1) currentIndex++;

    originalPlaylist = [...playlist];

    // What plays after this track may have changed, so what should be buffered has
    // changed with it.
    updateNextTrackHint();
    savePlaybackState();
    publishRoomLibrary();
    if (isPlaylistVisible) renderActiveLibraryView();

    showToast({
        [QUEUE_POSITIONS.FIRST]: 'Moved to the top of the queue',
        [QUEUE_POSITIONS.NEXT]: 'Playing next',
        [QUEUE_POSITIONS.END]: 'Added to the queue',
    }[position]);
}

function queueActionItems(place) {
    return [
        {icon:'next', title:'Play next', position:QUEUE_POSITIONS.NEXT},
        {icon:'up', title:'Add to top of queue', position:QUEUE_POSITIONS.FIRST},
        {icon:'plus', title:'Add to end of queue', position:QUEUE_POSITIONS.END},
    ].map(action => ({...action, onClick: () => place(action.position)}));
}

function queueActions(filePath) {
    return queueActionItems(position => enqueue(filePath, position));
}

const failedPlaylistTracks=new Map();
let fileStatusTimer;
function paintTrackAvailability(row,reason){
    row.classList.toggle('unavailable',Boolean(reason));
    row.title=reason?`${reason} — skipped; remove this track or restore the file`:'';
    let label=row.querySelector('.playlist-unavailable-label');
    if(reason&&!label){label=document.createElement('span');label.className='playlist-unavailable-label';row.querySelector('.playlist-row-main').append(label);}
    if(label){if(reason)label.textContent=`${reason} · skipped`;else label.remove();}
}
function markPlaylistTrackFailed(filePath,reason='Cannot open file'){
    if(!filePath)return;
    failedPlaylistTracks.set(filePath,reason);
    playlistResults.querySelectorAll('[data-file-path]').forEach(row=>{
        if(row.dataset.filePath===filePath)paintTrackAvailability(row,reason);
    });
}
async function refreshPlaylistFileStatus(){
    const rows=[...playlistResults.querySelectorAll('[data-file-path]')];
    const files=[...new Set(rows.map(row=>row.dataset.filePath))];
    for(let index=0;index<files.length;index+=250){
        const statuses=await window.api.playlistFileStatus(files.slice(index,index+250));
        for(const status of statuses){
            for(const row of rows){
                if(!row.isConnected||row.dataset.filePath!==status.filePath)continue;
                const failed=failedPlaylistTracks.get(status.filePath);
                paintTrackAvailability(row,!status.available?'File missing or unreadable':failed);
            }
        }
    }
}
function makeRow({title, subtitle, badge, active, filePath, missing, durationSeconds, onPlay, actions = []}) {
    const row = document.createElement('div');
    row.className = 'playlist-row' + (active ? ' active' : '');

    const main = document.createElement('button');
    main.className = 'playlist-row-main';
    main.addEventListener('click', onPlay);

    const titleEl2 = document.createElement('span');
    titleEl2.className = 'playlist-row-title';
    titleEl2.textContent = title;
    main.title = [title, subtitle].filter(Boolean).join(' · ');
    main.setAttribute('aria-label', `Play ${title}`);
    main.appendChild(titleEl2);

    if (subtitle) {
        const sub = document.createElement('span');
        sub.className = 'playlist-row-subtitle';
        sub.textContent = subtitle;
        main.appendChild(sub);
    }
    row.appendChild(main);
    if(filePath){
        row.dataset.filePath=filePath;
        paintTrackAvailability(row,failedPlaylistTracks.get(filePath)||(missing?'File missing or unreadable':null));
        clearTimeout(fileStatusTimer);
        fileStatusTimer=setTimeout(()=>refreshPlaylistFileStatus().catch(console.warn),80);
    }

    if (badge) {
        const badgeEl = document.createElement('span');
        badgeEl.className = 'playlist-row-badge';
        badgeEl.textContent = badge;
        row.appendChild(badgeEl);
    }

    paintPlaylistDuration(row, durationSeconds);

    const edit = filePath && !/^https?:/i.test(filePath)
        ? {icon:'edit', title:'Edit tags', onClick: () => openTagsEditor(filePath)} : null;
    const queueButtons = actions.filter(action => action.position);
    const otherActions = actions.filter(action => !action.position);
    const rowActions = [...queueButtons];
    if (edit) rowActions.push(edit);

    const showActions = async (trigger, items, point) => {
        if (isLocked) return;
        const index = await window.DockPopups.popup(trigger, items.map(action =>
            action ? {label:action.title} : {type:'separator'}), point);
        if (!isLocked && row.isConnected && Number.isInteger(index)) items[index]?.onClick();
    };
    const trackActions = [...(edit ? [edit] : []), ...otherActions];
    const contextActions = [
        ...queueButtons,
        ...(queueButtons.length && trackActions.length ? [null] : []),
        ...trackActions,
    ];
    if (otherActions.length) {
        rowActions.push({
            icon:'menu', title:'More song actions', onClick: trigger => showActions(trigger, otherActions),
        });
    }
    if (contextActions.length) {
        row.addEventListener('contextmenu', event => {
            event.preventDefault();
            const point = event.clientX || event.clientY ? {x:event.clientX, y:event.clientY} : undefined;
            showActions(main, contextActions, point);
        });
    }
    for (const action of rowActions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'playlist-row-action';
        button.title = action.title;
        button.setAttribute('aria-label', action.title);
        if (action.position) button.dataset.queuePosition = action.position;
        if (action.icon) button.appendChild(window.DockIcons.create(action.icon));
        if (action.label) button.appendChild(document.createTextNode(action.label));
        button.addEventListener('click', event => {
            event.stopPropagation();
            if (!isLocked) action.onClick(button);
        });
        row.appendChild(button);
    }

    return row;
}

function paintPlaylistDuration(row, seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    let duration = row.querySelector('.playlist-row-duration');
    if (!duration) {
        duration = document.createElement('span');
        duration.className = 'playlist-row-duration';
        row.insertBefore(duration, row.querySelector('.playlist-row-action'));
    }
    duration.textContent = formatTime(seconds);
    duration.setAttribute('aria-label', `Duration ${formatTime(seconds)}`);
}

// Only hydrate rendered rows. Virtualization and queue indices keep
// their existing behavior, and stale rows are never updated after navigation.
async function hydratePlaylistRows(rows) {
    if (!rows.length) return;
    try {
        const details = new Map((await window.api.libraryTrackDetails(rows.map(row => row.dataset.filePath)))
            .map(track => [track.filePath, track]));
        for (const row of rows) {
            if (!row.isConnected) continue;
            const track = details.get(row.dataset.filePath);
            if (!track) continue;
            const main = row.querySelector('.playlist-row-main');
            if (track.title) {
                main.querySelector('.playlist-row-title').textContent = track.title;
                main.setAttribute('aria-label', `Play ${track.title}`);
            }
            const subtitle = [track.artist, track.album].filter(Boolean).join(' · ');
            if (subtitle) {
                let sub = main.querySelector('.playlist-row-subtitle');
                if (!sub) { sub = document.createElement('span'); sub.className = 'playlist-row-subtitle'; main.append(sub); }
                sub.textContent = subtitle;
            }
            main.title = [track.title || track.basename, subtitle].filter(Boolean).join(' · ');
            paintPlaylistDuration(row, track.durationSeconds);
        }
    } catch (error) { console.warn('Could not load playlist display details', error); }
}

/** Shows the current queue, with the playing track highlighted. */
let lastQueueWindowStart=-1;
function renderQueue() {
    if (!playlistResults) return;
    if (browseControlsActive()) { renderBrowseView('queue'); return; }
    const scroll=playlistResults.scrollTop;
    playlistResults.innerHTML = '';

    if (playlist.length === 0) {
        setPlaylistStatus('Queue is empty. Open a file or folder to begin.');
        return;
    }

    setPlaylistStatus(`${playlist.length} track${playlist.length === 1 ? '' : 's'} in queue`);

    const virtual=playlist.length>100;
    const start=virtual?Math.max(0,Math.floor(scroll/44)-5):0;
    lastQueueWindowStart=start;
    const end=virtual?Math.min(playlist.length,start+40):playlist.length;
    if(virtual){const top=document.createElement('div');top.style.height=start*44+'px';playlistResults.append(top);}
    playlist.slice(start,end).forEach((filePath, relativeIndex) => {
        const index=start+relativeIndex;
        const name = filePath.split(/[\\/]/).pop();
        const row = makeRow({
            filePath,
            title: name,
            active: index === currentIndex,
            onPlay: () => playTrack(index),
            actions: [
                ...queueActions(filePath),
                ...(index > 0 ? [{icon: 'up', title: 'Move up', onClick: () => moveQueueItem(index, index - 1)}] : []),
                ...(index < playlist.length - 1 ? [{icon: 'down', title: 'Move down', onClick: () => moveQueueItem(index, index + 1)}] : []),
                {icon: 'close', title: 'Remove from queue', onClick: () => removeFromQueue(index)},
            ],
        });
        row.draggable = true;
        const grip = document.createElement('span');
        grip.className = 'playlist-row-grip';
        grip.setAttribute('aria-hidden', 'true');
        grip.append(window.DockIcons.create('grip'));
        row.prepend(grip);
        if(virtual){row.style.height='44px';row.style.flexShrink='0';row.style.margin='0';}
        row.dataset.queueIndex = index;
        row.addEventListener('dragstart', event => {
            if(isLocked){event.preventDefault();return;}
            event.dataTransfer.setData('application/x-rhythm-queue',String(index));
            event.dataTransfer.effectAllowed='move';
        });
        row.addEventListener('dragover',event=>{
            if(event.dataTransfer.types.includes('application/x-rhythm-queue'))event.preventDefault();
        });
        row.addEventListener('drop',event=>{
            if(!event.dataTransfer.types.includes('application/x-rhythm-queue')||isLocked)return;
            event.preventDefault();event.stopPropagation();
            moveQueueItem(Number(event.dataTransfer.getData('application/x-rhythm-queue')),index);
        });
        playlistResults.appendChild(row);
    });
    if(virtual){const bottom=document.createElement('div');bottom.style.height=(playlist.length-end)*44+'px';playlistResults.append(bottom);}
    playlistResults.scrollTop=scroll;
    hydratePlaylistRows(Array.from(playlistResults.querySelectorAll('.playlist-row')));
}
playlistResults?.addEventListener('scroll',()=>{
    if(playlist.length>100&&activeLibraryView==='queue'&&!browseControlsActive()&&(!room.connected||room.isHost)&&
        Math.max(0,Math.floor(playlistResults.scrollTop/44)-5)!==lastQueueWindowStart)renderQueue();
});

/**
 * Removes one entry from the queue, keeping `currentIndex` pointing at the same track.
 * Getting this wrong silently shifts playback onto a neighbouring song.
 */
function removeFromQueue(index) {
    if (!Number.isInteger(index) || index < 0 || index >= playlist.length) return;
    const removedPath = playlist[index];
    playlist.splice(index, 1);

    const originalIndex = originalPlaylist.indexOf(removedPath);
    if (originalIndex > -1) originalPlaylist.splice(originalIndex, 1);

    if (index < currentIndex) {
        currentIndex--;
    } else if (index === currentIndex) {
        // The playing track was removed. Stay on the same slot, which is now the
        // following track, and start it.
        currentIndex = Math.min(currentIndex, playlist.length - 1);
        if (playlist.length > 0) playTrack(currentIndex); else audio.unload();
    }

    renderQueue();
    savePlaybackState();
    updateNextTrackHint();
    publishRoomLibrary();
    publishRoomState();
}

/** Reorder while preserving the identity of the currently playing track. */
function moveQueueItem(from, to) {
    if (![from, to].every((index) => Number.isInteger(index) && index >= 0 && index < playlist.length)) return;
    if (from === to) return;
    const playingPath = playlist[currentIndex];
    const [item] = playlist.splice(from, 1);
    playlist.splice(to, 0, item);
    currentIndex = playingPath ? playlist.indexOf(playingPath) : -1;
    originalPlaylist = [...playlist];
    updateNextTrackHint();
    renderQueue();
    savePlaybackState();
    publishRoomLibrary();
    publishRoomState();
}

// --- Shortcuts guide -------------------------------------------------------------
//
// Nearly every control in the app has a keyboard equivalent and none of them were
// written down anywhere, which meant they effectively did not exist. Generated
// from a table rather than hand-written markup so a new shortcut is one line.

const SHORTCUT_GROUPS = [
    {title: 'Playback', items: [
        ['Play or pause', 'Space'],
        ['Seek backward or forward 5 seconds', '←', '→'],
        ['Previous or next track', 'Shift + ←', 'Shift + →'],
        ['Volume up or down', '↑', '↓'],
        ['Mute or unmute', 'M'],
        ['Toggle shuffle', 'S'],
        ['Cycle repeat mode', 'R'],
        ['Like or unlike current track', 'L'],
        ['A-B repeat section', 'B'],
        ['Slower or faster', '[', ']'],
        ['Normal speed', '\\'],
    ]},
    {title: 'Navigation & search', items: [
        ['Quick search or play file/folder path', '/', 'Ctrl/Cmd + P'],
        ['Player tab', '1', 'Ctrl/Cmd + 1'],
        ['Playlist / Library tab', '2', 'Ctrl/Cmd + 2'],
        ['Settings tab', '3', 'Ctrl/Cmd + 3'],
        ['Next or previous tab', 'Ctrl + Tab', 'Ctrl + Shift + Tab'],
        ['Open Equalizer', 'Q'],
        ['Open Sleep & work timer', 'T'],
        ['Open folder / Open file', 'O', 'Ctrl/Cmd + O'],
    ]},
    {title: 'Lyrics', items: [
        ['Toggle full-screen lyrics', 'F'],
        ['Open the lyrics editor', 'E'],
        ['Tap the current line in sync mode', 'Space', 'Enter'],
        ['Undo a tap in sync mode', 'Backspace'],
        ['Play or pause in sync mode', 'P'],
        ['Seek back 3 seconds in sync mode', '←'],
    ]},
    {title: 'Window & tools', items: [
        ['Lock or unlock controls', 'Ctrl/Cmd + L'],
        ['Open tools', 'Ctrl/Cmd + K'],
        ['Open Practice', 'Ctrl/Cmd + Shift + B'],
        ['Toggle full screen', 'F11'],
        ['Back or close the current view', 'Esc'],
    ]},
    {title: 'Mouse', pointer: true, items: [
        ['Adjust volume', 'Scroll over artwork or volume'],
        ['Adjust volume in smaller steps', 'Shift + scroll over artwork or volume'],
        ['Seek through the track', 'Scroll over the progress bar'],
        ['Change playback speed', 'Scroll over the speed control'],
        ['Switch between remaining and total time', 'Click the time display'],
        ['Open tracks or folders', 'Drag files or folders onto the player'],
    ]},
];

const SYSTEM_SHORTCUTS = {
    playPause: 'Play or pause', next: 'Next track', previous: 'Previous track',
    showWindow: 'Wake & focus app', hideWindow: 'Hide window', toggleWindow: 'Show or hide window',
    toggleEdgeDock: 'Toggle edge dock', quickSearch: 'Wake & open quick search',
};

function renderShortcutGroup(host, {title, items, pointer}) {
    const group = document.createElement('section');
    group.className = 'shortcut-card';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const list = document.createElement('dl');
    for (const [description, ...bindings] of items) {
        const row = document.createElement('div');
        row.className = 'shortcut-row';
        const label = document.createElement('dt');
        label.textContent = description;
        const keys = document.createElement('dd');
        keys.className = 'shortcut-bindings';
        for (const [index, binding] of bindings.entries()) {
            if (index) keys.append(' or ');
            if (pointer) {
                keys.append(binding);
                continue;
            }
            for (const [partIndex, part] of binding.split(' + ').entries()) {
                if (partIndex) keys.append(' + ');
                const key = document.createElement('kbd');
                key.className = 'shortcut-key';
                key.textContent = part;
                keys.appendChild(key);
            }
        }
        row.append(label, keys);
        list.appendChild(row);
    }
    group.append(heading, list);
    host.appendChild(group);
}

async function initShortcutsPanel() {
    const host = document.getElementById('shortcuts-list');
    if (!host || host.childElementCount) return;
    SHORTCUT_GROUPS.forEach(group => renderShortcutGroup(host, group));
    const status = document.getElementById('shortcut-status');
    try {
        const bindings = await window.api.getShortcuts();
        const modifier = navigator.userAgent.includes('Macintosh') ? 'Cmd' : 'Ctrl';
        const labels = {MediaPlayPause: 'Media Play/Pause', MediaNextTrack: 'Media Next', MediaPreviousTrack: 'Media Previous'};
        const items = Object.entries(SYSTEM_SHORTCUTS).map(([action, description]) => {
            const binding = bindings[action];
            return [description, labels[binding] || binding?.replace(/CommandOrControl|CmdOrCtrl/g, modifier)
                .split('+').join(' + ') || 'Unassigned'];
        });
        renderShortcutGroup(host, {title: 'System-wide', items});
    } catch (error) {
        status.textContent = 'Could not load system shortcuts: ' + error.message;
    }
}

// --- Library views ---------------------------------------------------------------
//
// The Library tab only ever showed the current queue, so everything the app knew
// about -- liked songs, what was played recently, what gets played most -- was
// unreachable. These are the lists Phase 7's database made possible; the chips
// switch between them, and search still overrides whichever is selected.

let activeLibraryView = 'queue';
let namedPlaylistId = null;
let browseRevision = 0;

function browseControlsActive() {
    return Boolean(librarySearchInput?.value.trim() || document.getElementById('playlist-filter')?.value !== 'all' ||
        document.getElementById('playlist-sort')?.value !== 'original');
}

function filterAndSortTracks(rows) {
    const query = librarySearchInput.value.trim().toLocaleLowerCase();
    const filter = document.getElementById('playlist-filter').value;
    const sort = document.getElementById('playlist-sort').value;
    const liked = new Set(favoritesPlaylist);
    const result = rows.filter(row => {
        const text = [row.title,row.artist,row.album,row.basename,row.filePath].filter(Boolean).join(' ').toLocaleLowerCase();
        return (!query || text.includes(query)) && (filter !== 'liked' || liked.has(row.filePath)) &&
            (filter !== 'long' || row.durationSeconds >= 300) &&
            (filter !== 'short' || (row.durationSeconds > 0 && row.durationSeconds < 300));
    });
    if (sort !== 'original') result.sort((a,b) => sort.startsWith('duration')
        ? ((a.durationSeconds || 0) - (b.durationSeconds || 0)) * (sort.endsWith('desc') ? -1 : 1)
        : String(a[sort] || a.basename || '').localeCompare(String(b[sort] || b.basename || ''), undefined, {numeric:true,sensitivity:'base'}));
    return result;
}

async function renderBrowseView(view) {
    const revision = ++browseRevision;
    let rows;
    if (view === 'all') {
        const filter = document.getElementById('playlist-filter').value;
        const sort = document.getElementById('playlist-sort').value;
        const options = {rootsOnly:true, query:librarySearchInput.value.trim(), limit:200,
            durationFilter:filter, sort:sort==='original'?'title':sort.replace('-desc',''), desc:sort.endsWith('-desc')};
        if (filter === 'liked') options.filePaths = favoritesPlaylist;
        const result = await window.api.roadmap('catalog', options);
        if (revision !== browseRevision || activeLibraryView !== view) return;
        if (!result.ok) { setPlaylistStatus(result.error || 'Could not load All Songs'); return; }
        rows = result.data.rows;
        playlistResults.replaceChildren();
        setPlaylistStatus(`${result.data.total} songs from music source folders`);
        if (!result.data.total) {
            setPlaylistStatus('No matching songs. Add music source folders in Settings, or clear your filters.');
            const button = document.createElement('button');button.className='settings-button';button.textContent='Music Source Folders';
            button.onclick=()=>setActiveTab('settings');playlistResults.append(button);return;
        }
        const playAll = async (filePath) => {
            const paths=[];
            for(let offset=0;offset<result.data.total;offset+=200){
                const page=await window.api.roadmap('catalog',{...options,offset});
                if(!page.ok)return showToast(page.error || 'Could not load songs');
                paths.push(...page.data.rows.map(row=>row.filePath));
            }
            loadPlaylistAndPlay(paths,Math.max(0,paths.indexOf(filePath)),{playlistName:'All Songs'});
        };
        const append = page => page.forEach(row=>playlistResults.append(makeRow({filePath:row.filePath,missing:row.missing,durationSeconds:row.durationSeconds,title:row.title||row.basename,
            subtitle:row.artist,onPlay:()=>playAll(row.filePath),actions:queueActions(row.filePath)})));
        append(rows);
        if(rows.length<result.data.total){
            let offset=rows.length;
            const more=document.createElement('button');more.className='settings-button';more.textContent='Load More Songs';
            more.onclick=async()=>{more.disabled=true;try{
                const page=await window.api.roadmap('catalog',{...options,offset});
                if(revision!==browseRevision||activeLibraryView!==view)return;
                if(!page.ok)return showToast(page.error||'Could not load songs');
                more.remove();append(page.data.rows);offset+=page.data.rows.length;
                if(offset<page.data.total)playlistResults.append(more);
            }finally{more.disabled=false;}};
            playlistResults.append(more);
        }
        return;
    }
    if (view === 'named') rows = namedPlaylistId ? await window.api.playlistTracks(namedPlaylistId) : [];
    else if (view === 'queue' || view === 'liked') {
        const paths = view === 'queue' ? [...playlist] : [...favoritesPlaylist];
        const details = new Map((await window.api.libraryTrackDetails(paths)).map(row=>[row.filePath,row]));
        rows=paths.map((filePath,index)=>({...details.get(filePath),filePath,queueIndex:index,
            basename:details.get(filePath)?.basename || filePath.split(/[\\/]/).pop()}));
    } else if (view === 'for-you') rows = await window.api.libraryRecommendations({filePath:currentSongData?.filePath,liked:favoritesPlaylist,limit:100});
    else rows = await window.api.libraryView(view,10000);
    if(revision!==browseRevision||activeLibraryView!==view)return;
    if(view==='named'&&rows?.length){
        const details=new Map((await window.api.libraryTrackDetails(rows.map(row=>row.filePath))).map(row=>[row.filePath,row]));
        rows=rows.map(row=>({...row,...details.get(row.filePath)}));
    }
    if(revision!==browseRevision||activeLibraryView!==view)return;
    rows=filterAndSortTracks(rows || []);
    playlistResults.replaceChildren();
    setPlaylistStatus(`${rows.length} matching tracks${view==='named'?' in this playlist':''}`);
    const playable=rows.filter(row=>!row.missing).map(row=>row.filePath);
    let shown=0;
    const more=document.createElement('button');more.className='settings-button';more.textContent='Load More Tracks';
    const append=()=>{
        more.remove();
        for(const row of rows.slice(shown,shown+200))playlistResults.append(makeRow({
            filePath:row.filePath,missing:row.missing,
            durationSeconds:row.durationSeconds,
            title:row.title||row.basename||row.filePath,subtitle:row.artist|| (row.missing?'File is missing':''),
            active:row.filePath===playlist[currentIndex],onPlay:()=>view==='queue'?playTrack(row.queueIndex):
                !row.missing&&loadPlaylistAndPlay(playable,playable.indexOf(row.filePath),{playlistName:view==='named'?selectedPlaylistName():view==='liked'?'Liked Songs':LIBRARY_VIEWS.find(item=>item.id===view)?.label||'Queue'}),
            actions:[...queueActions(row.filePath),...(view==='named'?[{icon: 'close',title:'Remove from this playlist',onClick:async()=>{
                await window.api.playlistRemove(namedPlaylistId,row.filePath);await refreshNamedPlaylists();renderActiveLibraryView();
            }}]:view==='queue'?[{icon: 'close',title:'Remove from queue',onClick:()=>removeFromQueue(row.queueIndex)}]:[])],
        }));
        shown+=200;if(shown<rows.length)playlistResults.append(more);
    };
    more.onclick=append;append();
}

const LIBRARY_VIEWS = [
    {id: 'queue',           label: 'Queue'},
    {id: 'all',             label: 'All Songs'},
    {id: 'liked',           label: 'Liked'},
    {id: 'recently-played', label: 'Recent'},
    {id: 'most-played',     label: 'Most Played'},
    {id: 'recently-added',  label: 'Added'},
    {id: 'for-you',         label: 'For You'},
];

function renderLibraryViewChips() {
    const bar = document.getElementById('library-view-chips');
    if (!bar) return;
    bar.classList.toggle('hidden', room.connected && !room.isHost);
    if (room.connected && !room.isHost) return;

    if (bar.childElementCount === 0) {
        for (const view of LIBRARY_VIEWS.slice(0, 3)) {
            const chip = document.createElement('button');
            chip.className = 'chip';
            chip.dataset.view = view.id;
            chip.textContent = view.label;
            chip.addEventListener('click', () => setLibraryView(view.id));
            bar.appendChild(chip);
        }
        const more = document.createElement('select');
        more.id = 'library-more-views';
        more.className = 'settings-select';
        more.setAttribute('aria-label', 'More library views');
        more.add(new Option('More', ''));
        for (const view of LIBRARY_VIEWS.slice(3)) more.add(new Option(view.label, view.id));
        more.addEventListener('change', () => { if (more.value) setLibraryView(more.value); });
        bar.append(more);
    }

    bar.querySelectorAll('.chip').forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.view === activeLibraryView);
        chip.setAttribute('aria-pressed', String(chip.dataset.view === activeLibraryView));
    });
    const more = document.getElementById('library-more-views');
    if (more) more.value = LIBRARY_VIEWS.slice(3).some(view => view.id === activeLibraryView) ? activeLibraryView : '';
}

function setLibraryView(view) {
    activeLibraryView = view;
    updatePlaylistOptionsState();
    renderLibraryViewChips();

    // Switching view is an explicit choice; a stale search term would silently
    // override it and look like the chip did nothing.
    if (librarySearchInput) librarySearchInput.value = '';

    renderActiveLibraryView();
}

/** Draws whichever view is selected. */
async function renderActiveLibraryView() {
    if (!playlistResults) return;
    ++browseRevision;
    updatePlaylistBrowseHeading();
    document.querySelector('.playlist-browse-controls').hidden = room.connected && !room.isHost;

    if (room.connected && !room.isHost) {
        renderRemoteQueue();
        return;
    }

    if (activeLibraryView === 'all' || browseControlsActive()) {
        await renderBrowseView(activeLibraryView);
        return;
    }

    if (activeLibraryView === 'named') {
        await renderNamedPlaylist();
        return;
    }

    if (activeLibraryView === 'queue') {
        renderQueue();
        return;
    }

    if (activeLibraryView === 'liked') {
        renderLikedSongs();
        return;
    }

    if (activeLibraryView === 'for-you') {
        await renderRecommendations();
        return;
    }

    const rows = await window.api.libraryView(activeLibraryView, 100);
    playlistResults.innerHTML = '';

    if (!rows || rows.length === 0) {
        setPlaylistStatus(
            activeLibraryView === 'recently-added'
                ? 'Nothing yet. Add a folder in Settings.'
                : 'Nothing here yet — play some music first.'
        );
        return;
    }

    setPlaylistStatus(`${rows.length} track${rows.length === 1 ? '' : 's'}`);

    rows.forEach((track, index) => {
        playlistResults.appendChild(makeRow({
            title: track.title || track.basename,
            filePath:track.filePath,missing:track.missing,
            subtitle: track.artist,
            badge: track.playCount > 0 ? `${track.playCount}` : undefined,
            // Playing from a list should queue the whole list, not just the one
            // row -- otherwise playback stops dead after a single track.
            onPlay: () => loadPlaylistAndPlay(rows.map((row) => row.filePath), index,{playlistName:LIBRARY_VIEWS.find(view=>view.id===activeLibraryView)?.label||'Queue'}),
            actions: [...queueActions(track.filePath), {
                icon: 'star', label: String(track.rating || 0), title: 'Increase rating (5 stars, then clear)',
                onClick: async () => {
                    await window.api.librarySetRating(track.filePath, ((track.rating || 0) + 1) % 6);
                    renderActiveLibraryView();
                },
            }],
        }));
    });
}

let recommendationRevision = 0;

async function renderRecommendations(similarOnly = false) {
    const revision = ++recommendationRevision;
    const hidden = await window.api.getStoreValue('hiddenRecommendations') || [];
    const options = {
        filePath: currentSongData?.filePath,
        artist: currentSongData?.artist,
        album: currentSongData?.album,
        genre: currentSongData?.genre,
        mood: document.getElementById('discovery-mood')?.value || '',
        liked: favoritesPlaylist,
        hidden,
        similarOnly,
        limit: 25,
    };
    const [rows, albums] = await Promise.all([
        window.api.libraryRecommendations(options),
        window.api.libraryAlbumRecommendations({...options, limit: 5}),
    ]);
    if (revision !== recommendationRevision || activeLibraryView !== 'for-you' || browseControlsActive() ||
        (room.connected && !room.isHost)) return;
    playlistResults.replaceChildren();
    const controls = document.createElement('div');
    controls.className = 'discovery-actions';
    const similarButton = document.createElement('button');
    similarButton.className = 'settings-button';
    similarButton.textContent = 'Similar to current song';
    similarButton.disabled = !options.filePath;
    similarButton.setAttribute('aria-pressed', String(similarOnly));
    similarButton.onclick = () => renderRecommendations(!similarOnly);
    const onlineButton = document.createElement('button');
    onlineButton.className = 'settings-button';
    onlineButton.textContent = 'Explore online';
    const seed = currentSongData?.artist && currentSongData.artist !== 'Unknown Artist'
        ? currentSongData : rows[0] || currentSongData;
    const seedMood = options.mood || (seed === currentSongData ? songMoodEl.value : seed?.mood);
    onlineButton.disabled = (!seed?.artist || seed.artist === 'Unknown Artist') && !seed?.genre && !seedMood;
    const onlineResults = document.createElement('section');
    onlineResults.setAttribute('aria-label', 'Online discoveries');
    onlineButton.onclick = () => renderOnlineDiscovery(onlineButton, onlineResults, seed, seedMood);
    controls.append(similarButton, onlineButton);
    playlistResults.append(controls, onlineResults);
    if (!rows.length && (similarOnly || !albums.length)) {
        return setPlaylistStatus(similarOnly ? 'No similar songs in your library.' :
            'No suggestions yet. Add a folder or explore online.');
    }
    setPlaylistStatus(similarOnly ? 'Matches by artist, genre or mood.' : 'Suggestions adapt to your listening and feedback.');
    if (!similarOnly && albums.length) {
        const heading = document.createElement('div');
        heading.className = 'playlist-section-heading';
        heading.textContent = 'Albums for you';
        playlistResults.appendChild(heading);
        for (const album of albums) {
            playlistResults.appendChild(makeRow({
                title: album.album,
                subtitle: [album.artist, `${album.tracks.length} songs`, album.reason].filter(Boolean).join(' · '),
                onPlay: () => loadPlaylistAndPlay(album.tracks, 0),
            }));
        }
    }
    if (rows.length) {
        const heading = document.createElement('div');
        heading.className = 'playlist-section-heading';
        heading.textContent = 'Songs for you';
        playlistResults.appendChild(heading);
    }
    const paths = rows.map((row) => row.filePath);
    rows.forEach((row, index) => playlistResults.appendChild(makeRow({
        filePath:row.filePath,missing:row.missing,
        title: row.title || row.basename,
        subtitle: [row.artist, row.reason].filter(Boolean).join(' · '),
        onPlay: () => loadPlaylistAndPlay(paths, index),
        actions: [...queueActions(row.filePath), {
            icon: 'star', label: String(row.rating || 0), title: 'Increase rating (5 stars, then clear)',
            onClick: async () => {
                await window.api.librarySetRating(row.filePath, ((row.rating || 0) + 1) % 6);
                renderRecommendations(similarOnly);
            },
        }, {
            icon: 'plus', title: 'More like this', onClick: async () => {
                await window.api.libraryPreferenceSet(row.filePath, {feedback: 1});
                renderRecommendations(similarOnly);
            },
        }, {
            icon: 'minus', title: 'Less like this', onClick: async () => {
                await window.api.libraryPreferenceSet(row.filePath, {feedback: -1});
                renderRecommendations(similarOnly);
            },
        }, {
            icon: 'close', title: 'Do not suggest this song', onClick: async () => {
                const next = [...new Set([...hidden, row.filePath])];
                await window.api.setStoreValue('hiddenRecommendations', next);
                renderRecommendations(similarOnly);
            },
        }],
    })));
}

async function renderOnlineDiscovery(button, target, seed, mood) {
    const status = document.createElement('p');
    status.className = 'playlist-section-heading';
    status.setAttribute('role', 'status');
    status.textContent = 'Looking for songs and albums on ListenBrainz…';
    target.replaceChildren(status);
    button.disabled = true;
    try {
        const result = await window.api.onlineDiscovery({
            title: seed?.title, artist: seed?.artist, genre: seed?.genre, mood: mood || seed?.mood,
            liked: favoritesPlaylist,
        });
        if (!target.isConnected) return;
        if (!result.ok) throw new Error(result.error);
        const rows = result.rows;
        status.textContent = rows.length ? 'Online songs · ListenBrainz · opens YouTube search' : 'No online matches for this song or mood.';
        const albums = new Map();
        const discoveryRow = (title, artist, description, extra = '') => makeRow({
            title, subtitle: [artist, description].filter(Boolean).join(' · '),
            onPlay: async () => {
                try {
                    await window.api.openDiscoverySearch([artist, title, extra].filter(Boolean).join(' '));
                } catch (error) {
                    status.textContent = 'Could not open YouTube: ' + error.message;
                }
            },
        });
        for (const row of rows) {
            target.append(discoveryRow(row.title, row.artist, row.reason));
            const albumKey = (row.albumArtist + '|' + row.album).toLowerCase();
            if (row.album && !albums.has(albumKey)) albums.set(albumKey, row);
        }
        if (albums.size) {
            const heading = document.createElement('div');
            heading.className = 'playlist-section-heading';
            heading.textContent = 'Online albums';
            target.append(heading);
            for (const row of [...albums.values()].slice(0, 6)) {
                target.append(discoveryRow(row.album, row.albumArtist, row.reason, 'full album'));
            }
        }
    } catch (error) {
        status.textContent = 'Online discovery unavailable: ' + error.message;
    } finally {
        button.disabled = false;
    }
}

function updatePlaylistOptionsState() {
    const named = activeLibraryView === 'named' && Boolean(namedPlaylistId);
    const selectedActions = document.getElementById('playlist-selected-actions');
    if (selectedActions) selectedActions.hidden = !named;
    for (const id of ['named-playlist-play','named-playlist-add-current','named-playlist-delete','named-playlist-export']) {
        const button = document.getElementById(id);
        if (button) button.disabled = !named;
    }
    const heading = document.getElementById('playlist-options-title');
    if (heading) heading.textContent = named ? selectedPlaylistName() : 'Playlist options';
}

async function refreshNamedPlaylists(selectedId = namedPlaylistId) {
    const select = document.getElementById('named-playlist-select');
    if (!select) return;
    const lists = await window.api.playlistList();
    select.replaceChildren(new Option('Choose a playlist', ''));
    for (const list of lists) select.add(new Option(`${list.name} (${list.trackCount})`, String(list.id)));
    if (selectedId && lists.some((list) => list.id === Number(selectedId))) {
        namedPlaylistId = Number(selectedId);
        select.value = String(selectedId);
    } else {
        namedPlaylistId = null;
    }
    updatePlaylistOptionsState();
}

async function renderNamedPlaylist() {
    if (browseControlsActive()) return renderBrowseView('named');
    if (!namedPlaylistId) {
        playlistResults.replaceChildren();
        setPlaylistStatus('Choose a playlist or create one.');
        return;
    }
    const rows = await window.api.playlistTracks(namedPlaylistId);
    playlistResults.replaceChildren();
    setPlaylistStatus(`${rows.length} song${rows.length === 1 ? '' : 's'} in this playlist`);
    const playable = rows.filter((row) => !row.missing).map((row) => row.filePath);
    for (const row of rows) {
        playlistResults.appendChild(makeRow({
            title: row.title || row.basename || row.filePath.split(/[\\/]/).pop(),
            filePath:row.filePath,missing:row.missing,
            durationSeconds:row.durationSeconds,
            subtitle: row.artist || (row.missing ? 'File is missing' : ''),
            onPlay: () => {
                const index = playable.indexOf(row.filePath);
                if (index >= 0) loadPlaylistAndPlay(playable, index,{playlistName:selectedPlaylistName()});
            },
            actions: [...queueActions(row.filePath), {
                icon: 'close', title: 'Remove from this playlist', onClick: async () => {
                    await window.api.playlistRemove(namedPlaylistId, row.filePath);
                    await refreshNamedPlaylists();
                    renderNamedPlaylist();
                },
            }],
        }));
    }
}

function initNamedPlaylists() {
    document.getElementById('playlist-browse-toggle')?.addEventListener('click', event => {
        const panel = document.getElementById('playlist-browse-panel');
        if (!panel || isLocked) return;
        panel.hidden = !panel.hidden;
        event.currentTarget.setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) document.getElementById('playlist-filter')?.focus();
    });
    document.getElementById('playlist-options-open')?.addEventListener('click', () => {
        updatePlaylistOptionsState();
        setActiveTab('playlist-options');
    });
    document.getElementById('playlist-options-back')?.addEventListener('click', () => setActiveTab('playlist'));

    const select = document.getElementById('named-playlist-select');
    const name = document.getElementById('named-playlist-name');
    refreshNamedPlaylists();
    select?.addEventListener('change', () => {
        namedPlaylistId = Number(select.value) || null;
        updatePlaylistOptionsState();
        setLibraryView(namedPlaylistId ? 'named' : 'queue');
    });
    const create = async (paths) => {
        const result = await window.api.playlistCreate(name.value, paths);
        if (!result.ok) return setPlaylistStatus(result.error);
        name.value = '';
        await refreshNamedPlaylists(result.id);
        setLibraryView('named');
    };
    document.getElementById('named-playlist-create')?.addEventListener('click', () => create([]));
    document.getElementById('named-playlist-save-queue')?.addEventListener('click', () => create([...playlist]));
    document.getElementById('named-playlist-play')?.addEventListener('click', async () => {
        if (!namedPlaylistId) return setPlaylistStatus('Choose a playlist first.');
        const rows = filterAndSortTracks(await window.api.playlistTracks(namedPlaylistId));
        const paths = rows.filter((row) => !row.missing).map((row) => row.filePath);
        if (!paths.length) return setPlaylistStatus('This playlist has no available songs.');
        loadPlaylistAndPlay(paths,0,{playlistName:selectedPlaylistName()});
    });
    document.getElementById('named-playlist-add-current')?.addEventListener('click', async () => {
        if (!namedPlaylistId) return setPlaylistStatus('Choose a playlist first.');
        if (!currentSongData?.filePath) return setPlaylistStatus('Play a song to add it.');
        const added = await window.api.playlistAdd(namedPlaylistId, currentSongData.filePath);
        setPlaylistStatus(added ? 'Song added to playlist.' : 'Song is already in this playlist.');
        await refreshNamedPlaylists();
        if (activeLibraryView === 'named') renderNamedPlaylist();
    });
    document.getElementById('named-playlist-delete')?.addEventListener('click', async () => {
        if (!namedPlaylistId) return setPlaylistStatus('Choose a playlist first.');
        if (!await window.api.playlistDelete(namedPlaylistId)) return;
        await refreshNamedPlaylists(null);
        setLibraryView('queue');
        setPlaylistStatus('Playlist deleted. Songs remain on disk.');
    });
    document.getElementById('named-playlist-import')?.addEventListener('click', async () => {
        const result = await window.api.playlistImportFile();
        if (result.cancelled) return;
        if (!result.ok) return setPlaylistStatus(`Import failed: ${result.error}`);
        await refreshNamedPlaylists(result.id);
        setLibraryView('named');
        setPlaylistStatus(`Imported ${result.count} songs.`);
    });
    document.getElementById('named-playlist-export')?.addEventListener('click', async () => {
        if (!namedPlaylistId) return setPlaylistStatus('Choose a playlist first.');
        const result = await window.api.playlistExportFile(namedPlaylistId);
        if (!result.cancelled) setPlaylistStatus(result.ok
            ? `Exported ${result.count} songs.` : `Export failed: ${result.error}`);
    });
    document.getElementById('add-to-playlist-btn')?.addEventListener('click', async () => {
        setActiveTab('playlist');
        await refreshNamedPlaylists();
        select?.focus();
        setPlaylistStatus('Choose a playlist, then open Playlist options to add this song.');
    });
}

function initRemoteAudio() {
    const input = document.getElementById('remote-audio-url');
    const add = document.getElementById('remote-audio-add');
    const save = document.getElementById('remote-audio-save');
    const play = document.getElementById('remote-audio-play');
    const stream = document.getElementById('remote-audio-stream');
    const cancel = document.getElementById('remote-audio-cancel');
    const openLink = () => {
        setActiveTab('playlist-options');
        input.scrollIntoView({block: 'nearest'});
        input.focus();
    };
    document.getElementById('playlist-open-link')?.addEventListener('click', openLink);
    document.getElementById('file-open-link')?.addEventListener('click', openLink);
    let lastLinkFile = null;
    let activeStream = null;
    let linkBusy = false;
    const setLinkBusy = busy => {
        linkBusy = busy;
        add.disabled = play.disabled = stream.disabled = input.disabled = busy;
        cancel.disabled = !busy;
    };
    const importLink = async mode => {
        if (linkBusy) return;
        const url = input.value.trim();
        if (!url) return setPlaylistStatus('Paste a supported song or playlist link.');
        setLinkBusy(true);
        setPlaylistStatus(mode === 'stream' ? 'Resolving the audio stream…' : 'Downloading audio to the temporary cache…');
        try {
            if (mode === 'stream') {
                const result = await window.api.remoteAudioStream(url);
                if (!result.ok) throw new Error(result.error);
                window.roadmapTools.playRadio({url:result.url,title:result.title,link:true});
                activeStream = {page:url, media:result.url};
                setActiveTab('player');
                input.value = '';
                return;
            }
            const result = await window.api.remoteAudioAdd(url);
            if (!result.ok) throw new Error(result.error);
            lastLinkFile = result.files[0];
            const position = document.getElementById('remote-audio-position').value;
            if (mode === 'play') {
                await loadPlaylistAndPlay(result.files, 0, {forcePlay:true});
                setActiveTab('player');
            } else {
                const files = position === 'end' ? result.files : [...result.files].reverse();
                for (const filePath of files) enqueue(filePath, position);
            }
            input.value = '';
            setPlaylistStatus(`${result.files.length} track(s) ${mode === 'play' ? 'ready to play' : 'added to the queue'}.`
                + (result.provider === 'spotify' ? ' Spotify audio matched on YouTube.' : '')
                + (result.cached ? ' Loaded from cache.' : '')
                + (result.errors.length ? ` ${result.errors.length} track(s) could not be imported.` : ''));
        } catch (error) {
            setPlaylistStatus(error.message);
        } finally { setLinkBusy(false); }
    };
    add.addEventListener('click', () => importLink('queue'));
    play.addEventListener('click', () => importLink('play'));
    stream.addEventListener('click', () => importLink('stream'));
    input.addEventListener('keydown', event => { if(event.key === 'Enter') importLink('play'); });
    cancel.addEventListener('click', () => window.api.remoteAudioCancel());
    const cacheStream = async () => {
        if (linkBusy) throw new Error('Wait for the current link to finish loading.');
        setLinkBusy(true);
        setPlaylistStatus('Preparing a copy of the streaming track…');
        try {
            const result = await window.api.remoteAudioAdd(activeStream.page);
            if (!result.ok) throw new Error(result.error);
            return result.files[0];
        } finally { setLinkBusy(false); }
    };
    document.getElementById('remote-audio-download').addEventListener('click',async event=>{
        const button=event.currentTarget;
        button.disabled=true;
        try {
            const filePath = activeStream && currentSongData?.filePath === activeStream.media
                ? await cacheStream() : currentSongData?.filePath || lastLinkFile;
            if (!filePath) return setPlaylistStatus('Add or play a link first.');
            const result=await window.api.remoteAudioDownload(filePath);
            if(result.error)setPlaylistStatus(result.error);
            else if(result.ok)setPlaylistStatus('MP3 saved with embedded tags and available artwork.');
        }catch(error){setPlaylistStatus(error.message);}
        finally{button.disabled=false;}
    });
    save?.addEventListener('click', async () => {
        const current = currentSongData?.filePath;
        if (!current) return setPlaylistStatus('Play a link first.');
        save.disabled = true;
        try {
            const streaming = activeStream && current === activeStream.media;
            const cached = streaming ? await cacheStream() : current;
            const result = await window.api.remoteAudioSave(cached);
            if (!result.ok) return setPlaylistStatus(`Could not save song: ${result.error}`);
            playlist = playlist.map((filePath) => filePath === current ? result.filePath : filePath);
            originalPlaylist = originalPlaylist.map((filePath) => filePath === current ? result.filePath : filePath);
            if (currentSongData?.filePath === current && !streaming) {
                currentSongData.filePath = result.filePath;
                activePlaybackFilePath = result.filePath;
                refreshSongMood();
            }
            savePlaybackState();
            publishRoomLibrary();
            setPlaylistStatus('Saved to your library.');
        } catch (error) { setPlaylistStatus(error.message); }
        finally { save.disabled = false; }
    });
    window.api.onRemoteAudioProgress(({received, total, stage}) => {
        if (add?.disabled) setPlaylistStatus(stage || (total
            ? `Downloading audio: ${Math.round(received / total * 100)}%`
            : `Downloading audio: ${(received / 1024 / 1024).toFixed(1)} MB`));
    });
}

function renderRemoteQueue() {
    const queue = room.remoteLibrary?.queue || [];
    playlistResults.replaceChildren();
    setPlaylistStatus(`${queue.length} shared track${queue.length === 1 ? '' : 's'}`);
    queue.forEach((track, index) => {
        const actions = room.role === 'controller' ? [
            {icon: 'up', title: 'Move up', onClick: () =>
                window.api.roomControl('queue:move', {trackId: track.id, direction: 'up'})},
            {icon: 'down', title: 'Move down', onClick: () =>
                window.api.roomControl('queue:move', {trackId: track.id, direction: 'down'})},
            {icon: 'close', title: 'Remove from shared queue', onClick: () =>
                window.api.roomControl('queue:remove', {trackId: track.id})},
        ] : [];
        if (index === 0) actions.shift();
        if (index === queue.length - 1) actions.splice(index === 0 ? 0 : 1, 1);
        playlistResults.appendChild(makeRow({
            title: track.title || track.id,
            subtitle: track.artist,
            active: index === remoteState?.queueIndex,
            onPlay: () => room.role === 'controller' && window.api.roomControl('select', index),
            actions,
        }));
    });
}

/** The liked-songs list, which lives in settings rather than the database. */
function renderLikedSongs() {
    playlistResults.innerHTML = '';

    if (!favoritesPlaylist.length) {
        setPlaylistStatus('No liked songs yet. Press the heart on a track you like.');
        return;
    }

    setPlaylistStatus(`${favoritesPlaylist.length} liked song${favoritesPlaylist.length === 1 ? '' : 's'}`);

    favoritesPlaylist.forEach((filePath, index) => {
        playlistResults.appendChild(makeRow({
            title: filePath.split(/[\\/]/).pop(),
            filePath,
            active: filePath === playlist[currentIndex],
            onPlay: () => loadPlaylistAndPlay([...favoritesPlaylist], index,{playlistName:'Liked Songs'}),
            actions: [...queueActions(filePath), {
                icon: 'close',
                title: 'Remove from liked songs',
                onClick: () => {
                    favoritesPlaylist.splice(index, 1);
                    window.api.setStoreValue('favoritesPlaylist', favoritesPlaylist);
                    updateLikeButtonUI();
                    renderLikedSongs();
                },
            }],
        }));
    });
    hydratePlaylistRows(Array.from(playlistResults.querySelectorAll('.playlist-row')));
}

/** Renders search results: artists first, then individual tracks. */
async function runLibrarySearch(query) {
    if (!playlistResults) return;
    if (!room.connected || room.isHost) return renderActiveLibraryView();

    if (room.connected && !room.isHost) {
        const needle = (query || '').trim().toLocaleLowerCase();
        if (!needle) return renderRemoteQueue();
        const tracks = (room.remoteLibrary?.tracks || []).filter((track) =>
            `${track.title || ''} ${track.artist || ''}`.toLocaleLowerCase().includes(needle)).slice(0, 50);
        playlistResults.replaceChildren();
        setPlaylistStatus(`${tracks.length} shared song${tracks.length === 1 ? '' : 's'} found`);
        for (const track of tracks) {
            playlistResults.appendChild(makeRow({
                title: track.title || track.id,
                subtitle: track.artist,
                onPlay: () => room.role === 'controller' &&
                    window.api.roomControl('queue:add', {trackId: track.id, position: 'end'}),
                actions: room.role === 'controller' ? queueActionItems(position =>
                    window.api.roomControl('queue:add', {trackId:track.id, position})) : [],
            }));
        }
        return;
    }

}

/** Request #16: queue up everything by one artist. */
async function playArtist(artistKey, artistName) {
    const files = await window.api.libraryTracksByArtist(artistKey);
    if (!files || files.length === 0) {
        setPlaylistStatus(`No tracks found for ${artistName}.`);
        return;
    }
    loadPlaylistAndPlay(files);
    setPlaylistStatus(`Playing ${files.length} song(s) by ${artistName}`);
    if (librarySearchInput) librarySearchInput.value = '';
}

/**
 * Syncs the "Exclude from This Folder" menu item with the current track's state, so it
 * reads "Include" when the track is already excluded.
 */
async function refreshExclusionState(filePath) {
    if (!excludeTrackLabel || !filePath) return;
    const directory = filePath.replace(/[\\/][^\\/]*$/, '');
    currentExclusions = await window.api.getExclusions(directory);
    const isExcluded = currentExclusions.includes(filePath);
    excludeTrackLabel.textContent = 'Exclude from this folder';
    document.getElementById('exclude-track-btn').setAttribute('aria-checked', String(isExcluded));
    document.getElementById('exclude-track-btn').setAttribute('role', 'menuitemcheckbox');
    excludeTrackBtn?.classList.toggle('active', isExcluded);
}

/** Request #17: play the liked songs as a queue. */
function playFavorites() {
    if (favoritesPlaylist.length === 0) {
        togglePlaylistPanel(true);
        setPlaylistStatus('No liked songs yet. Use the heart button to add some.');
        return;
    }
    loadPlaylistAndPlay([...favoritesPlaylist],0,{playlistName:'Liked Songs'});
    setPlaylistStatus(`Playing ${favoritesPlaylist.length} liked song(s)`);
}

// --- Core Music & Playlist Logic ---

/**
 * Advances to whatever should follow the track that just finished.
 * Split out of the old inline `onend` callback so the engine's 'ended' event and the
 * next button share one definition of "what comes next".
 */
async function advanceAfterEnd() {
    const request = playRequest;
    const endingIndex = currentIndex;
    if (loopMode === 'one') {
        playTrack(currentIndex, {startAtBeginning: true});
        return;
    }

    const nextIndex = currentIndex + 1;
    if (nextIndex < playlist.length) {
        playTrack(nextIndex);
    } else if (loopMode === 'all' && playlist.length > 0) {
        playTrack(0);
    } else if (await window.api.getStoreValue('autoRecommendNext')) {
        const current = playlist[currentIndex];
        const hidden = await window.api.getStoreValue('hiddenRecommendations') || [];
        const rows = await window.api.libraryRecommendations({
            filePath: current,
            artist: currentSongData?.artist,
            album: currentSongData?.album,
            genre: currentSongData?.genre,
            mood: document.getElementById('discovery-mood')?.value || '',
            liked: favoritesPlaylist,
            hidden: [...hidden, ...playlist],
            limit: 1,
        });
        // The user may have started another track while the database was queried.
        if (request !== playRequest || currentIndex !== endingIndex || playlist[currentIndex] !== current || isPlaying || !rows.length) return;
        playlist.push(rows[0].filePath);
        originalPlaylist.push(rows[0].filePath);
        savePlaybackState();
        publishRoomLibrary();
        playTrack(playlist.length - 1);
    }
    // Otherwise: stay parked in the ENDED state. renderTransport() has already flipped
    // the button back to a play triangle, and pressing it restarts the track (#11, #21).
}

/**
 * Loads and (optionally) starts a track.
 *
 * Ordering note, and the whole point of request #18: the audio element is pointed at
 * the file FIRST, before the metadata parse is awaited. The element streams, so it can
 * begin playing off the first few buffered blocks while music-metadata is still reading
 * tags and decoding embedded cover art in the main process. Previously the await came
 * first and the entire UI sat frozen until a large file had been parsed.
 */
function currentMoodTrack() {
    const filePath = playlist[currentIndex];
    return audio.state !== 'idle' && filePath && filePath === activePlaybackFilePath &&
        filePath === currentSongData?.filePath && (!room.connected || room.isHost) ? filePath : '';
}

async function refreshSongMood() {
    const request = ++songMoodRequest;
    const filePath = currentMoodTrack();
    songMoodEl.disabled = true;
    songMoodEl.value = '';
    if (!filePath || resettingDiscovery) {
        songMoodStatus.textContent = filePath ? '' : 'Open a track to set its mood.';
        return;
    }
    songMoodStatus.textContent = 'Loading track mood…';
    try {
        const rows = await window.api.libraryPreferences();
        if (request !== songMoodRequest || filePath !== currentMoodTrack()) return;
        songMoodEl.value = rows.find(row => row.filePath === filePath)?.mood || '';
        songMoodEl.disabled = false;
        songMoodStatus.textContent = '';
    } catch {
        if (request === songMoodRequest) songMoodStatus.textContent = 'Could not load the track mood.';
    }
}

let playRequest = 0;
async function playTrack(index, options = {}) {
    window.roadmapTools?.saveEpisodePosition();
    window.api.setStoreValue('radioPlaying',false);
    const {startPaused = false, seekTime = 0, startAtBeginning = false, exactSeek = false} = options;
    const request = ++playRequest;

    if (index < 0 || index >= playlist.length) {
        audio.stop();
        renderTransport();
        return;
    }

    const filePath = playlist[index];

    // Guard against null/undefined entries in a restored playlist.
    if (typeof filePath !== 'string' || !filePath) {
        console.error(`Invalid playlist entry at index ${index}:`, filePath, '- skipping.');
        if (index + 1 < playlist.length) playTrack(index + 1);
        return;
    }
    let playbackPath = filePath;
    if (NEEDS_DECODER.test(filePath)) {
        audio.pause();
        showToast('Preparing audio…');
        const prepared = await window.api.mediaPrepare(filePath);
        if (request !== playRequest) return;
        if (!prepared.ok) {
            markPlaylistTrackFailed(filePath,'Cannot decode file');
            showToast(prepared.error, 4200, 'error');
            if(index+1<playlist.length)playTrack(index+1);
            return;
        }
        playbackPath = prepared.filePath;
        preparedAudio.set(filePath, playbackPath);
    }

    const reopeningCurrent = activePlaybackFilePath === filePath;
    persistTrackPosition();
    let initialSeek = startAtBeginning ? 0 : seekTime;
    if (!reopeningCurrent && !startAtBeginning && !seekTime) {
        initialSeek = await window.api.bookPositionGet(filePath);
        if (request !== playRequest) return;
    }
    // Close off the outgoing track's listen before the new one starts.
    beginListen(filePath);

    currentIndex = index;
    currentSound = audio;
    const fallbackName = filePath.split(/[\\/]/).pop();
    // Make transport and progress usable before artwork, tags or lyrics finish.
    currentSongData = {filePath,basename:fallbackName,title:fallbackName,artist:'',cover:null,lyrics:null};
    lyrics = {isSynced:false, hasWordTiming:false, lines:[]};
    lastActiveLyricIndex = -1;
    refreshOverlay();
    audio.setReplayGain(0);

    // Kick off streaming immediately. Everything below races against this ticket.
    pendingLoopStart = null;
    const ticket = audio.load(playbackPath, {autoplay: !startPaused, seek: initialSeek,
        resumeFromHistory: !exactSeek});
    activePlaybackFilePath = filePath;
    refreshSongMood();
    rawLyricsText = null;
    lyricsSource = null;
    resetTranslation();
    renderLyricsSource();

    // Paint what we can know without parsing anything, so the UI never looks stalled.
    if (filenameEl) filenameEl.textContent = fallbackName;
    titleEl.textContent = fallbackName;
    artistEl.textContent = 'Loading...';
    progressBar.value = initialSeek;
    progressBar.max = 0;
    updateProgressFill(initialSeek, 0);
    document.getElementById('chapter-nav').hidden = true;
    lyricsContainer.innerHTML = '';
    lastActiveLyricIndex = -1;
    renderTransport();

    // Now the slow part, off the critical path.
    const songData = await window.api.getMetadata(filePath);

    // The user may have skipped on while we were parsing. Drop the stale result.
    if (ticket !== audio.ticket) return;

    currentSongData = songData;
    reportPlaybackState();
    renderChapterNavigation();
    currentSound = audio;
    savePlaybackState();
    publishRoomLibrary();

    // ReplayGain is per track, so it is applied as each one loads rather than once
    // at startup.
    applyReplayGainFor(songData);
    updateNextTrackHint();

    // A track change while the editor is open must reload it, or Save would
    // write the previous track's form into the new file.
    if (activeTab === 'tags') loadTagsForCurrentTrack();

    if (filenameEl) filenameEl.textContent = songData.basename;
    titleEl.textContent = songData.title;
    artistEl.textContent = songData.artist;

    const albumArtSrc = songData.cover || defaultCoverForFile(filePath);
    albumArtEl.src = albumArtSrc;
    if (isLyricsFullscreen) renderFullscreenLyricsHeader();

    const embedded = processLyrics(songData.lyrics);
    rawLyricsText = songData.lyrics || null;
    lyrics = embedded;
    lyricsSource = rawLyricsText ? 'embedded' : null;
    renderLyricsSource();
    displayLyrics(embedded, ticket);

    updateLikeButtonUI();
    refreshExclusionState(filePath);
    publishRoomState();
    publishRoomLyrics();
    if (isPlaylistVisible) renderActiveLibraryView();

    // Upgrade the displayed artist/title using the full parser. getMetadata() returns
    // raw tags and falls back to the bare filename; this applies the sibling-name and
    // folder analysis that request #2 is about.
    window.api.libraryResolveTrack(filePath).then((resolved) => {
        if (ticket !== audio.ticket || !resolved) return;
        if (resolved.artist) artistEl.textContent = resolved.artist;
        if (resolved.title) titleEl.textContent = resolved.title;
        currentSongData = {...currentSongData, artist: resolved.artist, title: resolved.title};
    });

    searchAndDisplayOnlineLyrics(songData, false, ticket);
}

async function loadPlaylistAndPlay(files, startIndex = 0, options = {}) {
    if (!files || files.length === 0) return;
    if (queueMode && !options.forcePlay) {
        enqueueFiles(files, true);
        return;
    }
    if (!options.exactSeek && files.length === 1 && audio.isPlaying() && files[0] === activePlaybackFilePath &&
        playlist[currentIndex] === files[0]) {
        return playTrack(currentIndex, {...options, startAtBeginning:true});
    }
    persistTrackPosition();

    // Request #13: honour the per-directory exclusion list. Excluded tracks stay on
    // disk but are dropped from any queue built from that folder.
    const directories = [...new Set(files.map(f => f.replace(/[\\/][^\\/]*$/, '')))];
    const excluded = new Set();
    for (const list of await Promise.all(directories.map(directory=>window.api.getExclusions(directory)))) {
        for (const entry of list) excluded.add(entry);
    }

    let usable = files.filter(f => !excluded.has(f));
    // If the user has excluded literally everything, play the folder rather than
    // silently doing nothing.
    if (usable.length === 0) usable = files;

    originalPlaylist = [...usable];
    currentPlaylistName=options.playlistName||'Queue';
    updateCurrentPlaylistLabel();
    playlist = isShuffled ? shuffleArray(usable) : [...usable];
    publishRoomLibrary();

    if (isPlaylistVisible) renderActiveLibraryView();

    // Shuffling reorders the list, so the requested track has to be found again by
    // path rather than by its position in the original array.
    const wanted = files[startIndex] ?? usable[0];
    const index = Math.max(0, playlist.indexOf(wanted));
    return playTrack(index,options);
}

// --- App Entry Point & Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
    let uiLoopStarted = false;

    // ---- Engine events -------------------------------------------------------
    // Registered exactly once, rather than being rebuilt as callbacks on every Howl
    // instance. That was the structural reason transport state kept drifting.

    audio.on('statechange', ({state}) => {
        outputWatcher.bindContext();
        interruptionWatcher.bindContext();
        renderTransport();
        if (state === 'idle') refreshSongMood();
    });
    audio.on('statechange',()=>{
        if(audio.isPlaying()&&activePlaybackFilePath&&failedPlaylistTracks.has(activePlaybackFilePath)){
            failedPlaylistTracks.delete(activePlaybackFilePath);
            playlistResults.querySelectorAll('[data-file-path]').forEach(row=>{
                if(row.dataset.filePath===activePlaybackFilePath)paintTrackAvailability(row,null);
            });
        }
    });

    audio.on('metadata', ({duration}) => {
        // Duration is known well before the file has finished buffering, so the
        // progress bar becomes usable almost immediately.
        progressBar.max = duration || 0;
        updateProgressFill(audio.seek(), duration);
        renderAbState();
        updateTimeDisplay();

        const songId = getSongIdentifier();
        // Prefer the stored per-track offset; fall back to the legacy settings blob so
        // offsets saved before Phase 9 are not silently forgotten.
        currentLyricsOffset = (songId && lyricsOffsets[songId]) || 0;
        updateOffsetDisplay();
        if (songId) {
            window.api.lyricsGetOffset(songId).then((offsetMs) => {
                if (!offsetMs || songId !== getSongIdentifier()) return;
                currentLyricsOffset = offsetMs / 1000;
                lyricsOffsets[songId] = currentLyricsOffset;
                updateOffsetDisplay();
            }).catch(() => { /* the in-memory value stands */ });
        }
    });

    audio.on('buffered', () => updateProgressFill(audio.seek(), audio.duration()));
    audio.on('time', ({seek, duration}) => {
        if (!isSeeking) {
            updateProgressFill(seek, duration || audio.duration());
            updateTimeDisplay();
        }
        const select = document.getElementById('chapter-select');
        if (select && !document.getElementById('chapter-nav').hidden) {
            const index = String(chapterIndexAt(seek));
            if (select.value !== index) select.value = index;
        }
    });
    document.getElementById('chapter-select')?.addEventListener('change', (event) =>
        goToChapter(Number(event.target.value)));
    document.getElementById('chapter-prev')?.addEventListener('click', () => {
        const index = chapterIndexAt(audio.seek());
        goToChapter(audio.seek() > (currentSongData?.chapters?.[index]?.start || 0) + 3 ? index : index - 1);
    });
    document.getElementById('chapter-next')?.addEventListener('click', () =>
        goToChapter(chapterIndexAt(audio.seek()) + 1));

    audio.on('ended', () => {
        if (playlist[currentIndex]) {
            window.api.bookPositionSet(playlist[currentIndex], 0);
        }
        // Reset the lyric view so replay starts visibly from the beginning.
        lastActiveLyricIndex = -1;
        lastActiveWordIndex = -1;
        lyricsContainer.scrollTop = 0;
        lyricsContainer.querySelectorAll('.active, .word-active').forEach((element) => element.classList.remove('active', 'word-active'));
        if (!lyrics.isSynced && lyricsContainer.firstChild) lyricsContainer.firstChild.style.transform = '';
        finishListen({reason: 'end'});
        if (!sleepTimer.trackEnded()) advanceAfterEnd();
    });

    audio.on('error', ({code, src}) => {
        markPlaylistTrackFailed(activePlaybackFilePath||playlist[currentIndex]);
        console.error(`Failed to load audio (code ${code}):`, src);
        titleEl.textContent = 'Error: Unplayable file';
        artistEl.textContent = currentSongData ? currentSongData.basename : '';

        // Skip forward, but only if there is somewhere to skip to — otherwise a
        // playlist of broken files would recurse until the stack gave out.
        if (currentIndex + 1 < playlist.length) {
            playTrack(currentIndex + 1);
        }
    });

    function startUiLoopOnce() {
        if (!uiLoopStarted) {
            requestAnimationFrame(updateUI);
            uiLoopStarted = true;
        }
    }

    /**
     * Loads essential app settings like theme, volume, opacity, etc., from storage.
     * This should be called on any type of startup.
     */
    async function loadAppSettings() {
        const progress = await window.api.getStoreValue('playerProgressStyle', {});
        applyProgressStyle(progress?.enabled === true, progress?.theme || 'samsung-aurora', progress);

        const interfaceLanguage = await window.api.getStoreValue('interfaceLanguage');
        if (typeof interfaceLanguage === 'string' && interfaceLanguage.trim()) {
            try {
                const locale = new Intl.Locale(interfaceLanguage);
                const direction = locale.getTextInfo?.().direction || locale.textInfo?.direction;
                if (direction) {
                    document.getElementById('tab-settings').dir = direction;
                    document.getElementById('roadmap-dialog').dir = direction;
                }
            } catch { /* Invalid imported locale. Keep the document direction. */ }
        }

        queueMode = await window.api.getStoreValue('queueMode', false);
        document.getElementById('queue-mode').checked = queueMode;
        lyricsSelectable = await window.api.getStoreValue('lyricsSelectable', false);
        isManualScrollEnabled = !(await window.api.getStoreValue('lyricsAutoScroll', true));
        applyLyricsInteraction();
        // Load settings that affect UI appearance first
        const savedTheme = await window.api.getStoreValue('colorTheme');
        const theme = await window.api.getStoreValue('theme');
        // colorTheme is authoritative; the old light/dark key is the fallback for
        // installs that predate the palettes.
        applyTheme(savedTheme || (theme === 'light' ? DEFAULT_LIGHT_THEME : DEFAULT_DARK_THEME), false);

        const opacity = await window.api.getStoreValue('windowOpacity', 0.85);
        savedWindowOpacity=opacity;
        refreshWindowOpacity();
        transparencySlider.value = opacity;
        transparencyValue.textContent = `${Math.round(opacity * 100)}%`;
        containerEl.classList.toggle('is-opaque', opacity >= 1.0);

        const isVolumeBoosted = await window.api.getStoreValue('volumeBoost', false);
        volumeSlider.max = isVolumeBoosted ? '2' : '1';

        const version = await window.api.getAppVersion();
        if (versionMenuDisplay) {
            versionMenuDisplay.textContent = `v${version}`;
            versionMenuDisplay.addEventListener('click', () => {
                if (isLocked) return;
                window.api.openWhatsNew?.({view: 'changelog', theme: capturePopupTheme()});
            });
        }

        const whatsNewToggle = document.getElementById('whats-new-startup-toggle');
        const openWhatsNewBtn = document.getElementById('open-whats-new-btn');
        const showWhatsNewOnStart = (await window.api.getStoreValue('showWhatsNewOnStart', true)) !== false;
        if (whatsNewToggle) {
            whatsNewToggle.checked = showWhatsNewOnStart;
            whatsNewToggle.addEventListener('change', () => {
                window.api.setStoreValue('showWhatsNewOnStart', whatsNewToggle.checked);
            });
        }
        window.api.onWhatsNewAutoOpenChanged?.(value => {
            if (whatsNewToggle) whatsNewToggle.checked = Boolean(value);
        });
        openWhatsNewBtn?.addEventListener('click', () => {
            if (isLocked) return;
            window.api.openWhatsNew?.({view: 'whats-up', theme: capturePopupTheme()});
        });

        const lastSeenWhatsNew = await window.api.getStoreValue('lastSeenWhatsNewVersion', '');
        if (showWhatsNewOnStart && lastSeenWhatsNew !== version) {
            window.api.setStoreValue('lastSeenWhatsNewVersion', version);
            setTimeout(() => {
                window.api.openWhatsNew?.({view: 'whats-up', theme: capturePopupTheme()});
            }, 350);
        }

        // Load audio and playback state
        const lastVolume = await window.api.getStoreValue('lastVolume');
        playbackVolume = lastVolume !== undefined ? lastVolume : 1.0;
        // Seed the engine so the first play() ramps to the right level rather than
        // starting at full blast and being corrected a frame later (#22).
        audio.setVolume(playbackVolume, {immediate: true});
        audio.setMuted(isMuted);

        // Phase 8 output-stage settings must be applied before setRate(), which
        // reads engine.preservePitch. Wrapped for the same reason as the panel
        // initialisers above: audio preferences failing to load must not stop the
        // session, the volume and the last track from being restored.
        try {
            await loadAudioSettings();
            await syncAudioPanelControls();
            await restoreExtraOutputs();
            setLocked(Boolean(await window.api.getStoreValue('isLocked')));
        } catch (error) {
            console.error('[init] Audio settings failed to load:', error);
        }

        const savedRate = await window.api.getStoreValue('playbackRate');
        playbackRate = audio.setRate(typeof savedRate === 'number' ? savedRate : 1.0);
        updateSpeedUI();

        // We no longer set volume here; it's set when a track loads.

        const savedOffsets = await window.api.getStoreValue('lyricsOffsets');
        if (savedOffsets) {
            lyricsOffsets = savedOffsets;
        }

        // Lyric typography has to land before the first line is painted, or the user
        // sees the default size flash over to theirs.
        await loadLyricsConfig();

        // The overlay survives a restart if it was open when the app last closed.
        isLyricsOverlayOpen = await window.api.overlayIsOpen();
        renderOverlayMenuState();
        if (isLyricsOverlayOpen) {
            window.api.overlayStyle(lyricsConfig?.typography || {});
            refreshOverlay();
        }
        const savedFavorites = await window.api.getStoreValue('favoritesPlaylist');
        if (savedFavorites && Array.isArray(savedFavorites)) {
            favoritesPlaylist = savedFavorites;
        }

        const savedMagnifierState = await window.api.getStoreValue('magnifierEnabled');
        isMagnifierEnabled = savedMagnifierState !== false; // Default to true

        minimizeToTray = await window.api.getMinimizeToTray();
        updateTrayMenuUI();

        // Equalizer (#25). fromJSON only builds the graph if it was left enabled.
        const savedEq = await window.api.getStoreValue('equalizer');
        if (savedEq) equalizer.fromJSON(savedEq);
        renderEqualizer();

        // Translation (#15).
        const languages = await window.api.getLanguages();
        const translationConfig = await window.api.getTranslationConfig();
        translationLanguage = translationConfig.targetLanguage || 'en';

        if (translateLanguageEl) {
            translateLanguageEl.innerHTML = '';
            for (const language of languages) {
                const option = document.createElement('option');
                option.value = language.code;
                option.textContent = language.label;
                translateLanguageEl.appendChild(option);
            }
            translateLanguageEl.value = translationLanguage;
        }
        if (translateProviderEl) translateProviderEl.value = translationConfig.provider || 'google';
        if (translateEndpointEl) {
            translateEndpointEl.value = translationConfig.endpoint || '';
            document.getElementById('translate-endpoint-field').hidden = translationConfig.provider !== 'libre';
        }

        // Sharing: restore the server URL and display name, never the secrets.
        const savedServer = await window.api.getStoreValue('roomServerUrl');
        if (savedServer && roomServerEl) roomServerEl.value = savedServer;
        const savedRoomName = await window.api.getStoreValue('roomDisplayName');
        if (savedRoomName && roomNameEl) roomNameEl.value = savedRoomName;
        renderRoomUI();

        // Headphone watcher (#3).
        const pauseOnUnplug = await window.api.getStoreValue('pauseOnUnplug',true);
        document.getElementById('discovery-mood').value = await window.api.getStoreValue('discoveryMood') || '';
        if (pauseOnUnplugEl) pauseOnUnplugEl.checked = Boolean(pauseOnUnplug);
        if (pauseOnUnplug) await outputWatcher.start();
        const pauseOnInterruption=await window.api.getStoreValue('pauseOnInterruption',true);
        document.getElementById('pause-on-interruption').checked=Boolean(pauseOnInterruption);
        if(pauseOnInterruption)interruptionWatcher.start();else interruptionWatcher.stop();
        document.getElementById('pause-on-sleep').checked=Boolean(await window.api.getStoreValue('pauseOnSleep',true));
        renderInterruptionStatus(await window.api.audioInterruptionStatus());

        const isPinned = await window.api.getStoreValue('isPinned');
        pinBtn.classList.toggle('pinned', isPinned !== false);

        updateVolumeUI();
        updateAppSettingsMenu();
        updateLyricsDropdownMenu();
        updateMagnifierUI();
        updateLoopButtonUI();
    }

    /**
     * Restores the playlist and last played track from the previous session.
     */
    async function restoreLastPlaybackState() {
        // Restore last playlist
        const lastState = await window.api.getStoreValue('lastPlaybackState');
        if (lastState && Array.isArray(lastState.playlist) && lastState.playlist.length) {
            currentPlaylistName=typeof lastState.playlistName==='string'?lastState.playlistName:'Queue';
            updateCurrentPlaylistLabel();
            originalPlaylist = lastState.playlist;
            playlist = Array.isArray(lastState.queue) ? lastState.queue.filter((entry) => typeof entry === 'string' && entry) : [...originalPlaylist];
            isShuffled = lastState.isShuffled || false;
            shuffleBtn.classList.toggle('active', isShuffled);
            if (isShuffled && !Array.isArray(lastState.queue)) {
                playlist = shuffleArray(playlist);
                shuffleBtn.classList.add('active');
            }

            loopMode = lastState.loopMode || 'none';
            updateLoopButtonUI();

            const lastTrackIndex = Math.max(0, playlist.findIndex(path => path === lastState.lastPlayedPath));
            if (lastTrackIndex !== -1) {
                await playTrack(lastTrackIndex, {startPaused: true, seekTime: lastState.seek});
            }
        }
    }

    // --- Attach All Event Listeners ---

    // Playback Controls
    document.getElementById('current-playlist').addEventListener('click',()=>{
        setLibraryView('queue');
        setActiveTab('playlist');
    });
    playPauseBtn.addEventListener('click', () => {
        if (room.connected && !room.isHost) {
            if (room.role === 'controller') window.api.roomControl('toggle');
            return;
        }
        if (currentSound) {
            // The engine handles the finished-track case itself: play() notices the
            // ENDED state (or a position at the very end) and rewinds before starting,
            // instead of seeking past the end and silently doing nothing (#21).
            audio.toggle();
        } else if (playlist.length > 0) {
            playTrack(0);
        }
    });

    prevBtn.addEventListener('click', () => {
        if (room.connected && !room.isHost) {
            if (room.role === 'controller') window.api.roomControl('previous');
            return;
        }
        if (!currentSound) return;
        if (audio.seek() > 3) {
            audio.seek(0);
        } else {
            const previousIndex = currentIndex - 1;
            if (previousIndex >= 0) {
                playTrack(previousIndex);
            }
        }
    });

    nextBtn.addEventListener('click', () => {
        if (room.connected && !room.isHost) {
            if (room.role === 'controller') window.api.roomControl('next');
            return;
        }
        const nextIndex = currentIndex + 1;
        if (nextIndex < playlist.length) {
            playTrack(nextIndex);
        } else if (playlist.length === 1 && originalPlaylist.length === 1 && currentPlaylistName === 'Queue') {
            discoverNextFromFolder();
        } else if (loopMode === 'all') {
            playTrack(0);
        }
    });

    // File Handling
    openFileBtn.addEventListener('click', async () => loadPlaylistAndPlay(await window.api.openFiles()));
    if (openFolderBtn) openFolderBtn.addEventListener('click', async () => loadPlaylistAndPlay(await window.api.openFolder()));
    albumArtEl.addEventListener('click', () => openFileBtn.click());


    // Sliders & Progress
    // Track the drag so updateUI() stops writing to the input while the user holds it.
    ['pointerdown', 'mousedown'].forEach(evt =>
        progressBar.addEventListener(evt, () => { isSeeking = true; }));
    ['pointerup', 'mouseup', 'pointercancel', 'blur'].forEach(evt =>
        window.addEventListener(evt, () => { isSeeking = false; }));

    progressBar.addEventListener('input', () => {
        const value = parseFloat(progressBar.value);
        updateProgressFill(value, audio.duration());
        if (room.connected && !room.isHost) {
            if (room.role === 'controller') window.api.roomControl('seek', Math.round(value * 1000));
            return;
        }
        if (currentSound) audio.seek(value);
        updateTimeDisplay();
    });

    /**
     * Scroll-to-seek.
     *
     * Request #24: this used to be bound to the 4px-tall range input itself, so the
     * user had to land the cursor exactly on the bar. It now lives on a wrapper with
     * 10px of padding, giving a ~24px tall target.
     */
    const seekByWheel = (event) => {
        if (!currentSound && !(room.connected && !room.isHost)) return;
        event.preventDefault();
        event.stopPropagation();
        if (room.connected && !room.isHost && room.role !== 'controller') return;

        // Shift gives fine control, matching the volume scroll modifier.
        const step = event.shiftKey ? 1 : 5;
        const seek = audio.seek() + (event.deltaY < 0 ? step : -step);
        const clamped = Math.max(0, Math.min(audio.duration(), seek));
        if (room.connected && !room.isHost) {
            window.api.roomControl('seek', Math.round(clamped * 1000));
        } else {
            audio.seek(clamped);
        }
        progressBar.value = clamped;
        updateProgressFill(clamped, audio.duration());
        updateTimeDisplay();
    };

    (progressWrapper || progressBar).addEventListener('wheel', seekByWheel, {passive: false});

    // Middle-click anywhere in the padded strip jumps to that position.
    (progressWrapper || progressBar).addEventListener('auxclick', (event) => {
        if (event.button !== 1 || (!currentSound && !(room.connected && !room.isHost))) return;
        event.preventDefault();
        if (room.connected && !room.isHost && room.role !== 'controller') return;
        const rect = progressBar.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        const target = ratio * audio.duration();
        if (room.connected && !room.isHost) {
            window.api.roomControl('seek', Math.round(target * 1000));
        } else {
            audio.seek(target);
        }
        progressBar.value = target;
        updateProgressFill(target, audio.duration());
    });

    volumeSlider.addEventListener('input', (e) => {
        const newVolume = parseFloat(e.target.value);
        playbackVolume = newVolume;
        isMuted = newVolume === 0;
        audio.setVolume(playbackVolume);
        updateVolumeUI();
        showVolumeFeedback(newVolume);
        window.api.setStoreValue('lastVolume', playbackVolume);
    });

    volumeBtn.addEventListener('click', (event) => {
        // Ctrl-click is a shortcut to the equalizer, which is otherwise three
        // clicks away in Settings. The volume button is the natural home for it:
        // it is the only always-visible control that is already about level.
        if (event.ctrlKey || event.metaKey) {
            if (eqEnabledEl) {
                eqEnabledEl.checked = !eqEnabledEl.checked;
                eqEnabledEl.dispatchEvent(new Event('change'));
                showToast(eqEnabledEl.checked ? 'Equalizer on' : 'Equalizer off');
            }
            return;
        }

        isMuted = !isMuted;
        audio.setMuted(isMuted);
        updateVolumeUI();
        showVolumeFeedback(isMuted ? 0 : playbackVolume);
    });

    // Keep diagonal travel toward either end of the slider inside an intent
    // triangle. A short grace period also covers jitter at the button boundary.
    if (volumeSlider) {
        const wrapper = volumeSlider.closest('.volume-control-wrapper');
        const popup = wrapper?.querySelector('.volume-slider-popup');
        let closeTimer = null;
        let corridorTimer = null;
        let origin = null;
        let travelling = false;
        const clearClose = () => { clearTimeout(closeTimer); closeTimer = null; };
        const close = () => {
            clearClose(); clearTimeout(corridorTimer);
            travelling = false; origin = null;
            wrapper?.classList.remove('pointer-open');
        };
        const deferClose = () => {
            if (!closeTimer) closeTimer = setTimeout(close, 220);
        };
        const enter = event => {
            clearClose(); clearTimeout(corridorTimer);
            travelling = false;
            origin = {x: event.clientX, y: event.clientY};
            wrapper?.classList.add('pointer-open');
        };
        const inTriangle = (point, a, b, c) => {
            const cross = (p, q, r) => (p.x-r.x)*(q.y-r.y)-(q.x-r.x)*(p.y-r.y);
            const d1 = cross(point,a,b), d2 = cross(point,b,c), d3 = cross(point,c,a);
            return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
        };
        wrapper?.addEventListener('pointerenter', enter);
        wrapper?.addEventListener('pointermove', event => {
            origin = {x: event.clientX, y: event.clientY};
        });
        wrapper?.addEventListener('pointerleave', () => {
            travelling = true;
            deferClose();
            // Bound the grace period even if the pointer stops in the gap.
            corridorTimer = setTimeout(close, 900);
        });
        document.addEventListener('pointermove', event => {
            if (!travelling || !origin || !popup) return;
            if (wrapper.contains(event.target)) { enter(event); return; }
            const rect = popup.getBoundingClientRect();
            const edgeY = rect.bottom <= origin.y ? rect.bottom - 2 : rect.top + 2;
            if (inTriangle({x:event.clientX,y:event.clientY}, origin,
                {x:rect.left-10,y:edgeY}, {x:rect.right+10,y:edgeY})) {
                clearClose();
            } else deferClose();
        });
        window.addEventListener('blur', close);
        volumeSlider.addEventListener('pointerdown', () => {
            clearClose(); clearTimeout(corridorTimer);
            travelling = false;
            wrapper?.classList.add('dragging');
        });
        const release = () => {
            wrapper?.classList.remove('dragging');
            if (!wrapper?.matches(':hover')) close();
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
    }

    volumeBoostBtn.addEventListener('click', () => {
        const isBoosting = !(parseFloat(volumeSlider.max) > 1.0);

        if (!isBoosting && playbackVolume > 1.0) {
            playbackVolume = 1.0;
            audio.setVolume(playbackVolume);
        }

        volumeSlider.max = isBoosting ? '2' : '1';
        updateVolumeUI();
        window.api.setStoreValue('volumeBoost', isBoosting);
        updateAppSettingsMenu();
    });

    // Window and System Controls
    pinBtn.addEventListener('click', async () => pinBtn.classList.toggle('pinned', await window.api.pinWindow()));
    minimizeBtn.addEventListener('click', () => window.api.minimizeWindow());
    closeBtn.addEventListener('click', () => window.api.closeWindow());

    // App Settings & Menus
    document.getElementById('fullscreen-mode-btn').addEventListener('click', toggleAppFullscreen);
    lightModeBtn.addEventListener('click', () => {
        // Flip to the counterpart palette rather than to a generic light sheet,
        // so the toggle and the swatch grid can never disagree.
        const wasLight = findTheme(currentThemeId).mode === 'light';
        applyTheme(wasLight ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME);
    });

    document.querySelectorAll('[data-view-mode]').forEach(button => {
        button.addEventListener('click', async () => {
            if (isLocked) return;
            if (activeTab === 'settings' && !['horizontal', 'dock', 'fullscreen'].includes(button.dataset.viewMode)) return;
            paintViewModeSelection(await window.api.selectViewMode(button.dataset.viewMode));
        });
    });
    refreshViewModeSelection();

    // Standard window title bar behavior: double-click toggles maximize; dragging
    // the title bar while maximized restores the window into Horizontal mode.
    const headerBarEl = containerEl.querySelector('.header-bar');
    if (headerBarEl) {
        let maxDragStart = null;
        headerBarEl.addEventListener('dblclick', (event) => {
            if (isLocked || event.target.closest('.window-controls')) return;
            toggleAppFullscreen();
        });
        headerBarEl.addEventListener('pointerdown', (event) => {
            if (isLocked || event.button !== 0 || event.target.closest('.window-controls')) return;
            if (!containerEl.classList.contains('app-fullscreen')) return;
            maxDragStart = {
                x: event.screenX,
                y: event.screenY,
                relX: event.clientX / Math.max(1, window.innerWidth),
            };
        });
        window.addEventListener('pointermove', async (event) => {
            if (!maxDragStart) return;
            if (!(event.buttons & 1)) {
                maxDragStart = null;
                return;
            }
            const dx = event.screenX - maxDragStart.x;
            const dy = event.screenY - maxDragStart.y;
            if (Math.hypot(dx, dy) < 6) return;
            const {relX} = maxDragStart;
            maxDragStart = null;
            const nextMode = await window.api.restoreFromMaximizeDrag({
                screenX: event.screenX,
                screenY: event.screenY,
                relX,
            });
            paintViewModeSelection(nextMode);
        });
        const clearMaxDrag = () => { maxDragStart = null; };
        window.addEventListener('pointerup', clearMaxDrag);
        window.addEventListener('pointercancel', clearMaxDrag);
        window.addEventListener('blur', clearMaxDrag);
    }

    toggleLyricsBtn.addEventListener('click', () => {
        areLyricsVisible = !areLyricsVisible;
        containerEl.classList.toggle('lyrics-hidden', !areLyricsVisible);
        window.api.toggleLyricsVisibility(areLyricsVisible);
        updateLyricsDropdownMenu();
    });

    toggleControlsBtn.addEventListener('click', () => {
        areLyricsControlsVisible = !areLyricsControlsVisible;
        containerEl.classList.toggle('lyrics-controls-hidden', !areLyricsControlsVisible);
        updateLyricsDropdownMenu();
    });

    const setLyricsAutoScroll = enabled => {
        isManualScrollEnabled = !enabled;
        window.api.setStoreValue('lyricsAutoScroll', enabled);
        lastActiveLyricIndex = -1;
        applyLyricsInteraction();
    };
    const setLyricsSelection = enabled => {
        lyricsSelectable = enabled;
        window.api.setStoreValue('lyricsSelectable', enabled);
        applyLyricsInteraction();
    };
    document.getElementById('settings-lyrics-autoscroll').addEventListener('change', event => setLyricsAutoScroll(event.target.checked));
    document.getElementById('settings-lyrics-selection').addEventListener('change', event => setLyricsSelection(event.target.checked));
    toggleManualScrollBtn.addEventListener('click', () => setLyricsAutoScroll(isManualScrollEnabled));
    document.getElementById('toggle-lyrics-selection-btn').addEventListener('click', () => setLyricsSelection(!lyricsSelectable));
    const exportCurrentLyrics = async () => {
        if (!rawLyricsText || !currentSongData) return showToast('No lyrics available to export');
        try {
            const result = await window.api.exportLyrics({
                text: rawLyricsText,
                title: currentSongData.title || currentSongData.basename,
                synced: lyrics.isSynced,
            });
            if (result.error) showToast(result.error);
            else if (result.ok) showToast('Lyrics exported', 2600, 'success');
        } catch (error) {
            showToast(`Could not save lyrics: ${error.message}`);
        }
    };
    document.getElementById('export-lyrics-btn').addEventListener('click', exportCurrentLyrics);
    document.getElementById('settings-export-lyrics').addEventListener('click', exportCurrentLyrics);
    document.getElementById('settings-copy-lyrics').addEventListener('click', async () => {
        if (!rawLyricsText) return;
        const text = lyrics.lines.map(line => typeof line === 'string' ? line : line.text).join('\n');
        try {
            await window.api.copyToClipboard(text);
            showToast('Lyrics copied', 2600, 'success');
        } catch (error) {
            showToast(`Could not copy lyrics: ${error.message}`);
        }
    });
    document.getElementById('queue-mode').addEventListener('change', event => {
        queueMode = event.target.checked;
        window.api.setStoreValue('queueMode', queueMode);
    });
    const installShortcut = document.getElementById('install-file-menu');
    const removeShortcut = document.getElementById('remove-file-menu');
    const fileMenuStatus = document.getElementById('file-menu-status');
    const fileMenuTypesEl = document.getElementById('file-menu-types');
    if (fileMenuTypesEl) {
        fileMenuTypesEl.classList.add('file-type-chips');
        fileMenuTypesEl.replaceChildren(...window.RhythmFormats.openable.map(ext => {
            const chip = document.createElement('span');
            chip.className = 'file-type-chip';
            chip.textContent = ext;
            return chip;
        }));
    }
    const fileManagerHint = navigator.userAgent.includes('Windows')
        ? 'In Windows 11, look under Show more options.'
        : navigator.userAgent.includes('Macintosh') ? 'In Finder, open Services or Quick Actions.'
            : 'Dolphin shows the action in the context menu. Nautilus and Nemo list it under Scripts.';
    document.getElementById('file-menu-platform-hint').textContent = fileManagerHint;
    window.api.fileMenuStatus().then(installed => {
        if (!fileMenuStatus.textContent && typeof installed === 'boolean') {
            fileMenuStatus.textContent = installed ? 'Right-click action is enabled.' : 'Right-click action is off.';
        }
    }).catch(() => {});
    for (const [button, enabled] of [[installShortcut, true], [removeShortcut, false]]) {
        button.addEventListener('click', async () => {
            if (installShortcut.disabled || removeShortcut.disabled) return;
            installShortcut.disabled = removeShortcut.disabled = true;
            fileMenuStatus.textContent = enabled ? 'Installing shortcut…' : 'Removing shortcut…';
            try {
                const result = await window.api.configureFileMenu(enabled);
                if (!result.ok) throw new Error(result.error);
                fileMenuStatus.textContent = enabled
                    ? 'Right-click action enabled. Restart your file manager if it does not appear.'
                    : 'Right-click action removed.';
            } catch (error) {
                fileMenuStatus.textContent = error.message || 'Could not change the file manager shortcut.';
            } finally {
                installShortcut.disabled = removeShortcut.disabled = false;
            }
        });
    }

    lyricsOverlayBtn?.addEventListener('click', () => {
        closeAllMenus();
        toggleLyricsOverlay();
    });

    // The strip can be closed from its own button, and the menu label would otherwise
    // still offer to hide something that is already gone.
    window.api.onOverlayClosed?.(() => {
        isLyricsOverlayOpen = false;
        lastOverlayLine = null;
        renderOverlayMenuState();
    });

    // A window that has just opened has missed every push so far.
    window.api.onOverlayRequestState?.(() => {
        isLyricsOverlayOpen = true;
        window.api.overlayStyle(lyricsConfig?.typography || {});
        pushOverlayLine(lastActiveLyricIndex, true);
    });

    editLyricsBtn?.addEventListener('click', () => {
        closeAllMenus();
        openLyricsEditor();
    });
    lyricsEditorCloseBtn?.addEventListener('click', () => closeLyricsEditor());
    lyricsEditorModeTextBtn?.addEventListener('click', () => setEditorMode('text'));
    lyricsEditorModeSyncBtn?.addEventListener('click', () => setEditorMode('sync'));
    lyricsEditorTapBtn?.addEventListener('click', () => tapSyncCurrentLine());
    lyricsEditorUndoBtn?.addEventListener('click', () => undoLastTap());
    lyricsEditorPlayBtn?.addEventListener('click', () => playPauseBtn.click());
    lyricsEditorBackBtn?.addEventListener('click', () => {
        audio.seek(Math.max(0, (audio.seek() || 0) - 3));
    });
    lyricsEditorRestartBtn?.addEventListener('click', () => {
        editorLines.forEach((line) => { line.time = null; });
        editorCursor = 0;
        renderEditorLines();
        setEditorStatus('Timestamps cleared.');
    });
    lyricsEditorSaveBtn?.addEventListener('click', () => saveLyricsFromEditor());

    fullscreenLyricsBtn?.addEventListener('click', () => {
        closeAllMenus();
        setLyricsFullscreen(true);
    });
    lyricsFullscreenCloseBtn?.addEventListener('click', () => setLyricsFullscreen(false));

    // Double-clicking the lyrics is the gesture people try first, in both directions.
    lyricsContainer?.addEventListener('dblclick', () => {
        if (!lyricsSelectable) setLyricsFullscreen(!isLyricsFullscreen);
    });

    // The OS can drop us out of full-screen on its own (the macOS green button, F11).
    // Trusting our own flag alone left the overlay covering a restored dock window.
    window.api.onFullscreenChanged?.((enabled) => {
        if (!enabled && isLyricsFullscreen) {
            if (lyricsHomeParent) {
                lyricsHomeParent.insertBefore(lyricsContainer, lyricsHomeNextSibling);
            }
            lyricsFullscreenEl?.classList.add('hidden');
            document.body.classList.remove('lyrics-fullscreen-open');
            isLyricsFullscreen = false;
            lastActiveLyricIndex = -1;
            lastActiveWordIndex = -1;
        }
    });

    const refetchLyrics = () => {
        if (!currentSongData || currentSongData.filePath !== activePlaybackFilePath) {
            showToast('Open a track to search for lyrics');
            return;
        }
        searchAndDisplayOnlineLyrics(currentSongData, true);
    };
    refetchLyricsBtn.addEventListener('click', refetchLyrics);
    document.getElementById('settings-refetch-lyrics').addEventListener('click', refetchLyrics);
    document.getElementById('lyrics-preferred-source').addEventListener('change', async event => {
        try {
            lyricsConfig = await window.api.lyricsSetConfig({preferredSource: event.target.value});
            renderLyricsSourceOrder();
            if (currentSongData?.filePath && currentSongData.filePath === activePlaybackFilePath) refetchLyrics();
        } catch (error) {
            renderLyricsSourceOrder();
            showToast(`Could not save preferred source: ${error.message}`);
        }
    });

    // Wire menu definitions to native desktop popups (DOM fallback without bridge).
    DROPDOWNS.forEach((menuId, btnId) => {
        const toggleBtn = document.getElementById(btnId);
        const menu = document.getElementById(menuId);
        if (!toggleBtn || !menu) return;

        toggleBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            const recentlyClosedSelf = lastClosedMenuTrigger === toggleBtn && (Date.now() - lastClosedMenuAt) < 350;
            const isAlreadyOpen = menu.classList.contains('show') ||
                (floatingMenuOpen && openMenuTrigger === toggleBtn) ||
                recentlyClosedSelf;
            lastClosedMenuTrigger = null;
            lastClosedMenuAt = 0;
            closeAllMenus();
            if (!isAlreadyOpen) openMenu(menu, toggleBtn);
        });

        // Arrow keys walk the items; Escape closes and returns focus to the
        // trigger. A menu you can open with the keyboard but not traverse is
        // worse than no keyboard support at all.
        menu.addEventListener('keydown', (event) => {
            const items = menuItems(menu);
            if (!items.length) return;
            const index = items.indexOf(document.activeElement);

            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                const next = index < 0
                    ? (step > 0 ? 0 : items.length - 1)
                    : (index + step + items.length) % items.length;
                items[next].focus();
            } else if (event.key === 'Home') {
                event.preventDefault();
                items[0].focus();
            } else if (event.key === 'End') {
                event.preventDefault();
                items[items.length - 1].focus();
            } else if (event.key === 'Escape' || event.key === 'Tab') {
                closeAllMenus();
                toggleBtn.focus();
            }
        });
    });

    // The opacity drawer is gone; opacity now lives in the Settings tab, so the
    // menu item navigates there instead of opening a second surface for one
    // slider.
    if (openTransparencyBtn) {
        openTransparencyBtn.addEventListener('click', () => setActiveTab('settings'));
    }
    if (settingsDrawer && closeDrawerBtn) {
        closeDrawerBtn.addEventListener('click', () => settingsDrawer.classList.remove('show'));
    }

    transparencySlider.addEventListener('input', () => {
        const opacityValue = parseFloat(transparencySlider.value);
        savedWindowOpacity=opacityValue;
        window.api.previewOpacity(opacityValue);
        transparencyValue.textContent = `${Math.round(opacityValue * 100)}%`;
        containerEl.classList.toggle('is-opaque', opacityValue >= 1.0);
    });
    document.documentElement.addEventListener('pointerenter',()=>{opacityHovered=true;refreshWindowOpacity();});
    document.documentElement.addEventListener('pointerleave',()=>{opacityHovered=false;refreshWindowOpacity();});
    transparencySlider.addEventListener('pointerdown',()=>{opacityDragging=true;refreshWindowOpacity();});
    const commitOpacity=()=>{
        opacityDragging=false;
        window.api.setOpacity(savedWindowOpacity);
        refreshWindowOpacity();
    };
    transparencySlider.addEventListener('change',commitOpacity);
    window.addEventListener('pointerup',()=>{if(opacityDragging)commitOpacity();});
    window.addEventListener('pointercancel',()=>{if(opacityDragging)commitOpacity();});
    window.addEventListener('blur',()=>{opacityHovered=false;if(opacityDragging)commitOpacity();else refreshWindowOpacity();});

    goToGithubBtn.addEventListener('click', () => {
        window.api.openGitHub();
    });

    aboutMeBtn.addEventListener('click', () => {
        window.api.openAuthorUrl();
    });

    // volumeContainer.addEventListener('wheel', (event) => {
    //     // Prevent the default scroll behavior
    //     event.preventDefault();
    //
    //     // Check for Shift key for fine-grained control
    //     const isFineControl = event.shiftKey;
    //     const volumeStep = isFineControl ? 0.01 : 0.05;
    //     const scrollDirection = event.deltaY < 0 ? 1 : -1; // Up: 1, Down: -1
    //
    //     // Calculate the new volume, ensuring it stays within the valid range (0 to max)
    //     let newVolume = playbackVolume + (scrollDirection * volumeStep);
    //     newVolume = Math.max(0, Math.min(parseFloat(volumeSlider.max), newVolume));
    //
    //     // Apply the new volume
    //     playbackVolume = parseFloat(newVolume.toFixed(2));
    //     isMuted = playbackVolume === 0;
    //     audio.setVolume(playbackVolume);
    //
    //     // Update the UI and save the state
    //     updateVolumeUI();
    //     window.api.setStoreValue('lastVolume', playbackVolume);
    // });

    lyricsControls.addEventListener('wheel', (event) => {
        // Do nothing if no song is loaded
        if (!currentSound) return;

        // Prevent the default scroll behavior
        event.preventDefault();

        // Define the adjustment step
        const offsetStep = 0.1;
        // Note: Scrolling UP feels like lyrics should come SOONER, so we DECREASE the offset.
        const scrollDirection = event.deltaY < 0 ? -1 : 1;

        // Apply the change
        currentLyricsOffset = parseFloat((currentLyricsOffset + (scrollDirection * offsetStep)).toFixed(2));

        // Update the UI
        updateOffsetDisplay();

        // Save the new offset value
        saveLyricsOffsets();
    });

    // Other UI Listeners
    shuffleBtn.addEventListener('click', () => {
        isShuffled = !isShuffled;
        shuffleBtn.classList.toggle('active', isShuffled);
        if (playlist.length === 0) return;
        const currentTrack = playlist[currentIndex];
        playlist = isShuffled ? shuffleArray(originalPlaylist) : [...originalPlaylist];
        currentIndex = playlist.findIndex(track => track === currentTrack);
        if (currentIndex === -1 && isShuffled && originalPlaylist.length > 0) {
            // If the current track was removed from a shuffled playlist, find its original index
            const originalIndex = originalPlaylist.findIndex(track => track === currentTrack);
            if (originalIndex !== -1) currentIndex = originalIndex;
        }
    });

    loopBtn.addEventListener('click', () => {
        const modes = ['none', 'all', 'one'];
        const currentModeIndex = modes.indexOf(loopMode);
        loopMode = modes[(currentModeIndex + 1) % modes.length];

        updateLoopButtonUI();
        // What comes next just changed, so what should be buffered has too.
        updateNextTrackHint();
    });

    // Speed control (#19 / #23).
    if (speedMenu) {
        speedMenu.querySelectorAll('[data-rate]').forEach((item) => {
            item.addEventListener('click', () => setPlaybackRate(parseFloat(item.dataset.rate)));
        });
    }

    // Scrolling over the speed button nudges it in 0.05 steps.
    if (speedBtn) {
        speedBtn.addEventListener('wheel', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const delta = event.deltaY < 0 ? 0.05 : -0.05;
            setPlaybackRate(parseFloat((playbackRate + delta).toFixed(2)));
        }, {passive: false});
    }

    // --- Tabs, EQ, timer, translation (requests #14, #25, #26, #15, #3) ------

    // Each panel is initialised independently.
    //
    // These used to be four bare calls in a row, so if any one of them threw --
    // a missing element, a renamed id, a half-applied update -- the rest of the
    // DOMContentLoaded body never ran. That is what turned one ReferenceError
    // into a dead progress bar, an artist stuck on "Loading...", lyrics that
    // never scrolled and no restored session: a single failure took the whole
    // startup path with it. A failure in one panel is now contained to that
    // panel, and says so in the console.
    for (const [name, init] of [
        ['equalizer', buildEqualizerUI],
        ['playing app icon', initPlayingIconSettings],
        ['tag editor', initTagEditor],
        ['library', initLibraryPanel],
        ['named playlists', initNamedPlaylists],
        ['remote audio', initRemoteAudio],
        ['audio', initAudioPanel],
        ['audio tools', initMediaTools],
        ['shortcuts', initShortcutsPanel],
    ]) {
        try {
            init();
        } catch (error) {
            console.error(`[init] The ${name} panel failed to start:`, error);
        }
    }

    tabPager?.querySelectorAll('.tab-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
            setActiveTab(dot.dataset.tab);
            if (dot.dataset.tab === 'settings') {
                const dialog = document.getElementById('roadmap-dialog');
                if (dialog?.open && dialog.dataset.embedded === 'true') dialog.close();
                window.settingsNavigation?.home({focus: false});
            }
        });
    });

    // Auto-hiding floating tab bar with Android-style bottom gesture handle.
    const tabBarHandle = document.getElementById('tab-bar-handle');
    if (tabPager && tabBarHandle) {
        const HANDLE_HOVER_DELAY_MS = 650;
        const TAB_LEAVE_HIDE_DELAY_MS = 950;
        const INITIAL_HIDE_DELAY_MS = 2200;
        let handleRevealTimer = null;
        let tabHideTimer = null;
        let tabBarHovered = false;
        let tabBarFocused = false;

        const clearTabTimers = () => {
            clearTimeout(handleRevealTimer);
            handleRevealTimer = null;
            clearTimeout(tabHideTimer);
            tabHideTimer = null;
            tabBarHandle.classList.remove('hovering');
        };

        const hideTabBar = () => {
            if (tabBarHovered || tabBarFocused) return;
            clearTabTimers();
            containerEl.classList.add('tab-bar-hidden');
            tabPager.setAttribute('aria-hidden', 'true');
            tabBarHandle.setAttribute('aria-expanded', 'false');
        };

        const scheduleTabHide = (delay = TAB_LEAVE_HIDE_DELAY_MS) => {
            clearTimeout(tabHideTimer);
            if (tabBarHovered || tabBarFocused) return;
            tabHideTimer = setTimeout(hideTabBar, delay);
        };

        const showTabBar = ({autoHideMs = 0} = {}) => {
            clearTabTimers();
            containerEl.classList.remove('tab-bar-hidden');
            tabPager.removeAttribute('aria-hidden');
            tabBarHandle.setAttribute('aria-expanded', 'true');
            if (autoHideMs > 0) scheduleTabHide(autoHideMs);
        };

        window.__peekTabBar = (delay = 1800) => {
            showTabBar({autoHideMs: tabBarHovered || tabBarFocused ? 0 : delay});
        };

        tabBarHandle.addEventListener('mouseenter', () => {
            if (!containerEl.classList.contains('tab-bar-hidden')) return;
            clearTimeout(handleRevealTimer);
            tabBarHandle.classList.add('hovering');
            handleRevealTimer = setTimeout(() => {
                handleRevealTimer = null;
                tabBarHandle.classList.remove('hovering');
                showTabBar({autoHideMs: 2600});
            }, HANDLE_HOVER_DELAY_MS);
        });

        tabBarHandle.addEventListener('mouseleave', () => {
            clearTimeout(handleRevealTimer);
            handleRevealTimer = null;
            tabBarHandle.classList.remove('hovering');
        });

        tabBarHandle.addEventListener('click', () => {
            showTabBar({autoHideMs: 2600});
        });

        tabPager.addEventListener('mouseenter', () => {
            tabBarHovered = true;
            clearTimeout(tabHideTimer);
            tabHideTimer = null;
            if (containerEl.classList.contains('tab-bar-hidden')) {
                showTabBar();
            }
        });

        tabPager.addEventListener('mouseleave', () => {
            tabBarHovered = false;
            scheduleTabHide(TAB_LEAVE_HIDE_DELAY_MS);
        });

        tabPager.addEventListener('focusin', () => {
            tabBarFocused = true;
            showTabBar();
        });

        tabPager.addEventListener('focusout', (event) => {
            if (tabPager.contains(event.relatedTarget)) return;
            tabBarFocused = false;
            scheduleTabHide(TAB_LEAVE_HIDE_DELAY_MS);
        });

        document.addEventListener('mouseleave', () => {
            tabBarHovered = false;
            clearTimeout(handleRevealTimer);
            handleRevealTimer = null;
            tabBarHandle.classList.remove('hovering');
            scheduleTabHide(TAB_LEAVE_HIDE_DELAY_MS);
        });

        window.addEventListener('blur', () => {
            tabBarHovered = false;
            tabBarFocused = false;
            clearTimeout(handleRevealTimer);
            handleRevealTimer = null;
            tabBarHandle.classList.remove('hovering');
            scheduleTabHide(TAB_LEAVE_HIDE_DELAY_MS);
        });

        // Start visible briefly so new users see the navigation, then tuck away.
        scheduleTabHide(INITIAL_HIDE_DELAY_MS);
    }

    if (eqEnabledEl) {
        eqEnabledEl.addEventListener('change', () => {
            equalizer.setEnabled(eqEnabledEl.checked);
            renderEqualizer();
            persistEqualizer();
        });
    }

    if (eqPresetEl) {
        eqPresetEl.addEventListener('change', () => {
            if (eqPresetEl.value === 'custom') return;
            equalizer.applyPreset(eqPresetEl.value);
            renderEqualizer();
            persistEqualizer();
        });
    }

    if (eqPreampEl) {
        eqPreampEl.addEventListener('input', () => {
            equalizer.setPreamp(eqPreampEl.valueAsNumber);
            drawEqualizerGain(eqPreampEl, equalizer.preampDb);
            eqPresetEl.value = equalizer.presetName;
            persistEqualizer();
        });
    }

    const refreshTimerPresets = () => {
        for (const chip of timerPresetsEl.querySelectorAll('button')) {
            chip.setAttribute('aria-pressed', String(Number(chip.dataset.minutes) === timerCustomEl.valueAsNumber));
        }
    };
    for (const preset of window.RhythmTimer.PRESETS) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'settings-button timer-preset';
        chip.dataset.minutes = String(preset.minutes);
        chip.textContent = preset.label;
        chip.addEventListener('click', () => {
            timerCustomEl.value = String(preset.minutes);
            refreshTimerPresets();
        });
        timerPresetsEl.append(chip);
    }
    refreshTimerPresets();
    timerCustomEl.addEventListener('input', refreshTimerPresets);
    timerModeSleepBtn?.addEventListener('click', () => setTimerMode(window.RhythmTimer.MODES.SLEEP));
    timerModeWorkBtn?.addEventListener('click', () => setTimerMode(window.RhythmTimer.MODES.WORK));
    timerMinus5Btn?.addEventListener('click', () => {
        sleepTimer.adjust(-5);
    });
    timerPlus5Btn?.addEventListener('click', () => {
        sleepTimer.adjust(5);
    });
    timerIndicatorBtn?.addEventListener('click', () => {
        if (!canOpenSettingsForCurrentMode()) {
            showToast('Settings is only available in Horizontal, Dock, or Full screen mode.');
            return;
        }
        setActiveTab('settings');
        window.settingsNavigation?.selectControl('playback', 'timer-form');
    });
    document.getElementById('timer-form').addEventListener('submit', event => {
        event.preventDefault();
        if (!timerCustomEl.reportValidity()) return;
        closeWorkTimerModal();
        sleepTimer.start(timerCustomEl.valueAsNumber, {
            finishTrack: timerFinishTrackEl.checked,
            mode: timerMode,
            message: timerWorkMessageEl?.value,
        });
    });
    timerCancelBtn.addEventListener('click', () => {
        closeWorkTimerModal();
        sleepTimer.cancel();
        renderTimer(0, 'Timer cancelled.');
        timerStartBtn.focus();
    });
    workTimerSnoozeMinusBtn?.addEventListener('click', () => {
        workSnoozeMinutes = Math.max(5, workSnoozeMinutes - 5);
        updateWorkSnoozeUI();
    });
    workTimerSnoozePlusBtn?.addEventListener('click', () => {
        workSnoozeMinutes = Math.min(60, workSnoozeMinutes + 5);
        updateWorkSnoozeUI();
    });
    workTimerSnoozeBtn?.addEventListener('click', () => {
        const minutes = workSnoozeMinutes;
        closeWorkTimerModal();
        setTimerMode(window.RhythmTimer.MODES.WORK);
        sleepTimer.start(minutes, {
            finishTrack: timerFinishTrackEl.checked,
            mode: window.RhythmTimer.MODES.WORK,
            message: timerWorkMessageEl?.value,
        });
        if (currentSound) audio.play();
        setPlaylistStatus(`Work timer snoozed for ${minutes} min.`);
    });
    workTimerMuteBtn?.addEventListener('click', () => {
        workAlarm.toggleMute();
        updateWorkMuteUI();
    });
    workTimerDismissBtn?.addEventListener('click', () => {
        closeWorkTimerModal();
    });

    translateToggleBtn?.addEventListener('click', toggleTranslation);
    document.getElementById('settings-translate-lyrics').addEventListener('click', toggleTranslation);

    const saveTranslationConfig = async () => {
        const settings = {
            provider: translateProviderEl.value,
            endpoint: translateEndpointEl.value.trim(),
            targetLanguage: translateLanguageEl.value,
        };
        translationLanguage = settings.targetLanguage;
        document.getElementById('translate-endpoint-field').hidden = settings.provider !== 'libre';
        const refresh = showTranslation;
        const ticket = audio.ticket;
        resetTranslation();
        if (refresh) displayLyrics(lyrics, audio.ticket);
        const write = translationConfigWrite.catch(() => {}).then(async () => {
            const config = await window.api.getTranslationConfig();
            await window.api.setTranslationConfig({...config, ...settings});
        });
        translationConfigWrite = write;
        try {
            await write;
            if (refresh && ticket === audio.ticket && write === translationConfigWrite && !showTranslation) {
                toggleTranslation();
            }
        } catch (error) {
            if (write === translationConfigWrite) setTranslationStatus('Could not save translation settings: ' + error.message);
        }
    };
    translateLanguageEl.addEventListener('change', saveTranslationConfig);
    translateProviderEl.addEventListener('change', saveTranslationConfig);
    translateEndpointEl.addEventListener('change', saveTranslationConfig);

    // --- Lyric typography & sources (Phase 9) ---
    // `input` rather than `change` on the sliders: the point of a live preview is that
    // it is live. The write behind it is debounced in updateLyricsTypography.
    lyricsFontSizeEl?.addEventListener('input', () => {
        const fontSize = Number(lyricsFontSizeEl.value);
        if (lyricsFontSizeValueEl) lyricsFontSizeValueEl.textContent = `${fontSize}px`;
        updateLyricsTypography({fontSize});
    });
    lyricsLineHeightEl?.addEventListener('input', () => {
        const lineHeight = Number(lyricsLineHeightEl.value);
        if (lyricsLineHeightValueEl) lyricsLineHeightValueEl.textContent = String(lineHeight);
        updateLyricsTypography({lineHeight});
    });
    lyricsFontWeightEl?.addEventListener('change', () => {
        updateLyricsTypography({fontWeight: Number(lyricsFontWeightEl.value)});
    });
    lyricsAlignEl?.addEventListener('change', () => {
        updateLyricsTypography({align: lyricsAlignEl.value});
    });
    loadInstalledLyricFonts();
    lyricsFontFamilyEl?.addEventListener('change', () => {
        updateLyricsTypography({fontFamily: lyricsFontFamilyEl.value.trim()});
    });
    lyricsGeniusTokenEl?.addEventListener('change', async () => {
        lyricsConfig = await window.api.lyricsSetConfig({
            geniusToken: lyricsGeniusTokenEl.value.trim(),
        });
    });
    lyricsAutosaveEl?.addEventListener('change', async () => {
        lyricsConfig = await window.api.lyricsSetConfig({autoSaveLrc: lyricsAutosaveEl.checked});
    });

    // Pause on headphone removal (#3).
    if (pauseOnUnplugEl) {
        pauseOnUnplugEl.addEventListener('change', async () => {
            window.api.setStoreValue('pauseOnUnplug', pauseOnUnplugEl.checked);
            if (pauseOnUnplugEl.checked) await outputWatcher.start(); else outputWatcher.stop();
        });
    }
    for(const [id,key] of [['pause-on-interruption','pauseOnInterruption'],['pause-on-sleep','pauseOnSleep']]){
        document.getElementById(id).addEventListener('change',async event=>{
            const enabled=event.target.checked;
            window.api.setStoreValue(key,enabled);
            if(key==='pauseOnInterruption'){
                if(enabled)interruptionWatcher.start();else interruptionWatcher.stop();
            }
            renderInterruptionStatus(await window.api.audioInterruptionStatus());
        });
    }
    const autoRecommend = document.getElementById('auto-recommend-next');
    songMoodEl.addEventListener('change', async () => {
        const filePath = currentMoodTrack();
        if (!filePath || resettingDiscovery) return;
        const request = ++songMoodRequest;
        songMoodStatus.textContent = '';
        try {
            if (!await window.api.libraryPreferenceSet(filePath, {mood:songMoodEl.value})) {
                throw new Error('Mood save failed');
            }
            if (isPlaylistVisible) renderActiveLibraryView();
        } catch {
            if (request !== songMoodRequest || filePath !== currentMoodTrack()) return;
            await refreshSongMood();
            if (filePath === currentMoodTrack()) songMoodStatus.textContent = 'Could not save the track mood.';
        }
    });
    document.getElementById('discovery-mood').addEventListener('change', event => {
        window.api.setStoreValue('discoveryMood', event.target.value);
        if (isPlaylistVisible) renderActiveLibraryView();
    });

    const resetTrigger = document.getElementById('discovery-reset');
    const resetPanel = document.getElementById('discovery-reset-panel');
    const resetConfirm = document.getElementById('discovery-reset-confirm');
    const resetCancel = document.getElementById('discovery-reset-cancel');
    const resetStatus = document.getElementById('discovery-reset-status');
    const showReset = open => {
        resetPanel.hidden = !open;
        resetTrigger.setAttribute('aria-expanded', String(open));
        (open ? resetCancel : resetTrigger).focus();
    };
    resetTrigger.addEventListener('click', () => {
        resetStatus.textContent = '';
        showReset(resetPanel.hidden);
    });
    resetCancel.addEventListener('click', () => showReset(false));
    resetConfirm.addEventListener('click', async () => {
        if (resetPanel.hidden || resettingDiscovery) return;
        resettingDiscovery = true;
        resetConfirm.disabled = resetCancel.disabled = resetTrigger.disabled = true;
        songMoodRequest++;
        songMoodEl.disabled = true;
        resetStatus.textContent = '';
        try {
            if (!await window.api.libraryPreferencesReset()) throw new Error('Discovery reset failed');
            resetTrigger.disabled = false;
            showReset(false);
            resetStatus.textContent = 'Discovery feedback cleared.';
            if (isPlaylistVisible) renderActiveLibraryView();
        } catch {
            resetStatus.textContent = 'Could not clear discovery feedback.';
        } finally {
            resettingDiscovery = false;
            resetConfirm.disabled = resetCancel.disabled = resetTrigger.disabled = false;
            refreshSongMood();
        }
    });
    if (autoRecommend) {
        window.api.getStoreValue('autoRecommendNext').then((value) => {
            autoRecommend.checked = Boolean(value);
        });
        autoRecommend.addEventListener('change', () =>
            window.api.setStoreValue('autoRecommendNext', autoRecommend.checked));
    }

    // --- Rooms / streaming ----------------------------------------------------

    const submitRoom = async event => {
        event.preventDefault();
        if (room.connected || roomReconnecting || roomHostBtn.disabled || roomJoinBtn.disabled) return;
        const hosting = event.currentTarget.id === 'room-host-form';
        const serverUrl = roomServerEl.value.trim().replace(/\/+$/, '');
        const name = roomNameEl.value.trim();
        const code = roomJoinCodeEl.value.trim().toUpperCase();
        if (!/^https?:\/\/[^/]/i.test(serverUrl) || !roomServerEl.checkValidity()) {
            roomFeedbackEl.textContent = 'Enter a server address starting with https:// or http://.';
            roomServerEl.focus();
            return;
        }
        if (!hosting && !/^[A-Z0-9]{6}$/.test(code)) {
            roomFeedbackEl.textContent = 'Enter the six letters or digits from the room invite.';
            roomJoinCodeEl.focus();
            return;
        }
        const password = hosting ? roomHostPasswordEl.value : roomPasswordEl.value;
        // The welcome event can deliver the first playback snapshot before the IPC returns.
        if (!hosting) room.password = password;
        roomHostBtn.disabled = roomJoinBtn.disabled = true;
        roomFeedbackEl.textContent = hosting ? 'Starting room…' : 'Joining room…';
        try {
            const result = hosting
                ? await window.api.roomCreate({
                    serverUrl, name: name || 'Host', password, secret: roomSecretEl.value,
                    everyoneCanControl: roomEveryoneControlsEl.checked,
                })
                : await window.api.roomJoin({serverUrl, name: name || 'Guest', password, code});
            if (!result.ok) throw new Error(result.error);
            window.api.setStoreValue('roomServerUrl', serverUrl);
            window.api.setStoreValue('roomDisplayName', name);
            roomSecretEl.value = roomHostPasswordEl.value = roomPasswordEl.value = '';
            if (room.connected && activeTab === 'settings') roomCopyLinkBtn.focus();
        } catch (error) {
            if (!hosting) delete room.password;
            roomFeedbackEl.textContent = (hosting ? 'Could not start room: ' : 'Could not join: ') + error.message;
        } finally {
            roomHostBtn.disabled = roomJoinBtn.disabled = false;
        }
    };
    document.getElementById('room-host-form').addEventListener('submit', submitRoom);
    document.getElementById('room-join-form').addEventListener('submit', submitRoom);

    document.getElementById('room-upload-song').addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        roomFeedbackEl.textContent = '';
        try {
            const result = await window.api.roomUploadSong(document.getElementById('room-upload-position').value);
            if (!result.ok && !result.cancelled) throw new Error(result.error);
            if (result.ok) roomFeedbackEl.textContent = 'Song uploaded. Waiting for the host to add it.';
        } catch (error) {
            roomFeedbackEl.textContent = 'Upload failed: ' + error.message;
        } finally { button.disabled = false; }
    });

    document.getElementById('room-telegram-pair').addEventListener('click', async event => {
        const button = event.currentTarget;
        const activeRoom = room.code;
        button.disabled = true;
        roomTelegramCodeEl.textContent = 'Requesting pairing code…';
        try {
            const result = await window.api.roomTelegramPair();
            if (!result.ok) throw new Error(result.error || 'Pairing failed');
            if (room.connected && room.code === activeRoom) {
                roomTelegramCodeEl.textContent = 'Send /pair ' + result.code + ' to @' + result.botUsername + ' within 10 minutes.';
            }
        } catch (error) {
            if (room.connected && room.code === activeRoom) {
                roomTelegramCodeEl.textContent = 'Telegram unavailable: ' + error.message;
            }
        } finally { button.disabled = false; }
    });

    roomLeaveBtn.addEventListener('click', async () => {
        roomLeaveBtn.disabled = true;
        try {
            await window.api.roomLeave();
            room = {connected: false, isHost: false, code: null, serverUrl: null, members: []};
            roomReconnecting = false;
            roomTelegramCodeEl.textContent = '';
            roomFeedbackEl.textContent = 'You left the room.';
            renderRoomUI();
            if (window.settingsNavigation?.active === 'sharing') {
                window.settingsNavigation.selectControl('sharing', 'room-join-code');
            }
            document.getElementById('room-join-code')?.focus();
        } catch (error) {
            roomFeedbackEl.textContent = 'Could not leave: ' + error.message;
        } finally { roomLeaveBtn.disabled = false; }
    });

    roomCopyLinkBtn.addEventListener('click', async () => {
        if (!room.code || !room.serverUrl) return;
        try {
            await window.api.copyToClipboard(room.serverUrl + '/r/' + room.code);
            roomFeedbackEl.textContent = 'Invite link copied.';
        } catch (error) {
            roomFeedbackEl.textContent = 'Could not copy the invite link: ' + error.message;
        }
    });

    // Server -> app events.
    // Member-side: follow the host.
    window.api.onRoomEvent('room:state', ({state}) => applyRemoteState(state));
    window.api.onRoomEvent('room:settings', ({settings}) => applyRemoteSettings(settings));
    window.api.onRoomEvent('room:lyrics', ({lyrics: payload}) => applyRemoteLyrics(payload));
    window.api.onRoomEvent('room:library', ({library}) => {
        if (room.isHost || !library) return;
        room.remoteLibrary = library;
        if (librarySearchInput?.value.trim()) runLibrarySearch(librarySearchInput.value);
        else renderRemoteQueue();
    });
    window.api.onRoomEvent('room:host-gone', () => {
        audio.pause();
        roomFeedbackEl.textContent = 'The host disconnected. Waiting for them to return.';
        setPlaylistStatus(roomFeedbackEl.textContent);
    });
    window.api.onRoomEvent('room:host-back', () => {
        roomFeedbackEl.textContent = 'The host is back.';
        setPlaylistStatus(roomFeedbackEl.textContent);
    });

    // Drift correction runs once a second while following a room.
    setInterval(correctRemoteDrift, 1000);

    window.api.onRoomEvent('room:track-ids', (map) => {
        trackIdCache = new Map(Object.entries(map || {}));
        publishRoomState();
    });

    window.api.onRoomEvent('room:members', ({members}) => {
        room.members = members || [];
        renderRoomUI();
    });

    window.api.onRoomEvent('room:control', (message) => {
        if (room.isHost) applyRoomControl(message);
    });
    window.api.onRoomEvent('room:incoming-track', ({filePath, position}) => {
        if (room.isHost) enqueue(filePath, position);
    });
    window.api.onRoomEvent('room:upload-accepted', () => {
        roomFeedbackEl.textContent = 'The host added your song to the queue.';
        setPlaylistStatus(roomFeedbackEl.textContent);
    });

    window.api.onRoomEvent('room:welcome', (message) => {
        roomFeedbackEl.textContent = roomReconnecting ? 'Reconnected to the room.' : '';
        roomReconnecting = false;
        room.connected = true;
        room.code = message.room?.code || room.code;
        room.serverUrl = message.serverUrl || room.serverUrl;
        room.members = message.members || room.members;
        if (message.role) room.isHost = message.role === 'host';
        room.role = message.role || room.role;
        if (message.library) room.remoteLibrary = message.library;
        renderRoomUI();
        renderLibraryViewChips();
        renderActiveLibraryView();
        if (room.isHost) {
            publishRoomLibrary(); publishRoomState(); publishRoomSettings(); publishRoomLyrics();
        } else if (message.state) applyRemoteState(message.state);
    });

    window.api.onRoomEvent('room:disconnected', ({reconnecting}) => {
        if (!room.connected && !roomReconnecting) return;
        room.connected = false;
        roomReconnecting = reconnecting;
        if (!room.isHost) audio.pause();
        roomTelegramCodeEl.textContent = '';
        roomFeedbackEl.textContent = reconnecting ? 'Connection lost. Trying to reconnect…' : 'Room disconnected.';
        renderRoomUI();
        setPlaylistStatus(roomFeedbackEl.textContent);
    });

    window.api.onRoomEvent('room:kicked', () => {
        room = {connected: false, isHost: false, code: null, serverUrl: null, members: []};
        roomReconnecting = false;
        audio.pause();
        roomFeedbackEl.textContent = 'You were removed from the room.';
        renderRoomUI();
        setPlaylistStatus(roomFeedbackEl.textContent);
    });
    window.api.onRoomEvent('room:error', ({error}) => {
        if (!roomReconnecting) roomFeedbackEl.textContent = 'Room: ' + error;
        setPlaylistStatus('Room: ' + error);
    });

    // Publish state on a timer rather than on every event: members extrapolate between
    // updates, so 2Hz is ample and keeps traffic low with many listeners.
    roomPublishTimer = setInterval(publishRoomState, 500);

    // Push a state update the moment anything meaningful changes, so a press feels instant.
    audio.on('statechange', () => publishRoomState());
    audio.on('ratechange', () => { publishRoomState(); publishRoomSettings(); });

    // --- Tray (request #5) ---------------------------------------------------

    const updateTrayMenuUI = () => {
        if (!minimizeTrayLabel) return;
        minimizeTrayLabel.textContent = 'Close to tray';
        minimizeTrayBtn?.classList.toggle('active', minimizeToTray);
        minimizeTrayBtn?.setAttribute('aria-pressed', String(minimizeToTray));
    };

    if (minimizeTrayBtn) {
        minimizeTrayBtn.addEventListener('click', async () => {
            minimizeToTray = await window.api.setMinimizeToTray(!minimizeToTray);
            updateTrayMenuUI();
        });
    }

    if (hideToTrayBtn) {
        hideToTrayBtn.addEventListener('click', () => window.api.hideToTray());
    }

    // Surface shortcut collisions rather than leaving the user wondering why their
    // hotkey does nothing.
    window.api.onShortcutConflicts((conflicts) => {
        if (!conflicts || conflicts.length === 0) return;
        const names = conflicts.map(c => c.accelerator).join(', ');
        console.warn('Global shortcuts unavailable:', conflicts);
        document.getElementById('shortcut-status').textContent = 'Unavailable system shortcuts: ' + names;
        setPlaylistStatus(`Shortcut(s) unavailable: ${names}`);
    });

    toggleMagnifierBtn.addEventListener('click', () => {
        isMagnifierEnabled = !isMagnifierEnabled;
        window.api.setStoreValue('magnifierEnabled', isMagnifierEnabled);
        updateMagnifierUI();
    });

    likeBtn.addEventListener('click', () => {
        if (currentIndex < 0) return; // No song loaded

        const currentPath = playlist[currentIndex];
        const favoriteIndex = favoritesPlaylist.indexOf(currentPath);

        if (favoriteIndex > -1) {
            favoritesPlaylist.splice(favoriteIndex, 1); // Unlike
        } else {
            favoritesPlaylist.push(currentPath); // Like
        }

        updateLikeButtonUI();
        saveFavorites();
    });

    // Lyrics Offset Press-and-Hold Logic
    const setupHoldListener = (buttonElement, adjustment) => {
        let holdDelayTimer = null;
        let holdRepeatTimer = null;
        const HOLD_DELAY_MS = 500;
        const HOLD_INTERVAL_MS = 100;

        const stopHold = () => {
            clearTimeout(holdDelayTimer);
            clearInterval(holdRepeatTimer);
            saveLyricsOffsets(); // Save the final value when the user lets go
        };

        const applyChange = () => {
            currentLyricsOffset = parseFloat((currentLyricsOffset + adjustment).toFixed(2));
            updateOffsetDisplay();
            saveLyricsOffsets();
        };

        const startHold = () => {
            applyChange(); // Immediate change on first click
            holdDelayTimer = setTimeout(() => {
                holdRepeatTimer = setInterval(applyChange, HOLD_INTERVAL_MS);
            }, HOLD_DELAY_MS);
        };

        buttonElement.addEventListener('mousedown', startHold);
        ['mouseup', 'mouseleave'].forEach(evt => buttonElement.addEventListener(evt, stopHold));
    };

    if (lyricsOffsetMinusBtn && lyricsOffsetPlusBtn) {
        setupHoldListener(lyricsOffsetMinusBtn, -0.1);
        setupHoldListener(lyricsOffsetPlusBtn, 0.1);
    }

    // Lyrics area wheel shortcuts:
    //   Ctrl + Wheel  -> zoom lyrics font size in/out
    //   Shift + Wheel -> increase/decrease lyrics sync offset by 0.1s
    const lyricsWheelTarget = lyricsContainer?.closest('.lyrics-section') || lyricsContainer;
    const handleLyricsWheel = (event) => {
        if (isLocked) return;
        const delta = event.deltaY || event.deltaX;
        if (!delta) return;

        if (event.ctrlKey && !event.altKey && !event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            const minSize = Number(lyricsFontSizeEl?.min) || 11;
            const maxSize = Number(lyricsFontSizeEl?.max) || 34;
            const currentSize = Number(lyricsConfig?.typography?.fontSize ?? lyricsFontSizeEl?.value ?? 15);
            const step = delta < 0 ? 1 : -1;
            const fontSize = Math.max(minSize, Math.min(maxSize, currentSize + step));
            if (fontSize !== currentSize) {
                if (lyricsFontSizeEl) lyricsFontSizeEl.value = String(fontSize);
                if (lyricsFontSizeValueEl) lyricsFontSizeValueEl.textContent = `${fontSize}px`;
                updateLyricsTypography({fontSize});
            }
            window.RhythmToasts.show(`Lyrics size ${fontSize}px`, {
                key: 'lyrics-zoom', icon: 'lyrics', duration: 1400, announce: false,
            });
            return;
        }

        if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            const step = delta < 0 ? 0.1 : -0.1;
            currentLyricsOffset = parseFloat((currentLyricsOffset + step).toFixed(2));
            updateOffsetDisplay();
            saveLyricsOffsets();
            const sign = currentLyricsOffset > 0 ? '+' : '';
            window.RhythmToasts.show(`Lyrics sync ${sign}${currentLyricsOffset.toFixed(1)}s`, {
                key: 'lyrics-offset', icon: 'lyrics', duration: 1400, announce: false,
            });
        }
    };
    lyricsWheelTarget?.addEventListener('wheel', handleLyricsWheel, {passive: false});
    lyricsFullscreenEl?.addEventListener('wheel', handleLyricsWheel, {passive: false});

    // --- File Context Menu (request #13) -------------------------------------

    /** The path of the track the file menu acts on, or null if nothing is loaded. */
    const activePath = () =>
        (currentIndex > -1 && playlist[currentIndex]) ? playlist[currentIndex] : null;

    /** Flashes the item green so the user knows a clipboard write happened. */
    const flash = (element) => {
        if (!element) return;
        element.classList.add('copy-success');
        setTimeout(() => element.classList.remove('copy-success'), 1200);
    };

    /** Wires a menu item that needs the current path. */
    const onFileAction = (button, handler) => {
        if (!button) return;
        button.addEventListener('click', async () => {
            const filePath = activePath();
            if (!filePath) return;
            await handler(filePath, button);
        });
    };

    onFileAction(showFileBtn, (filePath) => window.api.showFileInFolder(filePath));
    onFileAction(openFileExternalBtn, (filePath) => window.api.openPath(filePath));
    onFileAction(openFolderExternalBtn, (filePath) => window.api.openContainingFolder(filePath));

    onFileAction(copyPathBtn, (filePath, button) => {
        window.api.copyToClipboard(filePath);
        flash(button);
    });

    onFileAction(copyFilenameBtn, (filePath, button) => {
        window.api.copyToClipboard(filePath.split(/[\\/]/).pop());
        flash(button);
    });

    onFileAction(copyFolderPathBtn, (filePath, button) => {
        window.api.copyToClipboard(filePath.replace(/[\\/][^\\/]*$/, ''));
        flash(button);
    });

    onFileAction(copyTagsBtn, async (filePath, button) => {
        // Re-resolve rather than reading the on-screen labels: this runs the full
        // tag + filename + sibling analysis, so it is right even when the tags are blank.
        const resolved = await window.api.libraryResolveTrack(filePath);
        window.api.copyToClipboard(`${resolved.title} - ${resolved.artist}`);
        flash(button);
    });

    onFileAction(excludeTrackBtn, async (filePath) => {
        const {excluded} = await window.api.toggleExclusion(filePath);
        await refreshExclusionState(filePath);

        if (excluded) {
            // Drop it from the live queue immediately, otherwise the exclusion appears
            // to do nothing until the folder is reopened.
            const index = playlist.indexOf(filePath);
            if (index > -1) removeFromQueue(index);
        }
    });

    onFileAction(deleteFileBtn, async (filePath) => {
        const name = filePath.split(/[\\/]/).pop();
        // shell.trashItem is recoverable, but this is still destructive enough to confirm.
        if (!window.confirm(`Move to trash?\n\n${name}`)) return;

        const result = await window.api.deleteFile(filePath);
        if (!result.ok) {
            setPlaylistStatus(`Could not delete: ${result.reason}`);
            return;
        }
        const index = playlist.indexOf(filePath);
        if (index > -1) removeFromQueue(index);
    });

    // --- Playlist panel + search --------------------------------------------

    if (togglePlaylistBtn) togglePlaylistBtn.addEventListener('click', () => togglePlaylistPanel());
    if (closePlaylistBtn) closePlaylistBtn.addEventListener('click', () => togglePlaylistPanel(false));
    if (playFavoritesBtn) playFavoritesBtn.addEventListener('click', () => playFavorites());

    if (librarySearchInput) {
        // Debounced: the index is searched on every keystroke over IPC, and a fast
        // typist would otherwise queue a dozen round trips.
        librarySearchInput.addEventListener('input', () => {
            clearTimeout(searchDebounce);
            searchDebounce = setTimeout(() => room.connected && !room.isHost
                ? runLibrarySearch(librarySearchInput.value) : renderActiveLibraryView(), 180);
        });

        librarySearchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                librarySearchInput.value = '';
                renderActiveLibraryView();
                togglePlaylistPanel(false);
            }
        });
    }

    for (const id of ['playlist-filter','playlist-sort']) {
        document.getElementById(id).addEventListener('change', () => {
            playlistResults.scrollTop = 0;
            renderActiveLibraryView();
        });
    }

    window.api.onScanProgress(({found}) => {
        if (isPlaylistVisible) setPlaylistStatus(`Scanning... ${found} files found`);
    });

    window.api.onScanTruncated(({count}) => {
        setPlaylistStatus(`Stopped at ${count} files — that folder is very large.`);
    });

    window.api.onLibraryUpdated(({trackCount}) => {
        if (isPlaylistVisible && activeLibraryView === 'all') { renderActiveLibraryView(); return; }
        if (isPlaylistVisible && !librarySearchInput?.value) {
            setPlaylistStatus(`Library: ${trackCount} tracks indexed`);
        }
    });

    // --- Application Startup Logic ---

    // Fired on a normal app launch.
    window.api.onRestoreState(async () => {
        await loadAppSettings();
        await restoreLastPlaybackState();
        startUiLoopOnce();
        document.documentElement.dataset.appReady = 'true';
    });

    // Fired when the app is launched by opening a file.
    let launchChain = Promise.resolve();
    window.api.onLaunchFiles(launch => {
        launchChain = launchChain.then(async () => {
        const ready=document.documentElement.dataset.appReady==='true';
        if(!ready) {
            await loadAppSettings();
            if (launch.enqueue || queueMode) await restoreLastPlaybackState();
        }
        if (launch.enqueue) {
            for (const file of launch.files) enqueue(file, QUEUE_POSITIONS.END, true);
        } else await loadPlaylistAndPlay(launch.files);
        startUiLoopOnce();document.documentElement.dataset.appReady='true';
        }).catch(error => { console.error(error); showToast('Could not open files', 4200, 'error'); });
    });
    window.api.onFilePathReceived(async (filePath) => {
        await loadAppSettings(); // Still need to load theme, volume, etc.
        loadPlaylistAndPlay([filePath]); // But play the new file.
        startUiLoopOnce();
        document.documentElement.dataset.appReady = 'true';
    });

    // --- Global Volume Scroll ---
    // Wheel-to-change-volume, scoped to two targets: the album art and the volume
    // button.
    //
    // This used to be an *exclusion* list on the whole window, which meant the
    // wheel changed the volume anywhere the list had not thought of -- including
    // the Library, Tags and Settings panels, where it made them impossible to
    // scroll. An allow-list cannot rot the same way: a new panel is scrollable by
    // default rather than by remembering to exempt it.
    const VOLUME_WHEEL_TARGETS = '#album-art-wrapper, .volume-control-wrapper';

    containerEl.addEventListener('wheel', (event) => {
        if (!event.target.closest(VOLUME_WHEEL_TARGETS)) return;

        event.preventDefault();

        const isFineControl = event.shiftKey;
        const volumeStep = isFineControl ? 0.01 : 0.05;
        const scrollDirection = event.deltaY < 0 ? 1 : -1; // Up increases volume, Down decreases.

        let newVolume = playbackVolume + (scrollDirection * volumeStep);
        // Clamp the new volume within the allowed range (0 to max, which could be 2 for boost).
        newVolume = Math.max(0, Math.min(parseFloat(volumeSlider.max), newVolume));

        // Apply the new volume and update the UI/state directly.
        playbackVolume = parseFloat(newVolume.toFixed(2));
        showVolumeFeedback(playbackVolume);
        isMuted = playbackVolume === 0;
        audio.setVolume(playbackVolume);

        updateVolumeUI(); // This updates the slider's visual position and the mute icon.
        window.api.setStoreValue('lastVolume', playbackVolume);
    });

    // Signal to the main process that the renderer is ready for startup instructions.
    window.api.rendererReady();
});


// --- Global Event Listeners ---

// Closes dropdowns on any click except the ones that should not dismiss.
//
// The previous version exempted the whole menu so that the version readout would
// not shut it -- but that also meant picking an item left the menu hanging open,
// which is wrong for every menu anywhere. Only the genuinely non-actionable rows
// are exempt now; choosing an item closes the menu, as it should.
window.addEventListener('click', (event) => {
    if (event.target.closest?.('select')) return;
    const insideMenu = event.target.closest?.('.dropdown-menu');
    if (insideMenu) {
        const inert = event.target.closest('.version-display, .menu-label');
        if (inert) return;
    }
    closeAllMenus();
});

// --- Drag and Drop (whole window) ---
//
// Request #20: these were bound to #container, so drops over the lyrics pane, the
// dropdown menus or the settings drawer fell through to the default handler and
// Electron navigated the window to the dropped file. Binding to `document` catches
// every descendant regardless of which child is under the cursor.
//
// dragenter/dragleave fire once per element boundary crossed, so a naive
// add/remove flickers constantly as the cursor moves between children. A depth
// counter tracks how many nested elements we are currently inside.
let dragDepth = 0;

const isFileDrag = (event) =>
    Array.from(event.dataTransfer?.types || []).includes('Files');

document.addEventListener('dragenter', (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth++;
    containerEl.classList.add('drag-over');
});

document.addEventListener('dragover', (event) => {
    if (!isFileDrag(event)) return;
    // Required, or the browser refuses the drop entirely.
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
});

document.addEventListener('dragleave', (event) => {
    if (!isFileDrag(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) containerEl.classList.remove('drag-over');
});

document.addEventListener('drop', async (event) => {
    if (isLocked) { event.preventDefault(); return; }
    event.preventDefault();
    dragDepth = 0;
    containerEl.classList.remove('drag-over');

    const droppedPaths = Array.from(event.dataTransfer.files)
        .map(f => window.api.getPathForFile ? window.api.getPathForFile(f) : f.path)
        .filter(Boolean);

    if (droppedPaths.length === 0) return;

    const processedFiles = await window.api.processDroppedPaths(droppedPaths);
    if (processedFiles && processedFiles.length > 0) {
        loadPlaylistAndPlay(processedFiles);
    }
});

// Keyboard Shortcuts
window.addEventListener('keydown', (event) => {
    if (event.key === 'F11') { event.preventDefault(); if (!isLocked) toggleAppFullscreen(); return; }
    if (event.key === 'Escape' && containerEl.classList.contains('app-fullscreen') && !isLyricsFullscreen &&
        !document.querySelector('.dropdown-menu.show') && !document.querySelector('dialog[open]')) {
        event.preventDefault(); toggleAppFullscreen(); return;
    }
    // Escape backs out one layer at a time: menu, then panel, then nothing.
    // It has to run before the INPUT guard so it still works from the search box.
    // The editor owns the keyboard while it is open: Space taps rather than
    // toggling playback, and the transport shortcuts would fight the sync flow.
    if (isLyricsEditorOpen) {
        if (event.key === 'Escape') {
            closeLyricsEditor();
            event.preventDefault();
            return;
        }
        if (event.target.tagName === 'TEXTAREA' || event.target.tagName === 'INPUT') return;
        if (editorMode !== 'sync') return;

        if (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter') {
            tapSyncCurrentLine();
            event.preventDefault();
        } else if (event.code === 'Backspace') {
            undoLastTap();
            event.preventDefault();
        } else if (event.code === 'KeyP') {
            playPauseBtn.click();
            event.preventDefault();
        } else if (event.code === 'ArrowLeft') {
            audio.seek(Math.max(0, (audio.seek() || 0) - 3));
            event.preventDefault();
        }
        return;
    }

    if (event.key === 'Escape') {
        // Quick Search sits above all tabs and panels.
        if (isQuickSearchOpen()) {
            closeQuickSearch();
            event.preventDefault();
            return;
        }
        // Full screen is the outermost layer, so it backs out first.
        if (isLyricsFullscreen) {
            setLyricsFullscreen(false);
            event.preventDefault();
            return;
        }
        if (document.querySelector('.dropdown-menu.show')) {
            closeAllMenus();
            openMenuTrigger?.focus();
            event.preventDefault();
            return;
        }
        if (activeTab !== 'player') {
            setActiveTab('player');
            event.preventDefault();
            return;
        }
    }

    // Ctrl+L locks and unlocks. Deliberately before the INPUT guard and before the
    // lock check itself, since it has to remain the one working control.
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
        setLocked(!isLocked);
        event.preventDefault();
        return;
    }

    // While locked, every other shortcut is ignored too -- a lock that only
    // blocked the mouse would not be a lock.
    if (isLocked) return;

    // Ctrl/Cmd + P opens Quick Search from anywhere (even inside inputs).
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyP') {
        event.preventDefault();
        openQuickSearch();
        return;
    }

    // Ctrl/Cmd + 1/2/3 and Ctrl+Tab switch tabs even when a control is focused.
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        if (event.code === 'Digit1') {
            event.preventDefault();
            closeQuickSearch();
            setActiveTab('player');
            return;
        }
        if (event.code === 'Digit2') {
            event.preventDefault();
            closeQuickSearch();
            setActiveTab('playlist');
            return;
        }
        if (event.code === 'Digit3') {
            event.preventDefault();
            closeQuickSearch();
            setActiveTab('settings');
            return;
        }
        if (event.code === 'Tab') {
            event.preventDefault();
            closeQuickSearch();
            const order = ['player', 'playlist', 'settings'];
            const idx = Math.max(0, order.indexOf(activeTab));
            const nextIdx = (idx + (event.shiftKey ? -1 : 1) + order.length) % order.length;
            setActiveTab(order[nextIdx]);
            return;
        }
        if (event.code === 'KeyO' && !event.shiftKey) {
            event.preventDefault();
            openFileBtn?.click();
            return;
        }
    }

    if (isQuickSearchOpen()) return;

    if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') return;
    if (event.target.closest?.(':is(#tab-settings, #roadmap-dialog)')) {
        if (event.target.closest('select, textarea')) return;
        if (event.code === 'Space' && event.target.closest('button, summary')) return;
    }

    let handled = false;
    if (event.shiftKey) {
        // --- Shortcuts with Shift ---
        if (event.code === 'ArrowRight') {
            nextBtn.click();
            handled = true;
        } else if (event.code === 'ArrowLeft') {
            prevBtn.click();
            handled = true;
        }
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        // --- Shortcuts without modifiers ---
        const seekTime = 5; // 5 seconds
        if (event.code === 'ArrowRight' && currentSound) {
            audio.seek(audio.seek() + seekTime);
            handled = true;
        } else if (event.code === 'ArrowLeft' && currentSound) {
            audio.seek(audio.seek() - seekTime);
            handled = true;
        } else if (event.code === 'Space') {
            playPauseBtn.click();
            handled = true;
        } else if (event.code === 'ArrowUp') {
            volumeSlider.dispatchEvent(new Event('input', {detail: {value: Math.min(parseFloat(volumeSlider.max), playbackVolume + 0.05)}}));
            handled = true;
        } else if (event.code === 'ArrowDown') {
            volumeSlider.dispatchEvent(new Event('input', {detail: {value: Math.max(0, playbackVolume - 0.05)}}));
            handled = true;
        } else if (event.code === 'KeyM') {
            volumeBtn.click();
            handled = true;
        } else if (event.code === 'KeyS') {
            shuffleBtn?.click();
            handled = true;
        } else if (event.code === 'KeyR') {
            loopBtn?.click();
            handled = true;
        } else if (event.code === 'KeyL') {
            likeBtn?.click();
            handled = true;
        } else if (event.code === 'KeyB') {
            document.getElementById('ab-repeat-btn')?.click();
            handled = true;
        } else if (event.code === 'KeyQ') {
            openSettingsSection('audio', 'eq-enabled');
            handled = true;
        } else if (event.code === 'KeyT') {
            openSettingsSection('playback', 'timer-form');
            handled = true;
        } else if (event.code === 'KeyO') {
            openFolderBtn?.click();
            handled = true;
        } else if (event.code === 'Slash') {
            openQuickSearch();
            handled = true;
        } else if (event.code === 'Digit1') {
            setActiveTab('player');
            handled = true;
        } else if (event.code === 'Digit2') {
            setActiveTab('playlist');
            handled = true;
        } else if (event.code === 'Digit3') {
            setActiveTab('settings');
            handled = true;
        } else if (event.code === 'KeyF') {
            setLyricsFullscreen(!isLyricsFullscreen);
            handled = true;
        } else if (event.code === 'KeyE') {
            openLyricsEditor();
            handled = true;
        } else if (event.code === 'BracketRight') {
            setPlaybackRate(parseFloat((playbackRate + 0.05).toFixed(2)));
            handled = true;
        } else if (event.code === 'BracketLeft') {
            setPlaybackRate(parseFloat((playbackRate - 0.05).toFixed(2)));
            handled = true;
        } else if (event.code === 'Backslash') {
            setPlaybackRate(1.0);
            handled = true;
        }
    }

    if (handled) event.preventDefault();
});

// --- Quick Search & Path Launcher -------------------------------------------

function openSettingsSection(category, controlId) {
    if (!canOpenSettingsForCurrentMode()) {
        showToast('Settings is only available in Horizontal, Dock, or Full screen mode.');
        return;
    }
    closeQuickSearch();
    setActiveTab('settings');
    window.settingsNavigation?.selectControl(category, controlId);
}

const quickSearchModal = document.getElementById('quick-search-modal');
const quickSearchInput = document.getElementById('quick-search-input');
const quickSearchResultsEl = document.getElementById('quick-search-results');
const quickSearchStatusEl = document.getElementById('quick-search-status');
let quickSearchItems = [];
let quickSearchSelectedIndex = 0;
let quickSearchTicket = 0;
let quickSearchReturnFocus = null;

function isQuickSearchOpen() {
    return Boolean(quickSearchModal && !quickSearchModal.classList.contains('hidden'));
}

function cleanPathInput(raw) {
    let text = String(raw || '').trim();
    if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
        text = text.slice(1, -1).trim();
    }
    return text;
}

function looksLikeFilePath(raw) {
    const text = cleanPathInput(raw);
    if (!text) return false;
    return /^[a-zA-Z]:[\\/]/.test(text)
        || /^\\\\[^\\]/.test(text)
        || /^\/[^\s]/.test(text)
        || /^~[\\/]/.test(text);
}

function renderQuickSearchList() {
    if (!quickSearchResultsEl) return;
    quickSearchResultsEl.replaceChildren();
    if (!quickSearchItems.length) return;
    quickSearchSelectedIndex = Math.max(0, Math.min(quickSearchSelectedIndex, quickSearchItems.length - 1));
    quickSearchItems.forEach((item, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quick-search-item' + (index === quickSearchSelectedIndex ? ' selected' : '');
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(index === quickSearchSelectedIndex));
        const meta = document.createElement('div');
        meta.className = 'quick-search-item-meta';
        const title = document.createElement('span');
        title.className = 'quick-search-item-title';
        title.textContent = item.title;
        meta.append(title);
        if (item.subtitle) {
            const sub = document.createElement('span');
            sub.className = 'quick-search-item-sub';
            sub.textContent = item.subtitle;
            meta.append(sub);
        }
        btn.append(meta);
        if (item.badge) {
            const badge = document.createElement('span');
            badge.className = 'quick-search-item-badge';
            badge.textContent = item.badge;
            btn.append(badge);
        }
        btn.addEventListener('mouseenter', () => {
            quickSearchSelectedIndex = index;
            updateQuickSearchSelection();
        });
        btn.addEventListener('click', event => {
            activateQuickSearchItem(index, {enqueueOnly: event.shiftKey});
        });
        quickSearchResultsEl.append(btn);
    });
}

function updateQuickSearchSelection() {
    if (!quickSearchResultsEl) return;
    const buttons = quickSearchResultsEl.querySelectorAll('.quick-search-item');
    buttons.forEach((btn, idx) => {
        const active = idx === quickSearchSelectedIndex;
        btn.classList.toggle('selected', active);
        btn.setAttribute('aria-selected', String(active));
        if (active) btn.scrollIntoView({block: 'nearest'});
    });
}

async function activateQuickSearchItem(index, {enqueueOnly = false} = {}) {
    const item = quickSearchItems[index];
    if (!item) return;

    if (item.type === 'path') {
        if (quickSearchStatusEl) quickSearchStatusEl.textContent = 'Opening path...';
        try {
            const files = await window.api.processDroppedPaths([item.path]);
            if (!files || !files.length) {
                if (quickSearchStatusEl) quickSearchStatusEl.textContent = 'No playable audio found at that path.';
                return;
            }
            closeQuickSearch();
            if (enqueueOnly) {
                for (const file of files) enqueue(file, QUEUE_POSITIONS.NEXT, true);
                showToast(`Queued ${files.length} track${files.length === 1 ? '' : 's'}`);
            } else {
                await loadPlaylistAndPlay(files);
            }
        } catch (error) {
            if (quickSearchStatusEl) quickSearchStatusEl.textContent = error.message || 'Could not open path.';
        }
        return;
    }

    if (item.type === 'artist') {
        closeQuickSearch();
        await playArtist(item.artistKey, item.title);
        return;
    }

    if (item.type === 'track') {
        closeQuickSearch();
        if (enqueueOnly) {
            enqueue(item.filePath, QUEUE_POSITIONS.NEXT, true);
            showToast(`Queued ${item.title}`);
            return;
        }
        const existingIndex = playlist.indexOf(item.filePath);
        if (existingIndex !== -1) {
            await playTrack(existingIndex);
        } else {
            await loadPlaylistAndPlay([item.filePath]);
        }
    }
}

async function refreshQuickSearch(rawQuery) {
    const ticket = ++quickSearchTicket;
    const text = String(rawQuery || '').trim();
    const cleanedPath = cleanPathInput(text);
    const items = [];

    if (looksLikeFilePath(text)) {
        items.push({
            type: 'path',
            path: cleanedPath,
            title: cleanedPath.split(/[\\/]/).filter(Boolean).pop() || cleanedPath,
            subtitle: cleanedPath,
            badge: 'Path',
        });
    }

    if (text) {
        try {
            const result = await window.api.librarySearch(text);
            if (ticket !== quickSearchTicket) return;
            for (const artist of (result?.artists || []).slice(0, 4)) {
                items.push({
                    type: 'artist',
                    artistKey: artist.key,
                    title: artist.name,
                    subtitle: `Play all ${artist.count} track${artist.count === 1 ? '' : 's'}`,
                    badge: 'Artist',
                });
            }
            const seenPaths = new Set();
            for (const track of (result?.tracks || []).slice(0, 14)) {
                seenPaths.add(track.filePath);
                items.push({
                    type: 'track',
                    filePath: track.filePath,
                    title: track.title || track.basename,
                    subtitle: [track.artist, track.album].filter(Boolean).join(' · '),
                    badge: 'Song',
                });
            }
            // Fallback: also match active queue filenames that might not be in the library index yet.
            const needle = text.toLocaleLowerCase();
            for (const filePath of playlist) {
                if (items.length >= 20) break;
                if (seenPaths.has(filePath)) continue;
                const name = filePath.split(/[\\/]/).pop() || filePath;
                if (name.toLocaleLowerCase().includes(needle)) {
                    seenPaths.add(filePath);
                    items.push({
                        type: 'track',
                        filePath,
                        title: name,
                        subtitle: 'In current queue',
                        badge: 'Queue',
                    });
                }
            }
        } catch (_) { /* ignore search errors */ }
    } else if (playlist.length) {
        for (const filePath of playlist.slice(0, 8)) {
            const name = filePath.split(/[\\/]/).pop() || filePath;
            items.push({
                type: 'track',
                filePath,
                title: name,
                subtitle: 'In current queue',
                badge: 'Queue',
            });
        }
    }

    if (ticket !== quickSearchTicket) return;
    quickSearchItems = items;
    quickSearchSelectedIndex = 0;
    renderQuickSearchList();
    if (quickSearchStatusEl) {
        if (!text) {
            quickSearchStatusEl.textContent = items.length
                ? 'Recent queue tracks — type to search or paste a path'
                : 'Type to search library or paste a file / folder path';
        } else if (!items.length) {
            quickSearchStatusEl.textContent = 'No matching songs. Paste a full file or folder path to play it.';
        } else {
            quickSearchStatusEl.textContent = `${items.length} result${items.length === 1 ? '' : 's'}`;
        }
    }
}

function openQuickSearch() {
    if (isLocked || !quickSearchModal || !quickSearchInput) return;
    closeAllMenus();
    quickSearchReturnFocus = document.activeElement;
    quickSearchModal.classList.remove('hidden');
    quickSearchInput.value = '';
    quickSearchInput.focus({preventScroll: true});
    refreshQuickSearch('');
}

function closeQuickSearch() {
    if (!isQuickSearchOpen()) return;
    quickSearchTicket++;
    quickSearchModal.classList.add('hidden');
    if (quickSearchReturnFocus && quickSearchReturnFocus.isConnected && typeof quickSearchReturnFocus.focus === 'function') {
        quickSearchReturnFocus.focus({preventScroll: true});
    }
    quickSearchReturnFocus = null;
}

quickSearchModal?.addEventListener('pointerdown', event => {
    if (event.target === quickSearchModal) closeQuickSearch();
});

quickSearchInput?.addEventListener('input', () => {
    refreshQuickSearch(quickSearchInput.value);
});

quickSearchInput?.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeQuickSearch();
        return;
    }
    if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (quickSearchItems.length) {
            quickSearchSelectedIndex = (quickSearchSelectedIndex + 1) % quickSearchItems.length;
            updateQuickSearchSelection();
        }
        return;
    }
    if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (quickSearchItems.length) {
            quickSearchSelectedIndex = (quickSearchSelectedIndex - 1 + quickSearchItems.length) % quickSearchItems.length;
            updateQuickSearchSelection();
        }
        return;
    }
    if (event.key === 'Enter') {
        event.preventDefault();
        if (quickSearchItems.length) {
            activateQuickSearchItem(quickSearchSelectedIndex, {enqueueOnly: event.shiftKey});
        }
    }
});

window.api.onWindowWoken?.(() => {
    if (!isQuickSearchOpen() && document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        document.activeElement.blur();
    }
});

window.api.onOpenQuickSearch?.(() => {
    openQuickSearch();
});

// Save state periodically and before closing
setInterval(savePlaybackState, 5000);
window.addEventListener('beforeunload', () => {
    savePlaybackState();
    // Quitting mid-track still counts, if enough of it was heard.
    finishListen({reason: 'quit'});
});

// API Listeners from Main Process
function handleMediaCommand(command) {
    if(command==='pause'||command==='stop'){
        pauseForInterruption('media-pause');
        return;
    }
    if (isLocked) return;
    const actions = {
        'play-pause': () => playPauseBtn.click(),
        'next': () => nextBtn.click(),
        'prev': () => prevBtn.click()
    };
    actions[command]?.();
}
window.api.onMediaKey(handleMediaCommand);

// Chromium exposes these actions to the operating system's media controls,
// including MPRIS on Linux desktops that provide a media controller.
if ('mediaSession' in navigator) {
    const actions = {
        play: () => { if (!isPlaying) handleMediaCommand('play-pause'); },
        pause: () => handleMediaCommand('pause'),
        stop: () => handleMediaCommand('stop'),
        previoustrack: () => handleMediaCommand('prev'),
        nexttrack: () => handleMediaCommand('next'),
    };
    for (const [action, handler] of Object.entries(actions)) {
        try { navigator.mediaSession.setActionHandler(action, handler); }
        catch (error) { console.warn(`System media action ${action} unavailable:`, error); }
    }
}

function updateSystemMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
        navigator.mediaSession.playbackState = currentSongData ? (isPlaying ? 'playing' : 'paused') : 'none';
        navigator.mediaSession.metadata = currentSongData ? new MediaMetadata({
            title: currentSongData.title || 'Unknown Title',
            artist: currentSongData.artist || '',
            album: currentSongData.album || '',
            artwork: currentSongData.cover ? [{src: currentSongData.cover}] : [],
        }) : null;
    } catch (error) { console.warn('Could not update system media metadata:', error); }
}

window.api.onSetOrientationClass((isVertical) => {
    containerEl.classList.toggle('vertical-mode', isVertical);
    updateLyricsFit();
    refreshViewModeSelection();
});

function paintViewModeSelection(mode) {
    const maximized = mode === 'fullscreen';
    containerEl.classList.toggle('app-fullscreen', maximized);
    containerEl.classList.toggle('dock-mode', mode === 'dock');
    const fullscreenButton = document.getElementById('fullscreen-mode-btn');
    if (fullscreenButton) {
        fullscreenButton.setAttribute('aria-pressed', String(maximized));
        fullscreenButton.setAttribute('aria-label', maximized ? 'Restore' : 'Maximize');
        fullscreenButton.title = maximized ? 'Restore (F11)' : 'Maximize (F11)';
        const iconSvg = fullscreenButton.querySelector('svg');
        if (iconSvg && window.DockIcons) window.DockIcons.paint(iconSvg, maximized ? 'restore' : 'maximize');
    }
    document.querySelectorAll('[data-view-mode]').forEach(button => {
        const selected = button.dataset.viewMode === mode;
        button.setAttribute('aria-checked', String(selected));
        button.classList.toggle('active', selected);
    });
    updateSettingsAvailabilityUI();
}
async function refreshViewModeSelection() {
    paintViewModeSelection(await window.api.getViewMode());
}
let fullscreenReturnMode = 'horizontal';
async function toggleAppFullscreen() {
    if (isLocked) return;
    if (isLyricsFullscreen) await setLyricsFullscreen(false);
    const current = await window.api.getViewMode();
    if (current !== 'fullscreen') fullscreenReturnMode = current;
    const targetMode = current === 'fullscreen'
        ? (activeTab === 'settings' && !['horizontal', 'dock'].includes(fullscreenReturnMode) ? 'horizontal' : fullscreenReturnMode)
        : 'fullscreen';
    paintViewModeSelection(await window.api.selectViewMode(targetMode));
    updateSettingsAvailabilityUI();
}
window.api.onFullscreenChanged(() => {
    refreshViewModeSelection();
    updateSettingsAvailabilityUI();
});

// The narrow strip shares the player's transport; it has no second audio engine.
let edgeHoverTimer = null;
let edgeDragging = false;
let refreshEdgeTitle = () => {};
function applyEdgeDockState(state) {
    containerEl.dataset.edgeSide = state.side || 'right';
    containerEl.classList.toggle('edge-docked', Boolean(state.active));
    containerEl.classList.toggle('collapsed', Boolean(state.active && !state.expanded));
    containerEl.classList.toggle('expanded', Boolean(state.active && state.expanded));
    if (state.active) containerEl.classList.add('vertical-mode');
    if (!state.active) clearTimeout(edgeHoverTimer);
    refreshViewModeSelection();
    updateSettingsAvailabilityUI();
}

window.api.onEdgeDockChanged((state) => {
    applyEdgeDockState(state);
    requestAnimationFrame(refreshEdgeTitle);
});
document.addEventListener('DOMContentLoaded', async () => {
    const strip = document.getElementById('edge-strip');
    const handle = document.getElementById('edge-handle');
    const edgeTitle = document.getElementById('edge-title');
    const viewport = document.getElementById('edge-title-viewport');
    const updateTitle = () => {
        edgeTitle.textContent = titleEl.textContent || 'No song loaded';
        const top = containerEl.dataset.edgeSide === 'top';
        const overflow = Math.max(0, top ? edgeTitle.scrollWidth - viewport.clientWidth : edgeTitle.scrollHeight - viewport.clientHeight);
        edgeTitle.style.setProperty('--edge-scroll-distance', `${-overflow}px`);
        edgeTitle.classList.toggle('scrolling', overflow > 4);
    };
    refreshEdgeTitle = updateTitle;
    new MutationObserver(updateTitle).observe(titleEl, {childList: true, characterData: true, subtree: true});
    updateTitle();
    applyEdgeDockState(await window.api.edgeDockStatus());
    requestAnimationFrame(updateTitle);
    strip?.addEventListener('mouseenter', () => {
        if (edgeDragging) return;
        clearTimeout(edgeHoverTimer);
        edgeHoverTimer = setTimeout(() => window.api.edgeDockExpand(true), 300);
    });
    containerEl.addEventListener('mouseleave', () => {
        clearTimeout(edgeHoverTimer);
        if (containerEl.classList.contains('edge-docked')) window.api.edgeDockExpand(false);
    });
    handle?.addEventListener('pointerdown', () => {
        edgeDragging = true;
        clearTimeout(edgeHoverTimer);
    });
    window.addEventListener('pointerup', () => { edgeDragging = false; });
    document.getElementById('edge-exit')?.addEventListener('click', () => window.api.edgeDockToggle());
    document.getElementById('edge-prev')?.addEventListener('click', () => prevBtn.click());
    document.getElementById('edge-play')?.addEventListener('click', () => playPauseBtn.click());
    document.getElementById('edge-next')?.addEventListener('click', () => nextBtn.click());
    document.getElementById('edge-lock')?.addEventListener('click', () => setLocked(!isLocked));
});

// Feature modules share the established player state and room permissions.
document.addEventListener('DOMContentLoaded',()=>{
    const progressEnabled = document.getElementById('animated-progress-enabled');
    const progressTheme = document.getElementById('progress-theme');
    const progressColorMode = document.getElementById('progress-color-mode');
    const progressPrimaryColor = document.getElementById('progress-primary-color');
    const progressSecondaryColor = document.getElementById('progress-secondary-color');
    const progressGlow = document.getElementById('progress-glow');
    const progressSpeed = document.getElementById('progress-speed');
    const progressStickBg = document.getElementById('progress-stick-bg');

    const saveProgressStyle = () => {
        const enabled = progressEnabled.checked;
        const theme = progressTheme.value;
        const options = {
            colorMode: progressColorMode?.value || 'preset',
            primaryColor: progressPrimaryColor?.value || '#d946ef',
            secondaryColor: progressSecondaryColor?.value || '#38bdf8',
            glow: Number(progressGlow?.value ?? 75) / 100,
            speed: Number(progressSpeed?.value ?? 1.0),
            stickFullBg: progressStickBg ? progressStickBg.checked : true,
        };
        applyProgressStyle(enabled, theme, options);
        window.api.setStoreValue('playerProgressStyle', {enabled, theme, ...options});
    };
    for (const control of [progressEnabled, progressTheme, progressColorMode, progressStickBg]) {
        control?.addEventListener('change', saveProgressStyle);
    }
    for (const control of [progressPrimaryColor, progressSecondaryColor, progressGlow, progressSpeed]) {
        control?.addEventListener('input', saveProgressStyle);
        control?.addEventListener('change', saveProgressStyle);
    }
    albumArtEl?.addEventListener('load', () => window.ProgressLiquid.updateFromArtwork(albumArtEl));
    if (albumArtEl?.complete) window.ProgressLiquid.updateFromArtwork(albumArtEl);
    const glass = window.RhythmGlass.install(containerEl);
    window.roadmapTools = window.RhythmRoadmap.install({engine:audio,equalizer,renderEqualizer,renderGlass:glass.render,
        track:()=>currentSongData,isLocked:()=>isLocked,canControl:()=>!room.connected||room.isHost,
        canOpenSettings:canOpenSettingsForCurrentMode,
        setRate:setPlaybackRate, markAbStart, markAbEnd, clearAbRange, pendingAbStart:()=>pendingLoopStart,
        tab:setActiveTab,editTags:openTagsEditor,playPaths:loadPlaylistAndPlay,enqueue:path=>enqueue(path,QUEUE_POSITIONS.END),
        showAppliedLayout: pinned => {
            setActiveTab('player', {resizeWindow: false});
            pinBtn.classList.toggle('pinned', pinned);
        },
        playStream:(url,title,link)=>{
            if(room.connected)throw new Error('Leave the shared room before starting a radio stream.');
            window.roadmapTools?.saveEpisodePosition();
            finishListen({reason:'switch'});playlist=[];originalPlaylist=[];currentIndex=-1;
            currentSongData={filePath:url,title,basename:title,artist:link?'Audio link':'Internet radio',isStream:true};currentSound=audio;
            refreshSongMood();
            window.api.setStoreValue('radioPlaying',true);
            lyrics={isSynced:false,lines:[]};displayLyrics(lyrics);titleEl.textContent=title;artistEl.textContent=currentSongData.artist;filenameEl.textContent=title;
            document.getElementById('chapter-nav').hidden=true;
            audio.load(url,{autoplay:true});savePlaybackState();renderTransport();
        },
        lyric:()=>lyricLineText(lastActiveLyricIndex),exitLyricsFullscreen:()=>isLyricsFullscreen?setLyricsFullscreen(false):Promise.resolve(),
        transport:command=>document.getElementById({'prev':'prev-btn','next':'next-btn','play-pause':'play-pause-btn'}[command])?.click()});
    window.settingsNavigation = window.RhythmSettings.install({isLocked: () => isLocked,
        openTool: page => window.roadmapTools.open(page),
        mountTool: (page, host) => window.roadmapTools.mount(page, host),
        unmountTool: () => window.roadmapTools.unmount(),
        canOpenSettings: canOpenSettingsForCurrentMode,
        glassToggle:glass.toggle});
    updateSettingsAvailabilityUI();
});
window.api.onFileMoved(({oldPath,newPath})=>{
    playlist=playlist.map(p=>p===oldPath?newPath:p);originalPlaylist=originalPlaylist.map(p=>p===oldPath?newPath:p);
    favoritesPlaylist=favoritesPlaylist.map(p=>p===oldPath?newPath:p);
    window.api.setStoreValue('favoritesPlaylist',favoritesPlaylist);
    if(currentSongData?.filePath===oldPath)currentSongData.filePath=newPath;
    savePlaybackState();if(activeTab==='playlist')renderQueue();
});

async function loadInstalledLyricFonts() {
    const list = document.getElementById('lyrics-installed-fonts');
    if (!list) return;
    const result = await window.api.lyricsInstalledFonts();
    list.replaceChildren(...result.fonts.map(name => {
        const option = document.createElement('option'); option.value = name; return option;
    }));
    const pins = document.getElementById('lyrics-font-pins');
    pins.replaceChildren(...result.pinned.map(name => {
        const button = document.createElement('button'); button.type = 'button';
        button.className = 'settings-btn'; button.textContent = name;
        button.title = result.fonts.includes(name) ? name : name + ' (install this font to use it)';
        button.addEventListener('click', () => { lyricsFontFamilyEl.value = name; updateLyricsTypography({fontFamily:name}); });
        return button;
    }));
}
