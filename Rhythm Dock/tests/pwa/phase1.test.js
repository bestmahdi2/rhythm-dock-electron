'use strict';
// Real Chromium + service worker + OPFS/IDB. No Electron renderer or mocked audio.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {chromium} = require(process.env.PWA_PLAYWRIGHT_MODULE || 'playwright');
const {createServer, BASE} = require('../../scripts/serve-pwa-phase1');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-pwa-phase1-'));
const output = process.env.PWA_TEST_OUTPUT || path.join(scratch, 'results');
fs.mkdirSync(output, {recursive:true});
const chrome = process.env.PWA_CHROME || [
  path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
  path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe')
].find(file => fs.existsSync(file));
function wav(name, seconds, frequency) {
  const rate = 16000, samples = Math.floor(seconds * rate), data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16,16);
  data.writeUInt16LE(1,20); data.writeUInt16LE(1,22); data.writeUInt32LE(rate,24); data.writeUInt32LE(rate * 2,28);
  data.writeUInt16LE(2,32); data.writeUInt16LE(16,34); data.write('data',36); data.writeUInt32LE(samples * 2,40);
  for (let i=0;i<samples;i++) data.writeInt16LE(Math.round(1500 * Math.sin(i * 2 * Math.PI * frequency / rate)),44 + i*2);
  const file = path.join(scratch,name); fs.writeFileSync(file,data); return file;
}
let brokenUpdate = false, requestCount = 0, context;
const errors = [], results = [];
const server = createServer({transform: (name, content) => name === 'sw.js' && brokenUpdate ?
  content.toString().replace("'phase1-v1'", "'phase1-broken'").replace("'./icon-maskable.png'", "'./icon-maskable.png', './absent.js'") : content});
