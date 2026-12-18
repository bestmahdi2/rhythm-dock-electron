'use strict';

/**
 * GitHub Releases auto-updater service.
 *
 * Checks the repository's latest release, compares semantic versions, surfaces
 * release notes before downloading, streams the matching platform installer with
 * live progress, verifies SHA-256 against SHA256SUMS-<platform>.txt when present,
 * and launches a silent upgrade on restart or app exit.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');

const DEFAULT_REPO = 'bestmahdi2/rhythm-dock-electron';
const DEFAULT_SETTINGS = {
    autoCheck: true,
    autoDownload: false,
    alarmSound: true,
    skippedVersion: '',
    lastCheckedAt: null,
};

function parseVersion(raw) {
    const clean = String(raw || '').trim().replace(/^v/i, '');
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(clean);
    if (!match) return null;
    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
        prerelease: match[4] ? match[4].split('.') : [],
        raw: `${match[1]}.${match[2]}.${match[3]}${match[4] ? '-' + match[4] : ''}`,
    };
}

/**
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
function compareVersions(a, b) {
    const va = parseVersion(a);
    const vb = parseVersion(b);
    if (!va || !vb) return 0;
    for (const part of ['major', 'minor', 'patch']) {
        if (va[part] !== vb[part]) return va[part] > vb[part] ? 1 : -1;
    }
    if (va.prerelease.length === 0 && vb.prerelease.length === 0) return 0;
    if (va.prerelease.length === 0) return 1;
    if (vb.prerelease.length === 0) return -1;
    const len = Math.max(va.prerelease.length, vb.prerelease.length);
    for (let i = 0; i < len; i++) {
        const pa = va.prerelease[i];
        const pb = vb.prerelease[i];
        if (pa === undefined) return -1;
        if (pb === undefined) return 1;
        if (pa === pb) continue;
        const na = /^\d+$/.test(pa) ? Number(pa) : null;
        const nb = /^\d+$/.test(pb) ? Number(pb) : null;
        if (na !== null && nb !== null) return na > nb ? 1 : -1;
        if (na !== null) return -1;
        if (nb !== null) return 1;
        return pa > pb ? 1 : -1;
    }
    return 0;
}

function platformKey(platform, arch) {
    if (platform === 'win32') {
        const mapped = ['x64', 'ia32', 'arm64'].includes(arch) ? arch : 'x64';
        return `windows-${mapped}`;
    }
    if (platform === 'darwin') {
        return arch === 'arm64' ? 'macos-arm64' : 'macos-x64';
    }
    if (platform === 'linux') {
        return arch === 'arm64' ? 'linux-arm64' : 'linux-x64';
    }
    return '';
}

function selectReleaseAsset(assets, {platform = process.platform, arch = process.arch, isPortable = false} = {}) {
    if (!Array.isArray(assets) || !assets.length) return {asset: null, checksumAsset: null};
    const key = platformKey(platform, arch);
    const checksumAsset = assets.find(a =>
        typeof a?.name === 'string' && a.name.toLowerCase() === `sha256sums-${key}.txt`
    ) || null;

    const findBy = predicate => assets.find(a => typeof a?.name === 'string' && predicate(a.name.toLowerCase())) || null;
    let asset = null;

    if (platform === 'win32') {
        const winArch = ['x64', 'ia32', 'arm64'].includes(arch) ? arch : 'x64';
        if (isPortable) {
            asset = findBy(n => n.includes('portable') && n.endsWith(`-${winArch}.exe`))
                || findBy(n => n.includes('setup') && n.endsWith(`-${winArch}.exe`));
        } else {
            asset = findBy(n => n.includes('setup') && n.endsWith(`-${winArch}.exe`))
                || findBy(n => n.endsWith(`-${winArch}.exe`) && !n.includes('portable'));
        }
        if (!asset) asset = findBy(n => n.endsWith('.exe'));
    } else if (platform === 'darwin') {
        const macArch = arch === 'arm64' ? 'arm64' : 'x64';
        asset = findBy(n => n.endsWith(`-${macArch}.dmg`))
            || findBy(n => n.endsWith(`-${macArch}.zip`))
            || findBy(n => n.endsWith('.dmg'));
    } else if (platform === 'linux') {
        const appImageSuffix = arch === 'arm64' ? '-arm64.appimage' : '-x86_64.appimage';
        const debSuffix = arch === 'arm64' ? '-arm64.deb' : '-amd64.deb';
        asset = findBy(n => n.endsWith(appImageSuffix))
            || findBy(n => n.endsWith(debSuffix))
            || findBy(n => n.endsWith('.appimage'));
    }

    return {asset, checksumAsset};
}

function parseChecksum(text, filename) {
    if (!text || !filename) return null;
    const target = path.basename(filename).toLowerCase();
    for (const rawLine of String(text).split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
        if (!match) continue;
        if (path.basename(match[2].trim()).toLowerCase() === target) {
            return match[1].toLowerCase();
        }
    }
    return null;
}

async function sha256File(filePath) {
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(filePath)) {
        hash.update(chunk);
    }
    return hash.digest('hex').toLowerCase();
}

function sanitizeAssetName(name) {
    return path.basename(String(name || 'rhythm-dock-update')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
}

class AppUpdater {
    constructor(options = {}) {
        this.repo = options.repo || DEFAULT_REPO;
        this.currentVersion = String(options.currentVersion || '0.0.0');
        this.userDataDir = options.userDataDir || '';
        this.store = options.store || null;
        this.fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
        this.platform = options.platform || process.platform;
        this.arch = options.arch || process.arch;
        this.isPortable = Boolean(options.isPortable);
        this.isPackaged = Boolean(options.isPackaged);
        this.spawnImpl = options.spawnImpl || spawn;
        this.openPathImpl = options.openPathImpl || null;
        this.quitImpl = options.quitImpl || null;
        this.onStateChange = options.onStateChange || (() => {});
        this.onUpdateFound = options.onUpdateFound || (() => {});

        this.status = 'idle';
        this.release = null;
        this.progress = null;
        this.downloadedPath = null;
        this.installOnClose = false;
        this.error = null;
        this._abortController = null;
        this._checkingPromise = null;
        this._downloadingPromise = null;
        this._autoTimer = null;
        this._startupTimer = null;
        this._announcedVersion = null;
    }

    getSettings() {
        const saved = this.store?.get('appUpdater', {});
        return {
            ...DEFAULT_SETTINGS,
            ...(saved && typeof saved === 'object' ? saved : {}),
        };
    }

    setSettings(partial = {}) {
        const current = this.getSettings();
        const next = {
            autoCheck: typeof partial.autoCheck === 'boolean' ? partial.autoCheck : current.autoCheck,
            autoDownload: typeof partial.autoDownload === 'boolean' ? partial.autoDownload : current.autoDownload,
            alarmSound: typeof partial.alarmSound === 'boolean' ? partial.alarmSound : current.alarmSound,
            skippedVersion: typeof partial.skippedVersion === 'string' ? partial.skippedVersion : current.skippedVersion,
            lastCheckedAt: partial.lastCheckedAt !== undefined ? partial.lastCheckedAt : current.lastCheckedAt,
        };
        this.store?.set('appUpdater', next);
        this._emit();
        return next;
    }

    getState() {
        return {
            status: this.status,
            currentVersion: this.currentVersion,
            release: this.release ? {...this.release} : null,
            progress: this.progress ? {...this.progress} : null,
            downloadedPath: this.downloadedPath,
            installOnClose: this.installOnClose,
            error: this.error,
            settings: this.getSettings(),
            platform: this.platform,
            isPortable: this.isPortable,
        };
    }

    _emit() {
        this.onStateChange(this.getState());
    }

    startAutoCheck({initialDelayMs = 8000, intervalMs = 6 * 60 * 60 * 1000} = {}) {
        this.stopAutoCheck();
        if (!this.getSettings().autoCheck) return;
        this._startupTimer = setTimeout(() => {
            if (this.getSettings().autoCheck) {
                this.checkForUpdates({manual: false}).catch(() => {});
            }
        }, initialDelayMs);
        this._autoTimer = setInterval(() => {
            if (this.getSettings().autoCheck) {
                this.checkForUpdates({manual: false}).catch(() => {});
            }
        }, intervalMs);
    }

    stopAutoCheck() {
        clearTimeout(this._startupTimer);
        clearInterval(this._autoTimer);
        this._startupTimer = null;
        this._autoTimer = null;
    }

    async checkForUpdates({manual = false} = {}) {
        if (this._checkingPromise) return this._checkingPromise;
        if (this.status === 'downloading' || this.status === 'verifying') return this.getState();

        this._checkingPromise = this._runCheck({manual}).finally(() => {
            this._checkingPromise = null;
        });
        return this._checkingPromise;
    }

    async _runCheck({manual}) {
        this.status = 'checking';
        this.error = null;
        this._emit();

        try {
            const url = `https://api.github.com/repos/${this.repo}/releases/latest`;
            const response = await this.fetchImpl(url, {
                headers: {
                    Accept: 'application/vnd.github+json',
                    'User-Agent': `Rhythm-Dock/${this.currentVersion}`,
                },
            });
            if (!response.ok) {
                throw new Error(`Update server returned HTTP ${response.status}`);
            }
            const data = await response.json();
            const rawTag = String(data.tag_name || data.name || '').trim();
            const parsed = parseVersion(rawTag);
            if (!parsed) {
                throw new Error('Could not parse latest release version.');
            }

            const nowIso = new Date().toISOString();
            this.setSettings({lastCheckedAt: nowIso});

            if (compareVersions(parsed.raw, this.currentVersion) <= 0) {
                this.status = 'up-to-date';
                this.release = null;
                this.downloadedPath = null;
                this.installOnClose = false;
                this.progress = null;
                this._emit();
                return this.getState();
            }

            const settings = this.getSettings();
            const {asset, checksumAsset} = selectReleaseAsset(data.assets || [], {
                platform: this.platform,
                arch: this.arch,
                isPortable: this.isPortable,
            });

            this.release = {
                version: parsed.raw,
                tag: rawTag,
                title: String(data.name || `Rhythm Dock ${parsed.raw}`),
                notes: String(data.body || '').trim() || 'Bug fixes and improvements.',
                publishedAt: data.published_at || null,
                releaseUrl: data.html_url || `https://github.com/${this.repo}/releases/tag/${rawTag}`,
                assetName: asset?.name || null,
                assetSize: Number(asset?.size || 0),
                downloadUrl: asset?.browser_download_url || null,
                checksumUrl: checksumAsset?.browser_download_url || null,
                hasDirectInstaller: Boolean(asset?.browser_download_url),
            };

            // If this exact version was already downloaded and verified earlier, reuse it.
            const cachedFile = this._targetDownloadPath(this.release.assetName);
            if (cachedFile && fs.existsSync(cachedFile) && fs.statSync(cachedFile).size > 0 &&
                (!this.release.assetSize || fs.statSync(cachedFile).size === this.release.assetSize)) {
                this.downloadedPath = cachedFile;
                this.status = 'downloaded';
                this._emit();
                return this.getState();
            }

            // Respect skippedVersion only for automatic background checks.
            if (!manual && settings.skippedVersion && compareVersions(settings.skippedVersion, parsed.raw) === 0) {
                this.status = 'idle';
                this._emit();
                return this.getState();
            }

            this.status = 'available';
            this.downloadedPath = null;
            this.installOnClose = false;
            this.progress = null;
            this._emit();

            const isFreshAnnouncement = this._announcedVersion !== parsed.raw;
            this._announcedVersion = parsed.raw;
            this.onUpdateFound({
                release: {...this.release},
                manual,
                isFresh: isFreshAnnouncement,
                alarmSound: settings.alarmSound,
            });

            if (settings.autoDownload && this.release.hasDirectInstaller) {
                // Fire-and-forget automatic download after notifying the user with release notes.
                this.downloadUpdate().catch(() => {});
            }

            return this.getState();
        } catch (error) {
            this.status = 'error';
            this.error = error?.message || 'Could not check for updates.';
            this._emit();
            return this.getState();
        }
    }

    _targetDownloadPath(assetName) {
        if (!this.userDataDir || !assetName) return null;
        return path.join(this.userDataDir, 'updates', sanitizeAssetName(assetName));
    }

    async downloadUpdate() {
        if (this._downloadingPromise) return this._downloadingPromise;
        if (!this.release?.downloadUrl || !this.release?.assetName) {
            throw new Error('No downloadable installer was found for this platform.');
        }

        this._downloadingPromise = this._runDownload().finally(() => {
            this._downloadingPromise = null;
            this._abortController = null;
        });
        return this._downloadingPromise;
    }

    async _runDownload() {
        const destPath = this._targetDownloadPath(this.release.assetName);
        if (!destPath) throw new Error('Update directory is not configured.');
        fs.mkdirSync(path.dirname(destPath), {recursive: true});
        const partPath = `${destPath}.part`;

        const controller = new AbortController();
        this._abortController = controller;
        this.status = 'downloading';
        this.error = null;
        this.progress = {
            transferred: 0,
            total: this.release.assetSize || 0,
            percent: 0,
            bytesPerSecond: 0,
        };
        this._emit();

        let writer = null;
        try {
            const response = await this.fetchImpl(this.release.downloadUrl, {
                signal: controller.signal,
                headers: {'User-Agent': `Rhythm-Dock/${this.currentVersion}`},
            });
            if (!response.ok || !response.body) {
                throw new Error(`Download failed with HTTP ${response.status}`);
            }

            const headerLength = Number(response.headers?.get?.('content-length') || 0);
            const total = headerLength || this.release.assetSize || 0;
            writer = fs.createWriteStream(partPath);

            const startedAt = Date.now();
            let lastEmitAt = 0;
            let transferred = 0;

            const writeChunk = chunk => new Promise((resolve, reject) => {
                if (!writer.write(chunk)) writer.once('drain', resolve);
                else resolve();
                writer.once('error', reject);
            });

            if (typeof response.body.getReader === 'function') {
                const reader = response.body.getReader();
                while (true) {
                    const {done, value} = await reader.read();
                    if (done) break;
                    const buf = Buffer.from(value);
                    transferred += buf.length;
                    await writeChunk(buf);
                    const now = Date.now();
                    if (now - lastEmitAt >= 120 || (total > 0 && transferred >= total)) {
                        lastEmitAt = now;
                        const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
                        this.progress = {
                            transferred,
                            total,
                            percent: total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 0,
                            bytesPerSecond: Math.round(transferred / elapsedSec),
                        };
                        this._emit();
                    }
                }
            } else {
                for await (const chunk of response.body) {
                    const buf = Buffer.from(chunk);
                    transferred += buf.length;
                    await writeChunk(buf);
                    const now = Date.now();
                    if (now - lastEmitAt >= 120 || (total > 0 && transferred >= total)) {
                        lastEmitAt = now;
                        const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
                        this.progress = {
                            transferred,
                            total,
                            percent: total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 0,
                            bytesPerSecond: Math.round(transferred / elapsedSec),
                        };
                        this._emit();
                    }
                }
            }

            await new Promise((resolve, reject) => {
                writer.end(err => (err ? reject(err) : resolve()));
            });
            writer = null;

            // Verify SHA-256 against release checksums when available.
            if (this.release.checksumUrl) {
                this.status = 'verifying';
                this.progress = {transferred, total: total || transferred, percent: 100, bytesPerSecond: 0};
                this._emit();

                const sumRes = await this.fetchImpl(this.release.checksumUrl, {
                    signal: controller.signal,
                    headers: {'User-Agent': `Rhythm-Dock/${this.currentVersion}`},
                });
                if (sumRes.ok) {
                    const sumText = await sumRes.text();
                    const expected = parseChecksum(sumText, this.release.assetName);
                    if (expected) {
                        const actual = await sha256File(partPath);
                        if (actual !== expected) {
                            throw new Error('Downloaded update failed SHA-256 integrity verification.');
                        }
                    }
                }
            }

            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            fs.renameSync(partPath, destPath);
            if (this.platform === 'linux' && destPath.toLowerCase().endsWith('.appimage')) {
                try { fs.chmodSync(destPath, 0o755); } catch (_) { /* ignore chmod error */ }
            }

            this.downloadedPath = destPath;
            this.status = 'downloaded';
            this.progress = {transferred, total: total || transferred, percent: 100, bytesPerSecond: 0};
            this._emit();
            return this.getState();
        } catch (error) {
            try { writer?.destroy(); } catch (_) {}
            try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}

            if (controller.signal.aborted) {
                this.status = this.release ? 'available' : 'idle';
                this.progress = null;
                this.error = null;
                this._emit();
                return this.getState();
            }
            this.status = 'error';
            this.error = error?.message || 'Update download failed.';
            this._emit();
            return this.getState();
        }
    }

    cancelDownload() {
        if (this._abortController) {
            this._abortController.abort();
            return true;
        }
        return false;
    }

    skipVersion(version) {
        const target = version || this.release?.version || '';
        if (!target) return this.getState();
        this.setSettings({skippedVersion: target});
        if (this.release?.version === target && this.status === 'available') {
            this.status = 'idle';
            this._emit();
        }
        return this.getState();
    }

    scheduleInstallOnClose() {
        if (!this.downloadedPath || !fs.existsSync(this.downloadedPath)) {
            throw new Error('No downloaded update is ready to install.');
        }
        this.installOnClose = true;
        this._emit();
        return this.getState();
    }

    _launchInstaller({relaunch}) {
        if (!this.downloadedPath || !fs.existsSync(this.downloadedPath)) {
            return false;
        }
        if (this.platform === 'win32') {
            const isSetup = !this.isPortable && /setup/i.test(path.basename(this.downloadedPath));
            const args = isSetup
                ? (relaunch ? ['/S', '--updated', '--force-run'] : ['/S', '--updated'])
                : [];
            const child = this.spawnImpl(this.downloadedPath, args, {
                detached: true,
                stdio: 'ignore',
                windowsHide: isSetup,
            });
            child?.unref?.();
            return true;
        }
        if (this.openPathImpl) {
            this.openPathImpl(this.downloadedPath);
            return true;
        }
        return false;
    }

    installNow({relaunch = true} = {}) {
        if (!this.downloadedPath || !fs.existsSync(this.downloadedPath)) {
            throw new Error('No downloaded update is ready to install.');
        }
        this.installOnClose = false;
        this.status = 'installing';
        this._emit();

        const launched = this._launchInstaller({relaunch});
        if (!launched) {
            this.status = 'error';
            this.error = 'Could not launch the downloaded installer.';
            this._emit();
            return {ok: false, error: this.error};
        }

        if (this.quitImpl) {
            // Brief delay so the IPC response settles before the process exits.
            setTimeout(() => this.quitImpl(), 180);
        }
        return {ok: true};
    }

    installPendingOnQuit() {
        if (!this.installOnClose || !this.downloadedPath || !fs.existsSync(this.downloadedPath)) {
            return false;
        }
        this.installOnClose = false;
        return this._launchInstaller({relaunch: false});
    }
}

module.exports = {
    AppUpdater,
    DEFAULT_REPO,
    DEFAULT_SETTINGS,
    parseVersion,
    compareVersions,
    platformKey,
    selectReleaseAsset,
    parseChecksum,
};
