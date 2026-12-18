'use strict';

const path = require('node:path');
const {BrowserWindow, screen: electronScreen} = require('electron');

const EDGE_PADDING = 8;
const GAP = 6;
const MIN_WIDTH = 180;
const MAX_WIDTH = 340;
const MAX_HEIGHT = 560;

/**
 * Computes screen bounds for a floating menu sub-window that can extend over
 * or sit next to the main app window, clamped to the active display workArea.
 */
function popupBounds(owner, anchor, size, screenApi = electronScreen) {
    const parent = owner.getBounds();
    const content = owner.getContentBounds();
    const zoom = owner.webContents.getZoomFactor();

    const trigger = {
        x: content.x + anchor.left * zoom,
        y: content.y + anchor.top * zoom,
        width: anchor.width * zoom,
        height: anchor.height * zoom,
    };

    const center = {
        x: Math.round(trigger.x + trigger.width / 2),
        y: Math.round(trigger.y + trigger.height / 2),
    };
    const {workArea} = screenApi.getDisplayNearestPoint(center);

    const maxW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, workArea.width - EDGE_PADDING * 2));
    const maxH = Math.max(120, Math.min(MAX_HEIGHT, workArea.height - EDGE_PADDING * 2));
    const width = Math.round(Math.max(MIN_WIDTH, Math.min(size.width || 260, maxW)));
    const height = Math.round(Math.max(48, Math.min(size.height || 240, maxH)));

    const minX = workArea.x + EDGE_PADDING;
    const maxX = workArea.x + workArea.width - width - EDGE_PADDING;
    const minY = workArea.y + EDGE_PADDING;
    const maxY = workArea.y + workArea.height - height - EDGE_PADDING;

    const clampX = value => Math.round(Math.max(minX, Math.min(value, maxX)));
    const clampY = value => Math.round(Math.max(minY, Math.min(value, maxY)));

    // If the app window itself is narrower than the menu, prefer opening next to
    // the app (right or left), just like the zoomed album-art preview window.
    if (parent.width < width + EDGE_PADDING * 2) {
        const rightX = parent.x + parent.width + GAP;
        const leftX = parent.x - GAP - width;
        if (rightX <= maxX) {
            return {x: Math.round(rightX), y: clampY(trigger.y), width, height};
        }
        if (leftX >= minX) {
            return {x: Math.round(leftX), y: clampY(trigger.y), width, height};
        }
    }

    // Otherwise anchor to the trigger and allow the sub-window to extend beyond
    // the app window's bounds into the screen workArea.
    const alignRight = size.align === 'end' || (trigger.x + trigger.width / 2 > content.x + content.width / 2);
    const preferredX = alignRight ? (trigger.x + trigger.width - width) : trigger.x;

    const spaceBelow = (workArea.y + workArea.height - EDGE_PADDING) - (trigger.y + trigger.height + GAP);
    const spaceAbove = (trigger.y - GAP) - (workArea.y + EDGE_PADDING);
    const openAbove = height > spaceBelow && spaceAbove > spaceBelow;

    const preferredY = openAbove
        ? trigger.y - GAP - height
        : trigger.y + trigger.height + GAP;

    return {
        x: clampX(preferredX),
        y: clampY(preferredY),
        width,
        height,
    };
}