server.on('request', () => {requestCount++;});
const launch = async profile => {
  const browser = await chromium.launchPersistentContext(path.join(scratch, profile), {
    ...(chrome ? {executablePath:chrome} : {}), headless:true, viewport:{width:393,height:852},
    args:['--no-first-run','--disable-background-networking'], acceptDownloads:true
  });
  await browser.addInitScript(() => {
    window.labTestMediaHandlers = {};
    if ('MediaSession' in window) {
      const original = MediaSession.prototype.setActionHandler;
      MediaSession.prototype.setActionHandler = function (action, handler) {
        original.call(this, action, handler); window.labTestMediaHandlers[action] = handler;
      };
    }
  });
  return browser;
};
const until = (page, fn) => page.waitForFunction(fn, null, {timeout:15000});
async function ready(page, url, offline = false) {
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await until(page, () => !document.getElementById('import').disabled);
  await until(page, () => document.getElementById('offline-badge').textContent === 'Shell ready offline');
  assert.equal(await page.evaluate(() => navigator.onLine), !offline);
}
async function imported(page, files, count) {
  await page.locator('#import').setInputFiles(files);
  await until(page, () => !document.getElementById('import').disabled);
  await page.waitForFunction(count => document.querySelectorAll('#queue li').length === count, count);
}
async function readReport(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
  const file = path.join(output, `report-${results.length}.json`); await download.saveAs(file);
  return JSON.parse(fs.readFileSync(file,'utf8'));
}
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}${BASE}`;
  const first = wav('01-local.wav',8,440), second = wav('02-local.wav',2,660);
  context = await launch('opfs-profile');
  let page = context.pages()[0];
  await ready(page,url);
  const browserVersion = context.browser().version();
  const initialRequests = requestCount;
  await imported(page,[first,second],2);
  assert.equal(requestCount,initialRequests,'imports must never upload audio');
  assert.match(await page.locator('#storage').innerText(), /OPFS/);
  assert.equal(await page.locator('#audio').evaluate(audio => audio.paused),true,'imports never autoplay');
  await page.locator('.track').first().click();
  await until(page, () => !document.getElementById('audio').paused && document.getElementById('audio').currentTime > .1);
  await page.evaluate(() => window.labTestMediaHandlers.pause({action:'pause'}));
  await until(page, () => document.getElementById('audio').paused);
  await page.evaluate(() => window.labTestMediaHandlers.play({action:'play'}));
  await until(page, () => !document.getElementById('audio').paused);
  await page.evaluate(() => window.labTestMediaHandlers.seekto({action:'seekto',seekTime:1}));
  await until(page, () => document.getElementById('audio').currentTime>=1);
  await page.evaluate(() => window.labTestMediaHandlers.seekforward({action:'seekforward',seekOffset:1}));
  await until(page, () => document.getElementById('audio').currentTime>=2);
  await page.evaluate(() => window.labTestMediaHandlers.seekbackward({action:'seekbackward',seekOffset:1}));
  await until(page, () => document.getElementById('audio').currentTime<2);
  await page.evaluate(() => window.labTestMediaHandlers.nexttrack({action:'nexttrack'}));
  await until(page, () => document.getElementById('now-heading').textContent==='02-local.wav'&&!document.getElementById('audio').paused);
  await page.evaluate(() => window.labTestMediaHandlers.previoustrack({action:'previoustrack'}));
  await until(page, () => document.getElementById('now-heading').textContent==='01-local.wav'&&!document.getElementById('audio').paused);
  await page.locator('#speed').selectOption('1.5');
  assert.equal(await page.locator('#audio').evaluate(audio => audio.playbackRate),1.5);
  await page.locator('#audio').evaluate(audio => {audio.currentTime=2;});
  await until(page, () => document.getElementById('audio').currentTime >= 2);
  await page.locator('#play').click();
  await until(page, () => document.getElementById('audio').paused);
  await page.waitForFunction(async () => {
    const {LabStorage} = await import('./storage.js'); const store = await new LabStorage().open();
    return (await store.setting('playback',{})).position >= 2;
  });
  const tab = await context.newPage(); await tab.goto(url);
  await tab.waitForFunction(() => document.getElementById('status').textContent.includes('already open'));
  assert.equal(await tab.locator('#import').isDisabled(),true); await tab.close();
  await page.screenshot({path:path.join(output,'mobile-prototype.png'),fullPage:true});
  results.push('OPFS import without upload/autoplay, real WAV playback, seek/speed, software-dispatched Media Session actions, state save and second-tab exclusion');
  await context.close();
  context = await launch('opfs-profile'); await context.setOffline(true); page = context.pages()[0];
  const offlineRequests = requestCount;
  await ready(page,url,true);
  assert.equal(await page.locator('#queue li').count(),2);
  assert.equal(await page.locator('#audio').evaluate(audio => audio.paused),true,'offline restore requires user action');
  await until(page, () => document.getElementById('audio').currentTime >= 2);
  await page.locator('#play').click();
  await until(page, () => !document.getElementById('audio').paused && document.getElementById('audio').currentTime > 2);
  await page.locator('#audio').evaluate(audio => {audio.currentTime=audio.duration-.15;});
  await until(page, () => document.getElementById('now-heading').textContent === '02-local.wav' && !document.getElementById('audio').paused);
  assert.equal(requestCount,offlineRequests,'cold offline shell/audio must make no successful server request');
  const offlineReport = await readReport(page);
  assert.ok(offlineReport.events.some(event => event.kind==='queue-transition' && event.automatic));
  assert.ok(offlineReport.events.some(event => event.kind==='audio-playing'));
  const metrics = JSON.parse(await page.locator('#metrics').textContent());
  for (const action of ['play','pause','nexttrack','previoustrack','seekto','seekforward','seekbackward']) assert.ok(metrics.supportedMediaActions.includes(action),action);
  results.push('Entire browser process closed/reopened offline: shell, OPFS audio, position restore, actual ended-to-next transition and Media Session registration');
  await context.setOffline(false);
  // Missing imported bytes must not leave a false ready row.
  await page.locator('#play').click();
  await page.evaluate(async () => {
    const {LabStorage} = await import('./storage.js'); const store = await new LabStorage().open();
    const track = (await store.list())[0]; await store.removeBytes(track);
  });
  await page.locator('.track').first().click();
  await until(page, () => document.querySelector('.track small').textContent.includes('missing'));
  // Fail a real app import at the byte-writing boundary, after staged metadata.
  await page.evaluate(() => {
    window.originalWriter = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function () {throw new DOMException('Test quota','QuotaExceededError');};
  });
  await imported(page,[first],3);
  assert.match(await page.locator('#queue li').last().innerText(),/failed/);
  await page.evaluate(() => {FileSystemFileHandle.prototype.createWritable = window.originalWriter;});
  // Simulate termination during an import; reopening must remove partial bytes.
  await page.evaluate(async () => {
    const {LabStorage} = await import('./storage.js'); const store = await new LabStorage().open();
    const handle = await store.directory.getFileHandle('interrupted',{create:true}); const writer=await handle.createWritable(); await writer.write(new Uint8Array([1])); await writer.close();
    await store.put('tracks',{id:'interrupted',name:'interrupted.wav',bytes:100,createdAt:Date.now(),backend:'opfs',availability:'importing'});
  });
  await page.reload(); await until(page, () => !document.getElementById('import').disabled);
  assert.match(await page.locator('#queue li').last().innerText(),/failed.*Interrupted import/s);
  assert.equal(await page.evaluate(async () => {
    const root=await navigator.storage.getDirectory(); const dir=await root.getDirectoryHandle('rhythm-phase1-audio');
    try {await dir.getFileHandle('interrupted'); return true;} catch (_) {return false;}
  }),false);
  results.push('Missing bytes, injected quota failure and interrupted-write recovery never claim ready offline');
  brokenUpdate = true;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await until(page, () => document.getElementById('offline-badge').textContent.includes('update failed'));
  assert.equal(await page.evaluate(async () => (await caches.keys()).some(key => key.endsWith('phase1-broken'))),false);
  await context.setOffline(true); await page.reload();
  await until(page, () => document.getElementById('offline-badge').textContent === 'Shell ready offline');
  assert.equal(await page.locator('#queue li').count(),4);
  assert.equal(await page.evaluate(async () => {try {await fetch('./api/unknown'); return true;} catch (_) {return false;}}),false,'API routes must not receive shell HTML');
  results.push('Incomplete shell update rejected; old shell/library survives offline; no arbitrary-route fallback');
  await context.close(); brokenUpdate = false;
  // Real IndexedDB Blob persistence on a browser with OPFS deliberately absent.
  context = await launch('blob-profile');
  await context.addInitScript(() => Object.defineProperty(navigator.storage,'getDirectory',{value:undefined,configurable:true}));
  page = context.pages()[0]; await ready(page,url); await imported(page,[first],1);
  assert.match(await page.locator('#storage').innerText(),/IndexedDB Blob/);
  await context.close();
  context = await launch('blob-profile'); await context.setOffline(true);
  await context.addInitScript(() => Object.defineProperty(navigator.storage,'getDirectory',{value:undefined,configurable:true}));
  page=context.pages()[0]; await ready(page,url,true); await page.locator('.track').click();
  await until(page, () => !document.getElementById('audio').paused && document.getElementById('audio').currentTime>.1);
  results.push('IndexedDB Blob fallback survives full browser close and offline relaunch with real playback');
  await context.close();
  // Optional encoded fixtures created by FFmpeg, never user music.
  const formats = [];
  if (process.env.PWA_AUDIO_FIXTURES) {
    context = await launch('codec-profile'); page=context.pages()[0]; await ready(page,url);
    const fixtures = ['tone.mp3','tone.m4a','tone.aac','tone.flac'].map(name=>path.join(process.env.PWA_AUDIO_FIXTURES,name));
    await imported(page,fixtures,4);
    for (let i=0;i<fixtures.length;i++) {
      await page.locator('.track').nth(i).click();
      await until(page, () => !document.getElementById('audio').paused && document.getElementById('audio').currentTime>.1);
      await page.locator('#audio').evaluate(audio => {audio.currentTime=.7;});
      await until(page, () => document.getElementById('audio').currentTime>.7);
      await page.locator('#play').click(); formats.push({file:path.basename(fixtures[i]),played:true,sought:true});
    }
    await readReport(page); results.push('Real MP3, AAC-LC/M4A, raw AAC and FLAC fixtures played and sought in desktop Chrome');
  }
  let largeLibrary;
  if (process.env.PWA_LARGE_LIBRARY === '1') {
    await context.close(); context=await launch('large-profile'); page=context.pages()[0]; await ready(page,url);
    const file=path.join(scratch,'large-synthetic.wav'), header=fs.readFileSync(first).subarray(0,44), bytes=16*1024*1024;
    header.writeUInt32LE(bytes-8,4); header.writeUInt32LE(bytes-44,40);
    const descriptor=fs.openSync(file,'w'); fs.writeSync(descriptor,header); fs.ftruncateSync(descriptor,bytes); fs.closeSync(descriptor);
    await page.evaluate(() => {
      window.labPeakHeap=0;
      window.labHeapSampler=setInterval(() => {window.labPeakHeap=Math.max(window.labPeakHeap,performance.memory?.usedJSHeapSize||0);},100);
    });
    const started=Date.now(); await page.locator('#import').setInputFiles(Array(64).fill(file));
    await page.waitForFunction(()=>!document.getElementById('import').disabled&&document.querySelectorAll('#queue li').length===64,null,{timeout:120000});
    const report=await readReport(page);
    largeLibrary={bytes:report.tracks.reduce((sum,track)=>sum+track.bytes,0),count:report.tracks.length,elapsedMs:Date.now()-started,
      peakObservedJSHeapBytes:await page.evaluate(()=>{clearInterval(window.labHeapSampler);return window.labPeakHeap;}),
      storage:report.sessions.at(-1).storage};
    assert.equal(largeLibrary.bytes,1024*1024*1024);
    assert.ok(report.tracks.every(track=>track.availability==='ready'));
    await context.close(); context=await launch('large-profile'); await context.setOffline(true); page=context.pages()[0]; await ready(page,url,true);
    assert.equal(await page.locator('#queue li').count(),64); await page.locator('.track').first().click();
    await until(page,()=>!document.getElementById('audio').paused&&document.getElementById('audio').currentTime>.1);
    results.push('Synthetic 1 GiB / 64-file OPFS import survives browser close and offline playback; desktop timings/JS heap recorded');
    // Remove only synthetic imported media through the lab's own storage API.
    // Retain browser profiles/evidence for diagnosis without a recursive delete.
    if (process.env.PWA_KEEP_TEST_PROFILE !== '1') await page.evaluate(async () => {
      const audio=document.getElementById('audio'); audio.pause(); audio.removeAttribute('src'); audio.load();
      const {LabStorage}=await import('./storage.js'); const store=await new LabStorage().open();
      for (const track of await store.list()) await store.remove(track);
    });
  }
  assert.deepEqual(errors,[],'unexpected browser JavaScript errors');
  fs.writeFileSync(path.join(output,'summary.json'),JSON.stringify({at:new Date().toISOString(),browserVersion,results,formats,largeLibrary,physicalPhone:'NOT TESTED',output},null,2));
  for (const result of results) console.log(`PASS: ${result}`);
  console.log(`Evidence: ${output}`);
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async () => {
  await context?.close(); await new Promise(resolve => server.close(resolve));
  // Keep isolated profile/evidence in OS temp for diagnosis; never touch user Chrome.
});
