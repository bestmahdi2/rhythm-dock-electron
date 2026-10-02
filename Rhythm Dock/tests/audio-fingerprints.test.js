'use strict';
const assert=require('node:assert/strict');
const {parse,matches,calculate,scan}=require('../src/main/services/audio-fingerprints');
const vectors=Array.from({length:80},(_,i)=>Math.imul(i+1,2654435761)>>>0);
const value=parse(JSON.stringify({duration:30,fingerprint:vectors}));
assert(matches(value,value));
assert(matches(value,{duration:30,vectors:[1,2,...vectors]}));
assert(!matches(value,{duration:60,vectors}));
assert(!matches(value,{duration:30,vectors:vectors.map(n=>(~n)>>>0)}));
for(const bad of [{duration:3,fingerprint:vectors},{duration:30,fingerprint:Array(80).fill(1)},
    {duration:30,fingerprint:[...vectors,-1]},{duration:30,fingerprint:[...vectors,1.2]}])assert.throws(()=>parse(JSON.stringify(bad)));
(async()=>{
    const controller=new AbortController();controller.abort();
    await assert.rejects(calculate('unused','fpcalc',controller.signal),/cancelled/);
    const fs=require('node:fs'),path=require('node:path');
    const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rhythm-fingerprint-'));
    try{
        const files=['a.mp3','b.mp3'].map(n=>path.join(root,n)),cache=new Map();
        for(const p of files){fs.writeFileSync(p,'fixture');const stat=fs.statSync(p);cache.set(p,{fileSize:stat.size,fileMtimeMs:stat.mtimeMs,fingerprint:JSON.stringify({duration:30,fingerprint:vectors})});}
        const db={prepare:sql=>({get:p=>sql.includes('FROM tracks')?{present:true}:cache.get(p),run:(p,size,time,fingerprint)=>cache.set(p,{fileSize:size,fileMtimeMs:time,fingerprint})})};
        assert.equal((await scan(files,{db,executable:'missing-fpcalc-fixture'})).pairs.length,1,'valid cache avoids tool execution');
        fs.appendFileSync(files[1],'changed');
        const stale=await scan(files,{db,executable:'missing-fpcalc-fixture'});assert.equal(stale.analysed,1);assert.equal(stale.errors.length,1,'changed files cannot reuse old fingerprints');
        await assert.rejects(scan(files,{db,signal:controller.signal}),/cancelled/);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
    if(process.argv[2]){
        const original=await calculate(process.argv[2],'fpcalc');
        const encoded=await calculate(process.argv[3],'fpcalc');
        const different=await calculate(process.argv[4],'fpcalc');
        assert(matches(original,encoded),'WAV and MP3 of the same audio must match');
        assert(!matches(original,different),'Different audio must not match');
        await assert.rejects(calculate(process.argv[5],'fpcalc'),/useful fingerprint/);
    }
    console.log('Audio fingerprint validation, alignment, mismatch and cancellation passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
