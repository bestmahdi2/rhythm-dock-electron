'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
let Processor;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/renderer/js/audio/pitch-worklet.js'),'utf8'),{
    AudioWorkletProcessor:class{constructor(){this.port={};}},registerProcessor:(_name,value)=>{Processor=value;},Float32Array,Math});
function render(semitones){const processor=new Processor(),result=[];
    for(let block=0;block<750;block++){const input=Float32Array.from({length:128},(_,i)=>Math.sin(2*Math.PI*440*(block*128+i)/48000)),out=new Float32Array(128);
        processor.process([[input]],[[out]],{semitones:[semitones]});assert(out.every(Number.isFinite));result.push(...out);
        if(semitones===0)assert.deepEqual(out,input);
    }return {processor,samples:result.slice(8192)};}
function peak(samples,expected){let best={frequency:0,power:0};const values=samples.slice(0,24000);
    for(let frequency=expected-30;frequency<=expected+30;frequency++){let real=0,imaginary=0;
        for(let i=0;i<values.length;i++){const angle=2*Math.PI*frequency*i/48000;real+=values[i]*Math.cos(angle);imaginary+=values[i]*Math.sin(angle);}
        const power=real*real+imaginary*imaginary;if(power>best.power)best={frequency,power};}return best.frequency;}
render(0);for(const [shift,expected] of [[12,880],[-12,220],[7,659]]){const {processor,samples}=render(shift);assert(Math.abs(peak(samples,expected)-expected)<8,'transpose must change frequency while preserving output length');
    processor.port.onmessage({data:'reset'});assert(processor.buffers.every(buffer=>buffer.every(value=>value===0)));}
console.log('Live pitch frequency, fixed-duration output, unity bypass, finite samples and reset tests passed.');
