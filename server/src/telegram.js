'use strict';

// Optional Bot API polling. The token stays on the server and never crosses the
// WebSocket or app renderer. Pairing is temporary and tied to a live room.
const crypto = require('crypto');
const path = require('path');
const fs = require('node:fs');

const PAIR_TTL_MS = 10 * 60 * 1000;
const MAX_FILE_BYTES = 20 * 1024 * 1024; // Official hosted Bot API getFile limit.
const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus', '.aac', '.wma', '.aiff']);

class TelegramIntake {
    constructor({token, registry, onAudio, onLink, request = fetch, statePath = '', requestTimeoutMs = 45000,
        fileDownloadTimeoutMs = 300000, downloadIdleTimeoutMs = 60000}) {
        this.token = token;
        this.registry = registry;
        this.onAudio = onAudio;
        this.onLink = onLink;
        this.statePath = statePath;
        this.request = request;
        this.requestTimeoutMs = requestTimeoutMs;
        this.fileDownloadTimeoutMs = fileDownloadTimeoutMs;
        this.downloadIdleTimeoutMs = downloadIdleTimeoutMs;
        this.downloading = false;
        this.lastDownloadProgressAt = 0;
        this.pairCodes = new Map();
        this.chatRooms = new Map();
        this.offset = 0;
        this.seenUpdates = new Set();
        this.lastPollAt = 0;
        this.pollFailed = false;
        this.storageFailed = false;
        try {
            const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
            if (Number.isSafeInteger(saved.offset) && saved.offset >= 0) this.offset = saved.offset;
        } catch (error) { this.storageFailed = Boolean(statePath && error.code !== 'ENOENT'); }
        this.running = false;
        this.abort = null;
    }

    get enabled() { return Boolean(this.token); }

    status() {
        return {enabled: this.enabled, polling: this.running,
            connected: this.running && !this.pollFailed && (this.lastPollAt > Date.now() - 90000 ||
                this.downloading && this.lastDownloadProgressAt > Date.now() - 60000),
            downloading: this.downloading,
            storageHealthy: !this.storageFailed};
    }

    saveOffset() {
        if (!this.statePath) return;
        try {
            fs.mkdirSync(path.dirname(this.statePath), {recursive: true});
            const temporary = this.statePath + '.tmp';
            fs.writeFileSync(temporary, JSON.stringify({offset: this.offset}), {mode: 0o600});
            fs.renameSync(temporary, this.statePath);
            this.storageFailed = false;
        } catch (_) {
            this.storageFailed = true;
            throw new Error('Telegram offset storage failed');
        }
    }

    createPairCode(room) {
        const code = crypto.randomBytes(5).toString('hex').toUpperCase();
        this.pairCodes.set(code, {roomCode: room.code, expiresAt: Date.now() + PAIR_TTL_MS});
        return code;
    }

