'use strict';
// Exercise the deployed service through public HTTPS/WSS, not a fixture server.
// Run with --env-file pointing to the private deployment .env. Logs have no secrets.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const WebSocket = require('ws');
const BASE = process.env.RHYTHM_VERIFY_URL || 'https://music.alibadiee.ir';
const sockets = [];
let created;
const password = crypto.randomBytes(18).toString('hex');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const request = (path, options = {}) => fetch(BASE + path, {...options, signal: AbortSignal.timeout(15000)});
async function until(peer, type, match = () => true) {
    const limit = Date.now() + 10000;
    while (Date.now() < limit) {
        const index = peer.inbox.findIndex(item => item.type === type && match(item));
        if (index >= 0) return peer.inbox.splice(index, 1)[0];
        await pause(25);
    }
    throw new Error('Message timeout');
}
async function join(hello) {
    const socket = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
    sockets.push(socket);
    const peer = {socket, inbox: []};
    socket.on('message', bytes => peer.inbox.push(JSON.parse(bytes.toString())));
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WebSocket timeout')), 10000);
        socket.once('error', () => { clearTimeout(timer); reject(new Error('WebSocket connection failed')); });
        socket.once('open', () => { clearTimeout(timer); resolve(); });
    });
    send(peer, {type: 'hello', roomCode: created.code, password, ...hello});
    peer.welcome = await until(peer, 'welcome');
    return peer;
}
const send = (peer, value) => peer.socket.send(JSON.stringify(value));
function wave() {
    const bytes = Buffer.alloc(44 + 8000);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28); bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(8000, 40);
    for (let index = 0; index < 4000; index++) bytes.writeInt16LE(Math.round(Math.sin(index * Math.PI * 880 / 16000) * 2000), 44 + index * 2);
    return bytes;
}
async function run() {
    assert.ok(process.env.CREATE_SECRET, 'A private create secret is required');
    const health = await (await request('/healthz')).json();
    assert.equal(health.ok, true); assert.equal(health.persistenceEnabled, true); assert.equal(health.storageHealthy, true);
    console.log('PASS public HTTPS and persistent storage health');
    assert.match(await (await request('/')).text(), /Rhythm Dock/);
    assert.equal((await request('/api/rooms', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})).status, 401);
    console.log('PASS browser client served and unauthorized room creation rejected');
    const creation = await request('/api/rooms', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({secret: process.env.CREATE_SECRET, name: 'Deployment acceptance', password})});
    assert.equal(creation.status, 200); created = await creation.json();
    const endpoint = `/api/rooms/${created.code}`;
    const authorization = {Authorization: `Bearer ${created.hostToken}`};
    const host = await join({role: 'host', hostToken: created.hostToken, name: 'Acceptance host'});
    const first = await join({name: 'Acceptance friend one'});
    const second = await join({name: 'Acceptance friend two'});
    assert.equal(first.welcome.role, 'controller'); assert.equal(second.welcome.role, 'controller');
    console.log('PASS public WSS host and two controllers');
    const tracks = [{id: 'acceptance-one', title: 'One'}, {id: 'acceptance-two', title: 'Two'}];
    send(host, {type: 'library', tracks, queue: tracks.map(track => track.id)});
    for (const friend of [first, second]) assert.deepEqual((await until(friend, 'library')).library.queue, tracks.map(track => track.id));
    for (const [friend, position] of [[first, 'next'], [second, 'first']]) {
        send(friend, {type: 'control', action: 'queue:add', value: {trackId: tracks[1].id, position}});
        assert.equal((await until(host, 'control')).value.position, position);
    }
    send(host, {type: 'library', tracks, queue: [tracks[1].id, tracks[0].id]});
    for (const friend of [first, second]) assert.deepEqual((await until(friend, 'library')).library.queue, [tracks[1].id, tracks[0].id]);
    send(host, {type: 'state', state: {trackId: tracks[0].id, title: 'One', positionMs: 10, durationMs: 250, playing: true, rate: 1}});
    for (const friend of [first, second]) {
        const state = (await until(friend, 'state')).state;
        assert.equal(state.playing, true); assert.ok(Math.abs(state.atServerTime - Date.now()) < 10000);
    }
    console.log('PASS both friends route queue edits and receive identical queue/playback snapshots');
    const audio = wave();
    host.socket.on('message', bytes => {
        const message = JSON.parse(bytes.toString());
        if (message.type !== 'stream:request') return;
        const start = message.start ?? 0, end = message.end ?? audio.length - 1;
        send(host, {type: 'stream:meta', id: message.id, meta: {size: audio.length, start, end, partial: true, mime: 'audio/wav'}});
        const header = Buffer.alloc(16); Buffer.from(message.id, 'hex').copy(header); header.writeUInt32BE(1, 12);
        host.socket.send(Buffer.concat([header, audio.subarray(start, end + 1)]));
    });
    assert.equal((await request(`${endpoint}/stream/${tracks[0].id}`)).status, 403);
    const streamed = await request(`${endpoint}/stream/${tracks[0].id}?password=${password}`, {headers: {Range: 'bytes=44-107'}});
    assert.equal(streamed.status, 206); assert.deepEqual(Buffer.from(await streamed.arrayBuffer()), audio.subarray(44, 108));
    console.log('PASS password-protected byte-exact WAV range relay over public HTTPS');
    for (const position of ['first', 'next', 'end']) {
        const response = await request(`${endpoint}/uploads?position=${position}`, {method: 'POST', headers: {
            'Content-Type': 'application/octet-stream', 'X-File-Name': 'acceptance.wav',
            'X-Member-Id': first.welcome.memberId, 'X-Upload-Token': first.welcome.uploadToken}, body: audio});
        assert.equal(response.status, 201); const upload = await response.json();
        assert.equal((await until(host, 'upload:ready', item => item.id === upload.id)).position, position);
        assert.equal((await request(`${endpoint}/uploads/${upload.id}`)).status, 403);
        const download = await request(`${endpoint}/uploads/${upload.id}`, {headers: authorization});
        assert.deepEqual(Buffer.from(await download.arrayBuffer()), audio);
        assert.equal((await request(`${endpoint}/uploads/${upload.id}`, {method: 'DELETE', headers: authorization})).status, 204);
    }
    console.log('PASS guest audio uploads at first/next/end, private host retrieval and acknowledgement');
    send(host, {type: 'member:update', memberId: second.welcome.memberId, role: 'listener'});
    await until(second, 'members', item => item.members.some(member => member.id === second.welcome.memberId && member.role === 'listener'));
    send(second, {type: 'control', action: 'next'});
    assert.match((await until(second, 'error')).error, /listen-only/);
    console.log('PASS listen-only permission enforcement');
    let botUsername;
    for (let attempt = 0; attempt < 3 && !botUsername; attempt++) {
        try {
            const pair = await request(`${endpoint}/telegram-pair`, {method: 'POST', headers: authorization});
            if (pair.status === 200) botUsername = (await pair.json()).botUsername;
        } catch (_) { /* Retry a transient external Bot API timeout, never print its URL. */ }
        if (!botUsername && attempt < 2) await pause(2000);
    }
    assert.ok(botUsername, 'Configured bot identity is required');
    console.log('PASS live Telegram Bot API and authenticated pairing-code issuance (chat delivery still requires a user)');
    first.socket.close(); await pause(250);
    const rejoined = await join({name: 'Acceptance friend reconnect'});
    assert.deepEqual(rejoined.welcome.library.queue, [tracks[1].id, tracks[0].id]);
    console.log('PASS public WSS reconnect restores the queue');
}
(async () => {
    let failed = false;
    try { await run(); }
    catch (_) { failed = true; console.error('FAIL deployed acceptance. Use the last completed PASS to locate the failure; no credentials were logged.'); }
    finally {
        for (const socket of sockets) socket.terminate();
        if (created) {
            try {
                const result = await request(`/api/rooms/${created.code}`, {method: 'DELETE', headers: {Authorization: `Bearer ${created.hostToken}`}});
                if (result.status !== 204) throw new Error('Cleanup failed');
                console.log('PASS only the acceptance room was removed');
            } catch (_) { failed = true; console.error('Acceptance room cleanup needs attention.'); }
        }
    }
    process.exitCode = failed ? 1 : 0;
})();
