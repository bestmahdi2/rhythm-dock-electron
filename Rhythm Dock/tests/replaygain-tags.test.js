'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tags=require('../src/main/library/tags'),{FileTools,hash}=require('../src/main/services/file-tools');
(async()=>{
    if(!process.argv[2]){console.log('ReplayGain media test requires a real FLAC/MP3/OGG fixture argument.');return;}
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-replaygain-'));
    try{
        const file=path.join(root,'audio'+path.extname(process.argv[2]));fs.copyFileSync(process.argv[2],file);const before=await hash(file);
        const tool=new FileTools(path.join(root,'journal'));
        const values={replayGainTrackGain:-5.25,replayGainTrackPeak:.75,replayGainAlbumGain:-4,rating:4};
        const preview=await tool.preview({files:[file],valuesByFile:{[file]:values}});
        assert.equal((await tool.apply(preview.id)).state,'done');const read=tags.read(file);assert(read.ok);
        for(const [key,value]of Object.entries(values))assert(Math.abs(read.tags[key]-value)<.02,key);
        await tool.undo(preview.id);assert.equal(await hash(file),before,'undo restores every original byte');
        assert.equal(tags.write(file,{replayGainTrackGain:NaN}).ok,false);assert.equal(await hash(file),before,'invalid gain preserves original');
        console.log('Real ReplayGain tag round trip, journal undo and invalid-value preservation passed.');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
