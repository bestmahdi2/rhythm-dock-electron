'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {TelegramIntake} = require('../src/telegram');
(async () => {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-telegram-test-'));
    try {
        const statePath = path.join(scratch, 'offset.json');
        const links = [], audio = [], replies = [];
        const registry = {get: (code) => code === 'ROOM' ? {code, hostOnline: true} : null};
        const request = async (url, options) => {
            if (url.endsWith('/sendMessage')) replies.push(JSON.parse(options.body).text);
            if (url.endsWith('/getFile')) return {ok: true, json: async () => ({ok: true,
                result: {file_path: 'test.mp3', file_size: 3}})};
            if (url.includes('/file/')) return {ok: true, arrayBuffer: async () => Buffer.from('abc')};
            return {ok: true, json: async () => ({ok: true, result: {}})};
        };
        const bot = new TelegramIntake({token: 'test', registry, statePath, request,
            onAudio: async (item) => audio.push(item), onLink: async (item) => links.push(item)});
        const chat = {id: 1, type: 'private'};
        await bot.handleUpdate({message: {chat, text: '/start'}});
        assert.match(replies.at(-1), /Pair Telegram chat/);
        assert.equal(bot.chatRooms.size, 0, 'help cannot authorize a chat');
        const pair = bot.createPairCode({code: 'ROOM'});
        await bot.handleUpdate({update_id: 1, message: {chat, text: `/pair ${pair}`}});
        await bot.handleUpdate({message: {chat, text: '/next'}});
        assert.match(replies.at(-1), /caption/);
        assert.equal(links.length, 0);
        const update = {update_id: 2, message: {chat, text: '/next https://example.com/list.m3u'}};
        await bot.handleUpdate(update); await bot.handleUpdate(update);
        assert.equal(links.length, 1); assert.equal(links[0].position, 'next');
        await bot.handleUpdate({update_id: 3, message: {chat, caption: '/first',
            audio: {file_id: 'file', file_name: 'song.mp3', file_size: 3}}});
        assert.equal(audio[0].position, 'first');
        await bot.handleUpdate({update_id: 4, message: {chat, text: 'https://open.spotify.com/track/abc'}});
        assert.equal(links.length, 1); assert.ok(replies.some((text) => /provider integration/.test(text)));
        let polled = false;
        bot.request = async (url, options) => {
            if (!url.endsWith('/getUpdates')) return request(url, options);
            if (polled) { bot.running = false; return {ok: true, json: async () => ({ok: true, result: []})}; }
            polled = true;
            return {ok: true, json: async () => ({ok: true, result: [
                {update_id: 5, message: {chat, text: 'https://example.com/song.mp3'}}]})};
        };
        bot.running = true; await bot.poll();
        assert.equal(JSON.parse(fs.readFileSync(statePath)).offset, 6);
        assert.equal(bot.status().storageHealthy, true);
        assert.ok(bot.lastPollAt > 0);
        assert.ok(!JSON.stringify(bot.status()).includes('test'));
        const blocked = path.join(scratch, 'not-a-directory'); fs.writeFileSync(blocked, 'fixture');
        const brokenStorage = new TelegramIntake({token: 'test', registry, statePath: path.join(blocked, 'offset.json'), request});
        assert.throws(() => brokenStorage.saveOffset(), /offset storage failed/);
        assert.equal(brokenStorage.status().storageHealthy, false);
        fs.unlinkSync(blocked); fs.mkdirSync(blocked); brokenStorage.saveOffset();
        assert.equal(brokenStorage.status().storageHealthy, true);
        const restarted = new TelegramIntake({token: 'test', registry, statePath, request,
            onLink: async () => assert.fail('processed update must not repeat')});
        assert.equal(restarted.offset, 6);
        let attempts = 0;
        const transient = new TelegramIntake({token: 'private-fixture', registry, request: async () => {
            if (++attempts === 1) throw new Error('must not expose https://api.telegram.org/botprivate-fixture');
            return {ok: true, json: async () => ({ok: true, result: {id: 1}})};
        }});
        assert.equal((await transient.call('getMe', {})).id, 1); assert.equal(attempts, 2);
        const stalled = new TelegramIntake({token: 'private-fixture', registry, requestTimeoutMs: 20,
            request: async (_url, options) => ({ok: true, json: () => new Promise((_resolve, reject) => {
                options.signal.addEventListener('abort', () => reject(new Error('body stalled')), {once: true});
            })})});
        await assert.rejects(stalled.call('getMe', {}), error => !error.message.includes('private-fixture') && /unavailable/.test(error.message));
        const abort = new AbortController(); abort.abort();
        let cancelledRequests = 0;
        const cancelled = new TelegramIntake({token: 'private-fixture', registry,
            request: async (_url, options) => { cancelledRequests++; assert.ok(options.signal.aborted); throw new Error('aborted'); }});
        await assert.rejects(cancelled.call('getUpdates', {}, abort.signal));
        assert.equal(cancelledRequests, 1, 'stopped polling must not retry');
        const streamed = new TelegramIntake({token: 'private-fixture', registry, requestTimeoutMs: 10,
            fileDownloadTimeoutMs: 300, downloadIdleTimeoutMs: 100, request: async () => ({ok: true,
                body: new ReadableStream({start(controller) {
                    setTimeout(() => controller.enqueue(Buffer.from('a')), 25);
                    setTimeout(() => controller.enqueue(Buffer.from('b')), 50);
                    setTimeout(() => controller.close(), 75);
                }})})});
        assert.equal((await streamed.downloadAudio('https://example.test/file')).toString(), 'ab');
        assert.equal(streamed.status().downloading, false);
        const idle = new TelegramIntake({token: 'private-fixture', registry, fileDownloadTimeoutMs: 200,
            downloadIdleTimeoutMs: 20, request: async (_url, options) => ({ok: true,
                body: new ReadableStream({start(controller) {
                    controller.enqueue(Buffer.from('a'));
                    options.signal.addEventListener('abort', () => controller.error(new Error('aborted')), {once: true});
                }})})});
        await assert.rejects(idle.downloadAudio('https://example.test/file'), /stalled or failed/);
        assert.equal(idle.status().downloading, false);
        const oversized = new TelegramIntake({token: 'private-fixture', registry,
            request: async () => ({ok: true, body: new ReadableStream({start(controller) {
                controller.enqueue(Buffer.alloc(20 * 1024 * 1024 + 1)); controller.close();
            }})})});
        await assert.rejects(oversized.downloadAudio('https://example.test/file'), /stalled or failed/);
        assert.equal(oversized.status().downloading, false, 'streaming size rejection resets health');
        const total = new TelegramIntake({token: 'private-fixture', registry, fileDownloadTimeoutMs: 30,
            downloadIdleTimeoutMs: 100, request: async (_url, options) => ({ok: true,
                body: new ReadableStream({start(controller) {
                    const interval = setInterval(() => controller.enqueue(Buffer.from('a')), 5);
                    options.signal.addEventListener('abort', () => {
                        clearInterval(interval); controller.error(new Error('aborted'));
                    }, {once: true});
                }})})});
        await assert.rejects(total.downloadAudio('https://example.test/file'), /stalled or failed/);
        assert.equal(total.status().downloading, false, 'total deadline bounds continuously progressing transfers');
        await restarted.handleUpdate({update_id: 5, message: {chat, text: 'https://example.com/song.mp3'}});
        console.log('PASS: Telegram queue positions, links, duplicate updates and persisted restart offset');
    } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
