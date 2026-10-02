'use strict';
const i18nText = require("../../shared/i18n-core").t;
const {spawn,execFile}=require('node:child_process'),net=require('node:net'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
function argumentsFor(socket,device,platform=process.platform,testOutput){
    const driver={win32:'wasapi',darwin:'coreaudio',linux:'alsa'}[platform];if(!driver)throw new Error(i18nText("Native output is unavailable on this platform."));
    if(device!==''&&(!device.startsWith(driver+'/')||device.length>500||/[\r\n\0]/.test(device)))throw new Error(i18nText("Choose a native device for this platform."));
    return ['--no-config','--load-scripts=no','--ytdl=no','--idle=yes','--no-video','--terminal=no','--input-default-bindings=no','--keep-open=yes',
        '--audio-exclusive=yes','--audio-fallback-to-null=no','--audio-samplerate=0','--audio-channels=auto','--gapless-audio=no',
        '--volume=30','--volume-max=100','--replaygain=no','--speed=1','--audio-pitch-correction=no','--af=',
        '--input-ipc-server='+socket,...(testOutput?['--ao='+testOutput]:device?['--audio-device='+device]:['--ao='+driver])];
}
class NativeOutput{
    constructor({getExecutable=()=> 'mpv',testOutput}={}){this.getExecutable=getExecutable;this.testOutput=testOutput;this.child=null;this.socket=null;this.pending=new Map();this.sequence=0;this.state={running:false};this.device='';this.busy=false;this.temp=null;}
    devices(){return new Promise((resolve,reject)=>execFile(this.getExecutable(),['--no-config','--load-scripts=no','--ytdl=no','--audio-device=help'],{timeout:6000,maxBuffer:524288,windowsHide:true},(error,stdout)=>{
        if(error)return reject(new Error(i18nText("Configure an mpv executable with native audio support first.")));
        const prefix={win32:'wasapi/',darwin:'coreaudio/',linux:'alsa/'}[process.platform];
        const rows=stdout.split(/\r?\n/).flatMap(line=>{const match=/^\s*'([^']+)'\s+\((.+)\)\s*$/.exec(line);return match&&match[1].startsWith(prefix)?[{id:match[1],name:match[2].slice(0,200)}]:[];});resolve(rows.slice(0,100));
    }));}
    status(){return {...this.state};}
    command(command){return new Promise((resolve,reject)=>{
        if(!this.socket||this.socket.destroyed)return reject(new Error(i18nText("Native player is stopped.")));if(this.pending.size>=32)return reject(new Error(i18nText("Too many native playback commands.")));
        const id=++this.sequence,timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(i18nText("Native player did not respond.")));},4000);
        this.pending.set(id,{resolve,reject,timer});this.socket.write(JSON.stringify({command,request_id:id})+'\n');
    });}
    async launch(device){
        await this.close();this.device=device;this.temp=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-native-'));
        const endpoint=process.platform==='win32'?'\\\\.\\pipe\\rhythm-'+crypto.randomUUID():path.join(this.temp,'player.sock');
        this.child=spawn(this.getExecutable(),argumentsFor(endpoint,device,process.platform,this.testOutput),{stdio:'ignore',windowsHide:true});
        const child=this.child;let failed=false;child.once('error',()=>{failed=true;});child.once('exit',()=>{failed=true;if(this.child===child){this.state={running:false};this.socket?.destroy();}});
        try{
            const until=Date.now()+8000;let socket;
            while(!socket&&Date.now()<until&&!failed&&this.child===child){socket=await new Promise(resolve=>{const candidate=net.createConnection(endpoint);candidate.once('connect',()=>resolve(candidate));candidate.once('error',()=>{candidate.destroy();resolve(null);});});if(!socket)await new Promise(resolve=>setTimeout(resolve,80));}
            if(!socket)throw new Error(i18nText("Could not start mpv native output. Check the executable and selected device."));
            this.socket=socket;this.state={running:true,paused:true,position:0,duration:0,device};let buffer='';
            socket.on('data',chunk=>{buffer+=chunk;if(buffer.length>131072){socket.destroy();return;}const lines=buffer.split('\n');buffer=lines.pop();for(const line of lines)try{
                const value=JSON.parse(line),pending=this.pending.get(value.request_id);
                if(pending){clearTimeout(pending.timer);this.pending.delete(value.request_id);value.error==='success'?pending.resolve(value.data):pending.reject(new Error(i18nText("Native player rejected the command.")));}
                if(value.event==='property-change'){const names={'pause':'paused','time-pos':'position','duration':'duration','volume':'volume','audio-params':'sourceFormat','audio-out-params':'outputFormat','current-ao':'driver','eof-reached':'ended'};
                    if(names[value.name])this.state[names[value.name]]=value.data;}
                if(value.event==='end-file'&&value.reason==='error')this.state.error='Native output could not play this file or negotiate the device format.';
            }catch(_){} });
            socket.on('error',()=>{});socket.on('close',()=>{for(const item of this.pending.values()){clearTimeout(item.timer);item.reject(new Error(i18nText("Native player disconnected.")));}this.pending.clear();this.state.running=false;});
            for(const [index,name] of ['pause','time-pos','duration','volume','audio-params','audio-out-params','current-ao','eof-reached'].entries())await this.command(['observe_property',index,name]);
        }catch(error){await this.close();throw error;}
    }
    async play({filePath,device=''}){
        if(this.busy)throw new Error(i18nText("Native player is starting."));this.busy=true;
        try{
            if(typeof filePath!=='string'||!path.isAbsolute(filePath)||!fs.statSync(filePath).isFile()||!/\.(mp3|flac|wav|m4a|aac|ogg|opus|aiff?|wma|ape|wv|m4b)$/i.test(filePath))throw new Error(i18nText("Choose a supported local audio file."));
            if(!this.state.running||device!==this.device)await this.launch(device);
            delete this.state.error;this.state.ended=false;await this.command(['loadfile',filePath,'replace']);await this.command(['set_property','pause',false]);return this.status();
        }finally{this.busy=false;}
    }
    async control({action,seconds,volume}){
        if(action==='stop'){await this.close();return true;}
        if(action==='pause'||action==='resume')return this.command(['set_property','pause',action==='pause']);
        if(action==='seek'&&Number.isFinite(seconds)&&seconds>=0&&seconds<=864000)return this.command(['seek',seconds,'absolute']);
        if(action==='volume'&&Number.isFinite(volume)&&volume>=0&&volume<=100)return this.command(['set_property','volume',volume]);
        throw new Error(i18nText("Choose pause, resume, stop or a valid seek position."));
    }
    async close(){const child=this.child;this.child=null;this.socket?.destroy();this.socket=null;this.state={running:false};
        if(child&&child.exitCode===null){child.kill();await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill('SIGKILL');resolve();},1000);child.once('exit',()=>{clearTimeout(timer);resolve();});});}
        if(this.temp){const target=path.resolve(this.temp),base=path.resolve(os.tmpdir());
            if(path.dirname(target)===base&&/^rhythm-native-[A-Za-z0-9]+$/.test(path.basename(target)))try{fs.rmSync(target,{recursive:true,force:true});}catch(_){}this.temp=null;}
    }
}
module.exports={NativeOutput,argumentsFor};
