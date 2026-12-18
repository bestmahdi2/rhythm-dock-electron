'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {app, BrowserWindow, ipcMain} = require('electron');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-quick-search-'));
app.setPath('appData', scratch);
app.setPath('userData', path.join(scratch, 'profile'));
fs.mkdirSync(app.getPath('userData'), {recursive: true});
fs.writeFileSync(path.join(app.getPath('userData'), 'config.json'), JSON.stringify({onboardingComplete: true}));

const Database = require('better-sqlite3');
const legacy = new Database(path.join(app.getPath('userData'), 'lyrics.db'));
legacy.exec('CREATE TABLE smoke_marker (id INTEGER PRIMARY KEY)');
legacy.close();

// Write a tiny valid PCM WAV file so the path launcher can open and play it.
function writeSilentWav(filePath) {
    const sampleRate = 8000;
    const numSamples = 800;
    const dataSize = numSamples * 2;
    const buf = Buffer.alloc(44 + dataSize);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + dataSize, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataSize, 40);
    fs.writeFileSync(filePath, buf);
}

const sampleWav = path.join(scratch, 'Quick Search Sample.wav');
writeSilentWav(sampleWav);

BrowserWindow.prototype.show = function () {};
const ready = new Promise(resolve => ipcMain.once('renderer-ready', resolve));
process.argv.splice(1);
require('../src/main/index');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

app.whenReady().then(async () => {
    try {
        await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error('Renderer timeout')), 20000))]);
        const win = BrowserWindow.getAllWindows()[0];
        win.webContents.setBackgroundThrottling(false);
        for (let i = 0; i < 100; i++) {
            if (await win.webContents.executeJavaScript('document.documentElement.dataset.appReady === "true" && !!window.settingsNavigation')) break;
            await pause(50);
        }

        const tabAndFeatureChecks = await win.webContents.executeJavaScript(`(() => {
            const press = (code, opts = {}) => window.dispatchEvent(new KeyboardEvent('keydown', {
                code, key: opts.key || code, ctrlKey: Boolean(opts.ctrlKey), shiftKey: Boolean(opts.shiftKey), bubbles: true, cancelable: true,
            }));

            press('Digit2', {key: '2'});
            const tab2 = activeTab;
            press('Digit3', {key: '3'});
            const tab3 = activeTab;
            press('Digit1', {key: '1'});
            const tab1 = activeTab;
            press('Tab', {key: 'Tab', ctrlKey: true});
            const ctrlTabNext = activeTab;
            press('Tab', {key: 'Tab', ctrlKey: true, shiftKey: true});
            const ctrlShiftTabPrev = activeTab;

            const beforeShuffle = isShuffled;
            press('KeyS', {key: 's'});
            const afterShuffle = isShuffled;
            press('KeyS', {key: 's'});

            const beforeLoop = loopMode;
            press('KeyR', {key: 'r'});
            const afterLoop = loopMode;

            press('KeyQ', {key: 'q'});
            const eqOpened = activeTab === 'settings' && window.settingsNavigation.active === 'audio' &&
                !document.getElementById('eq-enabled').closest('.settings-pane').hidden;

            press('KeyT', {key: 't'});
            const timerOpened = activeTab === 'settings' && window.settingsNavigation.active === 'playback' &&
                !document.getElementById('timer-form').closest('.settings-pane').hidden;

            press('Digit1', {key: '1'});
            return {
                tab2, tab3, tab1, ctrlTabNext, ctrlShiftTabPrev,
                shuffleToggled: afterShuffle !== beforeShuffle,
                loopCycled: afterLoop !== beforeLoop,
                eqOpened, timerOpened,
            };
        })()`);

        assert.deepEqual(tabAndFeatureChecks, {
            tab2: 'playlist',
            tab3: 'settings',
            tab1: 'player',
            ctrlTabNext: 'playlist',
            ctrlShiftTabPrev: 'player',
            shuffleToggled: true,
            loopCycled: true,
            eqOpened: true,
            timerOpened: true,
        });

        // Quick Search open via '/', close via Escape, open via Ctrl+P, and play a quoted file path.
        const qsOpenClose = await win.webContents.executeJavaScript(`(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', {code: 'Slash', key: '/', bubbles: true, cancelable: true}));
            const openedBySlash = isQuickSearchOpen();
            document.getElementById('quick-search-input').dispatchEvent(new KeyboardEvent('keydown', {code: 'Escape', key: 'Escape', bubbles: true, cancelable: true}));
            const closedByEsc = !isQuickSearchOpen();
            window.dispatchEvent(new KeyboardEvent('keydown', {code: 'KeyP', key: 'p', ctrlKey: true, bubbles: true, cancelable: true}));
            const openedByCtrlP = isQuickSearchOpen();
            return {openedBySlash, closedByEsc, openedByCtrlP};
        })()`);
        assert.deepEqual(qsOpenClose, {openedBySlash: true, closedByEsc: true, openedByCtrlP: true});

        const pathPlay = await win.webContents.executeJavaScript(`(async () => {
            const input = document.getElementById('quick-search-input');
            input.value = ${JSON.stringify(`"${sampleWav}"`)};
            await refreshQuickSearch(input.value);
            const firstType = quickSearchItems[0]?.type;
            const firstBadge = document.querySelector('.quick-search-item-badge')?.textContent;
            await activateQuickSearchItem(0);
            return {
                firstType,
                firstBadge,
                closedAfterPlay: !isQuickSearchOpen(),
                loadedPath: playlist[0] || null,
            };
        })()`);

        assert.equal(pathPlay.firstType, 'path');
        assert.equal(pathPlay.firstBadge, 'Path');
        assert.equal(pathPlay.closedAfterPlay, true);
        assert.equal(pathPlay.loadedPath, sampleWav);

        // Verify global shortcut default exists.
        const bindings = await win.webContents.executeJavaScript('window.api.getShortcuts()');
        assert.equal(bindings.quickSearch, 'CommandOrControl+Alt+Space');

        console.log('PASS: tab shortcuts, feature shortcuts (S/R/Q/T), Quick Search overlay, Esc close, and quoted path playback');
        app.exit(0);
    } catch (error) {
        console.error(error);
        app.exit(1);
    }
});
