'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
function snapshot(value){
    const finite=(input,fallback=0)=>Number.isFinite(Number(input))?Number(input):fallback;
    const safe={loaded:Boolean(value.trackId),playing:Boolean(value.isPlaying),locked:Boolean(value.locked),
        title:String(value.title||'').slice(0,300),artist:String(value.artist||'').slice(0,300),album:String(value.album||'').slice(0,300),
        duration:Math.max(0,finite(value.duration)),position:Math.max(0,finite(value.position)),rate:Math.max(.25,Math.min(3,finite(value.rate,1)))};
    if(typeof value.cover==='string'&&value.cover.length<500000&&/^data:image\/(png|jpeg);base64,/.test(value.cover))safe.artwork=value.cover.split(',')[1];
    return safe;
}
function create({send,executable=path.join(process.resourcesPath||'','rhythm-now-playing'),spawnImpl=spawn}={}){
    let child=null,failed=false,pending=null,blocked=false,output='';
    const flush=()=>{if(!child||blocked||!pending)return;const value=pending;pending=null;blocked=!child.stdin.write(JSON.stringify(value)+'\n');};
    function start(){
        if(child||failed)return;
        if(spawnImpl===spawn&&!fs.existsSync(executable)){failed=true;console.warn('[now-playing] Native helper is unavailable in this build.');return;}
        try{
            child=spawnImpl(executable,[],{stdio:['pipe','pipe','ignore'],windowsHide:true});
            child.stdin.on('error',()=>{failed=true;close();});child.stdin.on('drain',()=>{blocked=false;flush();});
            child.on('error',()=>{failed=true;close();});child.on('exit',()=>{child=null;failed=true;});
            child.stdout.on('data',chunk=>{
                output+=chunk;if(output.length>16384){failed=true;close();return;}
                const lines=output.split('\n');output=lines.pop();for(const line of lines){
                    try{const command=JSON.parse(line).command;
                        if(['play','pause','play-pause','stop','next','prev'].includes(command))send('media-key-event',command);
                        else if(command?.type==='seek'&&Number.isFinite(command.seconds)&&command.seconds>=0)send('media-key-event',command);
                        else if(command?.type==='rate'&&Number.isFinite(command.value)&&command.value>=.25&&command.value<=3)send('media-key-event',command);
                    }catch(_){}
                }
            });
        }catch(_){failed=true;close();}
    }
    function update(value){pending=snapshot(value);start();flush();}
    function close(){const previous=child;child=null;pending=null;blocked=false;output='';try{previous?.stdin.end();previous?.kill();}catch(_){} }
    return {update,close};
}
module.exports={snapshot,create};