    async call(method, body, signal) {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                return await this.boundedRequest(`https://api.telegram.org/bot${this.token}/${method}`, {
                    method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(body), signal,
                }, async response => {
                    const result = await response.json();
                    if (!response.ok || !result.ok) throw new Error('Bot API request failed');
                    return result.result;
                }, method === 'getUpdates' ? this.requestTimeoutMs : Math.min(this.requestTimeoutMs, 15000));
            } catch (_) {
                if (signal?.aborted || attempt === 1) throw new Error(`Telegram ${method} unavailable; try again`);
                await new Promise(resolve => setTimeout(resolve, 500));
            }
        }
    }

    async boundedRequest(url, options, read, timeoutMs = this.requestTimeoutMs) {
        const abort = new AbortController();
        const parent = options.signal;
        const cancel = () => abort.abort();
        if (parent?.aborted) cancel(); else parent?.addEventListener('abort', cancel, {once: true});
        const timer = setTimeout(cancel, timeoutMs);
        try { return await read(await this.request(url, {...options, signal: abort.signal}), abort.signal, cancel); }
        finally { clearTimeout(timer); parent?.removeEventListener('abort', cancel); }
    }

    async downloadAudio(url) {
        this.downloading = true;
        this.lastDownloadProgressAt = Date.now();
        try {
            return await this.boundedRequest(url, {}, async (response, _signal, cancel) => {
                if (!response.ok) throw new Error('Telegram file download failed');
                if (Number(response.headers?.get('content-length')) > MAX_FILE_BYTES) throw new Error('File exceeds the 20 MB limit');
                if (!response.body?.getReader) return Buffer.from(await response.arrayBuffer());
                const reader = response.body.getReader();
                const chunks = []; let size = 0;
                let idle = setTimeout(cancel, this.downloadIdleTimeoutMs);
                try {
                    while (true) {
                        const {done, value} = await reader.read();
                        if (done) break;
                        size += value.byteLength;
                        if (size > MAX_FILE_BYTES) { cancel(); throw new Error('File exceeds the 20 MB limit'); }
                        chunks.push(Buffer.from(value));
                        this.lastDownloadProgressAt = Date.now();
                        clearTimeout(idle); idle = setTimeout(cancel, this.downloadIdleTimeoutMs);
                    }
                    return Buffer.concat(chunks, size);
                } finally { clearTimeout(idle); reader.releaseLock(); }
            }, this.fileDownloadTimeoutMs);
        } catch (_) { throw new Error('Telegram download stalled or failed. Please try the song again.'); }
        finally { this.downloading = false; }
    }

    async reply(chatId, text) {
        await this.call('sendMessage', {chat_id: chatId, text});
    }

    async handleUpdate(update) {
        if (Number.isSafeInteger(update.update_id)) {
            if (update.update_id < this.offset || this.seenUpdates.has(update.update_id)) return;
            this.seenUpdates.add(update.update_id);
            if (this.seenUpdates.size > 4096) this.seenUpdates.delete(this.seenUpdates.values().next().value);
        }
        const message = update.message;
        if (!message || !message.chat || message.chat.type !== 'private') return;
        const chatId = String(message.chat.id);
        const command = (message.text || '').trim();
        if (/^\/(start|help)(?:\s|$)/.test(command)) {
            return this.reply(chatId, 'Start a room in Rhythm Dock on your computer, then choose Pair Telegram chat and send /pair CODE here. Keep the host online. Send audio up to 20 MB or a direct HTTPS audio/playlist link. Songs go to the end of the queue; use /next or /first in the audio caption or before the link to change placement. /unpair disconnects your chat.');
        }
        if (command.startsWith('/pair ')) {
            const code = command.slice(6).trim().toUpperCase();
            const pair = this.pairCodes.get(code);
            this.pairCodes.delete(code);
            const room = pair && pair.expiresAt > Date.now() && this.registry.get(pair.roomCode);
            if (!room || !room.hostOnline) return this.reply(chatId, 'Pair code expired or host offline. Ask the host for a new code.');
            this.chatRooms.set(chatId, room.code);
            return this.reply(chatId, `Paired with room ${room.code}. Send audio up to 20 MB or a direct HTTPS audio/playlist link. Use /next or /first to choose its queue position; otherwise it goes at the end.`);
        }
        if (command === '/unpair') {
            this.chatRooms.delete(chatId);
            return this.reply(chatId, 'Disconnected from the room.');
        }
        const room = this.registry.get(this.chatRooms.get(chatId));
        if (!room) {
            this.chatRooms.delete(chatId);
            return this.reply(chatId, 'Send /pair CODE from the room host first.');
        }
        const attachment = message.audio || message.document;
        const position = /^\/next\b/.test(command || message.caption || '') ? 'next' :
            /^\/first\b/.test(command || message.caption || '') ? 'first' : 'end';
        if (!attachment && /^\/(next|first)$/.test(command)) {
            return this.reply(chatId, 'Put /next or /first in the caption when sending audio, or send it followed by a direct HTTPS audio/playlist link in the same message.');
        }
        if (!attachment) {
            const link = /https:\/\/[^\s<>]+/i.exec(command)?.[0];
            if (!link || !this.onLink) return this.reply(chatId, 'Send an audio file or a direct HTTPS audio/playlist link.');
            try {
                const url = new URL(link);
                if (url.username || url.password) throw new Error('Links with embedded login details are not supported.');
                if (/(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/.test(url.hostname))
                    throw new Error('Use a direct audio link. YouTube and Spotify playback need a separate provider integration.');
                if (!room.hostOnline) throw new Error('The host is offline.');
                await this.onLink({room, url: url.href, position, chatId});
                console.log('[telegram] Audio link sent to host.');
                return this.reply(chatId, 'The host is downloading your audio link into the queue.');
            } catch (error) { return this.reply(chatId, `Could not add this link: ${error.message}`); }
        }
        const fileName = path.basename(attachment.file_name ||
            (message.audio ? `${attachment.file_unique_id || 'song'}.mp3` : ''));
        if (!AUDIO_EXTENSIONS.has(path.extname(fileName).toLowerCase()))
            return this.reply(chatId, 'Unsupported audio format.');
        if (attachment.file_size > MAX_FILE_BYTES)
            return this.reply(chatId, 'Telegram bots can download files up to 20 MB.');
        if (!room.hostOnline)
            return this.reply(chatId, 'The host is offline. Keep Rhythm Dock open, then send the song again.');
        try {
            console.log('[telegram] Audio attachment received; downloading.');
            const file = await this.call('getFile', {file_id: attachment.file_id});
            if (!file.file_path || file.file_size > MAX_FILE_BYTES)
                throw new Error('File exceeds the 20 MB limit');
            const bytes = await this.downloadAudio(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`);
            if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error('File exceeds the 20 MB limit');
            await this.onAudio({room, fileName, bytes, chatId, position});
            console.log('[telegram] Audio sent to host.');
            return this.reply(chatId, `Sent ${fileName} to room ${room.code}. The host is adding it to the queue.`);
        } catch (error) {
            console.error('[telegram] Could not download or deliver audio.');
            return this.reply(chatId, `Could not add this song: ${error.message}`);
        }
    }

    start() {
        if (!this.enabled || this.running) return;
        this.running = true;
        this.poll().catch((error) => console.error('[telegram] Polling stopped:', error.message));
    }

    stop() {
        this.running = false;
        this.abort?.abort();
    }

    async poll() {
        while (this.running) {
            try {
                this.abort = new AbortController();
                const updates = await this.call('getUpdates', {
                    offset: this.offset, timeout: 20, allowed_updates: ['message'], limit: 25,
                }, this.abort.signal);
                this.lastPollAt = Date.now();
                this.pollFailed = false;
                for (const update of updates) {
                    if (!this.running) break;
                    try { await this.handleUpdate(update); }
                    catch (error) { console.error('[telegram] Update failed:', error.message); }
                    this.offset = Math.max(this.offset, update.update_id + 1);
                    this.saveOffset();
                }
                // Verify writable storage on a fresh, idle bot, and retry a failed
                // write even if the next poll contains no new updates.
                if (this.running && this.statePath && (this.storageFailed || !fs.existsSync(this.statePath))) this.saveOffset();
            } catch (error) {
                if (!this.running) break;
                this.pollFailed = true;
                console.error('[telegram] Poll or offset storage failed; retrying.');
                await new Promise((resolve) => setTimeout(resolve, 5000));
            }
        }
    }
}

module.exports = {TelegramIntake};
