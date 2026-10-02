'use strict';
const assert=require('node:assert/strict'),{analyse}=require('../src/main/services/music-features-worker'),features=require('../src/main/services/music-features');
const rate=8000,samples=new Float32Array(rate*30);
for(let i=0;i<samples.length;i++){const beat=i%(rate/2);samples[i]=beat<160?Math.sin(i*1.17)*Math.exp(-beat/40)*.8:0;}
const tempo=analyse(samples);assert(Math.abs(tempo.bpm-120)<3,JSON.stringify(tempo));assert(tempo.tempoConfidence>.3);
assert.equal(analyse(new Float32Array(rate*10)).bpm,null);assert.throws(()=>analyse(new Float32Array(rate)),/ten seconds/);
const profile=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const chord=new Float32Array(rate*15);for(let i=0;i<chord.length;i++)for(let n=0;n<12;n++)chord[i]+=Math.sqrt(profile[n])*.015*Math.sin(2*Math.PI*130.81278265*2**(n/12)*i/rate);
assert.equal(analyse(chord).key,'C major');
(async()=>{
    const data=Buffer.alloc(samples.length*4);for(let i=0;i<samples.length;i++)data.writeFloatLE(samples[i],i*4);
    assert(Math.abs((await features.calculate(data)).bpm-120)<3,'worker result');
    const controller=new AbortController();controller.abort();await assert.rejects(features.calculate(data,controller.signal),/cancelled/);
    if(process.argv[2]){const result=await features.analyse(process.argv[2]);assert(Number.isFinite(result.tempoConfidence));console.log('Real FFmpeg decoding and background musical analysis passed:',result);}
    console.log('Tempo/key fixtures, silence rejection, worker execution and cancellation passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
