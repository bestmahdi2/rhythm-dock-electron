"use strict";

const {randomUUID} = require('node:crypto');
const {validateUrl} = require('./remote-cache');

const SCHEME = 'rhythm-stream';
const streams = new Map();

function register(url) {
    const source = validateUrl(url).href;
    const id = randomUUID();
    streams.set(id, source);
    if (streams.size > 8) streams.delete(streams.keys().next().value);
    return `${SCHEME}://audio/${id}`;
}

async function serve(request, fetchImpl = fetch) {
    const address = new URL(request.url);
    const source = address.hostname === 'audio' && streams.get(address.pathname.slice(1));
    if (!source || !['GET', 'HEAD'].includes(request.method)) return new Response(null, {status:404});

    const headers = {};
    const range = request.headers.get('range');
    if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;
    try {
        let target = validateUrl(source);
        for (let redirects = 0; redirects < 5; redirects++) {
            const response = await fetchImpl(target.href, {
                method:request.method, redirect:'manual', headers, signal:request.signal, credentials:'omit',
            });
            if ([301, 302, 303, 307, 308].includes(response.status)) {
                await response.body?.cancel();
                const location = response.headers.get('location');
                if (!location) break;
                target = validateUrl(new URL(location, target).href);
                continue;
            }

            const type = response.headers.get('content-type') || '';
            if (!response.ok || (type && !/^(?:audio\/|video\/|application\/(?:octet-stream|ogg))/i.test(type))) {
                await response.body?.cancel();
                return new Response(null, {status:502});
            }
            const result = new Headers({'Access-Control-Allow-Origin':'*', 'Cache-Control':'no-store'});
            for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
                const value = response.headers.get(name);
                if (value) result.set(name, value);
            }
            return new Response(response.body, {status:response.status, headers:result});
        }
    } catch { /* Upstream URL expired or stopped responding. */ }
    return new Response(null, {status:502});
}

module.exports = {SCHEME, register, serve};
