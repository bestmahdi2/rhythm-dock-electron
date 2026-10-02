'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {FileTools}=require('../src/main/services/file-tools');
(async()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-companion-'));
    try{
        const source=path.join(root,'album.flac'),lrc=path.join(root,'album.lrc'),cue=path.join(root,'album.cue'),destination=path.join(root,'destination');
        fs.mkdirSync(destination);fs.writeFileSync(source,'audio bytes');fs.writeFileSync(lrc,'[00:01]سلام');
        const original='\ufeffFILE "album.flac" WAVE\r\n  TRACK 01 AUDIO\r\n    INDEX 01 00:00:00\r\n';fs.writeFileSync(cue,original);
        const changes=[],sidecarChanges=[],tools=new FileTools(path.join(root,'journals'),{read:()=>({ok:true,tags:{artist:'Artist',title:'Renamed'}}),onChange:(...args)=>changes.push(args),onCompanionChange:(...args)=>sidecarChanges.push(args)});
        const options={files:[source],mode:'organise',template:'%artist%/%title%',destination,companions:true};
        const preview=await tools.preview(options);assert.equal(preview.rows.length,3);assert(fs.existsSync(source),'preview preserves originals');
        const applied=await tools.apply(preview.id);assert.equal(applied.state,'done');assert.equal(changes.length,1,'companions are not library songs');
        assert.equal(fs.readFileSync(path.join(destination,'Artist','Renamed.cue'),'utf8'),original.replace('album.flac','Renamed.flac'));
        assert.equal(fs.readFileSync(path.join(destination,'Artist','Renamed.lrc'),'utf8'),'[00:01]سلام');
        assert.deepEqual(sidecarChanges.map(row=>row[0]),[lrc,cue]);
        await tools.undo(preview.id);assert.equal(fs.readFileSync(cue,'utf8'),original);assert.equal(fs.readFileSync(source,'utf8'),'audio bytes');
        assert.deepEqual(sidecarChanges.slice(2),sidecarChanges.slice(0,2).reverse().map(([before,after])=>[after,before]));
        fs.writeFileSync(cue,'FILE "other.flac" WAVE\n');await assert.rejects(tools.preview(options),/another file/);assert(fs.existsSync(source));
        fs.writeFileSync(cue,original);const stale=await tools.preview(options);fs.appendFileSync(lrc,'edited');await assert.rejects(tools.apply(stale.id),/changed after/);assert(fs.existsSync(source),'preflight protects the entire batch');
        fs.mkdirSync(path.join(destination,'Artist'),{recursive:true});fs.writeFileSync(path.join(destination,'Artist','Renamed.lrc'),'occupied');await assert.rejects(tools.preview(options),/companion destination/);
        console.log('Companion preview, CUE rewrite, byte preservation, undo, stale-file and collision tests passed.');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
