'use strict';

// Move the original controls, never clone them: listeners, values, timers and
// asynchronous device/library updates continue to target the same elements.
window.RhythmSettings = (() => {
    const groups = [
        ['appearance', 'Appearance & layout', 'palette', 'Themes, glass & window presets'],
        ['audio', 'Audio & equalizer', 'settings', 'Output devices, gain & EQ'],
        ['playback', 'Playback & timer', 'play', 'Queue, interruptions & sleep timer'],
        ['library', 'Library & files', 'folder', 'Music folders, scans & backups'],
        ['lyrics', 'Lyrics & translation', 'lyrics', 'Lyrics display, sources & language'],
        ['sharing', 'Listen together', 'users', 'Rooms, shared playback & Telegram'],
        ['shortcuts', 'Keyboard & mouse', 'keyboard', 'Playback & window shortcuts'],
        ['tools', 'Tools & support', 'wrench', 'Media, proxy & diagnostics'],
    ];

    function install({isLocked, openTool, glassToggle}) {
        const panel = document.getElementById('tab-settings');
        const scroll = panel.querySelector(':scope > .settings-scroll');
        const heading = panel.querySelector(':scope > .panel-head .panel-title');
        const element = (tag, className, text) => {
            const node = document.createElement(tag);
            if (className) node.className = className;
            if (text) node.textContent = text;
            return node;
        };
        const originalControls = new Set(panel.querySelectorAll('input, select, button'));
        const home = element('nav', 'settings-home');
        home.setAttribute('aria-label', 'Settings categories');
        const pages = new Map();
        const entries = new Map();
        let active = 'home';
        const scrollPositions = new Map();
        const back = element('button', 'settings-button settings-category-back', 'Settings');
        back.type = 'button';
        back.prepend(window.DockIcons.create('chevron-left'));
        back.hidden = true;
        panel.querySelector(':scope > .panel-head').prepend(back);
        scroll.prepend(home);

        for (const [id, title, icon, subtitle] of groups) {
            const page = element('section', 'settings-category-page');
            page.dataset.settingsCategory = id;
            page.id = `settings-category-${id}`;
            page.setAttribute('aria-label', title);
            page.hidden = true;
            pages.set(id, page);
            scroll.append(page);
            const entry = element('button', 'settings-category-entry');
            entry.type = 'button';
            entry.dataset.settingsCategoryOpen = id;
            entry.setAttribute('aria-controls', page.id);
            const mark = element('span', 'settings-category-icon');
            mark.append(window.DockIcons.create(icon));
            const name = element('span', 'settings-category-name', title);
            const description = element('small', 'settings-category-description', subtitle);
            name.id = `settings-category-name-${id}`;
            description.id = `settings-category-description-${id}`;
            entry.setAttribute('aria-labelledby', name.id);
            entry.setAttribute('aria-describedby', description.id);
            entry.append(mark, name, description);
            entry.addEventListener('click', () => show(id));
            home.append(entry);
            entries.set(id, entry);
        }

        function show(id, {focus = true} = {}) {
            if (isLocked() || (id !== 'home' && !pages.has(id))) return;
            scrollPositions.set(active, scroll.scrollTop);
            const previous = active;
            active = id;
            panel.dataset.settingsCategory = id;
            home.hidden = id !== 'home';
            for (const [key, page] of pages) page.hidden = key !== id;
            back.hidden = id === 'home';
            heading.textContent = id === 'home' ? 'Settings' : groups.find(group => group[0] === id)[1];
            scroll.scrollTop = scrollPositions.get(id) || 0;
            if (focus) {
                const target = id === 'home' ? entries.get(previous) || home.querySelector('button') : back;
                target?.focus({preventScroll: true});
            }
        }
        back.addEventListener('click', () => show('home'));

        function section(category, title, nodes, open = false) {
            const details = element('details', 'settings-category-section');
            details.open = open;
            details.append(element('summary', null, title));
            const content = element('div', 'settings-category-content');
            for (const node of nodes) if (node) content.append(node);
            details.append(content);
            pages.get(category).append(details);
            return content;
        }
        const claimed = new Set();
        function take(controlId) {
            const block = document.getElementById(controlId)?.closest('.settings-block');
            if (!block || claimed.has(block)) return null;
            claimed.add(block);
            return block;
        }
        section('appearance', 'Color theme', [take('theme-grid')], true);
        const glassTools = section('appearance', 'Glass effect', [glassToggle], true);
        section('appearance', 'Window opacity', [panel.querySelector('.appearance-opacity')], true);
        section('appearance', 'Display options', [
            document.getElementById('light-mode-btn'), document.getElementById('toggle-magnifier-btn'),
        ], true);
        section('appearance', 'Player progress bar', [take('progress-theme')]);
        const appearanceTools = section('appearance', 'Layouts & custom styling', []);
        appearanceTools.classList.add('settings-tool-links');
        section('audio', 'Main output', [panel.querySelector('.audio-main-output')], true);
        section('audio', 'Mirror audio', [panel.querySelector('.audio-mirror-output')], true);
        section('audio', 'Equalizer', [take('eq-enabled')]);
        section('audio', 'Track transitions', [take('crossfade-slider')], true);
        section('audio', 'Stereo & mixing', [take('balance-slider')], true);
        const loudness = section('audio', 'Loudness & gain', [take('replaygain-mode')], true);
        const audioAdvanced = section('audio', 'Advanced audio', []);
        audioAdvanced.classList.add('settings-tool-links');
        section('playback', 'Interruptions', [take('pause-on-unplug')], true);
        section('playback', 'Queue behavior', [take('queue-mode')], true);
        section('playback', 'Discovery', [take('song-mood')], true);
        section('playback', 'Sleep & work timer', [take('timer-readout')]);
        section('playback', 'Closing the player', [take('minimize-tray-btn')]);
        section('library', 'Music source folders', [take('library-roots')], true);
        section('library', 'File manager integration', [panel.querySelector('.file-menu-settings')], true);
        section('library', 'Library backup & restore', [take('library-export')], true);
        const libraryTools = section('library', 'Library tools', []);
        libraryTools.classList.add('settings-tool-links');
        section('lyrics', 'Sources', [take('lyrics-source-value')], true);
        const lyrics = section('lyrics', 'Selection & scrolling', [take('settings-lyrics-selection')], true);
        section('lyrics', 'Extract lyrics', [take('settings-export-lyrics')]);
        section('lyrics', 'Translation', [take('translate-language')]);
        section('lyrics', 'Size & spacing', [take('lyrics-font-size')], true);
        section('lyrics', 'Weight & alignment', [take('lyrics-font-weight')], true);
        section('lyrics', 'Font family', [take('lyrics-font-family')], true);
        section('sharing', 'Listen Together', [take('room-status')], true);
        section('shortcuts', 'Keyboard & mouse guide', [take('shortcuts-list')], true);
        const network = section('tools', 'Network proxy', [], true);
        window.RhythmProxy.install(network);
        section('tools', 'FFmpeg', [take('ffmpeg-pick')]);
        section('tools', 'MIDI instruments', [take('midi-synth-pick')]);
        section('tools', 'Online link tools', [take('link-tool-ytdlp')]);
        section('tools', 'Convert & export audio', [take('export-format')]);
        const tools = section('tools', 'More tools', []);
        tools.classList.add('settings-tool-links');
        const support = section('tools', 'Preferences & diagnostics', []);
        support.classList.add('settings-tool-links');

        // Separate these actions from the long Playback block without replacing
        // any input or handler. The relevant hints travel with their controls.
        loudness.append(document.getElementById('volume-boost-btn'));
        lyrics.append(document.getElementById('lyrics-controls-setting'));
        support.append(document.getElementById('diagnostics-export'));

        const destinations = {Library:libraryTools, Appearance:appearanceTools, Glass:glassTools, Layouts:appearanceTools,
            Parametric:audioAdvanced, Visualization:audioAdvanced,
            Files:libraryTools, Practice:tools, Editor:tools, Broadcasts:tools, Accounts:tools, Settings:support};
        const card = document.getElementById('roadmap-tools-card');
        for (const button of Array.from(card.querySelectorAll('[data-settings-page]'))) {
            (destinations[button.dataset.settingsPage] || tools).append(button);
        }
        card.hidden = true;
        const setup = element('button', 'settings-button', 'Getting started');
        setup.type = 'button';
        setup.addEventListener('click', () => { if (!isLocked()) openTool('Setup'); });
        tools.append(setup);

        // Future core sections stay reachable even if their category has not
        // been assigned yet; no new setting can silently disappear.
        for (const block of Array.from(scroll.querySelectorAll(':scope > .settings-block'))) {
            if (block !== card) section('tools', block.querySelector('.settings-title')?.textContent.trim() || 'More settings', [block]);
        }
        for (const control of originalControls) {
            if (!panel.contains(control)) throw new Error(`Settings control detached: ${control.id}`);
        }
        panel.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || active === 'home' || panel.classList.contains('settings-detail-open')) return;
            // The first Escape closes an open native/DOM popup through its own
            // handler; a subsequent Escape returns from the category.
            if (document.querySelector('.dropdown-menu.show')) return;
            event.preventDefault();
            event.stopPropagation();
            show('home');
        });
        panel.dataset.settingsCategory = 'home';
        return {home: options => show('home', options), show, get active() { return active; }};
    }
    return {install};
})();
