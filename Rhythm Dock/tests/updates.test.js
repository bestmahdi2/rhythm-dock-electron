'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Updates,verify,newer}=require('../src/main/services/updates');
const keys=crypto.generateKeyPairSync('ed25519'),publicKey=keys.publicKey.export({type:'spki',format:'pem'}),bytes=Buffer.from('signed fixture installer'),now=Date.now();
const data={version:'1.7.0',issuedAt:now-1000,expiresAt:now+86400000,files:{'win32-x64':{url:'https://updates.example.test/RhythmDock.exe',size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}}};
const signed=value=>{const payload=Buffer.from(JSON.stringify(value));return {payload:payload.toString('base64'),signature:crypto.sign(null,payload,keys.privateKey).toString('base64')};};
const options={publicKey,currentVersion:'1.6.0',platform:'win32',arch:'x64',now};assert.equal(verify(signed(data),options).version,'1.7.0');assert.equal(newer('1.10.0','1.9.0'),true);assert.equal(verify(signed({...data,version:'1.5.0'}),options),null);
assert.throws(()=>verify({...signed(data),signature:Buffer.alloc(64).toString('base64')},options),/signature/);assert.throws(()=>verify(signed({...data,expiresAt:now-1}),options),/expired/);
(async()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-updates-'));let backedUp=false,opened=false,corrupt=false;
    fs.writeFileSync(path.join(root,'unsigned.json'),JSON.stringify(data));fs.writeFileSync(path.join(root,'key.pem'),keys.privateKey.export({type:'pkcs8',format:'pem'}));
    require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'../scripts/sign-release.js'),path.join(root,'unsigned.json'),path.join(root,'key.pem'),path.join(root,'release.json')]);
    assert.equal(verify(JSON.parse(fs.readFileSync(path.join(root,'release.json'),'utf8')),options).version,'1.7.0');
    const updates=new Updates({root,policy:{manifestUrl:'https://updates.example.test/release.json',publicKey,installerSafety:{win32:false}},currentVersion:'1.6.0',platform:'win32',arch:'x64',packaged:true,
        fetchImpl:async url=>new Response(url.endsWith('.json')?JSON.stringify(signed(data)):corrupt?'bad bytes':bytes),backup:async()=>{backedUp=true;},openInstaller:async()=>{assert(backedUp);opened=true;}});
    try{await updates.check();await updates.download();assert.equal(updates.status().downloaded,true);await assert.rejects(updates.install(),/safety/);assert.equal(opened,false);
        updates.policy.installerSafety.win32=true;await updates.install();assert(opened);fs.appendFileSync(updates.file,'tampered');await assert.rejects(updates.install(),/changed/);
        corrupt=true;await assert.rejects(updates.download(),/hash/);assert.equal(fs.readdirSync(root).some(name=>name.endsWith('.partial')),false);
        updates.portable=true;assert.equal(updates.status().installAllowed,false);
        console.log('Signed updates, expiry/downgrade protection, bounded/hash-verified download, tamper rejection, backup ordering and disabled installer gate passed.');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
