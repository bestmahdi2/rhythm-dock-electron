'use strict';

const path = require('node:path');
const {BrowserWindow, screen: electronScreen} = require('electron');
const {RELEASES} = require('../../shared/changelog');

function windowBounds(owner, screenApi = electronScreen) {
    const refPoint = owner && !owner.isDestroyed()
        ? (() => {
            const b = owner.getBounds();
            return {x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2)};
        })()
        : screenApi.getCursorScreenPoint();
    const {workArea} = screenApi.getDisplayNearestPoint(refPoint);
    const width = Math.min(600, Math.max(440, workArea.width - 48));
    const height = Math.min(640, Math.max(460, workArea.height - 64));
    return {
        x: Math.round(workArea.x + (workArea.width - width) / 2),
        y: Math.round(workArea.y + (workArea.height - height) / 2),
        width,
        height,
    };
}

function registerWhatsNew({ipcMain, app, getStore, getWindow, screen = electronScreen}) {
    let win = null;
    let loaded = null;

    const isOwner = (event, owner) => owner && !owner.isDestroyed() &&
        event.sender === owner.webContents && event.senderFrame === owner.webContents.mainFrame;

    const isChild = event => win && !win.isDestroyed() && event.sender === win.webContents;

    ipcMain.on('whats-new-close', event => {
        if ((isChild(event) || isOwner(event, getWindow())) && win && !win.isDestroyed()) {
            win.close();
        }
    });

    ipcMain.handle('whats-new-set-auto-open', (event, enabled) => {
        if (!isChild(event) && !isOwner(event, getWindow())) return false;
        const store = getStore?.();
        const value = Boolean(enabled);
        store?.set('showWhatsNewOnStart', value);
        const owner = getWindow?.();
        if (owner && !owner.isDestroyed()) {
            owner.webContents.send('whats-new-auto-open-changed', value);
        }
        return value;
    });

    async function openWindow({view = 'whats-up', theme = {}} = {}) {
        const owner = getWindow?.();
        const store = getStore?.();
        const autoOpen = store ? store.get('showWhatsNewOnStart', true) !== false : true;
        const currentVersion = app.getVersion();

        if (!win || win.isDestroyed()) {
            const bounds = windowBounds(owner, screen);
            const child = new BrowserWindow({
                ...bounds,
                minWidth: 440,
                minHeight: 420,
                title: view === 'changelog' ? 'Rhythm Dock — Update Logs' : "Rhythm Dock — What's Up",
                show: false,
                frame: false,
                transparent: true,
                resizable: true,
                minimizable: false,
                maximizable: false,
                fullscreenable: false,
                backgroundColor: '#00000000',
                webPreferences: {
                    preload: path.join(__dirname, '..', '..', 'preload', 'whats-new.js'),
                    sandbox: true,
                    contextIsolation: true,
                    nodeIntegration: false,
                    backgroundThrottling: false,
                },
            });
            win = child;
            loaded = child.loadFile(path.join(__dirname, '..', '..', 'renderer', 'whats-new.html'));
            loaded.catch(() => { if (!child.isDestroyed()) child.destroy(); });
            child.once('closed', () => {
                if (win === child) win = null;
            });
        }

        try {
            await loaded;
        } catch {
            return false;
        }
        if (!win || win.isDestroyed()) return false;

        win.setTitle(view === 'changelog' ? 'Rhythm Dock — Update Logs' : "Rhythm Dock — What's Up");
        win.webContents.send('whats-new-render', {
            view: view === 'changelog' ? 'changelog' : 'whats-up',
            currentVersion,
            autoOpen,
            releases: RELEASES,
            theme: theme && typeof theme === 'object' ? theme : {},
        });
        win.show();
        win.focus();
        return true;
    }

    ipcMain.handle('whats-new-open', (event, options) => {
        if (!isOwner(event, getWindow())) return false;
        return openWindow(options || {});
    });

    return {openWindow};
}

module.exports = {registerWhatsNew};
