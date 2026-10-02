'use strict';
const i18nText = require("../../shared/i18n-core").t;
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto'),{fork}=require('node:child_process');
class LanListening{
    constructor({entry,execPath=process.execPath}={}){this.entry=entry||path.resolve(__dirname,'../../../../server/src/index.js');this.execPath=execPath;this.child=null;this.value=null;this.pending=null;}
    status(){return this.value?{running:true,port:this.value.port,urls:this.value.urls}:{running:false};}
    start(){
        if(this.value)return Promise.resolve({...this.value,running:true});if(this.pending)return this.pending;
        if(!fs.existsSync(this.entry))return Promise.reject(new Error(i18nText("The LAN server is missing from this installation.")));
        const secret=crypto.randomBytes(32).toString('hex');
        const env={...process.env,ELECTRON_RUN_AS_NODE:'1',RHYTHM_LAN_ENTRY:this.entry,HOST:'0.0.0.0',PORT:'0',MAX_ROOMS:'1',CREATE_SECRET:secret,
            TELEGRAM_BOT_TOKEN:'',TELEGRAM_STATE_FILE:'',ROOM_STATE_FILE:'',CRASH_REPORTS_DIR:''};
        this.pending=new Promise((resolve,reject)=>{
            const child=this.child=fork(path.join(__dirname,'lan-server-child.js'),[],{execPath:this.execPath,env,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
            let settled=false;
            const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
            const timer=setTimeout(()=>{child.kill();finish(new Error(i18nText("LAN listener startup timed out.")));},10000);
            child.on('error',()=>finish(new Error(i18nText("Could not start the local listening server."))));
            child.on('exit',()=>{if(this.child===child){this.child=null;this.value=null;}finish(new Error(i18nText("The local listening server stopped.")));});
            child.on('message',message=>{
                if(this.child!==child)return;
                if(message?.type!=='ready'||!Number.isInteger(message.port)||message.port<1||message.port>65535)return;
                const addresses=[...new Set(Object.values(os.networkInterfaces()).flat().filter(item=>item&&item.family==='IPv4'&&!item.internal&&!item.address.startsWith('169.254.')).map(item=>item.address))];
                this.value={port:message.port,urls:addresses.map(address=>`http://${address}:${message.port}`),localUrl:`http://127.0.0.1:${message.port}`,secret};
                finish(null,{...this.value,running:true});
            });
        }).finally(()=>{this.pending=null;});return this.pending;
    }
    async stop(){const child=this.child;this.value=null;if(!child)return;this.child=null;
        await new Promise(resolve=>{if(child.exitCode!==null)return resolve();const timer=setTimeout(()=>{child.kill('SIGKILL');resolve();},3000);child.once('exit',()=>{clearTimeout(timer);resolve();});child.kill('SIGTERM');});
    }
}
module.exports={LanListening};
