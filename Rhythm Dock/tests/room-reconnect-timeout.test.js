'use strict';
const assert = require('node:assert/strict');
const {WebSocketServer} = require('ws');
const {RoomClient} = require('../src/main/services/room-client');
const server = new WebSocketServer({port: 0, host: '127.0.0.1'});
const events = [];
const client = new RoomClient({emit: (event, value) => events.push({event, value})});
let attempts = 0;
server.on('connection', socket => {
    const attempt = ++attempts;
    socket.on('message', () => {
        if (attempt === 2) return; // Actual open socket, but no welcome for 10 seconds.
        socket.send(JSON.stringify(attempt === 4 ? {type: 'error', fatal: true, error: 'invalid host token'} :
            {type: 'welcome', role: 'controller', memberId: 'fixture', library: {queue: []}}));
    });
});
async function until(test, timeout = 17000) {
    const limit = performance.now() + timeout;
    while (!test()) {
        if (performance.now() > limit) throw new Error('Reconnect fixture timed out');
        await new Promise(resolve => setTimeout(resolve, 25));
    }
}
(async () => {
    try {
        await until(() => server.address());
        client.serverUrl = `http://127.0.0.1:${server.address().port}`;
        client.roomCode = 'ABC234';
        await client.connect({role: 'listener', name: 'Fixture'});
        client.socket.terminate();
        await until(() => events.filter(item => item.event === 'room:welcome').length === 2);
        assert.equal(attempts, 3); assert.equal(client.connected, true);
        client.socket.terminate();
        await until(() => attempts === 4 && client.shouldReconnect === false);
        await new Promise(resolve => setTimeout(resolve, 1300));
        assert.equal(attempts, 4, 'fatal authentication must still stop retries');
        console.log('PASS actual socket handshake timeout retries automatically, while fatal authentication stops reconnect');
    } finally {
        client.leave(); for (const socket of server.clients) socket.terminate();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
