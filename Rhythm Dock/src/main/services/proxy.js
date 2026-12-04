'use strict';

const {isIP} = require('node:net');
const TEST_URL = 'https://www.gstatic.com/generate_204';
const CUSTOM_MODES = new Set(['http', 'socks5']);

function validate(value = {}) {
    const mode = value.mode || 'system';
    if (!['system', 'direct', 'http', 'socks5'].includes(mode)) throw new Error('Choose a valid proxy type.');
    if (mode === 'system' || mode === 'direct') return {mode};
    const address = String(value.host || '').trim();
    const host = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;
    const port = Number(value.port);
    if (!host || /[\s/@?#\\%\[\]]/.test(host) || (host.includes(':') && isIP(host) !== 6))
        throw new Error('Enter a hostname or IP address without a scheme, port or path.');
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('Enter a port from 1 to 65535.');
    let normalized;
    try {
        normalized = new URL('http://' + (host.includes(':') ? '[' + host + ']' : host))
            .hostname.replace(/^\[|\]$/g, '');
    } catch {
        throw new Error('Enter a valid proxy hostname or IP address.');
    }
    if (!normalized || (!normalized.includes(':') && !/^[a-z0-9._-]+$/i.test(normalized))) {
        throw new Error('Enter a valid proxy hostname or IP address.');
    }
    return {mode, host: normalized, port, username: String(value.username || ''), password: String(value.password || '')};
}

class ProxySettings {
    constructor({session, store, safeStorage}) {
        Object.assign(this, {session, store, safeStorage});
        this.bridge = null;
        this.queue = Promise.resolve();
    }
    read() {
        const saved = this.store.get('networkProxy', {mode: 'system'});
        return {...saved, password: '', hasPassword: Boolean(saved.encryptedPassword),
            active: Boolean(this.activeProxy), encryptedPassword: undefined};
    }
    load() {
        const saved = this.store.get('networkProxy', {mode: 'system'});
        let password = '';
        if (saved.encryptedPassword) password = this.safeStorage.decryptString(Buffer.from(saved.encryptedPassword, 'base64'));
        return validate({...saved, password});
    }
    apply(value, persist = true) {
        const task = this.queue.then(() => this.configure(value, persist));
        this.queue = task.catch(() => {});
        return task;
    }
    candidate(value = {}) {
        const candidate = validate(value);
        if (!value.keepPassword || !CUSTOM_MODES.has(candidate.mode)) return candidate;
        const saved = this.read();
        const identity = validate(saved);
        if (!saved.hasPassword || ['mode', 'host', 'port', 'username'].some(key => candidate[key] !== identity[key])) {
            throw new Error('The saved password only applies to the saved proxy and username. Enter the password for this proxy.');
        }
        candidate.password = this.load().password;
        return candidate;
    }
    async createRoute(config) {
        if (!CUSTOM_MODES.has(config.mode)) return {proxy: {mode: config.mode}, bridge: null};
        const host = config.host.includes(':') ? '[' + config.host + ']' : config.host;
        const protocol = config.mode === 'socks5' ? 'socks5h' : config.mode;
        const upstream = new URL(protocol + '://' + host + ':' + config.port);
        upstream.username = config.username;
        upstream.password = config.password;
        const {Server} = require('proxy-chain');
        const bridge = new Server({
            host: '127.0.0.1', port: 0,
            prepareRequestFunction: () => ({upstreamProxyUrl: upstream.href}),
        });
        await bridge.listen();
        return {
            bridge,
            proxy: {mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:' + bridge.port, proxyBypassRules: '<local>'},
        };
    }
    async configure(value, persist) {
        const config = this.candidate(value);
        let encryptedPassword;
        if (persist && config.password) {
            if (!this.safeStorage.isEncryptionAvailable() || this.safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
                throw new Error('Secure password storage is unavailable. You can test with a password, or apply without saving one.');
            }
            encryptedPassword = this.safeStorage.encryptString(config.password).toString('base64');
        }
        const {bridge, proxy} = await this.createRoute(config);
        const previous = this.activeProxy;
        try {
            await this.session.setProxy(proxy);
            await this.session.closeAllConnections();
            if (persist) {
                const {password, ...saved} = config;
                this.store.set('networkProxy', {...saved, ...(encryptedPassword ? {encryptedPassword} : {})});
            }
        } catch (error) {
            try {
                if (previous) {
                    await this.session.setProxy(previous);
                    await this.session.closeAllConnections();
                }
            } finally {
                await bridge?.close(true);
            }
            throw error;
        }
        const old = this.bridge;
        this.activeProxy = proxy;
        this.bridge = bridge;
        await old?.close(true);
        return this.read();
    }
    async test(value, session, url = TEST_URL) {
        if (this.testing) throw new Error('A proxy test is already running.');
        this.testing = true;
        let bridge;
        try {
            const config = this.candidate(value);
            const started = Date.now();
            const route = await this.createRoute(config);
            bridge = route.bridge;
            await session.setProxy(route.proxy);
            await session.closeAllConnections();
            const setting = await session.resolveProxy(url);
            const usesProxy = setting.split(';')[0].trim() !== 'DIRECT';
            const signal = AbortSignal.timeout(10000);
            const result = await session.fetch(url, {method: 'HEAD', cache: 'no-store', redirect: 'manual', signal})
                .catch(error => {
                    if (signal.aborted) throw new Error('The test timed out. Check the proxy address and network connection.');
                    const code = error.message.match(/ERR_[A-Z_]+/)?.[0];
                    if (code === 'ERR_TUNNEL_CONNECTION_FAILED')
                        throw new Error('The proxy could not open an HTTPS tunnel. Check the proxy address and credentials.');
                    throw new Error('Could not reach the test endpoint through this connection.' + (code ? ' (' + code + ')' : ''));
                });
            // proxy-chain reports rejected upstream credentials as 597.
            if (result.status === 407 || result.status === 597)
                throw new Error('The proxy rejected authentication. Check the username and password.');
            if (result.status !== 204) throw new Error('The test endpoint returned HTTP ' + result.status + ' instead of 204.');
            return {usesProxy, elapsedMs: Date.now() - started};
        } finally {
            try {
                try { await session.closeAllConnections(); }
                finally { await bridge?.close(true); }
            } finally { this.testing = false; }
        }
    }
    createAgent() {
        const {ProxyAgent} = require('proxy-agent');
        return new ProxyAgent({getProxyForUrl: async url => {
            const result = await this.session.resolveProxy(url.replace(/^ws/, 'http'));
            const first = result.split(';')[0].trim();
            if (first === 'DIRECT') return '';
            const [kind, address] = first.split(/\s+/);
            const scheme = {PROXY: 'http', HTTPS: 'https', SOCKS: 'socks5h', SOCKS5: 'socks5h', SOCKS4: 'socks4'}[kind];
            if (!scheme || !address) throw new Error('Unsupported system proxy configuration.');
            return `${scheme}://${address}`;
        }});
    }
}
module.exports = {validate, ProxySettings};
