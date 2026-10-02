'use strict';
const i18nText = require("../../shared/i18n-core").t;
const https=require('node:https'),dns=require('node:dns'),net=require('node:net');
const blocked=new net.BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['192.0.0.0',24],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]])blocked.addSubnet(address,prefix);
function address(value){const url=require('./remote-cache').validateUrl(value);if(url.port&&url.port!=='443')throw new Error(i18nText("HLS uses public HTTPS port 443."));
    if(net.isIP(url.hostname)===4&&blocked.check(url.hostname,'ipv4'))throw new Error(i18nText("HLS requires a public network address."));
    if(url.hostname.startsWith('['))throw new Error(i18nText("Use a public hostname or IPv4 address for this HLS loader."));return url;}
function lookup(host,options,callback){dns.lookup(host,{all:true,family:4},(error,rows)=>{
    if(error)return callback(error);const entry=rows.find(row=>!blocked.check(row.address,'ipv4'));
    if(!entry)return callback(new Error(i18nText("HLS requires a public network address.")));
    callback(null,options.all?[entry]:entry.address,entry.family);
});}
function request(value,{signal,binary=false,start,end,getImpl=https.get}={},redirects=0){return new Promise((resolve,reject)=>{
    let url;try{url=address(value);}catch(error){return reject(error);}
    const limit=binary?20*1024*1024:1024*1024,headers={};
    if(start!=null){if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(end)||end<=start||end-start>limit)return reject(new Error(i18nText("Invalid HLS byte range.")));headers.Range=`bytes=${start}-${end-1}`;}
    let done=false,req;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(result);};
    const abort=()=>{req?.destroy();finish(new Error(i18nText("HLS request cancelled.")));};
    const timer=setTimeout(()=>{req?.destroy();finish(new Error(i18nText("HLS request timed out.")));},20000);
    if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});
    req=getImpl(url,{headers,lookup,agent:false},response=>{
        if([301,302,303,307,308].includes(response.statusCode)){
            response.resume();if(redirects>=3||!response.headers.location)return finish(new Error(i18nText("Too many HLS redirects.")));
            let target;try{target=address(new URL(response.headers.location,url).href);}catch(error){return finish(error);}
            request(target,{signal,binary,start,end,getImpl},redirects+1).then(result=>finish(null,result),error=>finish(error));return;
        }
        if(![200,206].includes(response.statusCode)){response.destroy();return finish(new Error(i18nText("HLS stream request failed.")));}
        if(Number(response.headers['content-length'])>limit){response.destroy();return finish(new Error(i18nText("HLS response is too large.")));}
        const chunks=[];let size=0;
        response.on('data',chunk=>{size+=chunk.length;if(size>limit){response.destroy();finish(new Error(i18nText("HLS response is too large.")));}else chunks.push(chunk);});
        response.on('error',error=>finish(error));response.on('aborted',()=>finish(new Error(i18nText("HLS response was interrupted."))));
        response.on('end',()=>{const data=Buffer.concat(chunks);finish(null,{url:url.href,data:binary?new Uint8Array(data):data.toString('utf8'),size});});
    });req.on('error',error=>finish(error));
});}
module.exports={request,address,lookup};
