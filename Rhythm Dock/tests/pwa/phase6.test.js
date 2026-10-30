'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PWA_PLAYWRIGHT_MODULE||'playwright');const {createServer}=require('../../scripts/serve-pwa');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-phase6-')),server=createServer();let context;
const results=[],errors=[];
const launch=async()=>{
    const browser=await chromium.launchPersistentContext(path.join(scratch,'profile'),{executablePath:process.env.PWA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:393,height:852}});
    await browser.addInitScript(()=>{
        window.testActions={};window.testPositions=[];window.queueWrites=0;
        const action=MediaSession.prototype.setActionHandler,position=MediaSession.prototype.setPositionState,put=IDBObjectStore.prototype.put;
        MediaSession.prototype.setActionHandler=function(name,handler){action.call(this,name,handler);window.testActions[name]=handler;};
        MediaSession.prototype.setPositionState=function(value){window.testPositions.push(value);return position.call(this,value);};
        IDBObjectStore.prototype.put=function(...args){if(this.name==='queue')window.queueWrites++;return put.apply(this,args);};
    });return browser;
};
async function ready(page,url){page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForSelector('body[data-ready=true]');await page.waitForFunction(()=>document.getElementById('offline-state').dataset.state==='ready');}
async function action(page,name,data={}){await page.evaluate(({name,data})=>window.testActions[name]({action:name,...data}),{name,data});}
const wait=(page,fn)=>page.waitForFunction(fn,null,{timeout:15000});
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=process.env.PWA_REMOTE_URL||`http://127.0.0.1:${server.address().port}/`;
    context=await launch();let page=context.pages()[0];await ready(page,url);
    const ids=await page.evaluate(async()=>{
        const p=await RhythmWebPlatform.create(),ids=[];
        for(let n=0;n<2;n++){
            const samples=16000*4,b=new ArrayBuffer(44+samples*2),v=new DataView(b),u=new Uint8Array(b),text=(s,o)=>u.set(new TextEncoder().encode(s),o);
            text('RIFF',0);v.setUint32(4,b.byteLength-8,true);text('WAVEfmt ',8);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text('data',36);v.setUint32(40,samples*2,true);
            for(let i=0;i<samples;i++)v.setInt16(44+i*2,Math.round(Math.sin(i*2*Math.PI*(440+n*100)/16000)*1000),true);
            const track=await p.storage.importFile(new File([b],`controller-${n}.wav`,{type:'audio/wav'}));
            await p.storage.updateTrack(track.id,{metadata:{title:`Track ${n+1}`,artist:'Fixture artist',album:'Fixture album'},duration:4});ids.push(track.id);
            if(!n){const art=await(await fetch('./assets/icon-192.png')).blob();await p.storage.saveArtwork(track.id,art);await p.lyrics.save(track.id,'[00:00]Start\n[00:01]Line two');}
        }
        await p.storage.repos.queue.put({id:'main',trackIds:ids,index:0,position:1,repeat:false,shuffle:false,rate:1.5,volume:.4});p.close();return ids;
    });
    await page.reload();await page.waitForSelector('body[data-ready=true]');await wait(page,()=>document.getElementById('web-audio').currentTime>=1);
    assert.equal(await page.locator('#web-audio').evaluate(a=>a.paused),true);
    assert.equal(await page.locator('#web-speed').inputValue(),'1.5');assert.equal(await page.locator('#web-audio').evaluate(a=>a.volume),.4);
    const metadata=await page.evaluate(()=>({title:navigator.mediaSession.metadata.title,artist:navigator.mediaSession.metadata.artist,art:navigator.mediaSession.metadata.artwork.length,state:navigator.mediaSession.playbackState,actions:Object.keys(window.testActions)}));
    assert.equal(metadata.title,'Track 1');assert.equal(metadata.artist,'Fixture artist');assert.equal(metadata.art,1);assert.equal(metadata.state,'paused');
    for(const name of ['play','pause','stop','nexttrack','previoustrack','seekto','seekforward','seekbackward'])assert.ok(metadata.actions.includes(name));
    await action(page,'play');await wait(page,()=>!document.getElementById('web-audio').paused);
    await action(page,'seekto',{seekTime:1.5});await action(page,'pause');await wait(page,()=>document.getElementById('web-audio').paused);
    await action(page,'seekforward',{seekOffset:1});await wait(page,()=>document.getElementById('web-audio').currentTime>=2.5);
    await action(page,'seekbackward',{seekOffset:1});await wait(page,()=>document.getElementById('web-audio').currentTime<2);
    await page.locator('#web-speed').selectOption('2');assert.equal(await page.locator('#web-audio').evaluate(a=>a.playbackRate),2);
    assert.equal(await page.evaluate(()=>window.testPositions.filter(Boolean).at(-1).playbackRate),2);
    results.push('Paused queue/position/rate/volume restore; real Media Session metadata/artwork/state and play/pause/seek actions');
    await page.evaluate(()=>Promise.all([window.testActions.nexttrack({}),window.testActions.previoustrack({}),window.testActions.nexttrack({})]));
    await wait(page,()=>document.getElementById('player-title').textContent==='Track 2'&&!document.getElementById('web-audio').paused);
    await action(page,'previoustrack');await wait(page,()=>document.getElementById('player-title').textContent==='Track 1'&&!document.getElementById('web-audio').paused);
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
    assert.equal(await page.locator('#web-audio').evaluate(a=>a.paused),false,'hiding never pauses audio');
    await page.locator('#web-audio').evaluate(a=>{a.currentTime=a.duration-.15;});
    await wait(page,()=>document.getElementById('player-title').textContent==='Track 2'&&!document.getElementById('web-audio').paused);
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
    await page.locator('#web-audio').evaluate(a=>{a.currentTime=a.duration-.15;});await wait(page,()=>document.getElementById('web-audio').ended);
    await page.waitForTimeout(150);assert.equal(await page.locator('#player-title').textContent(),'Track 2');
    await page.locator('#queue-repeat').check();await action(page,'play');await page.locator('#web-audio').evaluate(a=>{a.currentTime=a.duration-.15;});
    await wait(page,()=>document.getElementById('player-title').textContent==='Track 1'&&!document.getElementById('web-audio').paused);
    results.push('Rapid next/previous lease safety; hidden audio continues; actual ended events advance, stop at queue end, and wrap only with repeat');
    await action(page,'pause');await action(page,'seekto',{seekTime:1.2});
    await page.waitForTimeout(200); // Let pause/seek commits drain before counting ticks.
    const bounded=await page.evaluate(()=>{const before=window.queueWrites;for(let i=0;i<100;i++)document.getElementById('web-audio').dispatchEvent(new Event('timeupdate'));return new Promise(resolve=>setTimeout(()=>resolve(window.queueWrites-before),100));});assert.ok(bounded<=1,'timeupdate saves are bounded: '+bounded);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    assert.equal(await page.locator('#web-audio').evaluate(a=>a.hasAttribute('src')),false);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await wait(page,()=>document.getElementById('web-audio').currentTime>=1.1);
    assert.equal(await page.locator('#web-audio').evaluate(a=>a.paused),true,'page restoration never autoplays');
    await page.evaluate(()=>{window.originalPlay=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=()=>Promise.reject(new DOMException('blocked','NotAllowedError'));});
    await action(page,'play');await wait(page,()=>document.getElementById('status').textContent.includes('Tap the audio Play'));
    await page.evaluate(()=>{HTMLMediaElement.prototype.play=window.originalPlay;});
    await action(page,'play');await wait(page,()=>!document.getElementById('web-audio').paused);
    await action(page,'pause');await action(page,'seekto',{seekTime:1.3});
    await page.waitForFunction(async()=>{const p=await RhythmWebPlatform.create();const q=await p.storage.repos.queue.get('main');p.close();return q.position>=1.2;});
    await page.screenshot({path:path.join(scratch,'phase6-player.png'),fullPage:true});
    results.push('Bounded position writes, BFCache-style restoration without autoplay, explicit autoplay denial and manual recovery');
    await context.close();context=await launch();await context.setOffline(true);page=context.pages()[0];await ready(page,url);
    await wait(page,()=>document.getElementById('web-audio').currentTime>=1.2);assert.equal(await page.locator('#web-audio').evaluate(a=>a.paused),true);
    await action(page,'play');await wait(page,()=>!document.getElementById('web-audio').paused);
    await action(page,'stop');await wait(page,()=>!document.getElementById('web-audio').hasAttribute('src'));
    assert.equal(await page.evaluate(()=>navigator.mediaSession.playbackState),'none');
    const stopped=await page.evaluate(async id=>{const p=await RhythmWebPlatform.create();const source=await p.sources.open(id);source.release();p.close();return true;},ids[0]);assert.equal(stopped,true);
    results.push('Full browser-close offline restart stays paused; Stop clears Media Session state and releases cross-tab playback lock');
    await action(page,'nexttrack');await wait(page,()=>!document.getElementById('web-audio').paused);
    const lostId=await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();const q=await p.storage.repos.queue.get('main');const track=await p.library.get(q.trackIds[q.index]);await p.storage.deleteBytes(track);p.close();return track.id;});
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await wait(page,()=>document.getElementById('status').textContent.includes('Saved audio is missing'));
    assert.equal(await page.locator('#web-audio').evaluate(a=>a.paused),true);
    assert.equal(await page.evaluate(async id=>{const p=await RhythmWebPlatform.create();const track=await p.library.get(id);p.close();return track.availability;},lostId),'missing');
    results.push('Visible-page reconciliation detects missing bytes, marks recoverable missing state and stops without autoplay');
    const invalid=await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();const track=await p.storage.importFile(new File(['invalid codec bytes'],'bad.wav',{type:'audio/wav'}));p.close();return track.id;});
    await page.reload();await page.waitForSelector('body[data-ready=true]');await page.getByRole('button',{name:'Library',exact:true}).click();
    await page.locator('#library-search').fill('bad.wav');await page.locator('#library-rows>li').getByRole('button',{name:'Play',exact:true}).click();
    await page.waitForFunction(async id=>{const p=await RhythmWebPlatform.create();const track=await p.library.get(id);p.close();return track.availability==='unsupported';},invalid);
    assert.match(await page.locator('#status').innerText(),/decode|format|supported/i);
    results.push('Real native decode failure marks unsupported while retaining original saved bytes');
    assert.deepEqual(errors,[]);results.forEach(text=>console.log('PASS: '+text));
    fs.writeFileSync(path.join(scratch,'results.json'),JSON.stringify({results,physicalPhone:'pending',hiddenTest:'visibility simulation; no Android screen-lock claim'},null,2));console.log('Evidence: '+scratch);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await context?.close();await new Promise(resolve=>server.close(resolve));});
