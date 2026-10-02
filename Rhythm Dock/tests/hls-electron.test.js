'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{app,BrowserWindow,ipcMain}=require('electron');
const root=process.argv.find(value=>value.endsWith('hls-fixture'));
if(!root)throw new Error('Pass the generated hls-fixture directory.');
app.whenReady().then(async()=>{
    let window,progressiveServer;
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
        console.log('Real Electron HLS demux/decode, normal audio-engine playback, seeking and teardown passed:',result);
        const bytes=Buffer.alloc(44+48000*2*60);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
        bytes.writeUInt32LE(48000,24);bytes.writeUInt32LE(96000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40);
        let sent=0;
        progressiveServer=require('node:http').createServer((_request,response)=>{response.writeHead(200,{'Content-Type':'audio/wav','Content-Length':bytes.length,'Access-Control-Allow-Origin':'*'});
            let offset=0;const timer=setInterval(()=>{const end=Math.min(bytes.length,offset+32768);response.write(bytes.subarray(offset,end));offset=end;sent=Math.max(sent,offset);if(offset===bytes.length){clearInterval(timer);response.end();}},50);response.on('close',()=>clearInterval(timer));});
        await new Promise(resolve=>progressiveServer.listen(0,'127.0.0.1',resolve));
        const streamed=await window.webContents.executeJavaScript(`(async()=>{const engine=new window.RhythmAudio.AudioEngine();engine.load('http://127.0.0.1:${progressiveServer.address().port}/large.wav',{autoplay:true});
            const deadline=Date.now()+12000;while(Date.now()<deadline&&engine.seek()<.25)await new Promise(resolve=>setTimeout(resolve,40));const result={playing:engine.isPlaying(),time:engine.seek()};engine.unload();return result;})()`);
        assert(streamed.playing&&streamed.time>.25,JSON.stringify(streamed));assert(sent<bytes.length*.9,'direct-file playback must start before the full download');
        console.log('Real Electron progressive remote-file playback began after',Math.round(sent/bytes.length*100),'% of the file.');
        progressiveServer.closeAllConnections();progressiveServer.close();window.destroy();app.exit(0);
    }catch(error){console.error(error);progressiveServer?.closeAllConnections();progressiveServer?.close();window?.destroy();app.exit(1);}
});
