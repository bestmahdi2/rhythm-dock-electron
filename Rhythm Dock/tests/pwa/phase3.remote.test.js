'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PWA_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.PWA_REMOTE_URL||'https://music.alibadiee.ir/rhythm-web/';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-phase3-https-'));let context;
const launch=()=>chromium.launchPersistentContext(profile,{executablePath:process.env.PWA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:393,height:852}});
async function ready(page,target){await page.goto(target,{timeout:60000});await page.waitForFunction(()=>document.getElementById('offline-state').dataset.state==='ready',null,{timeout:60000});}
(async()=>{
    context=await launch();let page=context.pages()[0];await ready(page,url);
    const manifest=await context.request.get(url+'manifest.webmanifest');assert.match(manifest.headers()['content-type'],/manifest\+json/);
    const worker=await context.request.get(url+'sw.js');assert.match(worker.headers()['content-type'],/javascript/);assert.match(worker.headers()['cache-control'],/no-cache/);
    assert.equal(worker.headers()['service-worker-allowed'],new URL(url).pathname);
    assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistration()).scope),url);
    for(const route of ['player','library','settings']){await ready(page,url+route);assert.equal(await page.locator('#'+route).isVisible(),true);}
    assert.equal((await context.request.get(url+'api/missing')).status(),404);
    assert.equal((await context.request.get(new URL('/',url).href)).status(),200);
    assert.equal((await context.request.get(new URL('/rhythm-phase1/',url).href)).status(),200);
    await context.close();context=await launch();await context.setOffline(true);page=context.pages()[0];
    for(const route of ['','player','library','settings'])await ready(page,url+route);
    await page.screenshot({path:path.join(profile,'offline-https.png'),fullPage:true});
    console.log('PASS: normal HTTPS certificate validation, real subpath manifest/MIME/cache/scope headers, direct route reloads and full browser-close offline relaunch; original root and lab available.');
    console.log('Evidence: '+profile);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await context?.close();});
