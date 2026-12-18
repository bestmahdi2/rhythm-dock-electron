'use strict';

/**
 * Dynamic application & tray icon manager.
 *
 * Swaps the window/taskbar/dock icon and system tray icon while music is playing
 * so the user can tell playback state at a single glance. Uses a tiny zero-dependency
 * supersampled RGBA -> PNG encoder so any preset or custom hex color renders crisply
 * at runtime on Windows, macOS, and Linux without needing native image libraries.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {app, nativeImage} = require('electron');

const STORE_KEY = 'playingAppIcon';

const IDLE_COLORS = {from: '#1db954', to: '#0d7a36', label: '#1db954'};

const PRESETS = {
    amber:   {name: 'Amber Glow',    from: '#fbbf24', to: '#d97706', label: '#fbbf24'},
    cyan:    {name: 'Electric Cyan', from: '#38bdf8', to: '#0284c7', label: '#38bdf8'},
    purple:  {name: 'Neon Purple',   from: '#c084fc', to: '#7c3aed', label: '#c084fc'},
    crimson: {name: 'Crimson Pulse', from: '#fb7185', to: '#e11d48', label: '#fb7185'},
    rose:    {name: 'Rose Gold',     from: '#f472b6', to: '#be185d', label: '#f472b6'},
};

const DEFAULTS = {
    enabled: true,
    style: 'amber',
    customColor: '#f59e0b',
    customImagePath: '',
    showPlayBadge: true,
};

// --- Tiny PNG encoder (Node built-in zlib only) -----------------------------

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buffer) {
    let c = 0xffffffff;
    for (let i = 0; i < buffer.length; i++) {
        c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0; // filter type None
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(raw, {level: 6})),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

// --- Color & vector helpers -------------------------------------------------

function parseHex(hex, fallback = [29, 185, 84]) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return fallback;
    const value = parseInt(m[1], 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mixRgb(a, b, t) {
    return [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ];
}

function darkenRgb(rgb, factor = 0.58) {
    return [rgb[0] * factor, rgb[1] * factor, rgb[2] * factor];
}

function brightenRgb(rgb, factor = 0.18) {
    return [
        rgb[0] + (255 - rgb[0]) * factor,
        rgb[1] + (255 - rgb[1]) * factor,
        rgb[2] + (255 - rgb[2]) * factor,
    ];
}

function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
    const qx = Math.abs(px - cx) - (hw - r);
    const qy = Math.abs(py - cy) - (hh - r);
    const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    return out + inside - r;
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
    const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
    const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
    const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
    const hasNeg = (d1 < 0) || (d2 < 0) || (d3 < 0);
    const hasPos = (d1 > 0) || (d2 > 0) || (d3 > 0);
    return !(hasNeg && hasPos);
}

function blendOver(dst, srcRgb, srcAlpha) {
    const a = Math.max(0, Math.min(1, srcAlpha));
    if (a <= 0) return dst;
    const outA = a + dst[3] * (1 - a);
    if (outA <= 0) return [0, 0, 0, 0];
    return [
        (srcRgb[0] * a + dst[0] * dst[3] * (1 - a)) / outA,
        (srcRgb[1] * a + dst[1] * dst[3] * (1 - a)) / outA,
        (srcRgb[2] * a + dst[2] * dst[3] * (1 - a)) / outA,
        outA,
    ];
}

/**
 * Rasterizes the Rhythm Dock vinyl icon at `size x size` with 2x2 supersampling.
 */
