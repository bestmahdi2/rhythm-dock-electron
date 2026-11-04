'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PWA_PLAYWRIGHT_MODULE||'playwright');
const {createServer}=require('../../scripts/serve-pwa');
const server=createServer(),scratch=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-phase4-'));let context;
const results=[];
const launch=name=>chromium.launchPersistentContext(path.join(scratch,name),{executablePath:process.env.PWA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:393,height:852}});
async function ready(page,url){await page.goto(url);await page.waitForSelector('body[data-ready=true]');await page.waitForFunction(()=>document.getElementById('offline-state').dataset.state==='ready');}
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=`http://127.0.0.1:${server.address().port}/`;
    context=await launch('storage');let page=context.pages()[0];await ready(page,url);
    const seed=await page.evaluate(async()=>{
        const store=await new RhythmWebStorage.WebLibrary().open();
        const track=await store.importFile(new File([new Uint8Array(8192)],'<img src=x>.wav',{type:'audio/wav'}));
        if(track.availability!=='ready-offline')throw new Error('Not ready');
        await store.repos.playlists.put({id:'list',trackIds:[track.id]});await store.repos.queue.put({id:'main',trackIds:[track.id]});
        await store.repos.lyrics.put({id:track.id,text:'[00:01]Hello'});await store.saveArtwork(track.id,new Blob([new Uint8Array(128)]));
        const lease=await store.source(track.id);const bytes=await(await store.bytes(track)).arrayBuffer();
        window.ownedStore=store;window.ownedLease=lease;
        return {track,bytes:bytes.byteLength,usage:await store.estimate()};
    });
    assert.equal(seed.bytes,8192);assert.equal(seed.usage.artworkBytes,128);assert.equal(seed.track.backend,'opfs');
    const second=await context.newPage();await ready(second,url);
    const conflicts=await second.evaluate(async id=>{
        const store=await new RhythmWebStorage.WebLibrary().open();const out=[];
        for(const op of [()=>store.source(id),()=>store.remove(id)])try{await op();out.push('unexpected');}catch(e){out.push(e.message);}
        store.close();return out;
    },seed.track.id);
    assert.ok(conflicts.every(message=>!message.includes('unexpected')));await second.close();
    await page.evaluate(()=>{window.ownedLease.release();window.ownedStore.close();});
    await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#storage-refresh').click();
    await page.waitForFunction(()=>document.getElementById('storage-tracks').textContent.includes('<img src=x>'));
    assert.equal(await page.locator('#storage-tracks img').count(),0);
    await page.screenshot({path:path.join(scratch,'storage-manager.png'),fullPage:true});
    results.push('Real OPFS byte validation, source lease, repositories/artwork, safe text rendering and cross-tab playback/deletion exclusion');
    await context.close();context=await launch('storage');await context.setOffline(true);page=context.pages()[0];await ready(page,url);
    const reopened=await page.evaluate(async id=>{
        const store=await new RhythmWebStorage.WebLibrary().open();const lease=await store.source(id);const bytes=await(await store.bytes(await store.get('tracks',id))).arrayBuffer();lease.release();
        const lyrics=await store.repos.lyrics.get(id);await store.remove(id);
        const state={bytes:bytes.byteLength,lyrics:lyrics.text,tracks:await store.all('tracks'),playlist:await store.repos.playlists.get('list'),queue:await store.repos.queue.get('main'),art:await store.all('artwork')};store.close();return state;
    },seed.track.id);
    assert.equal(reopened.bytes,8192);assert.equal(reopened.lyrics,'[00:01]Hello');assert.equal(reopened.tracks.length,0);
    assert.deepEqual(reopened.playlist.trackIds,[]);assert.deepEqual(reopened.queue.trackIds,[]);assert.equal(reopened.art.length,0);
    results.push('Entire browser-close offline reopen preserves audio/lyrics; deletion cleans playlist/queue references and related artwork');
    await context.setOffline(false);
    const failures=await page.evaluate(async()=>{
        const store=await new RhythmWebStorage.WebLibrary().open();const original=FileSystemFileHandle.prototype.createWritable;
        FileSystemFileHandle.prototype.createWritable=async()=>{throw new DOMException('Injected disk full','QuotaExceededError');};
        let quota;try{await store.importFile(new File(['test'],'quota.wav'));}catch(e){quota=e.name;}finally{FileSystemFileHandle.prototype.createWritable=original;}
        const abort=new AbortController();let cancelled;
        try{await store.importFile(new File([new Uint8Array(100000)],'cancel.wav'),{signal:abort.signal,onProgress:()=>abort.abort()});}catch(e){cancelled=e.name;}
        const tracks=await store.all('tracks');
        const good=await store.importFile(new File(['good'],'missing.wav'));await store.deleteBytes(good);
        const interrupted={...good,id:'partial',storageKey:'partial',availability:'importing'};await store.put('tracks',interrupted);
        await store.put('importJobs',{id:'partial',status:'writing'});
        const handle=await store.directory.getFileHandle('partial',{create:true});const writer=await handle.createWritable();await writer.write('partial');await writer.close();
        const orphan=await store.directory.getFileHandle('orphan',{create:true});const ow=await orphan.createWritable();await ow.write('orphan');await ow.close();
        await store.recover();let orphanExists=true;try{await store.directory.getFileHandle('orphan');}catch(_){orphanExists=false;}
        let blobRejected=false;try{await store.repos.queue.put({id:'bad',trackIds:['blob:transient']});}catch(_){blobRejected=true;}
        let artworkRejected=false;try{await store.saveArtwork('huge',new Blob([new Uint8Array(3*1024*1024)]));}catch(_){artworkRejected=true;}
        const result={quota,cancelled,failed:tracks.map(t=>t.availability),missing:(await store.get('tracks',good.id)).availability,
            partial:(await store.get('tracks','partial')).availability,job:(await store.get('importJobs','partial')).status,orphanExists,blobRejected,artworkRejected};store.close();return result;
    });
    assert.equal(failures.quota,'QuotaExceededError');assert.equal(failures.cancelled,'AbortError');assert.ok(failures.failed.every(state=>state==='failed'));
    assert.equal(failures.missing,'missing');assert.equal(failures.partial,'failed');assert.equal(failures.job,'failed');
    assert.equal(failures.orphanExists,false);assert.equal(failures.blobRejected,true);assert.equal(failures.artworkRejected,true);
    results.push('Injected quota/abort failures, interrupted jobs, missing bytes, orphan recovery, Blob-URL rejection and artwork limits');
    await context.close();context=await launch('fallback');
    await context.addInitScript(()=>Object.defineProperty(navigator.storage,'getDirectory',{value:undefined}));
    page=context.pages()[0];await ready(page,url);
    const fallbackId=await page.evaluate(async()=>{const store=await new RhythmWebStorage.WebLibrary().open();const track=await store.importFile(new File(['fallback'],'fallback.wav'));if(track.backend!=='indexeddb')throw new Error('Wrong backend');store.close();return track.id;});
    await context.close();context=await launch('fallback');await context.addInitScript(()=>Object.defineProperty(navigator.storage,'getDirectory',{value:undefined}));await context.setOffline(true);page=context.pages()[0];await ready(page,url);
    assert.equal(await page.evaluate(async id=>{const store=await new RhythmWebStorage.WebLibrary().open();const lease=await store.source(id);const text=await(await store.bytes(await store.get('tracks',id))).text();lease.release();store.close();return text;},fallbackId),'fallback');
    results.push('IndexedDB Blob fallback survives full browser-close/offline reopening without OPFS');
    await context.close();context=await launch('migration');page=context.pages()[0];await page.goto(url+'assets/icon.svg');
    await page.evaluate(async()=>{
        const req=indexedDB.open('rhythm-web-library',1);req.onupgradeneeded=()=>req.result.createObjectStore('tracks',{keyPath:'id'});
        const db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
        const tx=db.transaction('tracks','readwrite');tx.objectStore('tracks').put({id:'legacy',availability:'ready',backend:'indexeddb',storageKey:'legacy',byteSize:4,createdAt:1});
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await ready(page,url);
    const migration=await page.evaluate(async()=>{const store=await new RhythmWebStorage.WebLibrary().open();const row=await store.get('tracks','legacy');const version=store.db.version;store.close();return {row,version};});
    assert.equal(migration.version,2);assert.equal(migration.row.id,'legacy');assert.equal(migration.row.availability,'missing');assert.equal(migration.row.createdAt,1);
    results.push('v1→v2 transactional upgrade preserves track identity and reconciles missing legacy bytes');
    const rollback=await page.evaluate(async()=>{
        // Real IndexedDB upgrade abort: no version bump, deletion or partial row.
        const open=indexedDB.open('rhythm-web-library',3);
        open.onupgradeneeded=()=>{open.transaction.objectStore('tracks').delete('legacy');open.transaction.abort();};
        await new Promise(resolve=>{open.onerror=resolve;});
        const store=await new RhythmWebStorage.WebLibrary().open();const row=await store.get('tracks','legacy');const version=store.db.version;store.close();return {exists:Boolean(row),version};
    });
    assert.equal(rollback.exists,true);assert.equal(rollback.version,2);
    results.push('Aborted schema upgrade rolls back record changes and version atomically');
    const coordination=await page.evaluate(async()=>{
        const store=await new RhythmWebStorage.WebLibrary().open();let resume,entered;
        const gate=new Promise(resolve=>{resume=resolve;}),started=new Promise(resolve=>{entered=resolve;});
        const file={name:'slow.wav',type:'audio/wav',size:4,stream:()=>new ReadableStream({async start(controller){entered();await gate;controller.enqueue(new Uint8Array(4));controller.close();}})};
        const imported=store.importFile(file);await started;
        let recovered=false;const recovery=store.recover().then(()=>{recovered=true;});
        await new Promise(resolve=>setTimeout(resolve,50));const recoveryWaited=!recovered;
        resume();const track=await imported;await recovery;
        const state=(await store.get('tracks',track.id)).availability;
        const original=navigator.storage.estimate;
        Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({usage:99,quota:100})});
        let margin=false;try{await store.importFile(new File(['x'],'no-space.wav'));}catch(e){margin=e.name==='QuotaExceededError';}
        Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:original});
        Object.defineProperty(navigator,'locks',{configurable:true,value:undefined});
        let noLocks=false;try{await store.repos.settings.put({id:'x',value:true});}catch(e){noLocks=e.message.includes('Web Locks');}
        delete navigator.locks;store.close();return {recoveryWaited,state,margin,noLocks};
    });
    assert.equal(coordination.recoveryWaited,true);assert.equal(coordination.state,'ready-offline');assert.equal(coordination.margin,true);assert.equal(coordination.noLocks,true);
    results.push('Recovery waits for active writes, quota safety margin enforced, unsafe mutations rejected without Web Locks');
    for(const result of results)console.log('PASS: '+result);
    fs.writeFileSync(path.join(scratch,'results.json'),JSON.stringify({results,phone:'pending'},null,2));console.log('Evidence: '+scratch);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await context?.close();await new Promise(resolve=>server.close(resolve));});
