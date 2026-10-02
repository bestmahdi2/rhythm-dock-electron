'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {prepare}=require('../src/main/services/midi-render');
(async()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-midi-'));
    try{
        const file=path.join(root,'fixture.mid'),cache=path.join(root,'cache');
        // Format 0, 96 ticks per quarter, one two-second middle-C note.
        const events=Buffer.from([0,0xff,0x51,3,7,0xa1,0x20,0,0xc0,0,0,0x90,60,100,0x83,0,0x80,60,0,0,0xff,0x2f,0]);
        const header=Buffer.from('4d546864000000060000000100604d54726b00000000','hex');header.writeUInt32BE(events.length,18);fs.writeFileSync(file,Buffer.concat([header,events]));
        const original=fs.readFileSync(file);
        await assert.rejects(prepare(file,cache),/SoundFont/);
        const controller=new AbortController();controller.abort();
        if(process.argv[2]){
            const options={soundfont:process.argv[2]};
            await assert.rejects(prepare(file,cache,{...options,signal:controller.signal}),/cancelled/);
            const first=await prepare(file,cache,options);assert(fs.statSync(first.filePath).size>48000);
            const bytes=fs.readFileSync(first.filePath);assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WAVE');
            assert.deepEqual(fs.readFileSync(file),original,'MIDI remains unchanged');
            const time=fs.statSync(first.filePath).mtimeMs,second=await prepare(file,cache,options);assert.equal(first.filePath,second.filePath);assert.equal(fs.statSync(second.filePath).mtimeMs,time);
            fs.appendFileSync(file,Buffer.from([0]));const changed=await prepare(file,cache,options);assert.notEqual(changed.filePath,first.filePath,'changed MIDI invalidates render cache');
            console.log('Real FluidSynth MIDI rendering, WAV validation, cache reuse/invalidation and cancellation passed.');
        }
        fs.writeFileSync(file,'not midi');await assert.rejects(prepare(file,cache),/MIDI header/);
        console.log('MIDI validation and missing-SoundFont setup guidance passed.');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
