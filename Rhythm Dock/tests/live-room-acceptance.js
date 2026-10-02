'use strict';
// Opt-in production acceptance: never included in npm test. Credentials arrive
// through the process environment, not arguments or logs. Fixture data is private.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {RoomClient, trackIdFor} = require('../src/main/services/room-client');
const cache = require('../src/main/services/remote-cache');
const BASE = 'https://music.alibadiee.ir';
const clients = [], imports = [], queue = [];
let room, failed = false;
let stage = 'initial connection';
const password = crypto.randomBytes(18).toString('hex');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-vps-acceptance-'));
const authorization = () => ({Authorization: `Bearer ${room.hostToken}`});
const request = (url, options = {}, timeoutMs = 20000) => fetch(url, {...options, signal: AbortSignal.timeout(timeoutMs)});
async function wait(test, timeout = 15000) {
    const deadline = performance.now() + timeout;
    while (!test()) {
        if (performance.now() > deadline) throw new Error('Acceptance timed out');
        await new Promise(resolve => setTimeout(resolve, 50));
    }
}
function client(onEvent) {
    const events = [];
    const peerId = clients.length + 1;
    const instance = new RoomClient({emit: (event, payload) => {
        events.push({event, payload});
        if (['room:disconnected', 'room:reconnecting'].includes(event)) console.log('PEER ' + peerId + ' ' + event + (payload?.code ? ' code=' + payload.code : ''));
        if (onEvent) onEvent(event, payload);
    }});
    clients.push(instance); return {instance, events};
}
function wave() {
    const bytes = Buffer.alloc(844);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28); bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(800, 40);
    return bytes;
}
async function run() {
    assert.ok(process.env.CREATE_SECRET);
    const bytes = wave(), one = path.join(scratch, 'one.wav'), two = path.join(scratch, 'two.wav');
    fs.writeFileSync(one, bytes); fs.writeFileSync(two, bytes);
    queue.push(one, two);
    let host;
    const publish = () => host.instance.publishLibrary(queue);
    const add = (file, position) => {
        queue.splice(position === 'first' ? 0 : position === 'next' ? 1 : queue.length, 0, file);
        publish();
    };
    let intakeChain = Promise.resolve();
    host = client((event, value) => {
        if (!process.env.RHYTHM_VERIFY_TELEGRAM) return;
        if (!['room:upload-ready', 'room:link-ready'].includes(event)) return;
        intakeChain = intakeChain.then(async () => {
            let file;
            if (event === 'room:upload-ready') {
                const endpoint = `${BASE}/api/rooms/${room.code}/uploads/${value.id}`;
                const response = await request(endpoint, {headers: authorization()}, 300000);
                assert.equal(response.status, 200);
                const data = Buffer.from(await response.arrayBuffer());
                assert.equal(data.length, value.size); assert.ok(data.length <= 20 * 1024 * 1024);
                file = path.join(scratch, crypto.randomBytes(8).toString('hex') + path.extname(value.fileName).toLowerCase());
                fs.writeFileSync(file, data, {flag: 'wx'});
                assert.equal((await request(endpoint, {method: 'DELETE', headers: authorization()})).status, 204);
            } else file = (await cache.download(value.url, path.join(scratch, 'cache'))).filePath;
            add(file, value.position);
            imports.push({event, position: value.position});
            console.log(event === 'room:upload-ready' ? 'PASS actual Telegram attachment downloaded and acknowledged by desktop host' : 'PASS actual Telegram HTTPS link downloaded through desktop remote cache');
        }).catch(() => { failed = true; console.error('Telegram intake failed; no file names or credentials logged.'); });
    });
    room = await host.instance.createRoom(BASE, {name: 'Desktop acceptance', secret: process.env.CREATE_SECRET, password});
    const friend = client(), second = client();
    await friend.instance.joinRoom(BASE, room.code, {name: 'Desktop friend one', password});
    await second.instance.joinRoom(BASE, room.code, {name: 'Desktop friend two', password});
    publish();
    await wait(() => [friend, second].every(peer => peer.events.some(item => item.event === 'room:library' && item.payload.library.queue.length === 2)));
    const catalog = friend.events.find(item => item.event === 'room:library').payload;
    assert.ok(!JSON.stringify(catalog).includes(scratch));
    const range = await request(`${BASE}/api/rooms/${room.code}/stream/${trackIdFor(one)}?password=${password}`, {headers: {Range: 'bytes=0-43'}});
    assert.equal(range.status, 206); assert.deepEqual(Buffer.from(await range.arrayBuffer()), bytes.subarray(0, 44));
    console.log('PASS actual ' + process.platform + ' RoomClient host plus two friends over public HTTPS/WSS and byte-exact relay');
    for (const [peer, position] of [[friend, 'next'], [second, 'first']]) {
        const count = host.events.filter(item => item.event === 'room:control').length;
        peer.instance.sendControl('queue:add', {trackId: trackIdFor(two), position});
        await wait(() => host.events.filter(item => item.event === 'room:control').length > count);
        assert.equal(host.events.filter(item => item.event === 'room:control').at(-1).payload.value.position, position);
    }
    host.instance.socket.terminate();
    await wait(() => host.events.filter(item => item.event === 'room:welcome').length >= 2);
    publish(); friend.instance.socket.terminate();
    await wait(() => friend.events.filter(item => item.event === 'room:welcome').length >= 2);
    assert.equal(friend.events.filter(item => item.event === 'room:welcome').at(-1).payload.library.queue.length, 2);
    console.log('PASS actual desktop queue intents and automatic host/friend reconnect');
    if (process.env.RHYTHM_VERIFY_RESTART) {
        stage = 'service restart and client reconnect';
        const before = [host, friend, second].map(peer => peer.events.filter(item => item.event === 'room:welcome').length);
        // Allow the debounced snapshot to finish before restarting the real unit.
        await new Promise(resolve => setTimeout(resolve, 1200));
        if (process.env.RHYTHM_VERIFY_RESTART === 'automatic') {
            // Only the process owned by this SSH account, at the exact project cwd,
            // with the exact Node entry point, can be killed. systemd's verified
            // on-failure policy restarts it. No other platform is signalled.
            const restart = `import json,os,signal,subprocess\nfrom pathlib import Path\nroot=Path('/opt/prod/rythm_dock')\nstate=json.loads((root/'state/rooms.json').read_text())\nr=next(r for r in state['rooms'] if r['code']==${JSON.stringify(room.code)})\nassert len(r['library']['queue'])==2\nassert subprocess.check_output(['systemctl','show','rythm-dock.service','-p','Restart','--value'],text=True).strip()=='on-failure'\npid=int(subprocess.check_output(['systemctl','show','rythm-dock.service','-p','MainPID','--value'],text=True))\nproc=Path('/proc')/str(pid)\nassert pid>1 and proc.stat().st_uid==os.getuid()\nassert (proc/'cwd').resolve()==root/'server'\nargs=(proc/'cmdline').read_bytes().split(b'\\x00')\nassert args[0]==b'/usr/bin/node' and args[1]==b'src/index.js'\nos.kill(pid,signal.SIGKILL)\nprint('Restart recovery triggered only for the verified Rhythm Dock process.')\n`;
            const result = spawnSync('ssh', ['-o', 'BatchMode=yes', 'amirpark_vps', 'python3 -'], {input: restart, encoding: 'utf8', timeout: 15000, windowsHide: true});
            assert.equal(result.status, 0);
            console.log('Restart recovery triggered only for the verified Rhythm Dock process.');
        } else console.log('READY_RESTART: run sudo systemctl restart rythm-dock.service on the VPS');
        await wait(() => [host, friend, second].every((peer, index) => peer.events.filter(item => item.event === 'room:welcome').length > before[index]), 5 * 60 * 1000);
        for (const peer of [host, friend, second]) {
            const restored = peer.events.filter(item => item.event === 'room:welcome').at(-1).payload;
            assert.equal(restored.library.queue.length, 2); assert.equal(restored.state.playing, false);
        }
        stage = 'restored HTTP host authentication';
        const pair = await request(`${BASE}/api/rooms/${room.code}/telegram-pair`, {method: 'POST', headers: authorization()});
        assert.ok([200,503].includes(pair.status), 'restored host must authenticate even if Telegram is temporarily unreachable');
        if (pair.status === 200) assert.equal((await pair.json()).botUsername, 'rhythemmusicbot');
        stage = 'restored audio relay';
        const restoredRelay = await request(`${BASE}/api/rooms/${room.code}/stream/${trackIdFor(one)}?password=${password}`, {headers: {Range: 'bytes=0-43'}});
        assert.equal(restoredRelay.status, 206); assert.deepEqual(Buffer.from(await restoredRelay.arrayBuffer()), bytes.subarray(0, 44));
        console.log('PASS real systemd service restart preserves queue, pauses playback, reconnects all desktop clients and authenticates Telegram pairing/audio relay');
    }
    if (process.env.RHYTHM_VERIFY_TELEGRAM) {
        stage = 'interactive Telegram delivery';
        const response = await request(`${BASE}/api/rooms/${room.code}/telegram-pair`, {method: 'POST', headers: authorization()});
        assert.equal(response.status, 200); const pair = await response.json();
        assert.equal(pair.botUsername, 'rhythemmusicbot');
        console.log('TELEGRAM_PAIR_CODE=' + pair.code);
        // A bounded interactive acceptance window. Polling tools yield frequently.
        await wait(() => failed || (imports.some(item => item.event === 'room:upload-ready') && imports.some(item => item.event === 'room:link-ready')), 15 * 60 * 1000);
        await intakeChain;
        assert.equal(failed, false);
        assert.ok(imports.some(item => item.event === 'room:upload-ready' && ['end', 'next'].includes(item.position)));
        assert.ok(imports.some(item => item.event === 'room:link-ready' && item.position === 'first'));
        await wait(() => [friend, second].every(peer => peer.events.some(item => item.event === 'room:library' && item.payload.library.queue.length >= 4)));
        const imported = queue.find(file => ![one, two].includes(file));
        const relayed = await request(`${BASE}/api/rooms/${room.code}/stream/${trackIdFor(imported)}?password=${password}`, {headers: {Range: 'bytes=0-31'}});
        assert.equal(relayed.status, 206); assert.deepEqual(Buffer.from(await relayed.arrayBuffer()), fs.readFileSync(imported).subarray(0, 32));
        console.log('PASS Telegram submissions join both friends’ shared queue and relay original bytes');
    }
}
(async () => {
    try { await run(); }
    catch (_) { failed = true; console.error('FAIL live desktop acceptance at ' + stage + '; no credentials were logged.'); }
    finally {
        for (const instance of clients) instance.leave();
        if (room) {
            try { assert.equal((await request(`${BASE}/api/rooms/${room.code}`, {method: 'DELETE', headers: authorization()})).status, 204); }
            catch (_) { failed = true; console.error('Desktop acceptance room cleanup needs attention.'); }
        }
        fs.rmSync(scratch, {recursive: true, force: true});
    }
    process.exitCode = failed ? 1 : 0;
})();
