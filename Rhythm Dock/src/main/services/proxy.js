'use strict';

function validate(value = {}) {
    const mode = value.mode || 'system';
    if (!['system', 'direct', 'http', 'socks5'].includes(mode)) throw new Error('Choose a valid proxy type.');
    if (mode === 'system' || mode === 'direct') return {mode};
    const host = String(value.host || '').trim().replace(/^\[|\]$/g, '');
    const port = Number(value.port);
    if (!host || /[\s/@?#\\]/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('Enter a proxy hostname and port (1–65535).');
    const url = new URL(`${mode}://${host.includes(':') ? `[${host}]` : host}:${port}`);
    if (url.hostname.replace(/^\[|\]$/g, '') !== host.toLowerCase()) throw new Error('Enter a valid proxy hostname.');
    return {mode, host, port, username: String(value.username || ''), password: String(value.password || '')};
}

class ProxySettings {
    constructor({session, store, safeStorage}) {
        Object.assign(this, {session, store, safeStorage});
        this.bridge = null;
        this.queue = Promise.resolve();
    }
    read() {
        const saved = this.store.get('networkProxy', {mode: 'system'});
        return {...saved, password: '', hasPassword: Boolean(saved.encryptedPassword), encryptedPassword: undefined};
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
    async configure(value, persist) {
        if (value.keepPassword) value = {...value, password: this.load().password};
        const config = validate(value);
        let encryptedPassword;
        if (persist && config.password) {
            if (!this.safeStorage.isEncryptionAvailable()) throw new Error('Secure password storage is unavailable on this computer.');
            encryptedPassword = this.safeStorage.encryptString(config.password).toString('base64');
        }
        let bridge = null;
        let proxyConfig = {mode: config.mode};
        if (['http', 'socks5'].includes(config.mode)) {
            const upstream = new URL(`${config.mode}://${config.host.includes(':') ? `[${config.host}]` : config.host}:${config.port}`);
            upstream.username = config.username;
            upstream.password = config.password;
            const {Server} = require('proxy-chain');
            bridge = new Server({host: '127.0.0.1', port: 0, prepareRequestFunction: () => ({upstreamProxyUrl: upstream.href})});
            await bridge.listen();
            proxyConfig = {mode: 'fixed_servers', proxyRules: `http://127.0.0.1:${bridge.port}`, proxyBypassRules: '<local>'};
        }
        try {
            await this.session.setProxy(proxyConfig);
            await this.session.closeAllConnections();
        } catch (error) {
            await bridge?.close(true);
            throw error;
        }
        const old = this.bridge;
        this.bridge = bridge;
        await old?.close(true);
        if (persist) {
            const {password, ...saved} = config;
            this.store.set('networkProxy', {...saved, ...(encryptedPassword ? {encryptedPassword} : {})});
        }
        return this.read();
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
