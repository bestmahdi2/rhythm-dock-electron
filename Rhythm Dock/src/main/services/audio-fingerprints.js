'use strict';
const i18nText = require("../../shared/i18n-core").t;
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
function parse(text){
    const value=JSON.parse(text),vectors=value.fingerprint;
    if(!Number.isFinite(value.duration)||value.duration<10||!Array.isArray(vectors)||vectors.length<30||vectors.length>2000||
        vectors.some(n=>!Number.isInteger(n)||n<0||n>4294967295)||new Set(vectors).size<8)
        throw new Error(i18nText("Audio is too short or has no useful fingerprint."));
    return {duration:value.duration,vectors};
}
function bits(n){n>>>=0;n-=((n>>>1)&0x55555555);n=(n&0x33333333)+((n>>>2)&0x33333333);return (((n+(n>>>4))&0x0f0f0f0f)*0x01010101)>>>24;}
function matches(a,b){
    if(Math.abs(a.duration-b.duration)>Math.max(2,a.duration*.02))return false;
    for(let offset=-4;offset<=4;offset++){
        const startA=Math.max(0,offset),startB=Math.max(0,-offset),count=Math.min(a.vectors.length-startA,b.vectors.length-startB);
        if(count<30)continue;
        let distance=0;for(let i=0;i<count;i++)distance+=bits(a.vectors[i+startA]^b.vectors[i+startB]);
        if(distance/(count*32)<.06)return true;
    }
    return false;
}
function calculate(filePath,executable,signal){return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(new Error(i18nText("Fingerprint scan cancelled.")));
    const child=spawn(executable,['-json','-raw','-length','120',filePath],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    let output='',finished=false;
    const finish=(error,result)=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve(result);};
    const cancel=()=>{child.kill();finish(new Error(i18nText("Fingerprint scan cancelled.")));};
    const timer=setTimeout(()=>{child.kill();finish(new Error(i18nText("Fingerprint calculation timed out.")));},120000);
    signal?.addEventListener('abort',cancel,{once:true});
    child.stdout.on('data',chunk=>{output+=chunk;if(output.length>131072){child.kill();finish(new Error(i18nText("Fingerprint output exceeded its limit.")));}});
    child.stderr.resume();child.on('error',()=>finish(new Error(i18nText("Install Chromaprint fpcalc or select it in Accounts."))));
    child.on('close',code=>{if(finished)return;try{if(code!==0&&code!==3)throw new Error(i18nText("Could not fingerprint this audio file."));finish(null,parse(output));}catch(error){finish(error);}});
});}
async function scan(files,{db,executable='fpcalc',signal}={}){
    if(!Array.isArray(files)||files.length<2||files.length>50)throw new Error(i18nText("Select between 2 and 50 songs to compare."));
    const results=[],errors=[];
    for(const filePath of [...new Set(files)]){
        if(signal?.aborted)throw new Error(i18nText("Fingerprint scan cancelled."));
        try{
            if(typeof filePath!=='string'||!path.isAbsolute(filePath)||!db.prepare('SELECT 1 FROM tracks WHERE filePath=? AND missing=0').get(filePath))throw new Error(i18nText("Select an existing library song."));
            const stat=await fs.promises.stat(filePath);if(!stat.isFile())throw new Error(i18nText("Not an audio file."));
            const cached=db.prepare('SELECT * FROM audio_fingerprints WHERE filePath=?').get(filePath);
            let value=cached&&cached.fileSize===stat.size&&cached.fileMtimeMs===stat.mtimeMs?parse(cached.fingerprint):await calculate(filePath,executable,signal);
            const after=await fs.promises.stat(filePath);if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw new Error(i18nText("The song changed during analysis. Try again."));
            db.prepare('INSERT OR REPLACE INTO audio_fingerprints VALUES (?,?,?,?)').run(filePath,stat.size,stat.mtimeMs,JSON.stringify({duration:value.duration,fingerprint:value.vectors}));
            results.push({filePath,...value});
        }catch(error){if(signal?.aborted)throw error;errors.push({filePath,error:error.message});}
    }
    const pairs=[];for(let i=0;i<results.length;i++)for(let j=i+1;j<results.length;j++)if(matches(results[i],results[j]))pairs.push([results[i].filePath,results[j].filePath]);
    return {pairs,errors,analysed:results.length};
}
module.exports={parse,matches,calculate,scan};
