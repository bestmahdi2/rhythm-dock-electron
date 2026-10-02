'use strict';
const i18nText = require("../../shared/i18n-core").t;
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),{Worker}=require('node:worker_threads');
function decode(filePath,{executable='ffmpeg',signal}={}){return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(new Error(i18nText("Analysis cancelled.")));
    const child=spawn(executable,['-v','error','-nostdin','-i',filePath,'-map','0:a:0','-ac','1','-ar','8000','-t','90','-f','f32le','pipe:1'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const chunks=[];let count=0,done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve(result);};
    const cancel=()=>{child.kill();finish(new Error(i18nText("Analysis cancelled.")));};signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>{child.kill();finish(new Error(i18nText("Analysis timed out.")));},120000);
    child.stdout.on('data',chunk=>{count+=chunk.length;if(count>90*8000*4){child.kill();finish(new Error(i18nText("Audio analysis exceeded its limit.")));}else chunks.push(chunk);});
    child.stderr.resume();child.on('error',()=>finish(new Error(i18nText("Choose FFmpeg in Settings → Audio tools."))));
    child.on('close',code=>finish(code||count%4||count<8000*40?new Error(i18nText("This audio could not be analysed; at least ten seconds are needed.")):null,Buffer.concat(chunks)));
});}
function calculate(data,signal){return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(new Error(i18nText("Analysis cancelled.")));
    const worker=new Worker(path.join(__dirname,'music-features-worker.js'),{workerData:data});let done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);worker.terminate();error?reject(error):resolve(result);};
    const cancel=()=>finish(new Error(i18nText("Analysis cancelled."))),timer=setTimeout(()=>finish(new Error(i18nText("Analysis timed out."))),30000);
    signal?.addEventListener('abort',cancel,{once:true});worker.on('message',value=>finish(value.error?new Error(value.error):null,value.result));worker.on('error',error=>finish(error));worker.on('exit',code=>{if(!done)finish(new Error(i18nText("Analysis worker stopped unexpectedly.")));});
});}
async function analyse(filePath,{db,...options}={}){
    if(typeof filePath!=='string'||!path.isAbsolute(filePath))throw new Error(i18nText("Choose a local song."));
    const stat=fs.statSync(filePath);if(!stat.isFile())throw new Error(i18nText("Choose an audio file."));
    const cached=db?.prepare('SELECT * FROM music_features WHERE filePath=?').get(filePath);
    if(cached&&cached.fileSize===stat.size&&cached.fileMtimeMs===stat.mtimeMs)return {...JSON.parse(cached.result),cached:true};
    const result=await calculate(await decode(filePath,options),options.signal),after=fs.statSync(filePath);
    if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw new Error(i18nText("The song changed during analysis. Try again."));
    db?.prepare('INSERT OR REPLACE INTO music_features VALUES (?,?,?,?)').run(filePath,stat.size,stat.mtimeMs,JSON.stringify(result));return result;
}
module.exports={decode,calculate,analyse};
