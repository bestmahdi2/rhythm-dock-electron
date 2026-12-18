'use strict';

// Move the original controls, never clone them: listeners, values, timers and
// asynchronous device/library updates continue to target the same elements.
window.RhythmSettings = (() => {
    const groups = [
        ['appearance', 'Appearance & layout', 'palette', 'Themes, glass, progress & layouts'],
        ['audio', 'Audio & equalizer', 'settings', 'EQ, outputs, gain & visualization'],
        ['playback', 'Playback & timer', 'play', 'Timer, queue & interruptions'],
        ['library', 'Library & files', 'folder', 'Folders, browser, tags & backups'],
        ['lyrics', 'Lyrics & translation', 'lyrics', 'Sources, typography & language'],
        ['sharing', 'Listen together', 'users', 'Rooms, shared playback & Telegram'],
        ['shortcuts', 'Keyboard & mouse', 'keyboard', 'Playback & window shortcuts'],
        ['tools', 'Tools & support', 'wrench', 'Proxy, media, practice & logs'],
    ];

    function install({isLocked, openTool, mountTool, unmountTool, glassToggle, canOpenSettings}) {
        const panel = document.getElementById('tab-settings');
        const scroll = panel.querySelector(':scope > .settings-scroll');
        const heading = panel.querySelector(':scope > .panel-head .panel-title');
        const versionDisplay = panel.querySelector('#version-menu-display');

        const element = (tag, className, text) => {
            const node = document.createElement(tag);
            if (className) node.className = className;
            if (text) node.textContent = text;
            return node;
        };

        const originalControls = new Set(panel.querySelectorAll('input, select, button'));
        const home = element('nav', 'settings-home');
        home.setAttribute('aria-label', 'Settings categories');

        const pages = new Map();       // categoryId -> {page, sidebar, contentHost, items: [], activeItemId}
        const entries = new Map();     // categoryId -> home card button
        const toolIndex = new Map();   // toolKey -> {categoryId, itemId}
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

            const sidebar = element('nav', 'settings-sidebar');
            sidebar.setAttribute('role', 'tablist');
            sidebar.setAttribute('aria-orientation', 'vertical');
            sidebar.setAttribute('aria-label', `${title} sections`);

            const contentHost = element('div', 'settings-pane-host');
            page.append(sidebar, contentHost);
            scroll.append(page);

            pages.set(id, {page, sidebar, contentHost, items: [], activeItemId: null});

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

        function activateItem(categoryId, itemId, {focus = false} = {}) {
            const cat = pages.get(categoryId);
            if (!cat || !cat.items.length) return;
            const target = cat.items.find(item => item.id === itemId) || cat.items[0];
            if (!target) return;

            const previousTool = cat.items.find(item => item.id === cat.activeItemId)?.toolKey;
            if (previousTool && previousTool !== target.toolKey) {
                unmountTool?.();
            }

            cat.activeItemId = target.id;
            for (const item of cat.items) {
                const selected = item.id === target.id;
                item.tabBtn.classList.toggle('active', selected);
                item.tabBtn.setAttribute('aria-selected', String(selected));
                item.tabBtn.tabIndex = selected ? 0 : -1;
                item.pane.hidden = !selected;
            }
            cat.contentHost.scrollTop = 0;

            if (target.toolKey && target.toolHost) {
                mountTool?.(target.toolKey, target.toolHost);
            } else {
                unmountTool?.();
            }

            if (focus) target.tabBtn.focus({preventScroll: true});
        }

        function show(id, {focus = true, itemId = null} = {}) {
            if (isLocked() || (id !== 'home' && !pages.has(id))) return;
            if (id !== 'home' && canOpenSettings && !canOpenSettings()) return;

            if (active === 'home') scrollPositions.set('home', scroll.scrollTop);
            if (active !== id) unmountTool?.();

            const previous = active;
            active = id;
            panel.dataset.settingsCategory = id;
            home.hidden = id !== 'home';
            back.hidden = id === 'home';
            if (versionDisplay) versionDisplay.hidden = id !== 'home';
            heading.textContent = id === 'home' ? 'Settings' : groups.find(group => group[0] === id)[1];

            for (const [key, cat] of pages) {
                cat.page.hidden = key !== id;
            }

            if (id === 'home') {
                scroll.scrollTop = scrollPositions.get('home') || 0;
            } else {
                const cat = pages.get(id);
                activateItem(id, itemId || cat.activeItemId || cat.items[0]?.id, {focus: false});
            }

            if (focus) {
                const target = id === 'home' ? entries.get(previous) || home.querySelector('button') : back;
                target?.focus({preventScroll: true});
            }
        }
        back.addEventListener('click', () => show('home'));

        function addItem(categoryId, title, nodes = [], {toolKey = null} = {}) {
            const cat = pages.get(categoryId);
            const itemId = `${categoryId}-${cat.items.length}`;

            const tabBtn = element('button', 'settings-sidebar-item', title);
            tabBtn.type = 'button';
            tabBtn.setAttribute('role', 'tab');
            tabBtn.setAttribute('aria-selected', 'false');
            tabBtn.setAttribute('aria-controls', `settings-pane-${itemId}`);
            tabBtn.id = `settings-tab-${itemId}`;
            if (toolKey) tabBtn.dataset.settingsTool = toolKey;

            const pane = element('div', 'settings-pane settings-category-content');
            pane.id = `settings-pane-${itemId}`;
            pane.setAttribute('role', 'tabpanel');
            pane.setAttribute('aria-labelledby', tabBtn.id);
            pane.hidden = true;

            const paneHeader = element('h3', 'settings-pane-title', title);
            pane.append(paneHeader);

            for (const node of nodes) if (node) pane.append(node);

            let toolHost = null;
            if (toolKey) {
                toolHost = element('div', 'settings-inline-tool-host');
                pane.append(toolHost);
                toolIndex.set(toolKey, {categoryId, itemId});
            }

            tabBtn.addEventListener('click', () => activateItem(categoryId, itemId));
            tabBtn.addEventListener('keydown', event => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const idx = cat.items.findIndex(item => item.id === itemId);
                let nextIdx = idx;
                if (event.key === 'ArrowDown') nextIdx = (idx + 1) % cat.items.length;
                else if (event.key === 'ArrowUp') nextIdx = (idx - 1 + cat.items.length) % cat.items.length;
                else if (event.key === 'Home') nextIdx = 0;
                else if (event.key === 'End') nextIdx = cat.items.length - 1;
                activateItem(categoryId, cat.items[nextIdx].id, {focus: true});
            });

            cat.sidebar.append(tabBtn);
            cat.contentHost.append(pane);
            const record = {id: itemId, title, tabBtn, pane, toolKey, toolHost};
            cat.items.push(record);
            return pane;
        }

        const claimed = new Set();
        function take(controlId) {
            const block = document.getElementById(controlId)?.closest('.settings-block');
            if (!block || claimed.has(block)) return null;
            claimed.add(block);
            return block;
        }

        // --- Appearance & layout ---
        addItem('appearance', 'Color theme', [take('theme-grid')]);
        addItem('appearance', 'Glass effect', [glassToggle], {toolKey: 'Glass'});
        addItem('appearance', 'Window opacity', [panel.querySelector('.appearance-opacity')]);
        addItem('appearance', 'Display options', [
            document.getElementById('light-mode-btn'),
            document.getElementById('toggle-magnifier-btn'),
            document.getElementById('whats-new-startup-row'),
            document.getElementById('open-whats-new-btn'),
        ]);
        addItem('appearance', 'Progress bar', [take('progress-theme')]);
        addItem('appearance', 'App icon', [take('playing-icon-enabled')]);
        addItem('appearance', 'Window layouts', [], {toolKey: 'Layouts'});
        addItem('appearance', 'Custom styling', [], {toolKey: 'Appearance'});

        // --- Audio & equalizer ---
        addItem('audio', 'Equalizer', [take('eq-enabled')]);
        addItem('audio', 'Main output', [panel.querySelector('.audio-main-output')]);
        addItem('audio', 'Mirror audio', [panel.querySelector('.audio-mirror-output')]);
        addItem('audio', 'Track transitions', [take('crossfade-slider')]);
        addItem('audio', 'Stereo & mixing', [take('balance-slider')]);
        const loudness = addItem('audio', 'Loudness & gain', [take('replaygain-mode')]);
        loudness.append(document.getElementById('volume-boost-btn'));
        addItem('audio', 'Parametric EQ', [], {toolKey: 'Parametric'});
        addItem('audio', 'Visualization', [], {toolKey: 'Visualization'});

        // --- Playback & timer ---
        addItem('playback', 'Sleep & work timer', [take('timer-readout')]);
        addItem('playback', 'Interruptions', [take('pause-on-unplug')]);
        addItem('playback', 'Queue behavior', [take('queue-mode')]);
        addItem('playback', 'Discovery', [take('song-mood')]);
        addItem('playback', 'Closing the player', [take('minimize-tray-btn')]);

        // --- Library & files ---
        addItem('library', 'Source folders', [take('library-roots')]);
        addItem('library', 'File manager', [panel.querySelector('.file-menu-settings')]);
        addItem('library', 'Backup & restore', [take('library-export')]);
        addItem('library', 'Library browser', [], {toolKey: 'Library'});
        addItem('library', 'Tags & organizer', [], {toolKey: 'Files'});

        // --- Lyrics & translation ---
        addItem('lyrics', 'Sources', [take('lyrics-source-value')]);
        const lyricsReading = addItem('lyrics', 'Reading & scroll', [take('settings-lyrics-selection')]);
        lyricsReading.append(document.getElementById('lyrics-controls-setting'));
        addItem('lyrics', 'Extract lyrics', [take('settings-export-lyrics')]);
        addItem('lyrics', 'Translation', [take('translate-language')]);
        addItem('lyrics', 'Size & spacing', [take('lyrics-font-size')]);
        addItem('lyrics', 'Weight & alignment', [take('lyrics-font-weight')]);
        addItem('lyrics', 'Font family', [take('lyrics-font-family')]);

        // --- Listen Together ---
        const roomBlock = take('room-status');
        const roomBanner = document.getElementById('room-status-banner');
        const sharingCat = pages.get('sharing');
        if (roomBanner && sharingCat) sharingCat.contentHost.prepend(roomBanner);
        addItem('sharing', 'Connection', [document.getElementById('room-connection-section')]);
        addItem('sharing', 'Join a room', [document.getElementById('room-join-flow')]);
        addItem('sharing', 'Host a room', [document.getElementById('room-host-flow')]);
        addItem('sharing', 'Active room', [document.getElementById('room-active-wrapper')]);
        if (roomBlock) {
            roomBlock.hidden = true;
            sharingCat?.page.append(roomBlock);
        }

        // --- Single-pane categories ---
        addItem('shortcuts', 'Keyboard & mouse guide', [take('shortcuts-list')]);

        // --- Tools & support ---
        const network = addItem('tools', 'Network proxy', []);
        window.RhythmProxy.install(network);
        addItem('tools', 'FFmpeg', [take('ffmpeg-pick')]);
        addItem('tools', 'MIDI instruments', [take('midi-synth-pick')]);
        addItem('tools', 'Online links', [take('link-tool-ytdlp')]);
        addItem('tools', 'Convert & export', [take('export-format')]);
        addItem('tools', 'Practice', [], {toolKey: 'Practice'});
        addItem('tools', 'Audio editor', [], {toolKey: 'Editor'});
        addItem('tools', 'Radio & podcasts', [], {toolKey: 'Broadcasts'});
        addItem('tools', 'Accounts', [], {toolKey: 'Accounts'});
        const support = addItem('tools', 'Preferences & logs', [], {toolKey: 'Settings'});
        const supportActions = element('div', 'settings-support-extra');
        supportActions.append(document.getElementById('diagnostics-export'));
        const setup = element('button', 'settings-button', 'Getting started');
        setup.type = 'button';
        setup.addEventListener('click', () => { if (!isLocked()) openTool('Setup'); });
        supportActions.append(setup);
        support.append(supportActions);

        // Keep the original roadmap card hidden so its buttons stay attached to the DOM.
        const card = document.getElementById('roadmap-tools-card');
        if (card) card.hidden = true;

        // Future core sections stay reachable even if their category has not been assigned yet.
        for (const block of Array.from(scroll.querySelectorAll(':scope > .settings-block'))) {
            if (block !== card) {
                addItem('tools', block.querySelector('.settings-title')?.textContent.trim() || 'More settings', [block]);
            }
        }

        // Categories with only one item expand full-width instead of wasting 35% on a single-item sidebar.
        for (const [, cat] of pages) {
            if (cat.items.length <= 1) {
                cat.page.classList.add('single-pane');
                cat.sidebar.hidden = true;
            }
        }

        for (const control of originalControls) {
            if (!panel.contains(control)) throw new Error(`Settings control detached: ${control.id}`);
        }

        panel.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || active === 'home' || panel.classList.contains('settings-detail-open')) return;
            if (document.querySelector('.dropdown-menu.show')) return;
            event.preventDefault();
            event.stopPropagation();
            show('home');
        });

        function selectControl(categoryId, controlId) {
            const cat = pages.get(categoryId);
            if (!cat) return false;
            const control = document.getElementById(controlId);
            const match = control ? cat.items.find(item => item.pane.contains(control)) : null;
            show(categoryId, {focus: false, itemId: match?.id || cat.items[0]?.id});
            control?.scrollIntoView({block: 'nearest'});
            return true;
        }

        function openToolInline(toolKey) {
            const target = toolIndex.get(toolKey);
            if (!target) return false;
            show(target.categoryId, {focus: false, itemId: target.itemId});
            return true;
        }

        panel.dataset.settingsCategory = 'home';
        if (versionDisplay) versionDisplay.hidden = false;

        return {
            home: options => show('home', options),
            show,
            selectItem: activateItem,
            selectControl,
            hasInlineTool: toolKey => toolIndex.has(toolKey),
            openToolInline,
            get active() { return active; },
        };
    }

    return {install};
})();
