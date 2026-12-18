"use strict";

const fs = require('node:fs');
const path = require('node:path');
const {BrowserWindow, screen} = require('electron');

function previewBounds(owner, anchor) {
    const parent = owner.getBounds();
    const content = owner.getContentBounds();
    const zoom = owner.webContents.getZoomFactor();
    const x = content.x + anchor.left * zoom;
    const y = content.y + anchor.top * zoom;
    const width = anchor.width * zoom;
    const height = anchor.height * zoom;
    const center = {x: Math.round(x + width / 2), y: Math.round(y + height / 2)};
    const {workArea} = screen.getDisplayNearestPoint(center);
    const padding = 12;
    const size = Math.min(320, workArea.width - 2 * padding, workArea.height - 2 * padding);
    const minX = workArea.x + padding;
    const maxX = workArea.x + workArea.width - size - padding;
    const minY = workArea.y + padding;
    const maxY = workArea.y + workArea.height - size - padding;
    const right = parent.x + parent.width + padding;
    const left = parent.x - padding - size;
    const positions = [right, left, x + width + padding, x - size - padding];
    const horizontal = positions.find(position => position >= minX && position <= maxX);
    return {
        x: Math.round(horizontal ?? Math.max(minX, Math.min(positions[2], maxX))),
        y: Math.round(Math.max(minY, Math.min(center.y - size / 2, maxY))),
        width: size,
        height: size,
    };
}

function registerAlbumPreview({ipcMain, getWindow}) {
    let preview;
    let loaded;
    let generation = 0;
    const hide = () => {
        generation++;
        if (preview && !preview.isDestroyed()) preview.hide();
    };
    const isOwner = (event, owner) => owner && !owner.isDestroyed() &&
        event.sender === owner.webContents && event.senderFrame === owner.webContents.mainFrame;

    ipcMain.on('album-preview-hide', event => {
        if (isOwner(event, getWindow())) hide();
    });
    ipcMain.on('album-preview-show', async (event, request) => {
        const owner = getWindow();
        if (!isOwner(event, owner) || !owner.isVisible() || owner.isMinimized()) return;
        const {anchor, source} = request || {};
        if (!anchor || !['left', 'top', 'width', 'height'].every(key => Number.isFinite(anchor[key])) ||
            anchor.width <= 0 || anchor.height <= 0) return;
        const formatMatch = typeof source === 'string' && /^format:([a-z0-9]{1,8})$/i.exec(source);
        const formatAsset = formatMatch
            ? path.join(__dirname, '..', '..', 'assets', 'images', 'formats', `${formatMatch[1].toLowerCase()}.png`)
            : null;
        const imageSource = typeof source === 'string' && source.length <= 20_000_000 &&
            /^data:image\/(png|jpeg|gif|webp|bmp|avif);base64,/i.test(source)
            ? source
            : formatAsset && fs.existsSync(formatAsset)
                ? `../assets/images/formats/${formatMatch[1].toLowerCase()}.png`
                : source === 'video' ? '../assets/images/placeholder-video.png' : '../assets/images/placeholder.png';

        if (!preview || preview.isDestroyed()) {
            const child = new BrowserWindow({
                title: 'Album art preview',
                parent: owner,
                show: false,
                frame: false,
                transparent: true,
                resizable: false,
                focusable: false,
                skipTaskbar: true,
                fullscreenable: false,
                backgroundColor: '#00000000',
                webPreferences: {sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false},
            });
            preview = child;
            child.setIgnoreMouseEvents(true);
            loaded = child.loadFile(path.join(__dirname, '..', '..', 'renderer', 'album-preview.html'));
            loaded.catch(() => { if (!child.isDestroyed()) child.destroy(); });
            for (const name of ['hide', 'minimize', 'blur', 'move', 'resize']) owner.on(name, hide);
            child.once('closed', () => {
                for (const name of ['hide', 'minimize', 'blur', 'move', 'resize']) owner.removeListener(name, hide);
                preview = null;
            });
        }
        const ticket = ++generation;
        const window = preview;
        try {
            await loaded;
            if (ticket !== generation || window.isDestroyed()) return;
            const decoded = await window.webContents.executeJavaScript(`(async () => {
                const image = document.querySelector('img');
                const source = ${JSON.stringify(imageSource)};
                if (image.getAttribute('src') === source && image.complete && image.naturalWidth) return true;
                image.src = source;
                try { await image.decode(); return true; } catch { return false; }
            })()`);
            if (!decoded || ticket !== generation || window.isDestroyed() || owner.isDestroyed()) return;
            window.setBounds(previewBounds(owner, anchor));
            window.showInactive();
        } catch {
            if (ticket === generation) hide();
        }
    });
}

module.exports = {registerAlbumPreview};
