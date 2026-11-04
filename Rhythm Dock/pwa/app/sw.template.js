'use strict';
const VERSION='__SHELL_VERSION__';
const ENTRIES=__SHELL_ENTRIES__;
const SCOPE=self.registration.scope;
const PREFIX=`rhythm-web-shell:${new URL(SCOPE).pathname}:`;
const CACHE=PREFIX+VERSION;
const urlFor=name=>new URL(name,SCOPE).href;
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
self.addEventListener('install',event=>event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    try{
        for(const [name,expected]of Object.entries(ENTRIES)){
            const response=await fetch(new Request(urlFor(name),{cache:'reload',credentials:'same-origin'}));
            if(!response.ok||response.redirected)throw new Error('Shell request failed: '+name);
            const bytes=await response.clone().arrayBuffer();
            if(await digest(bytes)!==expected)throw new Error('Shell integrity mismatch: '+name);
            const type=response.headers.get('content-type')||'';
            if((name.endsWith('.js')&&!/javascript/.test(type))||(name.endsWith('.css')&&!/text\/css/.test(type))||
                (name.endsWith('.html')&&!/text\/html/.test(type)))throw new Error('Incorrect shell MIME: '+name);
            await cache.put(urlFor(name),response);
        }
    }catch(error){await caches.delete(CACHE);throw error;}
    // Wait naturally: never skipWaiting/reload into an active import/playback tab.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
    await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
    const request=event.request,url=new URL(request.url),base=new URL(SCOPE);
    if(request.method!=='GET'||url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return;
    const relative=url.pathname.slice(base.pathname.length);
    // Only three declared application routes. API/audio/unknown paths never get
    // an HTML fallback, even when requested as navigations.
    const route=request.mode==='navigate'&&['','index.html','player','library','settings'].includes(relative);
    const name=route?'index.html':relative;
    if(!Object.hasOwn(ENTRIES,name))return;
    event.respondWith((async()=>{
        const cached=await(await caches.open(CACHE)).match(urlFor(name));
        return cached||fetch(request);
    })());
});
self.addEventListener('message',event=>{
    if(event.data?.type!=='SHELL_STATUS'||!event.ports[0])return;
    event.waitUntil((async()=>{
        const cache=await caches.open(CACHE);
        const complete=(await Promise.all(Object.keys(ENTRIES).map(name=>cache.match(urlFor(name))))).every(Boolean);
        event.ports[0].postMessage({version:VERSION,complete,assets:Object.keys(ENTRIES).length});
    })());
});
