'use strict';
// Explicit staging check. Uses synthetic audio and a temporary Chrome profile;
// does not upload music or change the existing root app.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PWA_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.PWA_REMOTE_URL||'https://music.alibadiee.ir/rhythm-phase1/';
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-pwa-https-'));
const executablePath=process.env.PWA_CHROME||path.join(process.env.PROGRAMFILES||'','Google/Chrome/Application/chrome.exe');
let context;
async function launch(){return chromium.launchPersistentContext(path.join(scratch,'profile'),{executablePath,headless:true,viewport:{width:393,height:852},args:['--no-first-run'],acceptDownloads:true});}
async function ready(page){await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>document.getElementById('offline-badge').textContent==='Shell ready offline',null,{timeout:60000});}
(async()=>{
  context=await launch();let page=context.pages()[0];const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await ready(page);
  const scope=await page.evaluate(async()=>(await navigator.serviceWorker.getRegistration()).scope);
  assert.equal(scope,new URL(url).href);
  const sw=await context.request.get(new URL('./sw.js',url).href);
  assert.equal(sw.status(),200);assert.match(sw.headers()['content-type'],/javascript/);
  assert.match(sw.headers()['cache-control'],/no-cache/);
  assert.equal(sw.headers()['service-worker-allowed'],'/rhythm-phase1/');
  assert.equal((await context.request.get(new URL('./not-a-route',url).href)).status(),404);
  const root=await context.request.get(new URL('/',url).href);assert.equal(root.status(),200);
  assert.ok(!(await root.text()).includes('Offline listening lab'),'root site must stay separate');
  const buffer=Buffer.alloc(44+16000*2*2);buffer.write('RIFF');buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(16000,24);buffer.writeUInt32LE(32000,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(buffer.length-44,40);
  for(let i=44;i<buffer.length;i+=2)buffer.writeInt16LE(Math.round(Math.sin((i-44)/2*2*Math.PI*440/16000)*1000),i);
  await page.locator('#import').setInputFiles({name:'https-local-tone.wav',mimeType:'audio/wav',buffer});
  await page.waitForFunction(()=>document.querySelectorAll('#queue li').length===1&&!document.getElementById('import').disabled);
  await context.close();context=await launch();await context.setOffline(true);page=context.pages()[0];await ready(page);
  await page.locator('.track').click();await page.waitForFunction(()=>!document.getElementById('audio').paused&&document.getElementById('audio').currentTime>.1);
  await page.screenshot({path:path.join(scratch,'https-offline.png'),fullPage:true});
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#export').click()]);await download.saveAs(path.join(scratch,'https-evidence.json'));
  const result={url,scope,certificateValidation:'normal Chrome validation; no bypass',browser:context.browser().version(),coldOfflinePlayback:true,rootPreserved:true,serviceWorkerHeaders:sw.headers(),errors};
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(scratch,'summary.json'),JSON.stringify(result,null,2));
  console.log('PASS: public HTTPS/CDN headers, isolated scope, strict 404, original root, browser-close/offline relaunch and real local WAV playback');console.log('Evidence: '+scratch);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await context?.close();});
