'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {previewTimeline}=require('../src/main/services/timeline');
(async()=>{
    if(!process.argv[2])return;
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-editor-preview-'));
    try{
        const original=fs.readFileSync(process.argv[2]);
        const value={filePath:process.argv[2],pitch:7,sections:[{start:0,end:2,gain:-6,fadeIn:.2,fadeOut:.4},{start:4,end:5,gain:0}]};
        const result=await previewTimeline(value,root);assert.equal(result.duration,3);assert(result.preview);
        const meta=await require('music-metadata').parseFile(result.filePath);assert(Math.abs(meta.format.duration-3)<.1);
        assert.deepEqual(fs.readFileSync(process.argv[2]),original);
        const controller=new AbortController();controller.abort();await assert.rejects(previewTimeline(value,root,{signal:controller.signal}),/cancelled/);
        assert.equal(fs.readdirSync(root).length,1,'failed preview leaves no temporary output');
        console.log('Real rendered editor preview preserves source, duration and cancellation cleanup.');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
