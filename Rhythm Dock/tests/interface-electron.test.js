'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {app,BrowserWindow,ipcMain}=require('electron'),Database=require('better-sqlite3');
const locale=process.argv.find(a=>['fa','fr','ar','en'].includes(a))||'fa';
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-interface-')),data=path.join(scratch,'app-data'),user=path.join(data,'test-user');fs.mkdirSync(user,{recursive:true});app.setPath('appData',data);app.setPath('userData',user);
const db=new Database(path.join(user,'lyrics.db'));db.exec('CREATE TABLE marker (id INTEGER)');db.close();fs.writeFileSync(path.join(user,'config.json'),JSON.stringify({interfaceLanguage:locale,onboardingComplete:true,lyrics:{providerOrder:['sidecar']}}));
BrowserWindow.prototype.show=function(){};const ready=new Promise(resolve=>ipcMain.once('renderer-ready',resolve));process.argv.splice(1);require('../src/main/index');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function audit(){const missing=[];for(const e of document.querySelectorAll('button,input,select,textarea,[role="button"],[role="switch"],[role="slider"]')){
    if(e.type==='hidden')continue;const refs=(e.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>document.getElementById(id)?.textContent||'').join(' ').trim();
    const name=e.getAttribute('aria-label')||refs||[...(e.labels||[])].map(l=>l.textContent.trim()).join(' ')||e.title||(['BUTTON'].includes(e.tagName)?e.textContent.trim():'');
    if(!name)missing.push(e.id||e.outerHTML.slice(0,160));}return missing;}
