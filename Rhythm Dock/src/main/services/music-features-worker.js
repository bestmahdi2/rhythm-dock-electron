'use strict';
const i18nText = require("../../shared/i18n-core").t;
const {parentPort,workerData}=require('node:worker_threads');
const MAJOR=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const MINOR=[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
const NAMES=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
function correlation(a,b){const ma=a.reduce((x,y)=>x+y,0)/a.length,mb=b.reduce((x,y)=>x+y,0)/b.length;let sum=0,aa=0,bb=0;
    for(let i=0;i<a.length;i++){const x=a[i]-ma,y=b[i]-mb;sum+=x*y;aa+=x*x;bb+=y*y;}return aa&&bb?sum/Math.sqrt(aa*bb):0;}
function analyse(samples,rate=8000){
    if(samples.length<rate*10||samples.length>rate*90)throw new Error(i18nText("Analyse at least ten seconds and at most ninety seconds."));
    let energy=0;for(const x of samples){if(!Number.isFinite(x))throw new Error(i18nText("Invalid audio samples."));energy+=x*x;}
    if(energy/samples.length<1e-8)return {bpm:null,tempoConfidence:0,beatOffset:0,key:null,keyConfidence:0};
    const hop=128,envelope=[];let previous=0;
    for(let start=0;start+256<samples.length;start+=hop){let sum=0;for(let i=0;i<256;i++)sum+=samples[start+i]**2;
        const rms=Math.sqrt(sum/256);envelope.push(Math.max(0,rms-previous));previous=rms;}
    let best={score:0,lag:0};
    for(let lag=Math.round(rate/hop*60/220);lag<=Math.round(rate/hop*60/60);lag++){
        let sum=0,a=0,b=0;for(let i=lag;i<envelope.length;i++){sum+=envelope[i]*envelope[i-lag];a+=envelope[i]**2;b+=envelope[i-lag]**2;}
        const score=a&&b?sum/Math.sqrt(a*b):0;
        if(score>best.score+.01)best={score,lag};
    }
    let offset=0,strongest=0;if(best.lag)for(let phase=0;phase<best.lag;phase++){let strength=0;for(let i=phase;i<envelope.length;i+=best.lag)strength+=envelope[i];if(strength>strongest){strongest=strength;offset=phase*hop/rate;}}
    let refinedLag=best.lag;const threshold=Math.max(...envelope)*.25,peaks=[];
    for(let i=1;i<envelope.length-1;i++)if(envelope[i]>threshold&&envelope[i]>=envelope[i-1]&&envelope[i]>envelope[i+1]&&(!peaks.length||i-peaks.at(-1)>best.lag*.7))peaks.push(i);
    const intervals=peaks.slice(1).map((p,i)=>p-peaks[i]).filter(n=>Math.abs(n-best.lag)<best.lag*.15);
    if(intervals.length>5)refinedLag=intervals.reduce((a,b)=>a+b,0)/intervals.length;
    const chroma=Array(12).fill(0),size=2048,window=Float32Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)));
    const bins=Array.from({length:36},(_,i)=>({pitch:i%12,coefficient:2*Math.cos(2*Math.PI*(130.81278265*2**(i/12))/rate)}));
    for(let start=0;start+size<=samples.length;start+=size){
        for(const bin of bins){let a=0,b=0;for(let i=0;i<size;i++){const value=samples[start+i]*window[i]+bin.coefficient*a-b;b=a;a=value;}
            chroma[bin.pitch]+=Math.max(0,a*a+b*b-bin.coefficient*a*b);}
    }
    const candidates=[];
    for(const [mode,profile] of [['major',MAJOR],['minor',MINOR]])for(let root=0;root<12;root++)candidates.push({key:NAMES[root]+' '+mode,score:correlation(chroma,Array.from({length:12},(_,i)=>profile[(i-root+12)%12]))});
    candidates.sort((a,b)=>b.score-a.score);const confidence=Math.max(0,candidates[0].score-candidates[1].score);
    return {bpm:best.score>.3?Math.round(60*rate/(hop*refinedLag)*10)/10:null,tempoConfidence:Math.round(best.score*100)/100,beatOffset:offset,
        key:candidates[0].score>.5&&confidence>.025?candidates[0].key:null,keyConfidence:Math.round(confidence*100)/100};
}
if(parentPort){try{const data=Buffer.from(workerData),samples=new Float32Array(data.length/4);for(let i=0;i<samples.length;i++)samples[i]=data.readFloatLE(i*4);parentPort.postMessage({result:analyse(samples)});}catch(error){parentPort.postMessage({error:error.message});}}
module.exports={analyse,correlation};
