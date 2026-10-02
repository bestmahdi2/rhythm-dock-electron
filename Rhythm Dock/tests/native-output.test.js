'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {NativeOutput,argumentsFor}=require('../src/main/services/native-output');
const args=argumentsFor('private-pipe','wasapi/device','win32');
for(const option of ['--no-config','--load-scripts=no','--audio-exclusive=yes','--replaygain=no','--speed=1','--af=','--audio-device=wasapi/device'])assert(args.includes(option));
assert.throws(()=>argumentsFor('pipe','alsa/other','win32'));assert.throws(()=>argumentsFor('pipe','wasapi/a\nb','win32'));
(async()=>{
    const player=new NativeOutput();await assert.rejects(player.play({filePath:'https://example.com/song.mp3'}));await assert.rejects(player.control({action:'speed',seconds:2}));
    if(process.argv.includes('--integration')){
        const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-native-test-')),file=path.join(root,'tone.wav');
        const rate=48000,length=rate*3,bytes=Buffer.alloc(44+length*2);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(length*2,40);for(let i=0;i<length;i++)bytes.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/rate)*2000),44+i*2);fs.writeFileSync(file,bytes);
        const native=new NativeOutput({getExecutable:()=>'/usr/bin/mpv',testOutput:'null'});
        try{await native.play({filePath:file});const until=Date.now()+5000;while(!native.status().sourceFormat&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,30));
            assert.equal(native.status().sourceFormat.samplerate,48000);await native.control({action:'pause'});assert.equal(await native.command(['get_property','pause']),true);
            await native.control({action:'seek',seconds:1});await native.control({action:'volume',volume:100});assert.equal(await native.command(['get_property','volume']),100);
            await native.control({action:'resume'});assert.equal(await native.command(['get_property','speed']),1);assert.deepEqual(fs.readFileSync(file),bytes);
            await native.close();assert.equal(native.status().running,false);assert.equal(native.temp,null);
            console.log('Actual mpv IPC decoding, source-format negotiation, pause/seek/volume/resume and owned-process cleanup passed (null output, no hardware claim).');
        }finally{await native.close();fs.rmSync(root,{recursive:true,force:true});}
    }
    console.log('Native bypass arguments, device/platform validation and local-file-only controls passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