function registerMenuPopup({ipcMain, screen = electronScreen, getWindow}) {
    let popup = null;
    let loaded = null;
    let activeResolve = null;
    let activeToken = 0;
    let shownAt = 0;
    let pendingReveal = null;

    const isOwner = (event, owner) => owner && !owner.isDestroyed() &&
        event.sender === owner.webContents && event.senderFrame === owner.webContents.mainFrame;

    const isPopup = event => popup && !popup.isDestroyed() && event.sender === popup.webContents;

    function clearPendingReveal() {
        if (pendingReveal?.timer) clearTimeout(pendingReveal.timer);
        pendingReveal = null;
    }

    function settle(value) {
        activeToken++;
        clearPendingReveal();
        const resolve = activeResolve;
        activeResolve = null;
        if (popup && !popup.isDestroyed() && popup.isVisible()) {
            popup.hide();
        }
        if (resolve) resolve(value);
    }

    ipcMain.on('menu-popup-ready', (event, renderId) => {
        if (!isPopup(event) || !pendingReveal || pendingReveal.token !== renderId) return;
        const reveal = pendingReveal.show;
        clearPendingReveal();
        reveal();
    });

    ipcMain.on('menu-popup-hide', event => {
        if (isOwner(event, getWindow()) || isPopup(event)) settle(null);
    });

    ipcMain.on('menu-popup-select', (event, index) => {
        if (!isPopup(event)) return;
        settle(Number.isInteger(index) ? index : null);
    });

    ipcMain.handle('menu-popup-show', async (event, request) => {
        const owner = getWindow();
        if (!isOwner(event, owner) || !owner.isVisible() || owner.isMinimized()) return null;

        const {anchor, items, width, height, kind, dir, align, theme} = request || {};
        if (!anchor || !['left', 'top', 'width', 'height'].every(k => Number.isFinite(anchor[k])) ||
            anchor.width <= 0 || anchor.height <= 0) return null;
        if (!Array.isArray(items) || !items.length || items.length > 5000) return null;

        // Close any previously open popup before starting the new one.
        settle(null);
        const token = ++activeToken;

        if (!popup || popup.isDestroyed()) {
            const child = new BrowserWindow({
                title: 'Menu',
                parent: owner,
                show: false,
                frame: false,
                transparent: true,
                resizable: false,
                movable: false,
                minimizable: false,
                maximizable: false,
                focusable: true,
                skipTaskbar: true,
                fullscreenable: false,
                alwaysOnTop: true,
                backgroundColor: '#00000000',
                webPreferences: {
                    preload: path.join(__dirname, '..', '..', 'preload', 'menu-popup.js'),
                    sandbox: true,
                    contextIsolation: true,
                    nodeIntegration: false,
                    backgroundThrottling: false,
                },
            });
            popup = child;
            loaded = child.loadFile(path.join(__dirname, '..', '..', 'renderer', 'menu-popup.html'));
            loaded.catch(() => { if (!child.isDestroyed()) child.destroy(); });

            const dismiss = () => settle(null);
            child.on('blur', () => {
                // Ignore transient blur fired while the triggering mouse-up or
                // previous popup dismissal is still settling on the parent window.
                if (Date.now() - shownAt < 180) {
                    if (activeResolve && !child.isDestroyed() && child.isVisible()) {
                        child.focus();
                    }
                    return;
                }
                dismiss();
            });
            for (const name of ['hide', 'minimize', 'move', 'resize']) owner.on(name, dismiss);
            child.once('closed', () => {
                for (const name of ['hide', 'minimize', 'move', 'resize']) owner.removeListener(name, dismiss);
                if (popup === child) popup = null;
                settle(null);
            });
        }

        try {
            await loaded;
        } catch (_) {
            return null;
        }

        if (token !== activeToken || !popup || popup.isDestroyed() || owner.isDestroyed() || !owner.isVisible()) {
            return null;
        }

        const bounds = popupBounds(owner, anchor, {width, height, align}, screen);
        popup.setBounds(bounds);

        return new Promise(resolve => {
            activeResolve = resolve;
            const reveal = () => {
                if (token !== activeToken || !popup || popup.isDestroyed() || owner.isDestroyed() || !owner.isVisible()) return;
                shownAt = Date.now();
                popup.show();
                popup.focus();
            };
            pendingReveal = {
                token,
                show: reveal,
                timer: setTimeout(() => {
                    if (!pendingReveal || pendingReveal.token !== token) return;
                    clearPendingReveal();
                    reveal();
                }, 120),
            };
            popup.webContents.send('menu-popup-render', {
                renderId: token,
                items,
                kind: kind === 'select' ? 'select' : 'menu',
                dir: dir === 'rtl' ? 'rtl' : 'ltr',
                theme: theme && typeof theme === 'object' ? theme : {},
            });
        });
    });
}

module.exports = {popupBounds, registerMenuPopup};
