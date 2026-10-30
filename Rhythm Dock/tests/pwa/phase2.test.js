'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {chromium}=require(process.env.PWA_PLAYWRIGHT_MODULE||'playwright');
const {createServer}=require('../../scripts/serve-pwa');
const {build}=require('../../scripts/build-pwa');
const root=path.resolve(__dirname,'../..');
let context;const server=createServer();
(async()=>{
    const output=build(),first=fs.readFileSync(path.join(output,'assets.json'),'utf8');
    build();assert.equal(fs.readFileSync(path.join(output,'assets.json'),'utf8'),first,'deterministic web assets');
    const contract=require('../../src/shared/platform-contract');assert.throws(()=>contract.validate({kind:'web'}),/Missing platform/);
    const sandbox={RhythmPlatformContract:contract,crypto:require('node:crypto').webcrypto,navigator:{}};
    vm.runInNewContext(fs.readFileSync(path.join(root,'src/renderer/js/platform/electron.js'),'utf8'),sandbox);
    const nativePath='D:\\Music\\private #1.mp3';const calls=[];
    const adapter=sandbox.RhythmElectronPlatform.create({libraryCatalog:async()=>[{filePath:nativePath,title:'Song'}],
        libraryGetTrack:async file=>({filePath:file,title:'Song'}),openFiles:async()=>[nativePath],
        getMetadata:async()=>({filePath:nativePath,title:'Song',durationSeconds:12}),getLyrics:file=>{calls.push(file);return 'lyrics';},
        saveLyrics:(file,text)=>calls.push([file,text]),getStoreValue:async(_key,fallback)=>fallback,setStoreValue:()=>{},libraryExport:async()=>true});
    const rows=await adapter.library.list();assert.equal(JSON.stringify(rows).includes('D:'),false);
    assert.equal((await adapter.library.list())[0].id,rows[0].id);
    assert.equal((await adapter.transfer.pickAudio())[0].id,rows[0].id);
    assert.match((await adapter.sources.open(rows[0].id)).url,/%231/);
    assert.equal(await adapter.lyrics.get(rows[0].id),'lyrics');assert.equal(calls[0],nativePath);
    await assert.rejects(()=>adapter.sources.open(nativePath),/Unknown track ID/);
    assert.equal(JSON.stringify(await adapter.metadata.read(rows[0].id)).includes('D:'),false);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const url=`http://127.0.0.1:${server.address().port}/`;
    const profile=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-phase2-'));
    context=await chromium.launchPersistentContext(profile,{executablePath:process.env.PWA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:393,height:852}});
    let page=context.pages()[0];const errors=[],external=[];
    page.on('pageerror',error=>errors.push(error.message));page.on('request',req=>{if(!req.url().startsWith(url))external.push(req.url());});
    await page.goto(url);await page.waitForSelector('body[data-ready=true]');
    assert.equal(await page.evaluate(()=>typeof window.api),'undefined');
    await page.getByRole('button',{name:'Library',exact:true}).click();assert.equal(await page.locator('#library').isVisible(),true);
    assert.equal(await page.locator('#import').isDisabled(),false);
    await page.getByRole('button',{name:'Settings',exact:true}).click();await page.locator('#theme').selectOption('light');
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
    // Wait for committed preferences before destroying the page.
    await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();for(let i=0;i<100;i++){if(await p.settings.get('theme')==='light')break;await new Promise(r=>setTimeout(r,10));}if(await p.settings.get('theme')!=='light')throw new Error('Preference not committed');p.close();});
    await page.reload();await page.waitForSelector('body[data-ready=true]');
    assert.equal(await page.locator('#settings').isVisible(),true);assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    const capability=await page.evaluate(async()=>{const p=await RhythmWebPlatform.create();try{await p.transfer.exportMetadata();}catch(e){p.close();return {name:e.name,capability:e.capability};}});
    assert.equal(capability.name,'CapabilityError');
    const chooser=page.waitForEvent('filechooser');
    await page.evaluate(()=>{window.testSelection=RhythmWebPlatform.create().then(async p=>{try{return (await p.transfer.pickAudio()).map(file=>({name:file.name,size:file.size}));}finally{p.close();}});});
    await (await chooser).setFiles({name:'selected.wav',mimeType:'audio/wav',buffer:Buffer.from([1,2,3])});
    assert.deepEqual(await page.evaluate(()=>window.testSelection),[{name:'selected.wav',size:3}]);
    await page.waitForFunction(()=>document.getElementById('offline-state').dataset.state==='ready');
    assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).length),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:path.join(profile,'phase2-mobile.png'),fullPage:true});
    for(const width of [320,768,1280]){await page.setViewportSize({width,height:852});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    assert.equal((await context.request.get(url+'src/main/index.js')).status(),404);
    console.log('PASS: deterministic allowlisted web build; Electron path/ID boundary; real Chrome navigation, capabilities, persistent settings, responsive layouts and zero backend/external requests.');
    console.log('Screenshot: '+path.join(profile,'phase2-mobile.png'));
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await context?.close();await new Promise(resolve=>server.close(resolve));});
