'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {app, BrowserWindow, ipcMain, screen} = require('electron');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-settings-layout-'));
app.setPath('appData', scratch);
app.setPath('userData', path.join(scratch, 'profile'));
fs.mkdirSync(app.getPath('userData'), {recursive:true});
fs.writeFileSync(path.join(app.getPath('userData'),'config.json'), JSON.stringify({onboardingComplete:true}));
const Database = require('better-sqlite3');
const legacy = new Database(path.join(app.getPath('userData'),'lyrics.db'));
legacy.exec('CREATE TABLE smoke_marker (id INTEGER PRIMARY KEY)');legacy.close();
BrowserWindow.prototype.show = function () {};
const ready = new Promise(resolve => ipcMain.once('renderer-ready', resolve));
process.argv.splice(1);
require('../src/main/index');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));

app.whenReady().then(async()=>{
    try {
        await Promise.race([ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Renderer timeout')),20000))]);
        const window=BrowserWindow.getAllWindows()[0];window.webContents.setBackgroundThrottling(false);
        for(let i=0;i<100;i++){
            if(await window.webContents.executeJavaScript('document.documentElement.dataset.appReady === "true" && !!window.settingsNavigation'))break;
            await pause(50);
        }
        const progressStyles = await window.webContents.executeJavaScript(`{
            setActiveTab('settings');
            settingsNavigation.show('appearance');
            const toggle = document.getElementById('animated-progress-enabled');
            const select = document.getElementById('progress-theme');
            select.closest('details').open = true;
            const preview = document.getElementById('progress-theme-preview');
            preview.scrollIntoView({block:'center'});
            const track = preview.querySelector('.progress-track');
            const canvas = track.querySelector('canvas');
            const change = control => control.dispatchEvent(new Event('change', {bubbles:true}));
            const pixels = (name, level) => {
                window.ProgressLiquid.paint(canvas, name, 180, 12, 1, level);
                return canvas.toDataURL();
            };
            const liquids = Object.keys(window.ProgressLiquid.styles);
            const liquidFrames = liquids.map(name => pixels(name, 0));
            const reactsToAudio = liquids.every((name,index) => pixels(name, 1) !== liquidFrames[index]);
            const styles = [...select.options].map(option => {
                select.value = option.value;
                change(select);
                return getComputedStyle(track, '::after').backgroundImage;
            });
            const standard = progressWrapper.dataset.progressTheme === 'standard' && !toggle.checked;
            const previewWidth = getComputedStyle(track, '::after').width;
            const previewFraction = parseFloat(previewWidth) / track.clientWidth;
            const previewDimensions = [previewWidth, track.clientWidth];
            toggle.checked = true;
            change(toggle);
            setActiveTab('player');
            updateProgressFill(25, 100);
            const playerTrack = progressWrapper.querySelector('.progress-track');
            const playerFraction = parseFloat(getComputedStyle(playerTrack, '::after').width) / playerTrack.clientWidth;
            const enabled = progressWrapper.dataset.progressTheme;
            const inputType = progressBar.type;
            const playerCanvas = playerTrack.querySelector('canvas');
            let samples = 0;
            const analyser = {frequencyBinCount:512, fftSize:1024, context:{sampleRate:48000},
                getByteFrequencyData(buffer) { samples++; buffer[2] = 220; }};
            window.ProgressLiquid.update(progressWrapper, performance.now() + 100, true, analyser);
            const live = playerCanvas.classList.contains('painted') &&
                (matchMedia('(prefers-reduced-motion: reduce)').matches || samples === 1);
            const clip = getComputedStyle(playerCanvas).clipPath;
            toggle.checked = false;
            change(toggle);
            applyProgressStyle(false, 'neon');
            const legacyTheme = select.value;
            ({styles, standard, previewFraction, previewDimensions, playerFraction, enabled, inputType, clip, live,
                distinctLiquids:new Set(liquidFrames).size, reactsToAudio, legacyTheme, disabled:progressWrapper.dataset.progressTheme});
        }`);
        assert.equal(new Set(progressStyles.styles).size, 7);
        assert.ok(progressStyles.styles.every(style=>style.includes('gradient')));
        assert.equal(progressStyles.standard,true);
        assert.ok(Math.abs(progressStyles.previewFraction - 0.64)<0.01, JSON.stringify(progressStyles.previewDimensions));
        assert.ok(Math.abs(progressStyles.playerFraction - 0.25)<0.01);
        assert.equal(progressStyles.enabled,'clear-water');
        assert.match(progressStyles.clip,/75%/);
        assert.equal(progressStyles.distinctLiquids,6);
        assert.equal(progressStyles.reactsToAudio,true);
        assert.equal(progressStyles.live,true);
        assert.equal(progressStyles.legacyTheme,'wave');
        assert.equal(progressStyles.inputType,'range');
        assert.equal(progressStyles.disabled,'standard');
        const savedProgressStyle = await window.webContents.executeJavaScript("window.api.getStoreValue('playerProgressStyle')");
        assert.equal(savedProgressStyle.enabled, false);
        assert.equal(savedProgressStyle.theme, 'clear-water');
        assert.equal(savedProgressStyle.stickFullBg, true);
        console.log('PASS: Wave and three distinct liquid themes, audio response, proportional playback fill, legacy fallback and persisted toggle');
        await window.webContents.executeJavaScript(`{
            const style=document.createElement('style');style.textContent='*{transition:none!important;animation:none!important}';document.head.append(style);
            setActiveTab('settings');
        }`);
        await pause(350);
        // Every authored settings ID must still exist exactly once within Settings.
        const source=fs.readFileSync(path.join(__dirname,'../src/renderer/index.html'),'utf8');
        const block=source.slice(source.indexOf('<div id="tab-settings"'),source.indexOf('<div id="playlist-panel"'));
        const ids=[...block.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]);
        assert.deepEqual(await window.webContents.executeJavaScript(`${JSON.stringify(ids)}.filter(id=>document.querySelectorAll('#'+id).length!==1||!settingsTab.contains(document.getElementById(id)))`),[],'all original IDs remain unique and attached');
        assert.equal(await window.webContents.executeJavaScript('document.querySelectorAll(".settings-category-entry").length'),8);
        // Change a real setting through its original event handler and confirm persistence.
        await window.webContents.executeJavaScript(`settingsNavigation.show('audio');document.getElementById('mono-toggle').checked=true;
            document.getElementById('mono-toggle').dispatchEvent(new Event('change',{bubbles:true}));`);
        await pause(100);
        assert.equal(await window.webContents.executeJavaScript('window.api.getStoreValue("monoMix")'),true);
        assert.equal(await window.webContents.executeJavaScript('audio.monoMix'),true);
        await window.webContents.executeJavaScript(`settingsNavigation.home();settingsNavigation.show('audio');`);
        assert.equal(await window.webContents.executeJavaScript('document.getElementById("mono-toggle").checked'),true,'category navigation retains form state');
        const eqChecks = await window.webContents.executeJavaScript(`(async () => {
            const enabled = document.getElementById('eq-enabled');
            const preset = document.getElementById('eq-preset');
            const section = enabled.closest('details');
            const bands = [...document.querySelectorAll('#eq-bands input')];
            const preamp = document.getElementById('eq-preamp');
            const status = document.getElementById('eq-band-status');
            const applyPreset = value => {
                preset.value = value;
                preset.dispatchEvent(new Event('change', {bubbles:true}));
            };
            const setEnabled = value => {
                enabled.checked = value;
                enabled.dispatchEvent(new Event('change', {bubbles:true}));
            };
            const adjust = (slider, value) => {
                slider.value = value;
                slider.dispatchEvent(new Event('input', {bubbles:true}));
            };
            section.open = true;
            setEnabled(false);
            applyPreset('treble');
            const previewedWhileBypassed = audio.insertChain.length === 0 && bands.every(band => band.matches(':disabled')) &&
                status.textContent.includes('Turn on') && bands[9].nextElementSibling.value === '+6 dB';

            setEnabled(true);
            const enabledChain = audio.insertChain.length === 11 && audio.insertChain[0] === equalizer.preamp &&
                bands.every(band => !band.matches(':disabled')) && !status.textContent;
            await audio.ctx.resume();
            applyPreset('bass');
            await new Promise(resolve => setTimeout(resolve, 125));
            const applied = preset.value === 'bass' && bands[0].nextElementSibling.value === '+6 dB' &&
                preamp.nextElementSibling.value === '−4 dB' &&
                Math.abs(equalizer.filters[0].gain.value - 6) < 0.02 &&
                Math.abs(equalizer.preamp.gain.value - Math.pow(10, -4 / 20)) < 0.01;

            adjust(preamp, '-2.5');
            const customPreamp = preset.value === 'custom' && preamp.getAttribute('aria-valuetext') === '−2.5 dB';
            adjust(bands[0], '-3.5');
            await new Promise(resolve => setTimeout(resolve, 125));
            const saved = await window.api.getStoreValue('equalizer');
            const customBand = equalizer.gains[0] === -3.5 && Math.abs(equalizer.filters[0].gain.value + 3.5) < 0.02 &&
                bands[0].getAttribute('aria-valuetext') === '−3.5 dB' &&
                saved.preset === 'custom' && saved.gains[0] === -3.5 && saved.preamp === -2.5;

            setEnabled(false);
            const detached = audio.insertChain.length === 0 && equalizer.gains[0] === -3.5;
            setEnabled(true);
            const labels = bands.length === 10 && bands[0].labels[0].textContent === '32 Hz' &&
                bands[9].labels[0].textContent === '16 kHz';
            equalizer.fromJSON({...saved, preset:'bass'});
            renderEqualizer();
            const legacy = preset.value === 'custom' && equalizer.gains[0] === -3.5 && equalizer.preampDb === -2.5;
            return {previewedWhileBypassed, enabledChain, applied, customPreamp, customBand, detached, labels, legacy};
        })()`);
        for (const [name, passed] of Object.entries(eqChecks)) assert.equal(passed, true, 'equalizer ' + name);
        console.log('PASS: equalizer presets, live filter gain, preamp, bypass and saved custom values');
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.mkdirSync(process.env.RHYTHM_UI_CAPTURE_DIR, {recursive:true});
            window.setContentSize(340, 560);
            await window.webContents.capturePage();
            await window.webContents.executeJavaScript("document.getElementById('eq-enabled').closest('details').scrollIntoView()");
            await pause(120);
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'equalizer-midnight.png'),
                (await window.webContents.capturePage()).toPNG());
            await window.webContents.executeJavaScript("applyTheme('daylight', false); document.querySelector('.eq-band-group').scrollIntoView()");
            await pause(120);
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'equalizer-daylight.png'),
                (await window.webContents.capturePage()).toPNG());
            await window.webContents.executeJavaScript("applyTheme('midnight', false)");
        }
        // The moved advanced entry still opens the existing embedded tool and returns to its category.
        await window.webContents.executeJavaScript(`settingsNavigation.show('appearance');document.querySelector('[data-settings-page="Appearance"]').click();`);
        await pause(180);
        assert.equal(await window.webContents.executeJavaScript(`document.getElementById('roadmap-dialog').open && document.getElementById('roadmap-dialog').parentElement===settingsTab`),true);
        await window.webContents.executeJavaScript(`document.getElementById('roadmap-dialog').close()`);
        await window.webContents.capturePage();await pause(30);
        assert.equal(await window.webContents.executeJavaScript('settingsTab.classList.contains("settings-detail-open")'),false,'closing an embedded tool restores category view');
        assert.equal(await window.webContents.executeJavaScript('settingsNavigation.active'),'appearance');
        await window.webContents.executeJavaScript(`document.querySelector('.settings-category-back').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`);
        assert.equal(await window.webContents.executeJavaScript('settingsNavigation.active'),'home','Escape returns to categories');
        const themeStates = await window.webContents.executeJavaScript(`(async () => {
            settingsNavigation.show('appearance');
            const themes = [...document.querySelectorAll('#theme-grid button')];
            const states = [];
            for (const theme of themes) {
                theme.click();
                states.push(document.documentElement.dataset.theme === theme.dataset.theme &&
                    await window.api.getStoreValue('colorTheme') === theme.dataset.theme &&
                    theme.getAttribute('aria-pressed') === 'true' &&
                    themes.filter(item => item.getAttribute('aria-pressed') === 'true').length === 1);
            }
            return states;
        })()`);
        assert.equal(themeStates.length, 10);
        assert.ok(themeStates.every(Boolean), 'all ten palettes apply and persist with one selected swatch');
        const keyboard = window.webContents.debugger;
        async function pressKey(key, code, windowsVirtualKeyCode) {
            for (const type of ['rawKeyDown', 'keyUp']) {
                await keyboard.sendCommand('Input.dispatchKeyEvent', {type, key, code, windowsVirtualKeyCode});
            }
        }
        keyboard.attach();
        try {
            await window.webContents.executeJavaScript(`
                settingsNavigation.show('appearance');
                document.getElementById('toggle-magnifier-btn').focus();
            `);
            const magnifier = () => window.webContents.executeJavaScript(`
                document.getElementById('toggle-magnifier-btn').getAttribute('aria-pressed')
            `);
            const previousMagnifier = await magnifier();
            await pressKey(' ', 'Space', 32);
            assert.notEqual(await magnifier(), previousMagnifier, 'Space activates a button toggle');
            assert.equal(await window.webContents.executeJavaScript(`
                getComputedStyle(document.activeElement).outlineStyle
            `), 'solid', 'keyboard focus has a visible outline');

            await window.webContents.executeJavaScript(`document.getElementById('transparency-slider').focus()`);
            const opacity = () => window.webContents.executeJavaScript(`
                document.getElementById('transparency-slider').valueAsNumber
            `);
            const previousOpacity = await opacity();
            await pressKey('ArrowLeft', 'ArrowLeft', 37);
            assert.ok(await opacity() < previousOpacity, 'arrow key adjusts the slider');
            assert.equal(await window.webContents.executeJavaScript("window.api.getStoreValue('windowOpacity')"), await opacity());
            assert.equal(await window.webContents.executeJavaScript("document.getElementById('transparency-value').value"),
                Math.round(await opacity() * 100) + '%', 'opacity readout tracks the saved value');

            await window.webContents.executeJavaScript(`
                settingsNavigation.show('audio');
                document.getElementById('mono-toggle').focus();
            `);
            await pressKey(' ', 'Space', 32);
            assert.equal(await window.webContents.executeJavaScript('audio.monoMix'), false, 'Space toggles the checkbox');

            await window.webContents.executeJavaScript(`
                settingsNavigation.show('lyrics');
                document.getElementById('lyrics-font-weight').focus();
            `);
            const fontWeight = () => window.webContents.executeJavaScript(`
                document.getElementById('lyrics-font-weight').selectedIndex
            `);
            const previousWeight = await fontWeight();
            await pressKey('ArrowUp', 'ArrowUp', 38);
            assert.ok(await fontWeight() < previousWeight, 'arrow key changes a select option');

            await window.webContents.executeJavaScript(`
                settingsNavigation.show('library');
                document.getElementById('library-add-root').focus();
            `);
            await pressKey('Tab', 'Tab', 9);
            assert.equal(await window.webContents.executeJavaScript('document.activeElement.textContent'),
                'File manager integration', 'Tab skips scan actions with no folders');
        } finally {
            keyboard.detach();
        }
        console.log('PASS: keyboard buttons, toggles, selects, sliders, focus and disabled controls');

        window.setContentSize(340, 420);
        await pause(100);
        const categoryNavigation = await window.webContents.executeJavaScript(`(() => {
            settingsNavigation.home({focus:false});
            const scroller = settingsTab.querySelector(':scope > .settings-scroll');
            const back = settingsTab.querySelector('.settings-category-back');
            return [...settingsTab.querySelectorAll('.settings-category-entry')].map(entry => {
                const category = entry.dataset.settingsCategoryOpen;
                const page = document.getElementById(entry.getAttribute('aria-controls'));
                entry.focus();
                const homeTop = scroller.scrollTop;
                entry.click();
                const opened = settingsNavigation.active === category && !page.hidden && document.activeElement === back;
                page.querySelectorAll('details').forEach(section => section.open = true);
                scroller.scrollTop = scroller.scrollHeight;
                const pageTop = scroller.scrollTop;
                back.click();
                const restoredHome = settingsNavigation.active === 'home' &&
                    scroller.scrollTop === homeTop && document.activeElement === entry;
                entry.click();
                const restoredPage = scroller.scrollTop === pageTop;
                back.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true, cancelable:true}));
                const restoredByEscape = settingsNavigation.active === 'home' &&
                    scroller.scrollTop === homeTop && document.activeElement === entry;
                return {category, opened, restoredHome, restoredPage, restoredByEscape, homeTop, pageTop};
            });
        })()`);
        for (const result of categoryNavigation) {
            assert.ok(result.opened && result.restoredHome && result.restoredPage && result.restoredByEscape,
                JSON.stringify(result));
        }
        assert.ok(categoryNavigation.some(result => result.homeTop > 0), 'home scroll was exercised');
        assert.ok(categoryNavigation.some(result => result.pageTop > 0), 'category scroll was exercised');
        console.log('PASS: all eight home cards, Back and Escape, focus and scroll restoration');
        const groups=['home','appearance','audio','playback','library','lyrics','sharing','shortcuts','tools'];
        for (const theme of ['midnight', 'daylight']) {
            assert.equal(await window.webContents.executeJavaScript(`
                applyTheme('${theme}', false);
                document.documentElement.dataset.theme;
            `), theme);
            for(const [mode,width,height,vertical] of [['horizontal',380,420,false],['dock',380,420,false],['vertical',340,560,true],['stick-expanded',340,420,true]]){
                window.setContentSize(width,height);
                await window.webContents.executeJavaScript(`containerEl.classList.toggle('vertical-mode',${vertical})`);
                await pause(100);await window.webContents.capturePage();
                for(const group of groups){
                    await window.webContents.executeJavaScript(`settingsNavigation.show('${group}',{focus:false});
                        document.querySelectorAll('[data-settings-category="${group}"] details').forEach(d=>d.open=true);`);
                    const check=await window.webContents.executeJavaScript(`(()=>{
                        const scroller=settingsTab.querySelector(':scope > .settings-scroll'),nav=document.querySelector('.tab-bar').getBoundingClientRect();
                        return {overlap:settingsTab.getBoundingClientRect().bottom>nav.top,
                            overflow:scroller.scrollWidth>scroller.clientWidth+1,
                            widths:[scroller.scrollWidth,scroller.clientWidth,scroller.scrollLeft],
                            internal:[...scroller.querySelectorAll('*')].filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]),
                            wide:[...scroller.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().right>scroller.getBoundingClientRect().right+1).map(e=>e.id||e.className),
                            sectionFits: [...scroller.querySelectorAll('details.settings-category-section')].filter(e => e.offsetWidth > 0)
                                .every(section => section.getBoundingClientRect().right <= scroller.getBoundingClientRect().right &&
                                    section.querySelector('summary').getBoundingClientRect().height >= 34),
                            buttonLabelsFit: [...scroller.querySelectorAll('.settings-category-content button')]
                                .filter(button => button.offsetWidth > 0 && button.textContent.trim())
                                .every(button => button.scrollWidth <= button.clientWidth + 1 &&
                                    button.scrollHeight <= button.clientHeight + 1),
                            homeColumns: getComputedStyle(scroller.querySelector('.settings-home')).gridTemplateColumns.split(' ').length,
                            available:scroller.clientHeight};
                    })()`);
                    assert.equal(check.overlap,false,theme+' '+mode+' '+group+' clears bottom navigation');
                    assert.equal(check.overflow,false,theme+' '+mode+' '+group+' fits: '+JSON.stringify(check));
                    assert.ok(check.sectionFits,theme+' '+mode+' '+group+' section headings fit');
                    assert.ok(check.buttonLabelsFit,theme+' '+mode+' '+group+' button labels fit');
                    if (group === 'home') assert.equal(check.homeColumns,2,theme+' '+mode+' home shows two columns');
                    assert.ok(check.available>100,theme+' '+mode+' '+group+' has a usable content area');
                    if(process.env.RHYTHM_UI_CAPTURE_DIR && ['horizontal','vertical'].includes(mode)){
                        await window.webContents.executeJavaScript(
                            "settingsTab.querySelector(':scope > .settings-scroll').scrollTop = 0");
                        await window.webContents.capturePage();
                        await pause(80);
                        fs.mkdirSync(process.env.RHYTHM_UI_CAPTURE_DIR,{recursive:true});
                        fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR,`settings-${theme}-${group}-${mode}.png`),(await window.webContents.capturePage()).toPNG());
                    }
                }
                console.log('PASS: '+theme+' '+mode+' eight categories and home fit above navigation');
            }
        }
        const tools = ['Library', 'Appearance', 'Practice', 'Editor', 'Broadcasts', 'Files', 'Accounts', 'Setup', 'Layouts', 'Glass', 'Parametric', 'Visualization', 'Settings'];
        for (const theme of ['midnight', 'daylight']) {
            await window.webContents.executeJavaScript(`applyTheme('${theme}', false)`);
            for (const [width, height] of [[340, 420], [380, 420]]) {
                window.setContentSize(width, height);
                await pause(100);
                assert.equal(window.getContentSize()[0], width);
                await window.webContents.executeJavaScript(`settingsNavigation.show('appearance');`);
                const results = await window.webContents.executeJavaScript(`(async () => {
                    const launcher = document.querySelector('[data-settings-page="Appearance"]');
                    launcher.closest('details').open = true;
                    launcher.focus();
                    const dialog = document.getElementById('roadmap-dialog');
                    const heading = dialog.querySelector('h2');
                    const picker = dialog.querySelector('.rd-nav select');
                    const scroll = dialog.querySelector('.rd-scroll');
                    const close = dialog.querySelector('.rd-head button');
                    await window.roadmapTools.open('Appearance');
                    const focusedOnOpen = document.activeElement === heading;
                    const pages = [];
                    for (const tool of ${JSON.stringify(tools)}) {
                        picker.value = tool;
                        picker.dispatchEvent(new Event('change', {bubbles: true}));
                        for (let i = 0; i < 50; i++) {
                            const titleReady = heading.textContent === picker.selectedOptions[0].textContent;
                            const setupReady = tool !== 'Setup' || !!dialog.querySelector('.rd-setup-footer button');
                            if (titleReady && setupReady) break;
                            await new Promise(resolve => setTimeout(resolve, 20));
                        }
                        const body = scroll.getBoundingClientRect();
                        const fixedControl = tool === 'Setup' ? dialog.querySelector('.rd-setup-footer') : close;
                        const pickerBounds = (tool === 'Setup' ? fixedControl : picker).getBoundingClientRect();
                        const widthFits = scroll.scrollWidth <= scroll.clientWidth + 1;
                        const headerFits = pickerBounds.right <= dialog.getBoundingClientRect().right;
                        const closeTop = fixedControl.getBoundingClientRect().top;
                        scroll.scrollTop = scroll.scrollHeight;
                        pages.push({tool, title: heading.textContent === picker.selectedOptions[0].textContent,
                            open: dialog.open, widthFits, headerFits, height: body.height,
                            fixedHeader: fixedControl.getBoundingClientRect().top === closeTop});
                    }
                    close.click();
                    return {pages, focusedOnOpen};
                })()`);
                await window.webContents.capturePage();
                await pause(50);
                const returnedToLauncher = await window.webContents.executeJavaScript(`
                    document.activeElement === document.querySelector('[data-settings-page="Appearance"]') &&
                    settingsNavigation.active === 'appearance'`);
                await window.webContents.executeJavaScript(`(async () => {
                    await window.roadmapTools.open('Appearance');
                    document.getElementById('rd-heading').dispatchEvent(new KeyboardEvent('keydown', {
                        key: 'Escape', bubbles: true, cancelable: true
                    }));
                })()`);
                await window.webContents.capturePage();
                await pause(50);
                const escaped = await window.webContents.executeJavaScript(`
                    !document.getElementById('roadmap-dialog').open &&
                    document.activeElement === document.querySelector('[data-settings-page="Appearance"]') &&
                    settingsNavigation.active === 'appearance'`);
                for (const page of results.pages) {
                    assert.ok(page.title && page.open && page.widthFits && page.headerFits &&
                        page.height > 100 && page.fixedHeader, width + 'px ' + JSON.stringify(page));
                }
                assert.ok(results.focusedOnOpen && returnedToLauncher && escaped,
                    width + 'px tool keyboard and focus behavior ' + JSON.stringify({focusedOnOpen: results.focusedOnOpen, returnedToLauncher, escaped}));
                console.log('PASS: all thirteen linked tools, fixed controls, Back, Escape and focus return at ' + width + 'px in ' + theme);
            }
        }
        await window.webContents.executeJavaScript("applyTheme('midnight', false)");
        await window.webContents.executeJavaScript(`settingsNavigation.show('audio');document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}));`);
        assert.equal(await window.webContents.executeJavaScript('settingsNavigation.active'),'home','Ctrl+K opens category home');
        console.log('PASS: original controls, saved setting handlers, retained values, embedded tools, back/Escape and Ctrl+K');
        const proxyModes = await window.webContents.executeJavaScript(`(async () => {
            settingsNavigation.show('tools');
            const form = document.querySelector('.proxy-settings-form');
            const fields = form.elements;
            const submit = form.querySelector('button');
            const customFields = form.querySelector('fieldset');
            const states = [];
            for (const [mode, withCredentials] of [
                ['system', false], ['http', true], ['http', false],
                ['socks5', true], ['socks5', false], ['direct', false], ['system', false]
            ]) {
                fields.mode.value = mode;
                fields.mode.dispatchEvent(new Event('change', {bubbles:true}));
                const custom = mode === 'http' || mode === 'socks5';
                if (custom) {
                    fields.host.value = '127.0.0.1';
                    fields.port.value = mode === 'http' ? '8080' : '1080';
                    fields.username.value = withCredentials ? 'test-user' : '';
                    fields.password.value = withCredentials ? 'test-password' : '';
                    fields.password.dispatchEvent(new Event('input', {bubbles:true}));
                }
                form.requestSubmit();
                for (let i = 0; i < 80 && submit.disabled; i++) {
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
                const saved = await window.api.getProxy();
                states.push({mode, withCredentials, applied: saved.mode === mode && saved.hasPassword === withCredentials,
                    fields: customFields.hidden === !custom, passwordHidden: saved.password === '' && fields.password.value === ''});
            }
            return states;
        })()`);
        for (const state of proxyModes) assert.ok(state.applied && state.fields && state.passwordHidden, JSON.stringify(state));
        console.log('PASS: system, direct, and custom proxy modes with and without credentials');
        const http = require('node:http');
        const proxyTarget = http.createServer((_request, reply) => reply.writeHead(204).end());
        let proxyRequests = 0;
        const proxyEndpoint = http.createServer((request, reply) => {
            proxyRequests++;
            if (request.headers['proxy-authorization'] !== 'Basic ' + Buffer.from('fixture:correct').toString('base64')) {
                reply.writeHead(407, {'Proxy-Authenticate':'Basic realm="Test proxy"'}).end();
                return;
            }
            assert.match(request.url,/proxy-check\.invalid/);
            reply.writeHead(204).end();
        });
        const net = require('node:net');
        let socksRequests = 0;
        const socksEndpoint = net.createServer(socket => {
            let buffer = Buffer.alloc(0);
            let greeting = true;
            const read = chunk => {
                buffer = Buffer.concat([buffer,chunk]);
                if (greeting) {
                    if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
                    buffer = buffer.subarray(2 + buffer[1]);
                    greeting = false;
                    socket.write(Buffer.from([5,0]));
                }
                if (buffer.length < 5) return;
                const addressEnd = buffer[3] === 1 ? 8 : 5 + buffer[4];
                if (buffer.length < addressEnd + 2) return;
                assert.equal(buffer.readUInt16BE(addressEnd),proxyTarget.address().port);
                socket.removeListener('data',read);
                socksRequests++;
                const target = net.connect(proxyTarget.address().port,'127.0.0.1',() => {
                    socket.write(Buffer.from([5,0,0,1,127,0,0,1,0,0]));
                    target.write(buffer.subarray(addressEnd+2));
                    socket.pipe(target).pipe(socket);
                });
                socket.on('close',() => target.destroy());
                target.on('error',() => socket.destroy());
            };
            socket.on('data',read);
        });
        const proxyServers = [proxyTarget,proxyEndpoint,socksEndpoint];
        await Promise.all(proxyServers.map(server => new Promise(resolve => server.listen(0,'127.0.0.1',resolve))));
        const {ProxySettings} = require('../src/main/services/proxy');
        const actualProxyTest = ProxySettings.prototype.test;
        ProxySettings.prototype.test = function (value, session) {
            const host = ['http','socks5'].includes(value.mode) ? 'proxy-check.invalid' : '127.0.0.1';
            const url = 'http://' + host + ':' + proxyTarget.address().port + '/';
            return actualProxyTest.call(this,value,session,url);
        };
        try {
            const proxyChecks = await window.webContents.executeJavaScript(`(async () => {
                const form=document.querySelector('.proxy-settings-form');
                const fields=form.elements;
                const state=form.querySelector('#proxy-feedback');
                const testButton=form.querySelector('#proxy-test');
                const applyButton=form.querySelector('[type=submit]');
                const active=form.querySelector('#proxy-active-mode');
                const wait = async button => {
                    for (let i=0;i<200&&button.disabled;i++) await new Promise(resolve=>setTimeout(resolve,25));
                };
                const choose = mode => {
                    fields.mode.value=mode;
                    fields.mode.dispatchEvent(new Event('input',{bubbles:true}));
                };
                let modesOk = true;
                for (const mode of ['system','direct']) {
                    choose(mode);testButton.click();await wait(testButton);
                    modesOk &&= state.dataset.state==='success' && state.textContent.includes('Direct route');
                }
                choose('http');
                testButton.click();
                const validation=fields.host.getAttribute('aria-invalid')==='true' && state.dataset.state==='error';
                fields.host.value='127.0.0.1';
                fields.port.value='65536';testButton.click();
                const portValidation=fields.port.getAttribute('aria-invalid')==='true' && state.dataset.state==='error';
                fields.port.value=${JSON.stringify(String(proxyEndpoint.address().port))};
                fields.username.value='fixture';fields.password.value='correct';
                testButton.click();await wait(testButton);
                const tested=state.dataset.state==='success' && state.textContent.includes('Proxy route') &&
                    active.textContent==='System proxy' && (await window.api.getProxy()).mode==='system';
                applyButton.click();await wait(applyButton);
                const applied=active.textContent.includes('Custom HTTP proxy') &&
                    (await window.api.getProxy()).hasPassword && fields.password.value==='';
                testButton.click();await wait(testButton);
                const reused=state.dataset.state==='success';
                fields.password.value='wrong';testButton.click();await wait(testButton);
                const rejected=state.dataset.state==='error' && (await window.api.getProxy()).hasPassword;
                fields.clearPassword.click();applyButton.click();await wait(applyButton);
                const cleared=!(await window.api.getProxy()).hasPassword;
                choose('socks5');
                fields.username.value='';
                fields.port.value=${JSON.stringify(String(socksEndpoint.address().port))};
                testButton.click();await wait(testButton);
                const socks=state.dataset.state==='success' && state.textContent.includes('Proxy route') &&
                    (await window.api.getProxy()).mode==='http';
                const fits=form.scrollWidth<=form.clientWidth+1;
                choose('system');applyButton.click();await wait(applyButton);
                return {modesOk,validation,portValidation,tested,applied,reused,rejected,cleared,socks,fits};
            })()`);
            for (const [name,value] of Object.entries(proxyChecks)) assert.equal(value,true,name);
            assert.ok(proxyRequests>=3,'The proxy received successful and rejected test traffic');
            assert.equal(socksRequests,1);
        } finally {
            ProxySettings.prototype.test = actualProxyTest;
            await Promise.all(proxyServers.map(server => new Promise(resolve => server.close(resolve))));
        }
        console.log('PASS: isolated System, Direct, HTTP and SOCKS5 proxy tests, validation, saved password reuse, rejection and removal');
        async function waitForRenderer(expression, message) {
            for (let attempt = 0; attempt < 50; attempt++) {
                if (await window.webContents.executeJavaScript(expression)) return;
                await pause(40);
            }
            assert.fail(message);
        }
        async function openLayouts() {
            await window.webContents.executeJavaScript(`{
                setActiveTab('settings');
                settingsNavigation.show('appearance');
                const entry = document.querySelector('[data-settings-page="Layouts"]');
                entry.closest('details').open = true;
                entry.click();
            }`);
            await waitForRenderer("document.querySelector('#roadmap-dialog[open] .rd-layout-form button:enabled') !== null", 'Layouts opens from Appearance');
        }
        // Windows only applies the native topmost state to a visible window.
        window.showInactive();
        const savedLayouts = [];
        for (const [mode, name, width, height, pinned] of [
            ['dock', 'Desk dock', 420, 470, false],
            ['vertical', 'Reading vertical', 360, 610, true]
        ]) {
            await openLayouts();
            await window.webContents.executeJavaScript(`window.api.selectViewMode('${mode}')`);
            window.setBounds({...window.getBounds(), width, height});
            window.setAlwaysOnTop(pinned);
            assert.equal(window.isAlwaysOnTop(), pinned, 'native pin state is ready to save');
            const savedBounds = window.getBounds();
            await window.webContents.capturePage();
            await waitForRenderer(`document.querySelector('.rd-layout-summary')?.textContent.includes('${savedBounds.width} × ${savedBounds.height}')`,
                'Current window summary reflects resizing');
            await window.webContents.executeJavaScript(`{
                const form = document.querySelector('.rd-layout-form');
                form.querySelector('input').value = '${name}';
                form.requestSubmit();
            }`);
            await waitForRenderer(`!!document.querySelector('[aria-label="Apply ${name}"]')`, 'Saved preset appears');
            const preset = await window.webContents.executeJavaScript(`
                window.api.getStoreValue('layoutPresets').then(presets => presets.find(preset => preset.name === '${name}'))
            `);
            assert.equal(preset.viewMode, mode);
            assert.equal(preset.pinned, pinned);
            assert.deepEqual(preset.bounds, savedBounds);
            savedLayouts.push({mode, name, savedBounds, pinned});
            if (process.env.RHYTHM_UI_CAPTURE_DIR) {
                fs.mkdirSync(process.env.RHYTHM_UI_CAPTURE_DIR, {recursive:true});
                fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, `layouts-${mode}.png`),
                    (await window.webContents.capturePage()).toPNG());
            }
            await window.webContents.executeJavaScript("document.querySelector('#roadmap-dialog .rd-head button').click()");
            await window.webContents.capturePage();
            await pause(80);
        }
        for (const {mode, name, savedBounds, pinned} of savedLayouts) {
            await window.webContents.executeJavaScript("window.api.selectViewMode('horizontal')");
            await openLayouts();
            await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Apply ${name}"]').click()`);
            await waitForRenderer("activeTab === 'player' && !document.getElementById('roadmap-dialog').open", 'Apply returns to Player');
            const actual = window.getBounds();
            // Windows rounds logical bounds when converting to physical pixels.
            for (const [key, expected] of Object.entries(savedBounds)) {
                assert.ok(Math.abs(actual[key] - expected) <= 1, `${mode} ${key}: expected ${expected}, got ${actual[key]}`);
            }
            assert.equal(window.isAlwaysOnTop(), pinned);
            assert.equal(await window.webContents.executeJavaScript('window.api.getViewMode()'), mode);
            assert.equal(await window.webContents.executeJavaScript("containerEl.classList.contains('vertical-mode')"), mode === 'vertical');
            assert.equal(await window.webContents.executeJavaScript("document.getElementById('pin-btn').classList.contains('pinned')"), pinned);
        }
        await openLayouts();
        for (const {name} of savedLayouts) {
            await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Delete ${name}"]').click()`);
            await waitForRenderer(`!document.querySelector('[aria-label="Delete ${name}"]')`, 'Deleted preset disappears');
        }
        assert.equal(await window.webContents.executeJavaScript("document.querySelector('.rd-layout-section:last-child p').hidden"), false);
        console.log('PASS: save, apply and delete layout presets, window bounds, view mode and pin restored');
        await window.webContents.executeJavaScript("document.querySelector('#roadmap-dialog .rd-head button').click()");
        await window.webContents.capturePage();
        await pause(80);
        const processing = await window.webContents.executeJavaScript(`(async () => {
            settingsNavigation.show('audio');
            const change = (id, value) => {
                const control = document.getElementById(id);
                const section = control.closest('details').querySelector('summary').textContent;
                if (control.type === 'checkbox') control.checked = value;
                else control.value = value;
                control.dispatchEvent(new Event('input', {bubbles:true}));
                control.dispatchEvent(new Event('change', {bubbles:true}));
                return section;
            };
            const transitions = change('crossfade-slider', '2500') === 'Track transitions' &&
                audio.crossfadeMs === 2500 && await window.api.getStoreValue('crossfadeMs') === 2500;
            const balance = change('balance-slider', '-0.25') === 'Stereo & mixing' &&
                audio.balance === -0.25 && await window.api.getStoreValue('audioBalance') === -0.25;
            const mono = change('mono-toggle', true) === 'Stereo & mixing' &&
                audio.monoMix && await window.api.getStoreValue('monoMix');
            const loudness = change('replaygain-mode', 'track') === 'Loudness & gain' &&
                await window.api.getStoreValue('replayGainMode') === 'track' &&
                change('replaygain-toggle', false) === 'Loudness & gain' &&
                !audio.replayGainEnabled && await window.api.getStoreValue('replayGainEnabled') === false;
            return {transitions, balance, mono, loudness};
        })()`);
        for (const [name, passed] of Object.entries(processing)) assert.equal(passed, true, 'audio processing ' + name);
        console.log('PASS: crossfade, balance, mono and volume levelling remain wired and persist');

        await window.webContents.executeJavaScript(`{
            settingsNavigation.show('appearance');
            const toggle = document.querySelector('.glass-enable input');
            toggle.click();
            const launcher = document.querySelector('[data-settings-page="Glass"]');
            launcher.closest('details').open = true;
            launcher.click();
        }`);
        await waitForRenderer("document.querySelector('.glass-editor select:enabled') !== null", 'Glass settings loads from Appearance');
        const glass = await window.webContents.executeJavaScript(`(async () => {
            const editor = document.querySelector('.glass-editor');
            const picker = editor.querySelector('select');
            const live = editor.querySelector('.glass-preview');
            const sample = live.querySelector('.glass-sample');
            const enabled = containerEl.classList.contains('glass-enabled') &&
                editor.querySelector('[name="enabled"]').checked &&
                getComputedStyle(document.querySelector('.dock-glass')).display !== 'none';
            const select = preset => {
                picker.value = preset;
                picker.dispatchEvent(new Event('change', {bubbles:true}));
            };
            const looks = new Set();
            for (const value of ['clear', 'frost', 'prism', 'ember']) {
                select(value);
                looks.add(containerEl.style.getPropertyValue('--glass-blur'));
            }
            const blur = editor.querySelector('[name="blur"]');
            blur.value = '31';
            blur.dispatchEvent(new Event('input', {bubbles:true}));
            const liveEdit = picker.value === 'custom' && getComputedStyle(sample).backdropFilter.includes('31px') &&
                getComputedStyle(document.querySelector('.dock-glass'), '::after').backdropFilter.includes('31px');
            blur.dispatchEvent(new Event('change', {bubbles:true}));
            select('clear');
            select('custom');
            const saved = await window.api.getStoreValue('glassAppearance');
            const custom = blur.value === '31' && saved.enabled && saved.preset === 'custom' && saved.custom.blur === 31;
            return {enabled, presets:looks.size === 4 && picker.options.length === 5, liveEdit, custom};
        })()`);
        for (const [name, passed] of Object.entries(glass)) assert.equal(passed, true, 'glass ' + name);
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'glass-settings.png'),
                (await window.webContents.capturePage()).toPNG());
        }
        await window.webContents.executeJavaScript("document.querySelector('#roadmap-dialog .rd-head button').click()");
        await window.webContents.capturePage();
        await pause(80);
        await window.webContents.executeJavaScript("document.querySelector('.glass-enable input').click()");
        assert.equal(await window.webContents.executeJavaScript(`(async () =>
            getComputedStyle(document.querySelector('.dock-glass')).display === 'none' &&
            (await window.api.getStoreValue('glassAppearance')).custom.blur === 31)()
        `), true, 'disabling glass preserves the custom effect');
        console.log('PASS: Glass toggle, four presets, live editing and saved custom material');

        const outputStates = await window.webContents.executeJavaScript(`(async () => {
            settingsNavigation.show('audio');
            const picker = document.getElementById('output-device');
            const status = document.getElementById('output-device-status');
            const mirrors = document.getElementById('extra-outputs');
            const delay = document.getElementById('primary-delay');
            const media = navigator.mediaDevices;
            const enumerate = media.enumerateDevices;
            const output = (deviceId, groupId, label) => ({kind:'audiooutput', deviceId, groupId, label});
            try {
                const defaults = [output('default', 'speakers', 'Default'),
                    output('speakers', 'speakers', 'Built-in speakers')];
                media.enumerateDevices = async () => defaults;
                await window.api.setStoreValue('outputDeviceId', 'disconnected');
                await populateOutputDevices();
                await renderExtraOutputs();
                const missing = picker.value === 'disconnected' && picker.selectedOptions[0].disabled &&
                    status.textContent.includes('System default');
                const empty = mirrors.textContent.includes('No additional output devices');
                picker.value = '';
                picker.dispatchEvent(new Event('change', {bubbles:true}));
                for (let i = 0; i < 50 && picker.disabled; i++) await new Promise(resolve => setTimeout(resolve, 20));
                const system = picker.value === '' && audio.outputDeviceId === '' &&
                    await window.api.getStoreValue('outputDeviceId') === '' && !status.textContent;
                media.enumerateDevices = async () => [...defaults, output('usb', 'usb', 'USB audio')];
                await renderExtraOutputs();
                const mirror = mirrors.querySelectorAll('.output-row').length === 1 &&
                    mirrors.querySelector('input[type="range"]').disabled &&
                    mirrors.querySelector('input[type="range"]').getAttribute('aria-label').includes('USB audio');

                delay.value = '120';
                delay.dispatchEvent(new Event('change', {bubbles:true}));
                settingsNavigation.home();
                settingsNavigation.show('audio');
                const savedDelay = delay.value === '120' && audio.primaryDelayMs === 120 &&
                    await window.api.getStoreValue('primaryDelayMs') === 120;
                return {missing, empty, system, mirror, savedDelay};
            } finally {
                media.enumerateDevices = enumerate;
                await populateOutputDevices();
                await renderExtraOutputs();
            }
        })()`);
        for (const [name, passed] of Object.entries(outputStates)) assert.equal(passed, true, 'audio output ' + name);
        console.log('PASS: System default, missing device, mirror availability and saved main delay');

        await window.webContents.executeJavaScript(`
            setActiveTab('player');
            isMagnifierEnabled = true;
            updateMagnifierUI();
        `);
        await pause(100);
        const area = screen.getDisplayMatching(window.getBounds()).workArea;
        window.setBounds({x: area.x + 30, y: area.y + 30, width: 220, height: 420});
        await window.webContents.capturePage();
        await window.webContents.executeJavaScript(`
            albumArtWrapper.dispatchEvent(new MouseEvent('mouseenter'));
        `);
        const child = () => window.getChildWindows().find(item => item.getTitle() === 'Album art preview');
        for (let i = 0; i < 60 && !child()?.isVisible(); i++) await pause(40);
        const preview = child();
        assert.ok(preview?.isVisible(), 'hover opens a visible child window');
        const previewBox = preview.getBounds();
        const playerBox = window.getBounds();
        assert.ok(previewBox.width > playerBox.width, 'preview can be larger than the player');
        assert.ok(previewBox.x >= playerBox.x + playerBox.width, 'preview opens outside the player');
        assert.ok(previewBox.x >= area.x && previewBox.x + previewBox.width <= area.x + area.width &&
            previewBox.y >= area.y && previewBox.y + previewBox.height <= area.y + area.height, 'preview fits the display');
        assert.equal(await preview.webContents.executeJavaScript('document.querySelector("img").naturalWidth > 0'), true);
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'album-preview.png'),
                (await preview.webContents.capturePage()).toPNG());
        }
        await window.webContents.executeJavaScript("albumArtWrapper.dispatchEvent(new MouseEvent('mouseleave'))");
        for (let i = 0; i < 40 && preview.isVisible(); i++) await pause(30);
        assert.equal(preview.isVisible(), false, 'leaving the artwork hides its preview');
        window.setPosition(area.x + area.width - playerBox.width - 30, area.y + 30);
        await window.webContents.capturePage();
        await pause(150);
        await window.webContents.executeJavaScript("albumArtWrapper.dispatchEvent(new MouseEvent('mouseenter'))");
        for (let i = 0; i < 40 && !preview.isVisible(); i++) await pause(30);
        assert.equal(preview.isVisible(), true);
        assert.ok(preview.getBounds().x + preview.getBounds().width <= window.getBounds().x,
            'preview flips left when the player is near the right display edge');
        await window.webContents.executeJavaScript("setActiveTab('settings')");
        for (let i = 0; i < 40 && preview.isVisible(); i++) await pause(30);
        assert.equal(preview.isVisible(), false, 'changing tabs hides the preview');
        await window.webContents.executeJavaScript(`
            setActiveTab('player');
            isMagnifierEnabled = false;
            updateMagnifierUI();
            albumArtWrapper.dispatchEvent(new MouseEvent('mouseenter'));
        `);
        await pause(200);
        assert.equal(preview.isVisible(), false, 'disabled preview stays hidden');
        console.log('PASS: detached album preview, display bounds, mouse leave and disabled state');
        await window.webContents.executeJavaScript(`
            setActiveTab('settings');
            settingsNavigation.show('audio');
            const launcher = document.querySelector('[data-settings-page="Parametric"]');
            launcher.closest('details').open = true;
            launcher.click();
        `);
        await waitForRenderer("!!document.querySelector('.rd-response')", 'Audio category opens Parametric EQ');
        const advancedEq = await window.webContents.executeJavaScript(`(async () => {
            const click = label => [...document.querySelectorAll('#rd-body button')].find(button => button.textContent === label).click();
            const curve = document.querySelector('.rd-response');
            const startCurve = curve.toDataURL();
            click('Add filter');
            const filter = document.querySelector('.rd-filter');
            const [frequency, gain] = filter.querySelectorAll('input');
            frequency.value = '800';
            gain.value = '6';
            gain.dispatchEvent(new Event('input', {bubbles:true}));
            const draftOnly = curve.toDataURL() !== startCurve && audio.insertChain.length === 11;
            gain.value = '40';
            gain.dispatchEvent(new Event('input', {bubbles:true}));
            click('Apply parametric EQ');
            const invalid = audio.insertChain.length === 11 &&
                document.querySelector('.rd-status').textContent.includes('Check the preamp');
            gain.value = '6';
            gain.dispatchEvent(new Event('input', {bubbles:true}));
            click('Apply parametric EQ');
            const saved = await window.api.getStoreValue('parametricEQ');
            const applied = saved.enabled && saved.bands[0].frequency === 800 && audio.insertChain.length === 2 &&
                audio.insertChain[1].gain.value === 6 && !document.getElementById('eq-enabled').checked;
            click('Add filter');
            document.querySelector('[aria-label="Remove filter 2"]').click();
            const removed = document.querySelectorAll('.rd-filter').length === 1;
            const form = document.querySelector('.rd-profile-import');
            form.open = true;
            form.querySelector('textarea').value = 'Preamp: -3 dB\\nFilter 1: ON HS Fc 3000 Hz Gain 2 dB Q 0.8';
            click('Load into editor');
            const imported = document.querySelector('.rd-filter select').value === 'highshelf' && audio.insertChain[1].frequency.value === 800;
            click('Bypass parametric EQ');
            const bypassed = audio.insertChain.length === 0;
            await window.roadmapTools.open('Parametric');
            const reopened = document.querySelector('.rd-filter input').value === '800' &&
                document.querySelector('.rd-audio-note[role="status"]').textContent.includes('bypassed');
            return {draftOnly, invalid, applied, removed, imported, bypassed, reopened};
        })()`);
        for (const [name, passed] of Object.entries(advancedEq)) assert.equal(passed, true, 'parametric EQ ' + name);
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'parametric-eq.png'),
                (await window.webContents.capturePage()).toPNG());
        }
        await window.webContents.executeJavaScript(`
            document.querySelector('#roadmap-dialog .rd-head button').click();
        `);
        await window.webContents.capturePage();
        await pause(80);
        await window.webContents.executeJavaScript(`
            const graphic = document.getElementById('eq-enabled');
            graphic.checked = true;
            graphic.dispatchEvent(new Event('change', {bubbles:true}));
            document.querySelector('[data-settings-page="Visualization"]').click();
        `);
        await waitForRenderer("!!document.querySelector('.rd-visual-preview')", 'Audio category opens Audio visualization');
        const visualization = await window.webContents.executeJavaScript(`(async () => {
            audio.pause();
            const picker = document.querySelector('#rd-body select');
            const canvas = document.querySelector('.rd-visual-preview');
            const player = document.getElementById('rd-visual');
            const previews = new Set();
            for (const mode of ['scope', 'spectrum', 'vu', 'spectrogram']) {
                picker.value = mode;
                picker.dispatchEvent(new Event('change', {bubbles:true}));
                if (!canvas.hidden) previews.add(canvas.toDataURL());
            }
            const sample = previews.size === 4 && canvas.nextElementSibling.textContent === 'Sample signal';
            const draftOnly = player.hidden;
            picker.value = 'scope';
            picker.dispatchEvent(new Event('change', {bubbles:true}));
            document.querySelector('#rd-body input[type="checkbox"]').checked = true;
            [...document.querySelectorAll('#rd-body button')].find(button => button.textContent === 'Apply and save').click();
            for (let i = 0; i < 50 && player.hidden; i++) await new Promise(resolve => setTimeout(resolve,20));
            const saved = await window.roadmapTools.call('appearanceGet');
            const applied = saved.visualizer === 'scope' && saved.waveform &&
                !player.hidden && !document.getElementById('rd-waveform').hidden;
            return {sample, draftOnly, applied};
        })()`);
        for (const [name, passed] of Object.entries(visualization)) assert.equal(passed, true, 'visualization ' + name);
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'audio-visualization.png'),
                (await window.webContents.capturePage()).toPNG());
        }
        console.log('PASS: advanced audio entry points, filter editor and import, draft previews, apply and bypass');

        const reloaded = new Promise(resolve => window.webContents.once('did-finish-load', resolve));
        window.webContents.reload();
        await reloaded;
        await waitForRenderer("!!window.settingsNavigation && !document.querySelector('.glass-enable input')?.disabled",
            'glass preferences load after restarting the renderer');
        const restoredGlass = await window.webContents.executeJavaScript(`({
            enabled: containerEl.classList.contains('glass-enabled'),
            blur: containerEl.style.getPropertyValue('--glass-blur')
        })`);
        assert.deepEqual(restoredGlass, {enabled:false,blur:'31px'}, 'custom material and disabled flag survive reload');
        console.log('PASS: custom glass and enabled flag reload from saved preferences');
        await waitForRenderer(`document.documentElement.dataset.appReady === 'true' && equalizer.enabled &&
            equalizer.gains[0] === -3.5 && equalizer.preampDb === -2.5`,
            'equalizer restores custom settings after reloading');
        console.log('PASS: custom equalizer settings survive a renderer reload');
        await waitForRenderer(`window.roadmapTools.parametric.state.bands[0]?.frequency === 800 &&
            !window.roadmapTools.parametric.state.enabled && !document.getElementById('rd-visual').hidden &&
            !document.getElementById('rd-waveform').hidden && audio.insertChain.length === 11`,
            'bypassed filters and visualization settings reload while the graphic EQ stays active');
        console.log('PASS: bypassed filters and visualization choices survive reload');
        await window.webContents.executeJavaScript(`
            setActiveTab('settings');
            settingsNavigation.show('playback');
        `);
        const playbackChecks = await window.webContents.executeJavaScript(`(async () => {
            const change = (id, value) => {
                const control = document.getElementById(id);
                if (control.type === 'checkbox') control.checked = value;
                else control.value = value;
                control.dispatchEvent(new Event('change', {bubbles:true}));
                return control.closest('details').querySelector('summary').textContent;
            };
            const emptyMood = document.getElementById('song-mood').disabled;
            const outputs = change('pause-on-unplug', false) === 'Interruptions' &&
                !outputWatcher.enabled && await window.api.getStoreValue('pauseOnUnplug') === false;
            const calls = change('pause-on-interruption', false) === 'Interruptions' &&
                !interruptionWatcher.enabled && await window.api.getStoreValue('pauseOnInterruption') === false;
            const sleep = change('pause-on-sleep', false) === 'Interruptions' &&
                await window.api.getStoreValue('pauseOnSleep') === false;
            const queue = change('queue-mode', true) === 'Queue behavior' && queueMode &&
                await window.api.getStoreValue('queueMode') === true;
            const recommendation = change('auto-recommend-next', true) === 'Queue behavior' &&
                await window.api.getStoreValue('autoRecommendNext') === true;
            const moodFilter = change('discovery-mood', 'focus') === 'Discovery' &&
                await window.api.getStoreValue('discoveryMood') === 'focus';
            change('queue-mode', false);
            return {emptyMood, outputs, calls, sleep, queue, recommendation, moodFilter};
        })()`);
        for (const [control, passed] of Object.entries(playbackChecks)) assert.equal(passed, true, 'playback ' + control);
        await waitForRenderer("document.getElementById('interruption-status').textContent.includes('is off')",
            'interruption status reflects the saved toggle');

        const sample = path.join(scratch, 'playback-mood.wav');
        const frames = 24000;
        const wav = Buffer.alloc(44 + frames * 2);
        wav.write('RIFF', 0);
        wav.writeUInt32LE(wav.length - 8, 4);
        wav.write('WAVEfmt ', 8);
        wav.writeUInt32LE(16, 16);
        wav.writeUInt16LE(1, 20);
        wav.writeUInt16LE(1, 22);
        wav.writeUInt32LE(8000, 24);
        wav.writeUInt32LE(16000, 28);
        wav.writeUInt16LE(2, 32);
        wav.writeUInt16LE(16, 34);
        wav.write('data', 36);
        wav.writeUInt32LE(frames * 2, 40);
        fs.writeFileSync(sample, wav);
        await window.webContents.executeJavaScript(`loadPlaylistAndPlay([${JSON.stringify(sample)}], 0, {startPaused:true})`);
        await waitForRenderer("!document.getElementById('song-mood').disabled", 'current track mood loads when a track opens');
        const discovery = await window.webContents.executeJavaScript(`(async () => {
            const filePath = ${JSON.stringify(sample)};
            const mood = document.getElementById('song-mood');
            const trigger = document.getElementById('discovery-reset');
            const panel = document.getElementById('discovery-reset-panel');
            const cancel = document.getElementById('discovery-reset-cancel');
            const confirm = document.getElementById('discovery-reset-confirm');
            await window.api.libraryPreferenceSet(filePath, {feedback:1});
            window.api.setStoreValue('hiddenRecommendations', [filePath]);
            mood.value = 'calm';
            mood.dispatchEvent(new Event('change', {bubbles:true}));
            const saved = () => window.api.libraryPreferences().then(rows => rows.find(row => row.filePath === filePath));
            const chosen = await saved();
            trigger.click();
            const asksFirst = !panel.hidden && trigger.getAttribute('aria-expanded') === 'true' &&
                document.activeElement === cancel && (await saved())?.mood === 'calm';
            cancel.click();
            const cancelled = panel.hidden && document.activeElement === trigger && (await saved())?.feedback === 1;
            trigger.click();
            confirm.click();
            for (let i = 0; i < 50 && !panel.hidden; i++) await new Promise(resolve => setTimeout(resolve,20));
            const cleared = panel.hidden && !(await saved()) && mood.value === '' &&
                !(await window.api.getStoreValue('hiddenRecommendations')).length &&
                await window.api.getStoreValue('discoveryMood') === 'focus';
            return {chosen: chosen?.mood === 'calm' && chosen.feedback === 1, asksFirst, cancelled, cleared};
        })()`);
        for (const [check, passed] of Object.entries(discovery)) assert.equal(passed, true, 'discovery ' + check);
        console.log('PASS: Playback grouping, interruption and queue persistence, track mood and confirmed discovery reset');
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            await window.webContents.executeJavaScript(`
                document.getElementById('discovery-reset').click();
                document.getElementById('discovery-reset-panel').scrollIntoView({block:'end'});
            `);
            await pause(120);
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'discovery-reset.png'),
                (await window.webContents.capturePage()).toPNG());
            await window.webContents.executeJavaScript("document.getElementById('discovery-reset-cancel').click()");
        }
        await window.webContents.executeJavaScript(`
            const timer = document.getElementById('timer-form');
            timer.closest('details').open = true;
            timer.closest('details').scrollIntoView();
        `);
        const timerSetup = await window.webContents.executeJavaScript(`(() => {
            const form = document.getElementById('timer-form');
            const cancel = document.getElementById('timer-cancel');
            const input = document.getElementById('timer-custom');
            const readout = document.getElementById('timer-readout');
            const preset = document.querySelector('#timer-presets [data-minutes="5"]');
            const idle = !sleepTimer.active && readout.hidden && cancel.hidden;
            preset.click();
            const selected = input.value === '5' && preset.getAttribute('aria-pressed') === 'true' && !sleepTimer.active;
            input.value = '601';
            input.dispatchEvent(new Event('input'));
            form.requestSubmit();
            const invalid = !input.checkValidity() && !sleepTimer.active && preset.getAttribute('aria-pressed') === 'false';
            preset.click();
            form.requestSubmit();
            const running = sleepTimer.active && readout.textContent === '5:00' && !cancel.hidden;
            return {idle, selected, invalid, running};
        })()`);
        for (const [check, passed] of Object.entries(timerSetup)) assert.equal(passed, true, 'sleep timer ' + check);
        await waitForRenderer("document.getElementById('timer-progress').value > 0", 'elapsed progress advances');
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR, 'sleep-timer.png'),
                (await window.webContents.capturePage()).toPNG());
        }
        await window.webContents.executeJavaScript("document.getElementById('timer-cancel').click()");
        assert.equal(await window.webContents.executeJavaScript(`
            !sleepTimer.active && document.getElementById('timer-cancel').hidden &&
            document.getElementById('timer-status').textContent.includes('cancelled') &&
            document.activeElement.id === 'timer-start'
        `), true, 'Cancel stops the countdown and restores focus');

        const nextSample = path.join(scratch, 'next-timer-track.wav');
        fs.copyFileSync(sample, nextSample);
        await window.webContents.executeJavaScript(`(async () => {
            audio.setCrossfade(0);
            await loadPlaylistAndPlay(${JSON.stringify([sample,nextSample])}, 0, {startPaused:true});
            await audio.play();
        })()`);
        await waitForRenderer('audio.isPlaying()', 'test track starts before timer expiry');
        await window.webContents.executeJavaScript(`
            document.getElementById('timer-finish-track').checked = false;
            document.getElementById('timer-form').requestSubmit();
            sleepTimer.deadline = Date.now() - 1;
            sleepTimer._tick();
        `);
        await waitForRenderer(`!audio.isPlaying() && !sleepTimer.active &&
            document.getElementById('timer-status').textContent.includes('finished')`, 'elapsed timer pauses playback');
        assert.equal(await window.webContents.executeJavaScript('currentIndex'), 0, 'expiry stays on the current track');

        await window.webContents.executeJavaScript(`(async () => {
            await playTrack(0, {startAtBeginning:true});
            document.getElementById('timer-finish-track').checked = true;
            document.getElementById('timer-form').requestSubmit();
        })()`);
        await waitForRenderer('audio.isPlaying()', 'test track plays for finish-track mode');
        const waiting = await window.webContents.executeJavaScript(`(() => {
            sleepTimer.deadline = Date.now() - 1;
            sleepTimer._tick();
            audio.setCrossfade(2500);
            return sleepTimer.waitingForTrackEnd && audio.isPlaying() && !audio.nextFilePath &&
                document.getElementById('timer-status').textContent.includes('current track') &&
                !document.getElementById('timer-cancel').hidden;
        })()`);
        assert.equal(waiting, true, 'finish-track keeps playing with the next-track handoff suspended');
        for (let i = 0; i < 100; i++) {
            if (await window.webContents.executeJavaScript('!sleepTimer.active && audio.hasEnded()')) break;
            await pause(40);
        }
        assert.equal(await window.webContents.executeJavaScript(`
            !sleepTimer.active && audio.hasEnded() && !audio.isPlaying() && currentIndex === 0 &&
            document.getElementById('timer-status').textContent.includes('finished')
        `), true, 'finish-track stops at the actual track boundary without advancing the queue');
        console.log('PASS: sleep timer preset setup, validation, countdown, cancellation, expiry and finish-track queue handling');
        const folder = path.join(scratch, 'Music source test');
        const subfolder = path.join(folder, 'Album');
        fs.mkdirSync(subfolder, {recursive:true});
        fs.copyFileSync(sample, path.join(subfolder, 'Library sample.wav'));
        const cancelFolder = path.join(scratch, 'Cancel scan test');
        fs.mkdirSync(cancelFolder);
        for (let i = 0; i < 250; i++) fs.copyFileSync(sample, path.join(cancelFolder, `Track ${i}.wav`));
        const {dialog} = require('electron');
        const openDialog = dialog.showOpenDialog;
        try {
            await window.webContents.executeJavaScript(`setActiveTab('settings');settingsNavigation.show('library')`);
            assert.equal(await window.webContents.executeJavaScript(
                "document.getElementById('library-roots').textContent.includes('No music folders yet')"), true);
            dialog.showOpenDialog = async () => ({canceled:false,filePaths:[folder]});
            await window.webContents.executeJavaScript("document.getElementById('library-add-root').click()");
            await waitForRenderer(`document.getElementById('library-status').textContent.includes('Scan complete') &&
                document.querySelector('.library-root-location').textContent === ${JSON.stringify(folder)}`, 'folder is added and indexed');
            assert.equal(await window.webContents.executeJavaScript(
                "document.querySelector('.library-root-meta').textContent.includes('1 track')"), true);
            dialog.showOpenDialog = async () => ({canceled:false,filePaths:[cancelFolder]});
            await window.webContents.executeJavaScript(`document.getElementById('library-add-root').click()`);
            await waitForRenderer("!document.getElementById('library-cancel-scan').disabled", 'scan exposes cancellation');
            await window.webContents.executeJavaScript("document.getElementById('library-cancel-scan').click()");
            await waitForRenderer(`document.getElementById('library-status').textContent === 'Scan cancelled.' &&
                document.getElementById('library-scan-progress').hidden`, 'cancel ends the active library scan');
            dialog.showOpenDialog = async () => ({canceled:true,filePaths:[]});
            await window.webContents.executeJavaScript("document.getElementById('library-add-root').click()");
            await waitForRenderer("!document.getElementById('library-add-root').disabled && !document.getElementById('library-status').textContent",
                'closing the folder picker leaves the library ready');
        } finally { dialog.showOpenDialog = openDialog; }
        console.log('PASS: folder picker, recursive scan, visible cancel, and picker cancellation');
        const request = global.fetch;
        const fixture = 'https://media.example/rhythm-stream-test.wav';
        let mediaRequests = 0;
        global.fetch = async (input, options) => {
            if (String(input) !== fixture) return request(input, options);
            mediaRequests++;
            const range = new Headers(options.headers).get('range');
            const start = range ? Number(/^bytes=(\d+)-/.exec(range)?.[1] || 0) : 0;
            const headers = {'Content-Type':'audio/wav','Content-Length':String(wav.length-start),'Accept-Ranges':'bytes'};
            if (range) headers['Content-Range'] = `bytes ${start}-${wav.length-1}/${wav.length}`;
            return new Response(wav.subarray(start), {status:range ? 206 : 200,headers});
        };
        try {
            await window.webContents.executeJavaScript(`
                setActiveTab('playlist');
                document.getElementById('playlist-open-link').click();
                const link = document.getElementById('remote-audio-url');
                if (!link.closest('details').open || document.activeElement !== link) throw new Error('Open link did not focus the URL');
                link.value = ${JSON.stringify(fixture)};
                document.getElementById('remote-audio-stream').click();
            `);
            await waitForRenderer("audio.isPlaying() && audio.element.currentSrc.startsWith('rhythm-stream:')",
                'the player streams the test audio through the relay');
            assert.ok(mediaRequests > 0);
            await window.webContents.executeJavaScript("document.getElementById('remote-audio-save').click()");
            await waitForRenderer("document.getElementById('playlist-options-status').textContent.includes('Saved to your library')",
                'a streamed track can be saved');
        } finally { global.fetch = request; }
        console.log('PASS: Electron link streaming and saving a streamed track');
        const {Menu} = require('electron');
        const nativePopup = Menu.prototype.popup;
        let choice = 0;
        const menus = [];
        Menu.prototype.popup = function (options) {
            menus.push(this.items.map(item => item.label));
            setImmediate(() => {
                if (choice !== null) this.items[choice].click();
                options.callback();
            });
        };
        try {
            await window.webContents.executeJavaScript(`audio.interrupt(); setActiveTab('playlist')`);
            const positions = ['next', 'first', 'end'];
            const expected = [
                ['previous', 'playing', 'candidate', 'later'],
                ['candidate', 'previous', 'playing', 'later'],
                ['previous', 'playing', 'later', 'candidate'],
            ];
            for (const [index, position] of positions.entries()) {
                for (const viaMenu of [false, true]) {
                    choice = index;
                    await window.webContents.executeJavaScript(`(() => {
                        playlist = ['previous', 'playing', 'later'];
                        originalPlaylist = [...playlist];
                        currentIndex = 1;
                        const row = makeRow({title:'Candidate', onPlay:() => {}, actions:queueActions('candidate')});
                        playlistResults.replaceChildren(row);
                        if (${viaMenu}) row.dispatchEvent(new MouseEvent('contextmenu', {
                            bubbles:true, cancelable:true, button:2, clientX:30, clientY:120
                        }));
                        else row.querySelector('[data-queue-position="${position}"]').click();
                    })()`);
                    await waitForRenderer('playlist.length === 4', 'queue action places the selected track');
                    const actual = await window.webContents.executeJavaScript('({items:playlist, current:playlist[currentIndex]})');
                    assert.deepEqual(actual.items, expected[index], position);
                    assert.equal(actual.current, 'playing');
                }
            }
            assert.deepEqual(menus, Array(3).fill(['Play next', 'Add to top of queue', 'Add to end of queue']));
            choice = null;
            await window.webContents.executeJavaScript(`{
                const row = makeRow({title:'Cancel test', onPlay:() => {}, actions:queueActions('cancelled')});
                playlistResults.replaceChildren(row);
                row.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,button:2,clientX:32,clientY:120}));
            }`);
            await waitForRenderer("document.querySelector('.playlist-row-main').getAttribute('aria-expanded') === 'false'",
                'dismissed right-click popup returns control to the row');
            assert.equal(await window.webContents.executeJavaScript("playlist.includes('cancelled')"), false);
        } finally { Menu.prototype.popup = nativePopup; }
        console.log('PASS: all three song-list buttons and native context-menu actions preserve the playing track');
        const library = require('../src/main/services/library-store');
        const backupFile = path.join(scratch, 'library-backup.json');
        const backupDialogs = [dialog.showSaveDialog, dialog.showOpenDialog, dialog.showMessageBox];
        const playlistName = 'Backup round trip';
        const backedUpTrack = path.join(subfolder, 'Library sample.wav');
        assert.ok(library.createPlaylist(playlistName, [backedUpTrack]).ok);
        const findBackupPlaylist = () => library.listPlaylists().find(item => item.name === playlistName);
        try {
            dialog.showSaveDialog = async () => ({canceled:false, filePath:backupFile});
            dialog.showOpenDialog = async () => ({canceled:false, filePaths:[backupFile]});
            await window.webContents.executeJavaScript(`setActiveTab('settings'); settingsNavigation.show('library');
                document.getElementById('library-export').click()`);
            await waitForRenderer("document.getElementById('library-backup-status').textContent.includes('Backup saved')",
                'backup export completes');
            const snapshot = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
            assert.deepEqual(snapshot.playlists.find(item => item.name === playlistName).tracks, [backedUpTrack]);
            assert.ok(library.deletePlaylist(findBackupPlaylist().id));
            dialog.showMessageBox = async () => ({response:0});
            await window.webContents.executeJavaScript("document.getElementById('library-import').click()");
            await waitForRenderer("!document.getElementById('library-import').disabled", 'restore cancel completes');
            assert.equal(findBackupPlaylist(), undefined);
            dialog.showMessageBox = async () => ({response:1});
            for (let attempt = 0; attempt < 2; attempt++) {
                await window.webContents.executeJavaScript("document.getElementById('library-import').click()");
                await waitForRenderer("!document.getElementById('library-import').disabled && document.getElementById('library-backup-status').textContent.includes('Backup merged')",
                    'restore merge completes');
                assert.deepEqual(library.playlistTracks(findBackupPlaylist().id).map(item => item.filePath), [backedUpTrack]);
            }
            assert.ok(fs.existsSync(backedUpTrack));
        } finally {
            [dialog.showSaveDialog, dialog.showOpenDialog, dialog.showMessageBox] = backupDialogs;
        }
        console.log('PASS: library backup, cancelled restore and repeatable playlist merge');
        const trackBeforePreview = fs.readFileSync(backedUpTrack);
        const libraryEdit = await window.webContents.executeJavaScript(`(async () => {
            await window.roadmapTools.open('Library');
            const body = document.getElementById('rd-body');
            const findButton = label => [...body.querySelectorAll('button')].find(button => button.textContent === label);
            const search = body.querySelector('input[type="search"]');
            search.value = 'Library sample';
            search.dispatchEvent(new Event('input'));
            for (let i = 0; i < 50 && ![...body.querySelectorAll('.rd-track')].some(row => row.dataset.path === ${JSON.stringify(backedUpTrack)}); i++)
                await new Promise(resolve => setTimeout(resolve, 25));
            const row = [...body.querySelectorAll('.rd-track')].find(row => row.dataset.path === ${JSON.stringify(backedUpTrack)});
            row.querySelector('input').click();
            const selected = row.classList.contains('selected') && !findButton('Edit selected tags').disabled;
            findButton('Edit selected tags').click();
            for (let i = 0; i < 50 && !findButton('Apply this preview'); i++)
                await new Promise(resolve => setTimeout(resolve, 25));
            const apply = findButton('Apply this preview');
            const initiallyDisabled = apply.disabled;
            const title = [...body.querySelectorAll('label')].find(label => label.textContent === 'Title').querySelector('input');
            title.value = 'Preview title';
            title.dispatchEvent(new Event('input', {bubbles:true}));
            findButton('Preview changes').click();
            for (let i = 0; i < 50 && apply.disabled; i++)
                await new Promise(resolve => setTimeout(resolve, 25));
            const previewed = !apply.disabled && body.querySelector('.rd-file-preview').textContent.includes('Preview title');
            title.value = 'A different title';
            title.dispatchEvent(new Event('input', {bubbles:true}));
            return {selected, initiallyDisabled, previewed, invalidated:apply.disabled};
        })()`);
        for (const [check, passed] of Object.entries(libraryEdit)) assert.equal(passed, true, 'library edit ' + check);
        assert.deepEqual(fs.readFileSync(backedUpTrack), trackBeforePreview);
        console.log('PASS: search, selection, tag preview and stale-preview protection');
        const typography = await window.webContents.executeJavaScript(`(async () => {
            document.getElementById('roadmap-dialog').close();
            settingsNavigation.show('lyrics');
            for (const [id, value] of [['lyrics-font-size','34'], ['lyrics-line-height','2'], ['lyrics-align','right'],
                ['lyrics-font-weight','700'], ['lyrics-font-family','Arial']]) {
                const control = document.getElementById(id);
                control.value = value;
                control.dispatchEvent(new Event(control.type === 'range' ? 'input' : 'change', {bubbles:true}));
            }
            await new Promise(resolve => setTimeout(resolve, 450));
            const preview = document.querySelector('.lyrics-type-sample');
            const style = getComputedStyle(preview);
            return {
                fits: preview.scrollWidth <= preview.clientWidth && getComputedStyle(preview.lastElementChild).direction === 'rtl',
                wraps: preview.firstElementChild.getBoundingClientRect().height > parseFloat(style.lineHeight),
                styles: style.fontSize === '34px' && style.textAlign === 'right' && style.fontWeight === '700' &&
                    style.lineHeight === '68px' && style.fontFamily.includes('Arial'),
                saved: (await window.api.lyricsGetConfig()).typography
            };
        })()`);
        assert.ok(typography.fits && typography.wraps && typography.styles, JSON.stringify(typography));
        assert.deepEqual(typography.saved, {fontSize:34,lineHeight:2,fontWeight:700,align:'right',fontFamily:'Arial'});
        console.log('PASS: long and RTL lyric preview, typography controls and saved preferences');
        const shortcutGuide = await window.webContents.executeJavaScript(`(async () => {
            setActiveTab('settings');
            settingsNavigation.show('shortcuts');
            for (let i=0; i<40 && document.querySelectorAll('.shortcut-card').length<6; i++)
                await new Promise(resolve => setTimeout(resolve,25));
            const cards=[...document.querySelectorAll('.shortcut-card')];
            const titles=cards.map(card=>card.querySelector('h3').textContent);
            const next=cards[0].querySelectorAll('dt')[2].nextElementSibling;
            const fits=cards.every(card=>card.scrollWidth<=card.clientWidth+1);
            const speed=playbackRate;
            document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'BracketRight',bubbles:true}));
            const keyboard=playbackRate>speed;
            setPlaybackRate(speed);
            return {titles,keys:[...next.querySelectorAll('kbd')].map(key=>key.textContent),fits,keyboard};
        })()`);
        assert.deepEqual(shortcutGuide.titles,['Playback','Navigation & search','Lyrics','Window & tools','Mouse','System-wide']);
        assert.deepEqual(shortcutGuide.keys,['Shift','←','Shift','→']);
        assert.ok(shortcutGuide.fits && shortcutGuide.keyboard);
        console.log('PASS: shortcut guide keycaps, compact layout, configured global shortcuts and local keyboard action');

        const discoveryProvider = require('../src/main/services/connected-providers');
        const originalOnlineDiscovery = discoveryProvider.onlineDiscovery;
        const {shell} = require('electron');
        const originalOpenExternal = shell.openExternal;
        let searched = '';
        try {
            discoveryProvider.onlineDiscovery = async ({artist}) => artist === 'Fixture Artist'
                ? [{title:'Suggested Track',artist:'Fixture Artist',album:'Suggested Album',albumArtist:'Fixture Artist',reason:'Similar artists'}]
                : [];
            shell.openExternal = async url => {searched = url;};
            const onlineGuide = await window.webContents.executeJavaScript(`(async () => {
                currentSongData={...currentSongData,title:'Seed',artist:'Fixture Artist'};
                librarySearchInput.value='';
                document.getElementById('playlist-filter').value='all';
                document.getElementById('playlist-sort').value='original';
                activeLibraryView='for-you';
                await renderRecommendations();
                [...playlistResults.querySelectorAll('button')].find(button=>button.textContent==='Explore online').click();
                for(let i=0;i<60&&!playlistResults.textContent.includes('Suggested Album');i++)
                    await new Promise(resolve=>setTimeout(resolve,25));
                const track=[...playlistResults.querySelectorAll('.playlist-row-main')].find(button=>button.textContent.includes('Suggested Track'));
                track?.click();
                return Boolean(track && playlistResults.textContent.includes('Suggested Album'));
            })()`);
            assert.equal(onlineGuide,true);
            for (let i=0;i<40&&!searched;i++) await pause(25);
            assert.equal(new URL(searched).searchParams.get('search_query'),'Fixture Artist Suggested Track');
        } finally {
            discoveryProvider.onlineDiscovery = originalOnlineDiscovery;
            shell.openExternal = originalOpenExternal;
        }
        console.log('PASS: For You loads online songs and albums, then opens the selected song search');
        const mediaGroups = await window.webContents.executeJavaScript(`(() => {
            setActiveTab('settings');
            settingsNavigation.show('tools');
            return ['ffmpeg-pick','midi-font-pick','link-tool-ytdlp','export-current']
                .map(id => document.getElementById(id).closest('details').querySelector('summary').textContent);
        })()`);
        assert.deepEqual(mediaGroups,['FFmpeg','MIDI instruments','Online link tools','Convert & export audio']);
        await window.webContents.executeJavaScript(`(async () => {
            await window.api.setStoreValue('ffmpegPath','rhythm-test-missing-ffmpeg.exe');
            document.getElementById('ffmpeg-check').click();
            document.getElementById('midi-tools-check').click();
            document.getElementById('link-tools-check').click();
        })()`);
        await waitForRenderer("!document.getElementById('ffmpeg-check').disabled && !document.getElementById('ffmpeg-status').textContent.includes('FFmpeg ready')", 'missing FFmpeg is shown');
        await waitForRenderer("document.getElementById('midi-tools-status').textContent.includes('SoundFont')", 'missing SoundFont is shown');
        await waitForRenderer("!document.getElementById('link-tools-results').hidden && document.getElementById('link-tools-results').children.length === 4", 'each link dependency has a separate status');

        const ffmpegProbe = require('node:child_process').spawnSync('ffmpeg',['-version'],{windowsHide:true});
        if (ffmpegProbe.status === 0) {
            await window.webContents.executeJavaScript(`(async () => {
                await window.api.setStoreValue('ffmpegPath','');
                document.getElementById('ffmpeg-check').click();
            })()`);
            await waitForRenderer("document.getElementById('ffmpeg-status').textContent.includes('FFmpeg ready')", 'working FFmpeg is detected');
            const exportPath = path.join(scratch,'phase20-export.wav');
            const originalSave = dialog.showSaveDialog;
            try {
                dialog.showSaveDialog = async () => ({canceled:false,filePath:exportPath});
                await window.webContents.executeJavaScript(`
                    playlist=[${JSON.stringify(backedUpTrack)}];currentIndex=0;
                    document.getElementById('export-format').value='.wav';
                    document.getElementById('export-current').click();
                `);
                await waitForRenderer("document.getElementById('media-tools-status').textContent.includes('Audio exported')", 'conversion finishes with a visible status');
                assert.equal(fs.readFileSync(exportPath).toString('ascii',0,4),'RIFF');
                assert.equal(await window.webContents.executeJavaScript("document.getElementById('media-cancel').disabled"),true);
            } finally { dialog.showSaveDialog = originalSave; }
        }

        const lyricControls = await window.webContents.executeJavaScript(`(async () => {
            settingsNavigation.show('lyrics');
            const selection=document.getElementById('settings-lyrics-selection');
            const scroll=document.getElementById('settings-lyrics-autoscroll');
            selection.checked=true;selection.dispatchEvent(new Event('change'));
            scroll.checked=false;scroll.dispatchEvent(new Event('change'));
            const local=lyricsSelectable&&isManualScrollEnabled&&lyricsContainer.classList.contains('lyrics-manual-scroll');
            const saved=await window.api.getStoreValue('lyricsSelectable') && !await window.api.getStoreValue('lyricsAutoScroll');
            document.getElementById('toggle-manual-scroll-btn').click();
            document.getElementById('toggle-lyrics-selection-btn').click();
            return {local,saved,synced:!selection.checked&&scroll.checked};
        })()`);
        assert.deepEqual(lyricControls,{local:true,saved:true,synced:true});
        console.log('PASS: Media tools sections and dependency checks, conversion status, and two-way lyrics controls');
        const practice = await window.webContents.executeJavaScript(`(async () => {
            audio.unload();currentSongData=null;currentSound=null;
            await window.roadmapTools.open('Practice');
            const view=document.querySelector('.rd-practice');
            const buttons=()=>[...view.querySelectorAll('button')];
            const byText=text=>buttons().find(button=>button.textContent===text);
            const fields=[...view.querySelectorAll('input')];
            const [position,speed,tempo,bookmark]=fields;
            const change=(input,value,type='change')=>{
                input.value=value;
                input.dispatchEvent(new Event(type,{bubbles:true}));
            };
            const waitFor=async predicate=>{
                for(let i=0;i<150;i++){
                    if(await predicate()) return true;
                    await new Promise(resolve=>setTimeout(resolve,20));
                }
                return false;
            };
            const empty=byText('Four-beat count-in').disabled && byText('Save current position').disabled &&
                view.textContent.includes('No track loaded');
            const fits=view.scrollWidth<=view.clientWidth+1;
            await loadPlaylistAndPlay([${JSON.stringify(sample)}],0,{startPaused:true});
            const ready=await waitFor(()=>!position.disabled && !byText('Set A').disabled);
            change(speed,'1.25');
            change(tempo,'300');
            const tempoSaved=await window.api.getStoreValue('practiceTempo')===300 &&
                audio.rate===1.25 && playbackRate===1.25 && view.textContent.includes('375 BPM');
            change(position,'0.2','input');
            byText('Set A').click();
            byText('Set B').click();
            const validation=document.querySelector('.rd-status').textContent.includes('half a second') &&
                pendingLoopStart!==null && audio.getLoop().start===null;
            change(position,'1.1','input');
            byText('Set B').click();
            const loop=audio.getLoop();
            const marked=Math.abs(loop.start-0.2)<0.05 && Math.abs(loop.end-1.1)<0.05 &&
                document.getElementById('ab-range').classList.contains('visible');
            let looped=false;
            const detectLoop=()=>{looped=true;};
            const stopDetecting=audio.on('looped',detectLoop);
            try {
                audio.seek(0.9);
                await audio.play();
                await waitFor(()=>looped);
            } finally {
                stopDetecting();
                audio.interrupt();
            }
            byText('Clear loop').click();
            const cleared=audio.getLoop().start===null && !document.getElementById('ab-range').classList.contains('visible');
            change(position,'0.7','input');
            change(bookmark,'Chorus');
            byText('Save current position').click();
            const saved=await waitFor(()=>buttons().some(button=>button.classList.contains('rd-bookmark-jump')));
            change(position,'1.4','input');
            buttons().find(button=>button.classList.contains('rd-bookmark-jump'))?.click();
            const jumped=Math.abs(audio.seek()-0.7)<0.05;
            view.querySelector('[aria-label="Delete bookmark Chorus"]')?.click();
            const deleted=await waitFor(()=>!view.querySelector('.rd-bookmark-jump') && view.textContent.includes('No bookmarks'));
            const initialVolume=audio.volume,initialMute=audio.muted;
            const context=audio.ctx;
            const create=context.createOscillator;
            const meter=context.createAnalyser(),silence=context.createGain();
            silence.gain.value=0;
            audio.practiceBus.connect(meter);meter.connect(silence);silence.connect(context.destination);
            const buffer=new Float32Array(meter.fftSize);
            let clicks=0;
            context.createOscillator=function(){clicks++;return create.call(this);};
            try {
                audio.setMuted(false);audio.setVolume(0.5);
                byText('Start metronome').click();
                const audible=await waitFor(()=>{
                    meter.getFloatTimeDomainData(buffer);
                    return buffer.some(value=>Math.abs(value)>0.001);
                });
                byText('Stop metronome').click();
                const stopped=Boolean(byText('Start metronome'));
                clicks=0;
                change(position,'0','input');
                byText('Four-beat count-in').click();
                const counting=Boolean(byText('Cancel count-in'))&&!audio.isPlaying();
                const counted=await waitFor(()=>audio.isPlaying()) && clicks===4;
                audio.interrupt();
                byText('Four-beat count-in').click();
                byText('Cancel count-in').click();
                await new Promise(resolve=>setTimeout(resolve,850));
                const cancelled=!audio.isPlaying()&&Boolean(byText('Four-beat count-in'));
                byText('Four-beat count-in').click();
                pauseForInterruption('sleep');
                const interrupted=!audio.isPlaying()&&Boolean(byText('Four-beat count-in'));
                byText('Reset to 1×').click();
                const reset=audio.rate===1&&playbackRate===1;
                return {empty,fits,ready,tempoSaved,validation,marked,looped,cleared,saved,jumped,deleted,audible,stopped,counting,counted,cancelled,interrupted,reset};
            } finally {
                window.roadmapTools.stopPracticeClick();
                context.createOscillator=create;
                audio.practiceBus.disconnect(meter);
                meter.disconnect();silence.disconnect();
                audio.setVolume(initialVolume);audio.setMuted(initialMute);
            }
        })()`,true);
        for (const [name,value] of Object.entries(practice)) assert.equal(value,true,name);
        if (process.env.RHYTHM_UI_CAPTURE_DIR) {
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR,'practice.png'),
                (await window.webContents.capturePage()).toPNG());
            await window.webContents.executeJavaScript(`
                document.getElementById('rd-heading').focus({preventScroll:true});
                document.querySelector('#roadmap-dialog .rd-scroll').scrollTop=0;
            `);
            fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR,'practice-tempo.png'),
                (await window.webContents.capturePage()).toPNG());
        }
        console.log('PASS: Practice speed and tempo, audible clicks, count-in and cancellation, shared A–B loop, and track bookmarks');
        if (ffmpegProbe.status === 0) {
            const editedPath = path.join(scratch,'phase23-edited.wav');
            const originalSource = fs.readFileSync(sample);
            const originalPick = dialog.showOpenDialog;
            const originalSave = dialog.showSaveDialog;
            try {
                dialog.showOpenDialog = async () => ({canceled:false,filePaths:[sample]});
                dialog.showSaveDialog = async () => ({canceled:false,filePath:editedPath});
                const editorFlow = await window.webContents.executeJavaScript(`(async () => {
                    audio.unload();currentSongData=null;currentSound=null;
                    const transportTicket=audio.ticket;
                    await window.roadmapTools.open('Editor');
                    const host=document.querySelector('.rd-editor');
                    const find=text=>[...host.querySelectorAll('button')].find(button=>button.textContent===text);
                    const wait=async predicate=>{
                        for(let i=0;i<200;i++){
                            if(predicate()) return true;
                            await new Promise(resolve=>setTimeout(resolve,25));
                        }
                        return false;
                    };
                    const empty=Boolean(find('Choose audio…'))&&find('Use current track').disabled&&
                        !host.querySelector('canvas');
                    find('Choose audio…').click();
                    const loaded=await wait(()=>host.textContent.includes('Drag to set the range'));
                    const canvas=host.querySelector('.rd-editor-wave');
                    canvas.setPointerCapture=()=>{};
                    const bounds=canvas.getBoundingClientRect();
                    const point=(type,ratio)=>canvas.dispatchEvent(new PointerEvent(type,{
                        button:0, pointerId:1, clientX:bounds.left+bounds.width*ratio,
                    }));
                    point('pointerdown',0.25);point('pointermove',0.75);point('pointerup',0.75);
                    const field=name=>[...host.querySelectorAll('.rd-editor-fields label')]
                        .find(label=>label.querySelector('span').textContent===name).querySelector('input');
                    const range=Math.abs(field('Start (s)').valueAsNumber-0.75)<0.02&&
                        Math.abs(field('End (s)').valueAsNumber-2.25)<0.02;
                    field('End (s)').value='0.1';
                    field('End (s)').dispatchEvent(new Event('change'));
                    const invalid=find('Export edited audio…').disabled;
                    find('Undo').click();
                    const undo=!find('Export edited audio…').disabled&&Math.abs(field('End (s)').valueAsNumber-2.25)<0.02;
                    let previewAudio;
                    const NativeAudio=window.Audio;
                    window.Audio=function(...args) { previewAudio=new NativeAudio(...args); return previewAudio; };
                    let previewed=false,stopped=false;
                    try {
                        find('Preview source range').click();
                        previewed=await wait(()=>previewAudio&&!previewAudio.paused&&previewAudio.currentTime>=0.75);
                        find('Stop preview').click();
                        stopped=previewAudio.paused&&!previewAudio.hasAttribute('src');
                    } finally { window.Audio=NativeAudio; }
                    const picker=host.querySelector('select');
                    picker.value='.wav';
                    find('Export edited audio…').click();
                    const exported=await wait(()=>host.textContent.includes('Exported 0:01.5 of audio.'));
                    const localOnly=audio.ticket===transportTicket&&audio.state==='idle';
                    const fits=host.clientWidth+1>=host.scrollWidth;
                    return {empty,loaded,range,invalid,undo,previewed,stopped,exported,localOnly,fits};
                })()`,true);
                for (const [name,value] of Object.entries(editorFlow)) assert.equal(value,true,name);
                const edited = await require('music-metadata').parseFile(editedPath);
                assert.ok(Math.abs(edited.format.duration-1.5)<0.03);
                assert.deepEqual(fs.readFileSync(sample),originalSource);
                if (process.env.RHYTHM_UI_CAPTURE_DIR) {
                    fs.writeFileSync(path.join(process.env.RHYTHM_UI_CAPTURE_DIR,'audio-editor.png'),
                        (await window.webContents.capturePage()).toPNG());
                }
            } finally { dialog.showOpenDialog = originalPick; dialog.showSaveDialog = originalSave; }
            console.log('PASS: Audio Editor empty state, file picker, waveform drag, validation, undo, preview and WAV export');
        }
        const originalBroadcastFetch = global.fetch;
        const episodeAddress = 'https://broadcast-fixture.example/episode.wav';
        const feedAddress = 'https://broadcast-fixture.example/feed';
        global.fetch = async (input, options) => {
            const url = String(input);
            if (url.includes('radio-browser.info')) {
                const {name} = JSON.parse(options.body);
                if (name === 'offline') return new Response('', {status:503});
                return Response.json(name === 'missing' ? [] : [{
                    name:'Fixture Radio', country:'Test country', url:episodeAddress,
                }]);
            }
            if (url === feedAddress) return new Response(
                '<rss><channel><title>Fixture Podcast</title><item><title>Fixture Episode</title>' +
                '<enclosure url="' + episodeAddress + '" type="audio/wav"/></item></channel></rss>');
            if (url === episodeAddress) return new Response(wav, {headers:{'content-type':'audio/wav'}});
            return originalBroadcastFetch(input, options);
        };
        try {
            await window.webContents.executeJavaScript("window.roadmapTools.open('Broadcasts')");
            const click = label => window.webContents.executeJavaScript(
                '[...document.querySelectorAll(".rd-broadcasts button")].find(b=>b.textContent===' + JSON.stringify(label) + ').click()');
            const waitForBroadcast = text => waitForRenderer(
                'document.querySelector(".rd-broadcasts").textContent.includes(' + JSON.stringify(text) + ')', text);
            await waitForBroadcast('No saved stations');
            const searchStations = async name => {
                await window.webContents.executeJavaScript('document.querySelector(".rd-broadcasts input[type=search]").value=' + JSON.stringify(name));
                await click('Search');
            };
            await searchStations('missing');
            await waitForBroadcast('No stations found');
            await searchStations('offline');
            await waitForBroadcast('503');
            await click('Browse popular');
            await waitForBroadcast('Fixture Radio');
            await click('Save');
            await waitForBroadcast('Station saved');
            assert.equal(await window.webContents.executeJavaScript("window.api.roadmap('radioList').then(r=>r.data.length)"),1);
            await click('Remove');
            await waitForBroadcast('Station removed');
            await click('Podcasts');
            await waitForBroadcast('No followed podcasts');
            await window.webContents.executeJavaScript('document.querySelector(".rd-broadcasts input[type=url]").value=' + JSON.stringify(feedAddress));
            await click('Follow podcast');
            await waitForBroadcast('Following Fixture Podcast');
            await window.webContents.executeJavaScript("window.api.roadmap('podcastPositionSet',{url:" + JSON.stringify(episodeAddress) + ",seconds:0.6})");
            await click('Play episode');
            await waitForBroadcast('Resumed at');
            assert.equal(await window.webContents.executeJavaScript('audio.isPlaying() && audio.seek() >= 0.6'),true);
            await click('Unfollow');
            await waitForBroadcast('Unfollowed Fixture Podcast');
            assert.equal(await window.webContents.executeJavaScript("window.api.roadmap('podcastList').then(r=>r.data.length)"),0);
        } finally { global.fetch = originalBroadcastFetch; }
        console.log('PASS: Radio empty, search, error, save and remove; podcast follow, download, resume and unfollow');
        const accountProviders = require('../src/main/services/connected-providers');
        const originalLastfm = accountProviders.lastfm;
        const accountShell = require('electron').shell;
        const openApproval = accountShell.openExternal;
        let approvalUrl, approved = false;
        accountShell.openExternal = async url => { approvalUrl = url; };
        accountProviders.lastfm = async method => {
            if (method === 'auth.getToken') return {token:'fixture-approval'};
            if (!approved) throw new Error('Approve the request first.');
            return {session:{key:'fixture-session'}};
        };
        try {
            await window.webContents.executeJavaScript("window.roadmapTools.open('Accounts')");
            const lastfmCard = "[...document.querySelectorAll('.rd-accounts section')].find(s=>s.querySelector('h3').textContent==='Last.fm')";
            const runAccount = js => window.webContents.executeJavaScript('(async()=>{const card=' + lastfmCard + ';' + js + '})()');
            const waitAccount = text => waitForRenderer(lastfmCard + '.textContent.includes(' + JSON.stringify(text) + ')',text);
            assert.equal(await runAccount("return card.textContent.includes('Disconnected')"),true);
            await runAccount("const inputs=card.querySelectorAll('input[type=password]');inputs[0].value='fixture-key';inputs[1].value='fixture-secret';card.querySelector('button').click()");
            await waitAccount('Browser approval required');
            assert.equal(await runAccount("return [...card.querySelectorAll('input[type=password]')].every(input=>input.value==='')"),true);
            const clickAccount = label => runAccount('[...card.querySelectorAll("button")].find(b=>b.textContent===' + JSON.stringify(label) + ').click()');
            await clickAccount('Open browser approval');
            await waitAccount('Approve Rhythm Dock in your browser');
            assert.equal(new URL(approvalUrl).hostname,'www.last.fm');
            await clickAccount('Finish connection');
            await waitAccount('Approve the request first');
            approved = true;
            await clickAccount('Finish connection');
            await waitAccount('Connected · Submission off');
            await clickAccount('Disconnect');
            await waitAccount('Disconnected · Submission off');
        } finally {
            accountProviders.lastfm = originalLastfm;
            accountShell.openExternal = openApproval;
        }
        console.log('PASS: Accounts provider cards, masked credentials, Last.fm approval, error, connection and disconnect');
        const preferencesFile = path.join(scratch,'phase26-preferences.json');
        const diagnosticsFile = path.join(scratch,'phase26-diagnostics.txt');
        const originalSettingsDialogs = [dialog.showSaveDialog,dialog.showOpenDialog,dialog.showMessageBox];
        let confirmImport = false;
        try {
            dialog.showSaveDialog = async (_window,options) => ({
                canceled:false,filePath:options.defaultPath.endsWith('.json') ? preferencesFile : diagnosticsFile,
            });
            dialog.showOpenDialog = async () => ({canceled:false,filePaths:[preferencesFile]});
            dialog.showMessageBox = async () => ({response:confirmImport ? 1 : 0});
            await window.webContents.executeJavaScript(`(async()=>{
                await window.api.setStoreValue('windowOpacity',0.8);
                await window.api.setStoreValue('translation',{provider:'libre',endpoint:'https://fixture.invalid',apiKey:'fixture-private'});
                await window.roadmapTools.open('Settings');
            })()`);
            const clickSupport = label => window.webContents.executeJavaScript(
                '[...document.querySelectorAll(".rd-support button")].find(b=>b.textContent===' + JSON.stringify(label) + ').click()');
            const waitForSupport = text => waitForRenderer(
                'document.querySelector(".rd-support").textContent.includes(' + JSON.stringify(text) + ')',text);
            await clickSupport('Export preferences…');
            await waitForSupport('Preferences exported.');
            const exported = fs.readFileSync(preferencesFile,'utf8');
            assert.equal(JSON.parse(exported).settings.windowOpacity,0.8);
            assert.ok(!exported.includes('fixture-private') && !exported.includes('fixture.invalid'));
            await window.webContents.executeJavaScript("window.api.setStoreValue('windowOpacity',0.5)");
            await clickSupport('Import preferences…');
            await waitForSupport('Import cancelled.');
            assert.equal(await window.webContents.executeJavaScript("window.api.getStoreValue('windowOpacity')"),0.5);
            confirmImport = true;
            await clickSupport('Import preferences…');
            await waitForSupport('Restart Rhythm Dock');
            assert.equal(await window.webContents.executeJavaScript("window.api.getStoreValue('windowOpacity')"),0.8);
            assert.equal(await window.webContents.executeJavaScript("window.api.getStoreValue('translation').then(value=>value.apiKey)"),'fixture-private');
            await clickSupport('View recent events');
            await waitForSupport('Recent events loaded.');
            await clickSupport('View recent events');
            await waitForSupport('Recent events loaded.');
            assert.equal(await window.webContents.executeJavaScript("document.querySelectorAll('.rd-support-log').length"),1);
            await clickSupport('Export diagnostics…');
            await waitForSupport('Diagnostics exported.');
            assert.match(fs.readFileSync(diagnosticsFile,'utf8'), /app:start/);
            assert.equal(await window.webContents.executeJavaScript(
                "[...document.querySelectorAll('.rd-support button')].find(b=>b.textContent==='Send test report').disabled"),true);
        } finally {
            [dialog.showSaveDialog,dialog.showOpenDialog,dialog.showMessageBox] = originalSettingsDialogs;
        }
        console.log('PASS: preferences export, cancelled and confirmed restore, private fields, repeatable diagnostics and reporting off');
        const directions = await window.webContents.executeJavaScript(`(async () => {
            const panel=document.getElementById('tab-settings');
            const dialog=document.getElementById('roadmap-dialog');
            const nearEnd=(row,button,dir)=>{
                const outer=row.getBoundingClientRect(), inner=button.getBoundingClientRect();
                return inner.width>0 && Math.abs(dir==='rtl' ? inner.left-outer.left : outer.right-inner.right)<2;
            };
            const results=[];
            dialog.close();
            setActiveTab('settings');
            for(const dir of ['ltr','rtl']){
                panel.dir=dialog.dir=dir;
                settingsNavigation.show('tools');
                const proxy=document.querySelector('.proxy-actions');
                proxy.closest('details').open=true;
                await new Promise(resolve=>requestAnimationFrame(resolve));
                const proxyFits=nearEnd(proxy,proxy.lastElementChild,dir);
                settingsNavigation.show('lyrics');
                const copy=document.getElementById('settings-copy-lyrics');
                const copyRow=copy.parentElement;
                copy.closest('details').open=true;
                const lyricsFit=nearEnd(copyRow,copy,dir);
                const iconOnly=copy.textContent.trim()===''&&copy.getAttribute('aria-label')==='Copy plain text'&&
                    !!copy.querySelector('svg[data-icon=copy] path');
                await window.roadmapTools.open('Settings');
                const transfer=dialog.querySelector('.rd-support .rd-row');
                const transferFits=nearEnd(transfer,transfer.lastElementChild,dir);
                results.push({dir,proxyFits,lyricsFit,transferFits,iconOnly,
                    details:[getComputedStyle(proxy).justifyContent,proxy.getBoundingClientRect().width,proxy.lastElementChild.getBoundingClientRect().width]});
                dialog.close();
            }
            panel.removeAttribute('dir');dialog.removeAttribute('dir');
            const glyphs=[['prev-btn','previous'],['next-btn','next'],['delete-file-btn','delete'],['lyrics-editor-undo','undo']];
            const iconMap=glyphs.every(([id,name])=>!!document.querySelector('#'+id+' svg[data-icon="'+name+'"] path'));
            return {results,iconMap};
        })()`);
        for(const {dir,details,...checks} of directions.results) {
            for(const [check,pass] of Object.entries(checks)) assert.equal(pass,true,dir+' '+check+' '+details);
        }
        assert.equal(directions.iconMap,true);
        console.log('PASS: mirrored settings and tool actions, accessible icon-only controls and Font Awesome glyph assignments');
        app.exit(0);
    }catch(error){console.error(error);app.exit(1);}
});
