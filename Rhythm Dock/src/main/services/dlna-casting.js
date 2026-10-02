'use strict';
const i18nText = require("../../shared/i18n-core").t;
const http=require('node:http'),dgram=require('node:dgram'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DOMParser}=require('@xmldom/xmldom');
const MIME={'.mp3':'audio/mpeg','.wav':'audio/wav','.flac':'audio/flac','.m4a':'audio/mp4','.aac':'audio/aac','.ogg':'audio/ogg','.opus':'audio/ogg'};
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function privateHost(host,allowLoopback=false){
    const parts=host.split('.');if(parts.length!==4||parts.some(p=>!/^\d{1,3}$/.test(p)||Number(p)>255))return false;
    const [a,b]=parts.map(Number);return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(allowLoopback&&a===127);
}
function address(value,allowLoopback=false){const url=new URL(value);
    if(url.protocol!=='http:'||url.username||url.password||!privateHost(url.hostname,allowLoopback))throw new Error(i18nText("Choose a speaker on your private IPv4 network."));return url;}
function xml(text){
    if(typeof text!=='string'||Buffer.byteLength(text)>131072||/<!DOCTYPE|<!ENTITY/i.test(text))throw new Error(i18nText("Invalid speaker description."));
    let invalid=false;const document=new DOMParser({errorHandler:{warning:()=>{invalid=true;},error:()=>{invalid=true;},fatalError:()=>{invalid=true;}}}).parseFromString(text,'text/xml');
    if(invalid||!document.documentElement)throw new Error(i18nText("Invalid speaker description."));return document;
}
const text=(element,name)=>element.getElementsByTagName(name)[0]?.textContent?.trim()||'';
function description(body,location,allowLoopback=false){
    const base=address(location,allowLoopback),document=xml(body);
    for(const service of Array.from(document.getElementsByTagName('service'))){
        const type=text(service,'serviceType');if(!/^urn:schemas-upnp-org:service:AVTransport:[1-3]$/.test(type))continue;
        const control=address(new URL(text(service,'controlURL'),base).href,allowLoopback);
        if(control.hostname!==base.hostname)throw new Error(i18nText("Speaker control must stay on the discovered device."));
        return {name:text(document,'friendlyName').slice(0,100)||base.hostname,host:base.hostname,control:control.href,type};
    }
    throw new Error(i18nText("This device does not offer DLNA audio playback."));
}
function request(url,{body='',action='',type=''}={}){
    return new Promise((resolve,reject)=>{const headers=body?{'Content-Type':'text/xml; charset="utf-8"',SOAPAction:`"${type}#${action}"`,'Content-Length':Buffer.byteLength(body)}:{};
        const req=http.request(url,{method:body?'POST':'GET',headers,agent:false},res=>{
            let size=0,chunks=[];res.on('data',chunk=>{size+=chunk.length;if(size>131072)req.destroy(new Error(i18nText("Speaker response is too large.")));else chunks.push(chunk);});
            res.on('error',reject);res.on('end',()=>{const result=Buffer.concat(chunks).toString('utf8');
                if(res.statusCode!==200)return reject(new Error(i18nText("Speaker rejected {0} ({1}).",{0:(action||'discovery'),1:(res.statusCode)})));
                if(/<(?:\w+:)?Fault\b/.test(result))return reject(new Error(i18nText("Speaker rejected this playback command.")));resolve(result);});
        });const deadline=setTimeout(()=>req.destroy(new Error(i18nText("Speaker did not respond."))),4000);
        req.once('close',()=>clearTimeout(deadline));req.on('error',reject);req.end(body);
    });
}
function discoverLocations(){return new Promise((resolve,reject)=>{
    const socket=dgram.createSocket('udp4'),locations=new Set();let finished=false;
    const finish=error=>{if(finished)return;finished=true;clearTimeout(timer);try{socket.close();}catch(_){}error?reject(error):resolve([...locations]);};
    const timer=setTimeout(()=>finish(),3200);socket.on('error',finish);
    socket.on('message',(bytes,peer)=>{if(bytes.length>8192||locations.size>=32||!privateHost(peer.address))return;
        const match=/^location:\s*(.+)$/im.exec(bytes.toString());if(!match)return;
        try{const url=address(match[1].trim());if(url.hostname===peer.address)locations.add(url.href);}catch(_){}
    });socket.bind(0,()=>socket.send(Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n'),1900,'239.255.255.250',error=>{if(error)finish(error);}));
});}
function localAddress(host){return new Promise((resolve,reject)=>{const socket=dgram.createSocket('udp4');socket.once('error',error=>{socket.close();reject(error);});
    socket.connect(9,host,()=>{const result=socket.address().address;socket.close();resolve(result);});});}
class Casting{
    constructor({requestImpl=request,discoverImpl=discoverLocations,allowLoopback=false}={}){this.request=requestImpl;this.discoverLocations=discoverImpl;this.allowLoopback=allowLoopback;this.devices=new Map();this.server=null;this.active=null;this.busy=false;}
    async discover(){const locations=await this.discoverLocations(),found=[];this.devices.clear();
        for(let i=0;i<locations.length;i+=4){const results=await Promise.allSettled(locations.slice(i,i+4).map(async location=>{
            address(location,this.allowLoopback);return description(await this.request(location),location,this.allowLoopback);}));
            for(const result of results)if(result.status==='fulfilled'){const id=crypto.randomUUID();this.devices.set(id,result.value);found.push({id,name:result.value.name});}}
        return found;
    }
    async command(device,action,values={}){const body=`<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${device.type}"><InstanceID>0</InstanceID>${Object.entries(values).map(([key,value])=>`<${key}>${escape(value)}</${key}>`).join('')}</u:${action}></s:Body></s:Envelope>`;
        await this.request(device.control,{body,action,type:device.type});}
    async play({deviceId,filePath,title=''}){
        if(this.busy)throw new Error(i18nText("A casting operation is already running."));this.busy=true;
        try{
            const device=this.devices.get(deviceId);if(!device)throw new Error(i18nText("Scan and select a speaker first."));
            if(typeof filePath!=='string'||!path.isAbsolute(filePath))throw new Error(i18nText("Choose a local song to cast."));
            const mime=MIME[path.extname(filePath).toLowerCase()],stat=fs.statSync(filePath);
            if(!mime||!stat.isFile()||stat.size<1||stat.size>2*1024**3)throw new Error(i18nText("Cast a supported local audio file under 2 GB."));
            await this.stop();const token=crypto.randomBytes(24).toString('hex'),route='/'+token;
            this.server=http.createServer((req,res)=>{
                const peer=req.socket.remoteAddress?.replace(/^::ffff:/,'');
                if(peer!==device.host||req.url!==route||!['GET',i18nText("HEAD")].includes(req.method)){res.writeHead(404);res.end();return;}
                let current;try{current=fs.statSync(filePath);}catch(_){res.writeHead(410);res.end();return;}
                if(current.size!==stat.size||current.mtimeMs!==stat.mtimeMs){res.writeHead(410);res.end();return;}
                let start=0,end=stat.size-1,partial=false;const range=req.headers.range;
                if(range){const match=/^bytes=(\d*)-(\d*)$/.exec(range);if(!match||(!match[1]&&!match[2])){res.writeHead(416);res.end();return;}
                    start=match[1]?Number(match[1]):Math.max(0,stat.size-Number(match[2]));end=match[1]&&match[2]?Math.min(end,Number(match[2])):end;partial=true;
                    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=stat.size){res.writeHead(416,{'Content-Range':`bytes */${stat.size}`});res.end();return;}}
                const headers={'Content-Type':mime,'Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'no-store','transferMode.dlna.org':'Streaming','contentFeatures.dlna.org':'DLNA.ORG_OP=01;DLNA.ORG_CI=0'};
                if(partial)headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;res.writeHead(partial?206:200,headers);
                if(req.method==='HEAD'){res.end();return;}const stream=fs.createReadStream(filePath,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
            });this.server.on('error',()=>{});
            await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(0,'0.0.0.0',resolve);});
            const host=await localAddress(device.host),url=`http://${host}:${this.server.address().port}${route}`;
            const metadata=`<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="1" parentID="0" restricted="1"><dc:title>${escape(title||path.basename(filePath))}</dc:title><upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo="http-get:*:${mime}:*" size="${stat.size}">${escape(url)}</res></item></DIDL-Lite>`;
            this.active=device;await this.command(device,'SetAVTransportURI',{CurrentURI:url,CurrentURIMetaData:metadata});await this.command(device,'Play',{Speed:'1'});
            return {name:device.name};
        }catch(error){await this.stop();throw error;}finally{this.busy=false;}
    }
    async control(action){if(!this.active)throw new Error(i18nText("No speaker is playing."));if(!['Play','Pause','Stop'].includes(action))throw new Error(i18nText("Unsupported speaker control."));
        if(action==='Stop')return this.stop();await this.command(this.active,action,action==='Play'?{Speed:'1'}:{});return true;}
    async stop(){const device=this.active;this.active=null;const server=this.server;this.server=null;
        if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
        if(device)try{await this.command(device,'Stop');}catch(_){}return true;}
}
module.exports={Casting,address,description,escape};