function renderVinylPng(size, {from, to, label, playing = false, showPlayBadge = false}) {
    const rgba = Buffer.alloc(size * size * 4);
    const fromRgb = parseHex(from);
    const toRgb = parseHex(to);
    const labelRgb = parseHex(label);
    const rimRgb = brightenRgb(fromRgb, 0.45);
    const samples = 2;
    const invSamples2 = 1 / (samples * samples);

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
            for (let sy = 0; sy < samples; sy++) {
                for (let sx = 0; sx < samples; sx++) {
                    // Normalized coordinates in [0, 1024] matching scripts/generate-icons.js
                    const u = ((x + (sx + 0.5) / samples) / size) * 1024;
                    const v = ((y + (sy + 0.5) / samples) / size) * 1024;
                    let col = [0, 0, 0, 0];

                    // 1. Rounded plate
                    const plateDist = roundedRectSdf(u, v, 512, 512, 464, 464, 208);
                    if (plateDist <= 0) {
                        const gradT = Math.max(0, Math.min(1, (v - 48) / 928));
                        col = [...mixRgb(fromRgb, toRgb, gradT), 1];

                        // Subtle bright inner glow rim when playing
                        if (playing && plateDist > -34) {
                            col = blendOver(col, rimRgb, 0.38);
                        }
                    }

                    // 2. Vinyl disc
                    const dx = u - 512;
                    const dy = v - 512;
                    const dist = Math.hypot(dx, dy);
                    if (dist <= 322) {
                        const discDist = Math.hypot(u - 512, v - 430) / 386;
                        const discT = Math.max(0, Math.min(1, discDist));
                        const discRgb = mixRgb([58, 58, 58], [16, 16, 16], discT);
                        col = blendOver(col, discRgb, 1);

                        // Vinyl grooves
                        if (
                            Math.abs(dist - 268) < 6 ||
                            Math.abs(dist - 216) < 6 ||
                            Math.abs(dist - 164) < 6
                        ) {
                            col = blendOver(col, [255, 255, 255], 0.16);
                        }
                    }

                    // 3. Center label
                    if (dist <= 92) {
                        col = blendOver(col, labelRgb, 1);
                    }

                    // 4. Spindle hole or crisp play indicator
                    if (playing && showPlayBadge) {
                        // Subtle bright play triangle centered in the vinyl label
                        if (pointInTriangle(u, v, 476, 456, 476, 568, 576, 512)) {
                            col = blendOver(col, [255, 255, 255], 0.96);
                        }
                        // High-visibility live play badge in bottom-right corner
                        const bx = 786, by = 786;
                        const bDist = Math.hypot(u - bx, v - by);
                        if (bDist <= 184) {
                            col = blendOver(col, [16, 16, 20], 0.92);
                            if (bDist > 158) {
                                col = blendOver(col, [255, 255, 255], 0.88);
                            } else if (pointInTriangle(u, v, bx - 44, by - 66, bx - 44, by + 66, bx + 74, by)) {
                                col = blendOver(col, fromRgb, 1);
                            }
                        }
                    } else if (dist <= 28) {
                        col = blendOver(col, [20, 20, 20], 1);
                    }

                    rSum += col[0] * col[3];
                    gSum += col[1] * col[3];
                    bSum += col[2] * col[3];
                    aSum += col[3];
                }
            }

            const idx = (y * size + x) * 4;
            const alpha = aSum * invSamples2;
            if (alpha > 0.001) {
                rgba[idx] = Math.round(Math.max(0, Math.min(255, (rSum * invSamples2) / alpha)));
                rgba[idx + 1] = Math.round(Math.max(0, Math.min(255, (gSum * invSamples2) / alpha)));
                rgba[idx + 2] = Math.round(Math.max(0, Math.min(255, (bSum * invSamples2) / alpha)));
                rgba[idx + 3] = Math.round(Math.max(0, Math.min(255, alpha * 255)));
            }
        }
    }

    return encodePng(size, size, rgba);
}

// --- Configuration & caching ------------------------------------------------

function normalizeConfig(raw) {
    const input = raw && typeof raw === 'object' ? raw : {};
    const validStyles = [...Object.keys(PRESETS), 'custom-color', 'custom-image'];
    const style = validStyles.includes(input.style) ? input.style : DEFAULTS.style;
    const customColor = /^#[0-9a-f]{6}$/i.test(String(input.customColor || ''))
        ? String(input.customColor).toLowerCase()
        : DEFAULTS.customColor;
    const customImagePath = typeof input.customImagePath === 'string' ? input.customImagePath.trim() : '';
    return {
        enabled: input.enabled === undefined ? DEFAULTS.enabled : Boolean(input.enabled),
        style,
        customColor,
        customImagePath,
        showPlayBadge: input.showPlayBadge === undefined ? DEFAULTS.showPlayBadge : Boolean(input.showPlayBadge),
    };
}

