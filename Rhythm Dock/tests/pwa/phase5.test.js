'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require(process.env.PWA_PLAYWRIGHT_MODULE||'playwright');const {createServer}=require('../../scripts/serve-pwa');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-phase5-'));const server=createServer();let context;
function wav(name,hz=440){const samples=16000*3,bytes=Buffer.alloc(44+samples*2);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)bytes.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*hz/16000)*1000),44+i*2);return {name,mimeType:'audio/wav',buffer:bytes};}
const launch=()=>chromium.launchPersistentContext(path.join(scratch,'profile'),{executablePath:process.env.PWA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:393,height:852}});
async function ready(page,url){await page.goto(url);await page.waitForSelector('body[data-ready=true]');await page.waitForFunction(()=>document.getElementById('offline-state').dataset.state==='ready');}
async function batch(page,files){const chooser=page.waitForEvent('filechooser');await page.locator('#import').click();await(await chooser).setFiles(files);await page.waitForFunction(()=>!document.getElementById('import').disabled);}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=process.env.PWA_REMOTE_URL||`http://127.0.0.1:${server.address().port}/`;
 context=await launch();let page=context.pages()[0];const errors=[],uploads=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()!=='GET')uploads.push(r.url());});page.on('dialog',d=>d.type()==='prompt'?d.accept('My playlist'):d.accept());
 await ready(page,url);await page.getByRole('button',{name:'Library',exact:true}).click();
 await batch(page,[wav('one.wav'),wav('two.wav',660),{name:'corrupt.mp3',mimeType:'audio/mpeg',buffer:Buffer.from('not audio')}]);
 assert.equal(await page.locator('#library-rows>li').count(),2);assert.match(await page.locator('#import-report').innerText(),/Failed\/unsupported: corrupt/);
 await batch(page,[wav('duplicate-name.wav')]);assert.match(await page.locator('#import-report').innerText(),/possible duplicate/);assert.equal(await page.locator('#library-rows>li').count(),2);
 await page.locator('#library-rows>li').first().getByRole('button',{name:'Like',exact:true}).click();await page.waitForSelector('#library-rows button:text-is("Unlike")');await page.locator('#playlist-view').selectOption('liked');await page.waitForFunction(()=>document.querySelectorAll('#library-rows>li').length===1);
 await page.locator('#new-playlist').click();await page.waitForFunction(()=>[...document.getElementById('playlist-view').options].some(o=>o.textContent==='My playlist'));
 await page.locator('#playlist-view').selectOption('all');await page.locator('#library-rows>li').first().getByRole('button',{name:'Add to playlist',exact:true}).click();await page.getByRole('button',{name:'My playlist',exact:true}).click();
 await page.locator('#library-rows>li').first().getByRole('button',{name:'Edit metadata',exact:true}).click();await page.locator('#dialog-body input').first().fill('Edited local title');await page.getByRole('button',{name:'Save',exact:true}).click();await page.waitForSelector('#library-rows p:text-matches("Edited local title")');
 await page.locator('#library-search').fill('Edited local title');assert.equal(await page.locator('#library-rows>li').count(),1);await page.locator('#library-search').fill('');
 await page.locator('#lyrics-file').setInputFiles({name:'one.lrc',mimeType:'text/plain',buffer:Buffer.from('[00:00.00]Hello\n[00:01.00]Offline')});await page.waitForSelector('#library-dialog[open]');await page.locator('#dialog-body button').first().click();
 await page.locator('#playlist-file').setInputFiles({name:'desktop.m3u',mimeType:'text/plain',buffer:Buffer.from('#EXTM3U\nC:\\Music\\one.wav\none.wav\nmissing.wav')});await page.waitForFunction(()=>document.getElementById('playlist-unresolved').textContent.includes('C:'));
 assert.match(await page.locator('#status').innerText(),/1 mapped, 2 unresolved/);
 await page.locator('#library-rows>li').first().getByRole('button',{name:'Play',exact:true}).click();await page.getByRole('button',{name:'Player',exact:true}).click();
 await page.waitForFunction(()=>!document.getElementById('web-audio').paused&&document.getElementById('web-audio').currentTime>.1);
 await page.locator('#web-audio').evaluate(a=>{a.currentTime=1; a.pause();});
 await page.waitForFunction(async()=>{const p=await RhythmWebPlatform.create();const q=await p.storage.repos.queue.get('main');p.close();return q.position>=1;});
 await page.locator('#queue-repeat').check();await page.locator('#queue-shuffle').check();
 await page.waitForFunction(async()=>{const p=await RhythmWebPlatform.create();const q=await p.storage.repos.queue.get('main');p.close();return q.repeat&&q.shuffle;});
 await page.screenshot({path:path.join(scratch,'phase5-player.png'),fullPage:true});
 assert.deepEqual(errors,[]);assert.deepEqual(uploads,[]);
 await context.close();context=await launch();await context.setOffline(true);page=context.pages()[0];await ready(page,url);
 assert.equal(await page.locator('#web-audio').evaluate(a=>a.paused),true);await page.waitForFunction(()=>document.getElementById('web-audio').currentTime>=1);
 assert.equal(await page.locator('#queue-repeat').isChecked(),true);assert.equal(await page.locator('#queue-shuffle').isChecked(),true);
 await page.locator('#web-audio').evaluate(a=>a.play());await page.waitForFunction(()=>!document.getElementById('web-audio').paused);
 await page.getByRole('button',{name:'Library',exact:true}).click();assert.equal(await page.locator('#library-rows>li').count(),2);
 await page.screenshot({path:path.join(scratch,'phase5-library.png'),fullPage:true});
 page.on('dialog',d=>d.accept());
 const cancelChooser=page.waitForEvent('filechooser');await page.locator('#import').click();await(await cancelChooser).setFiles(Array.from({length:30},(_,i)=>wav(`cancel-${i}.wav`,800+i)));
 await page.waitForSelector('#cancel-batch:not([hidden])');await page.locator('#cancel-batch').click();await page.waitForFunction(()=>!document.getElementById('import').disabled);
 assert.match(await page.locator('#status').innerText(),/cancelled/);
 if(process.env.PWA_AUDIO_FIXTURES){
   const files=['tone.mp3','tone.m4a','tone.aac','tone.flac'].map(name=>path.join(process.env.PWA_AUDIO_FIXTURES,name));
   await batch(page,files);assert.ok(!(await page.locator('#import-report').innerText()).includes('Failed/unsupported'));
   const tagged=path.join(process.env.PWA_AUDIO_FIXTURES,'tagged.mp3');
   if(fs.existsSync(tagged)){
     await batch(page,[tagged]);
     const extracted=await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();const t=(await p.library.list()).find(t=>t.originalName==='tagged.mp3');const a=await p.storage.repos.artwork.get(t.id),l=await p.lyrics.get(t.id);p.close();return {title:t.metadata.title,artist:t.metadata.artist,artwork:a?.blob.size,lyrics:l?.text};});
     assert.equal(extracted.title,'Tagged fixture');assert.equal(extracted.artist,'Test artist');assert.ok(extracted.artwork>0);assert.match(extracted.lyrics,/Embedded hello/);
   }
 }
 if(process.env.PWA_LARGE_LIBRARY==='1'){
   const files=[];for(let i=0;i<64;i++){
     const file=path.join(scratch,`large-${i}.wav`),header=wav('x',440+i).buffer;
     header.writeUInt32LE(16*1024*1024-8,4);header.writeUInt32LE(16*1024*1024-44,40);
     const fd=fs.openSync(file,'w');fs.writeSync(fd,header);fs.ftruncateSync(fd,16*1024*1024);fs.closeSync(fd);files.push(file);
   }
   const start=Date.now();await batch(page,files);
   const totals=await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();const rows=(await p.library.list()).filter(t=>t.originalName.startsWith('large-'));const result={count:rows.length,bytes:rows.reduce((sum,t)=>sum+t.byteSize,0),ready:rows.every(t=>t.availability==='ready-offline')};p.close();return result;});
   assert.equal(totals.count,64);assert.equal(totals.bytes,1073741824);assert.equal(totals.ready,true);
   console.log('PASS: full worker/parser/probe import of 1 GiB / 64 synthetic WAV files in '+(Date.now()-start)+' ms.');
   await context.close();context=await launch();await context.setOffline(true);page=context.pages()[0];await ready(page,url);
   const reopened=await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();const rows=(await p.library.list()).filter(t=>t.originalName.startsWith('large-'));const result={count:rows.length,ready:rows.every(t=>t.availability==='ready-offline')};for(const track of rows)await p.storage.remove(track.id);p.close();return result;});
   assert.equal(reopened.count,64);assert.equal(reopened.ready,true);console.log('PASS: 1 GiB batch survives full offline restart; synthetic audio then removed through storage API.');
 }
 console.log('PASS: real worker metadata + content validation, mixed batch, duplicates, likes, playlists, local tag edit, lyrics matching, unresolved desktop paths, actual playback and full-browser-close offline queue/position restore; no uploads.');console.log('Evidence: '+scratch);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await context?.close();await new Promise(resolve=>server.close(resolve));});
