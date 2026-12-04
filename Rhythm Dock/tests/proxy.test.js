'use strict';
const assert = require('assert/strict');
const http = require('http');
const net = require('net');
const {Server} = require('proxy-chain');
const {validate, ProxySettings} = require('../src/main/services/proxy');

async function main() {
    for (const value of [{mode:'other'}, {mode:'http',host:'x/path',port:80}, {mode:'socks5',host:'x',port:0}, {mode:'http',host:'x',port:65536}])
        assert.throws(() => validate(value));
    assert.deepEqual(validate(), {mode:'system'});
    assert.equal(validate({mode:'socks5',host:'[::1]',port:'1080'}).host, '::1');
    assert.equal(validate({mode:'http',host:'PROXY.Example.COM',port:'3128'}).host, 'proxy.example.com');
    assert.equal(validate({mode:'http',host:'[2001:0db8::1]',port:'3128'}).host, '2001:db8::1');
    const values = {};
    let applied;
    const manager = new ProxySettings({
        session: {setProxy: async value => {applied = value;}, closeAllConnections: async () => {}, resolveProxy: async () => `PROXY 127.0.0.1:${manager.bridge.port}`},
        store: {get: (key, fallback) => values[key] || fallback, set: (key, value) => {values[key] = value;}},
        safeStorage: {isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value), decryptString: value => value.toString()}
    });
    const target = http.createServer((_req, res) => res.end('proxied'));
    await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
    let authenticated = false;
    let requireCredentials = true;
    const upstream = new Server({host:'127.0.0.1',port:0,prepareRequestFunction: ({username,password}) => {
        authenticated = username === 'user@name' && password === 'p:a/ss';
        return {requestAuthentication: requireCredentials && !authenticated};
    }});
    await upstream.listen();
    let socksAuthenticated = false;
    const socks = net.createServer(socket => {
        let buffer = Buffer.alloc(0), phase = 0;
        const consume = chunk => {
            buffer = Buffer.concat([buffer, chunk]);
            if (phase === 0) {
                if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
                buffer = buffer.subarray(2 + buffer[1]);
                socket.write(Buffer.from([5,requireCredentials ? 2 : 0]));
                phase = requireCredentials ? 1 : 2;
            }
            if (phase === 1) {
                if (buffer.length < 2 || buffer.length < 3 + buffer[1]) return;
                const userLength = buffer[1], passLength = buffer[2 + userLength];
                if (buffer.length < 3 + userLength + passLength) return;
                socksAuthenticated = buffer.subarray(2,2 + userLength).toString() === 'user@name' &&
                    buffer.subarray(3 + userLength,3 + userLength + passLength).toString() === 'p:a/ss';
                buffer = buffer.subarray(3 + userLength + passLength);
                socket.write(Buffer.from([1,socksAuthenticated ? 0 : 1])); phase = 2;
            }
            if (phase === 2) {
                if (buffer.length < 5) return;
                const end = buffer[3] === 1 ? 8 : 5 + buffer[4];
                if (buffer.length < end + 2) return;
                assert.equal(buffer.readUInt16BE(end), target.address().port);
                const remote = net.connect(target.address().port, '127.0.0.1', () => {
                    socket.write(Buffer.from([5,0,0,1,127,0,0,1,0,0]));
                    if (buffer.length > end + 2) remote.write(buffer.subarray(end + 2));
                    socket.pipe(remote).pipe(socket);
                });
                remote.on('error', () => socket.destroy());
                socket.on('close', () => remote.destroy());
                socket.removeListener('data', consume); phase = 3;
            }
        };
        socket.on('data', consume);
    });
    await new Promise(resolve => socks.listen(0,'127.0.0.1',resolve));
    let agent;
    const fetchThroughProxy = () => new Promise((resolve,reject) => {
        http.get(`http://127.0.0.1:${target.address().port}`, {agent}, res => {
            let body = '';
            res.on('data', chunk => {body += chunk;});
            res.on('end', () => resolve(body));
        }).on('error', reject);
    });
    try {
        await manager.apply({mode:'http',host:'127.0.0.1',port:upstream.port,username:'user@name',password:'p:a/ss'});
        assert.equal(applied.mode, 'fixed_servers');
        assert.equal(manager.read().password, '');
        assert.equal(manager.read().hasPassword, true);
        assert.equal(manager.load().password, 'p:a/ss');
        assert.equal(values.networkProxy.password, undefined);
        agent = manager.createAgent();
        assert.equal(await fetchThroughProxy(), 'proxied');
        assert.equal(authenticated, true);
        await manager.apply({mode:'http',host:'127.0.0.1',port:upstream.port,username:'user@name',keepPassword:true});
        assert.equal(manager.load().password, 'p:a/ss');
        await assert.rejects(manager.apply({mode:'http',host:'127.0.0.1',port:upstream.port,
            username:'another-user',keepPassword:true}), /only applies to the saved proxy/);
        assert.equal(manager.load().password, 'p:a/ss');
        agent.destroy();
        await manager.apply({mode:'socks5',host:'127.0.0.1',port:socks.address().port,username:'user@name',password:'p:a/ss'});
        agent = manager.createAgent();
        assert.equal(await fetchThroughProxy(), 'proxied');
        assert.equal(socksAuthenticated, true);
        requireCredentials = false;
        for (const [mode, port] of [['http', upstream.port], ['socks5', socks.address().port]]) {
            agent.destroy();
            await manager.apply({mode, host:'127.0.0.1', port});
            agent = manager.createAgent();
            assert.equal(manager.read().hasPassword, false);
            assert.equal(await fetchThroughProxy(), 'proxied', mode + ' routes without credentials');
        }
        await manager.apply({mode:'direct'});
        assert.deepEqual(applied, {mode:'direct'});
        assert.equal(manager.bridge, null);
        assert.equal(manager.read().hasPassword, false);
        await manager.apply({mode:'system'});
        assert.deepEqual(applied, {mode:'system'});
    } finally {
        agent?.destroy();
        await manager.bridge?.close(true);
        await upstream.close(true);
        await new Promise(resolve => socks.close(resolve));
        await new Promise(resolve => target.close(resolve));
    }
    console.log('Proxy settings and HTTP/SOCKS5 routing with and without credentials passed.');
}
main().catch(error => {console.error(error); process.exitCode = 1;});