function getConfig(store) {
    return normalizeConfig(store.get(STORE_KEY, DEFAULTS));
}

function setConfig(store, patch) {
    const next = normalizeConfig({...getConfig(store), ...(patch || {})});
    store.set(STORE_KEY, next);
    return next;
}

const imageCache = new Map();

function paletteForConfig(config) {
    if (config.style === 'custom-color') {
        const base = parseHex(config.customColor);
        const dark = darkenRgb(base, 0.56);
        const toHex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
        return {from: config.customColor, to: toHex(dark), label: config.customColor};
    }
    return PRESETS[config.style] || PRESETS.amber;
}

function loadCustomImage(imagePath, size) {
    if (!imagePath || !fs.existsSync(imagePath)) return null;
    try {
        const loaded = nativeImage.createFromPath(imagePath);
        if (loaded.isEmpty()) return null;
        return loaded.resize({width: size, height: size, quality: 'best'});
    } catch (_) {
        return null;
    }
}

function loadIdleWindowIcon() {
    const key = 'idle:win';
    if (imageCache.has(key)) return imageCache.get(key);

    const baseDir = app.isPackaged && fs.existsSync(path.join(process.resourcesPath || '', 'build', 'icons'))
        ? path.join(process.resourcesPath, 'build', 'icons')
        : path.join(__dirname, '..', '..', '..', 'build', 'icons');
    const candidate = process.platform === 'win32'
        ? path.join(baseDir, 'icon.ico')
        : path.join(baseDir, 'icon.png');
    let img = fs.existsSync(candidate) ? nativeImage.createFromPath(candidate) : nativeImage.createEmpty();
    if (img.isEmpty()) {
        img = nativeImage.createFromBuffer(renderVinylPng(64, IDLE_COLORS));
    }
    imageCache.set(key, img);
    return img;
}

function buildPlayingImage(config, size) {
    if (config.style === 'custom-image') {
        const custom = loadCustomImage(config.customImagePath, size);
        if (custom) return custom;
    }
    const palette = paletteForConfig(config);
    const cacheKey = `play:${size}:${palette.from}:${palette.to}:${config.showPlayBadge ? 1 : 0}`;
    if (imageCache.has(cacheKey)) return imageCache.get(cacheKey);
    const img = nativeImage.createFromBuffer(renderVinylPng(size, {
        ...palette,
        playing: true,
        showPlayBadge: config.showPlayBadge,
    }));
    imageCache.set(cacheKey, img);
    return img;
}

function getPreviewDataUrls(config) {
    const normalized = normalizeConfig(config);
    const idleKey = 'preview:idle';
    let idleUrl = imageCache.get(idleKey);
    if (!idleUrl) {
        idleUrl = 'data:image/png;base64,' + renderVinylPng(64, IDLE_COLORS).toString('base64');
        imageCache.set(idleKey, idleUrl);
    }
    const playingImg = buildPlayingImage(normalized, 64);
    const playingUrl = playingImg.toDataURL();
    return {idle: idleUrl, playing: playingUrl};
}

function apply({store, mainWindow, tray, isPlaying}) {
    const config = getConfig(store);
    const active = Boolean(isPlaying && config.enabled);

    if (mainWindow && !mainWindow.isDestroyed()) {
        try {
            const winIcon = active ? buildPlayingImage(config, 64) : loadIdleWindowIcon();
            if (winIcon && !winIcon.isEmpty()) {
                if (typeof mainWindow.setIcon === 'function') mainWindow.setIcon(winIcon);
                if (process.platform === 'darwin' && app.dock?.setIcon) app.dock.setIcon(winIcon);
            }
        } catch (error) {
            console.warn('[app-icon] Could not update window icon:', error);
        }
    }

    if (tray) {
        if (active) {
            const trayIcon = buildPlayingImage(config, 32);
            if (trayIcon && !trayIcon.isEmpty()) tray.setIcon?.(trayIcon);
        } else {
            tray.resetIcon?.();
        }
    }
}

module.exports = {
    STORE_KEY,
    PRESETS,
    DEFAULTS,
    normalizeConfig,
    getConfig,
    setConfig,
    getPreviewDataUrls,
    apply,
};
