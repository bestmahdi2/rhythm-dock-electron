'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Casting,address,description}=require('../src/main/services/dlna-casting');
const document=host=>`<root><device><friendlyName>Fixture speaker</friendlyName><serviceList><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>http://${host}/control</controlURL></service></serviceList></device></root>`;
assert.equal(address('http://192.168.1.2:1400/device.xml').hostname,'192.168.1.2');
for(const url of ['http://127.0.0.1/x','https://192.168.1.2/x','http://example.com/x','http://user@192.168.1.2/x','http://169.254.169.254/x'])assert.throws(()=>address(url));
assert.throws(()=>description('<!DOCTYPE x [<!ENTITY y "bad">]><root/>','http://192.168.1.2/x'));
assert.throws(()=>description(document('192.168.1.3'),'http://192.168.1.2/x'),/discovered device/);
const get=(url,headers={})=>new Promise((resolve,reject)=>{http.get(url,{headers},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks),headers:res.headers}));}).on('error',reject);});
(async()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-cast-')),file=path.join(root,'song.mp3'),commands=[];fs.writeFileSync(file,'fixture-audio-bytes');let uri='';
    let speakerAddress='';const speaker=http.createServer((req,res)=>{
        if(req.method==='GET'){res.end(document(speakerAddress));return;}
        let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
            const action=req.headers.soapaction?.split('#')[1]?.replace('"','');commands.push(action);
            if(action==='SetAVTransportURI'){uri=/<CurrentURI>([^<]+)<\/CurrentURI>/.exec(body)[1];assert.ok(body.includes('A &amp;amp; B'),'metadata must be escaped inside SOAP XML');}
            res.writeHead(200,{'Content-Type':'text/xml'});res.end('<ok/>');});
    });await new Promise(resolve=>speaker.listen(0,'127.0.0.1',resolve));speakerAddress='127.0.0.1:'+speaker.address().port;
    const casting=new Casting({allowLoopback:true,discoverImpl:async()=>['http://'+speakerAddress+'/device.xml']});
    try{
        const devices=await casting.discover();assert.equal(devices[0].name,'Fixture speaker');assert.equal('control' in devices[0],false);
        await casting.play({deviceId:devices[0].id,filePath:file,title:'A & B'});assert.deepEqual(commands,['SetAVTransportURI','Play']);
        assert.deepEqual((await get(uri)).body,fs.readFileSync(file));
        const range=await get(uri,{Range:'bytes=2-5'});assert.equal(range.status,206);assert.equal(range.body.toString(),'xtur');
        assert.equal((await get(uri,{Range:'bytes=99-100'})).status,416);
        assert.equal((await get(new URL('/unknown',uri).href)).status,404);
        await casting.control('Pause');await casting.control('Play');assert.deepEqual(commands.slice(-2),['Pause','Play']);
        fs.appendFileSync(file,'changed');assert.equal((await get(uri)).status,410);
        await casting.stop();await assert.rejects(get(uri));assert.equal(commands.at(-1),'Stop');assert.equal(casting.server,null);
        await assert.rejects(casting.play({deviceId:'missing',filePath:file}),/Scan/);
        console.log('DLNA discovery validation, SOAP transport, actual file/range relay, changed-source refusal and cleanup passed.');
    }finally{await casting.stop();speaker.closeAllConnections();await new Promise(resolve=>speaker.close(resolve));fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
