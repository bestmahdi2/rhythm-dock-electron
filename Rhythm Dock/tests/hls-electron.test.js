'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{app,BrowserWindow,ipcMain}=require('electron');
const root=process.argv.find(value=>value.endsWith('hls-fixture'));
if(!root)throw new Error('Pass the generated hls-fixture directory.');
app.whenReady().then(async()=>{
    let window;
    try{
        ipcMain.handle('hls-fixture',(_event,operation,value)=>{
            if(operation==='hlsCancel')return {ok:true};
            const url=new URL(value.url),name=path.basename(url.pathname);assert.equal(url.hostname,'fixture.example');assert(/^(stream\.m3u8|stream\d+\.ts)$/.test(name));
            const data=fs.readFileSync(path.join(root,name));return {ok:true,data:{url:value.url,size:data.length,data:value.binary?new Uint8Array(data):data.toString('utf8')}};
        });
        window=new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,'hls-electron-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
        await window.loadFile(path.join(__dirname,'hls-electron.html'));
        const result=await window.webContents.executeJavaScript(`(async()=>{
            const engine=new window.RhythmAudio.AudioEngine();engine.load('https://fixture.example/stream.m3u8',{autoplay:true});
            const deadline=Date.now()+15000;while(Date.now()<deadline&&engine.seek()<.25)await new Promise(resolve=>setTimeout(resolve,50));
            const result={playing:engine.isPlaying(),time:engine.seek(),duration:engine.duration(),hls:Boolean(engine.hls)};
            engine.seek(3);await new Promise(resolve=>setTimeout(resolve,200));result.sought=engine.seek()>2.9;
            engine.unload();result.released=!engine.hls;return result;
        })()`);
        assert(result.playing&&result.time>.25&&result.duration>7&&result.hls&&result.sought&&result.released,JSON.stringify(result));
        console.log('Real Electron HLS demux/decode, normal audio-engine playback, seeking and teardown passed:',result);window.destroy();app.exit(0);
    }catch(error){console.error(error);window?.destroy();app.exit(1);}
});