app.whenReady().then(async()=>{try{await Promise.race([ready,delay(20000).then(()=>{throw Error('Renderer timeout');})]);const win=BrowserWindow.getAllWindows()[0];
    for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript('document.documentElement.dataset.appReady === "true"'))break;await delay(50);}
    assert.equal(await win.webContents.executeJavaScript('document.documentElement.lang'),locale);assert.equal(await win.webContents.executeJavaScript('document.documentElement.dir'),['fa','ar'].includes(locale)?'rtl':'ltr');
    const expected=require('../src/shared/interface-catalogs.json')[locale];assert.equal(await win.webContents.executeJavaScript('document.querySelector("[data-tab=settings]").textContent.trim()'),expected.Settings);
    assert.equal(await win.webContents.executeJavaScript('document.querySelector("#eq-preset option").textContent'),expected.Flat,'presets created before language initialization must translate at display time');
    let missing=await win.webContents.executeJavaScript(`(${audit.toString()})()`);assert.deepEqual(missing,[],'static controls need accessible names: '+JSON.stringify(missing));
    await win.webContents.executeJavaScript(`setActiveTab('settings');document.querySelector('#roadmap-tools-card button').click()`);await delay(160);
    for(const page of ['Library','Appearance','Practice','Editor','Broadcasts','Online','Files','Accounts','Setup','Layouts','Settings']){
        await win.webContents.executeJavaScript(`document.querySelector('[data-page=${page}]').click()`);await delay(120);
        missing=await win.webContents.executeJavaScript(`(${audit.toString()})()`);assert.deepEqual(missing,[],page+' controls need accessible names: '+JSON.stringify(missing));}
    const rtl=await win.webContents.executeJavaScript(`(()=>{const d=document.getElementById('roadmap-dialog'),r=d.getBoundingClientRect();return{width:r.width,viewport:innerWidth,overflow:d.scrollWidth>d.clientWidth+2};})()`);
    assert.ok(rtl.width<=rtl.viewport+1);assert.equal(rtl.overflow,false,'dialog should not overflow horizontally');
    const extension=await win.webContents.executeJavaScript(`(async()=>{const pack={format:'rhythm-dock-actions',version:1,id:'smoke',name:'Acceptance',actions:[{id:'slow',label:'Slow practice',steps:[{type:'rate',value:.75}]}]};
        const preview=await window.api.roadmap('actionPackPreview',JSON.stringify(pack));if(!preview.ok)throw Error(preview.error);
        await window.api.roadmap('actionPackSave',preview.data);document.querySelector('[data-page=Settings]').click();await new Promise(r=>setTimeout(r,80));
        const button=[...document.querySelectorAll('#rd-body button')].find(b=>b.textContent==='Slow practice');button.click();await new Promise(r=>setTimeout(r,20));
        const rate=audio.rate,packs=(await window.api.roadmap('actionPacksGet')).data;
        await window.api.roadmap('actionPackDelete','smoke');return {rate,count:packs.length};})()`);assert.equal(extension.rate,.75);assert.equal(extension.count,1);
    await win.webContents.executeJavaScript(`document.getElementById('roadmap-dialog').close();setActiveTab('player');document.getElementById('app-dropdown-btn').focus()`);
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Down'});await delay(20);assert.ok(await win.webContents.executeJavaScript('document.getElementById("app-dropdown-menu").contains(document.activeElement)'),'menu trigger Down should enter the menu');
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await delay(20);assert.equal(await win.webContents.executeJavaScript('document.activeElement.id'),'app-dropdown-btn');
    await win.webContents.executeJavaScript(`document.getElementById('volume-btn').focus()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});await delay(20);
    assert.equal(await win.webContents.executeJavaScript('document.activeElement.id'),'volume-slider','keyboard focus must reveal and enter the volume slider');
    await win.webContents.executeJavaScript(`setActiveTab('settings');document.getElementById('app-dropdown-btn').focus()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'Down'});await delay(20);
    assert.equal(await win.webContents.executeJavaScript('document.activeElement.getAttribute("role")'),'menuitem');win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await delay(20);
    assert.equal(await win.webContents.executeJavaScript('activeTab'),'settings','closing a menu must not also close its containing tab');
    await win.webContents.executeJavaScript(`document.querySelector('[data-tab=player]').focus()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});await delay(30);
    assert.equal(await win.webContents.executeJavaScript('activeTab'),['fa','ar'].includes(locale)?'settings':'playlist');
    await win.webContents.executeJavaScript(`setActiveTab('settings');const field=document.createElement('textarea');field.id='typing-acceptance';field.setAttribute('aria-label','Typing test');document.getElementById('tab-settings').append(field);field.focus();window.__transportClicks=0;document.getElementById('play-pause-btn').addEventListener('click',()=>window.__transportClicks++);`);
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'char',keyCode:' '});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await delay(20);
    assert.equal(await win.webContents.executeJavaScript('window.__transportClicks'),0,'typing must not trigger global transport');
    await win.webContents.executeJavaScript(`document.getElementById('typing-acceptance').remove();setActiveTab('player');document.getElementById('app-dropdown-btn').focus();currentSongData={title:'Acceptance',artist:'Artist',filePath:'C:/test.wav'};rawLyricsText='[00:00]First\\n[00:01]Second';openLyricsEditor()`);await delay(80);
    assert.equal(await win.webContents.executeJavaScript('document.querySelector(".container").inert'),true,'manual modal must hide background controls from keyboard/assistive tech');
    await win.webContents.executeJavaScript(`document.getElementById('lyrics-editor-save').focus()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});await delay(20);
    assert.ok(await win.webContents.executeJavaScript('document.getElementById("lyrics-editor").contains(document.activeElement)'),'modal Tab must stay inside');
    await win.webContents.executeJavaScript(`document.querySelectorAll('.lyrics-editor-row')[1].focus()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'Return'});await delay(20);
    assert.equal(await win.webContents.executeJavaScript('editorCursor'),1,'Enter selects a lyric row');assert.equal(await win.webContents.executeJavaScript('document.activeElement.classList.contains("lyrics-editor-row")'),true,'row repaint keeps focus');
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await delay(40);assert.equal(await win.webContents.executeJavaScript('document.querySelector(".container").inert'),false);assert.equal(await win.webContents.executeJavaScript('document.activeElement.id'),'app-dropdown-btn');
    win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Accessibility.enable');const tree=await win.webContents.debugger.sendCommand('Accessibility.getFullAXTree');
    assert.ok(tree.nodes.some(n=>n.role?.value==='tab'&&n.name?.value===expected.Settings),'translated tab must reach the Chromium accessibility tree');win.webContents.debugger.detach();
    const capture=await win.capturePage();const output=path.join(__dirname,'../../.tmp','interface-'+locale+'.png');fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,capture.toPNG());
    console.log(`PASS ${locale}: translated real player, every tool page accessible names, RTL containment and keyboard menu entry/return.`);app.exit(0);
}catch(error){console.error(error);app.exit(1);}});
