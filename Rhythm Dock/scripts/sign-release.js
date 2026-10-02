'use strict';
// Run offline: node scripts/sign-release.js unsigned.json private-key.pem release.json
// Never bundle or upload the private key. Public policy and signed payload are publishable.
const fs=require('node:fs'),crypto=require('node:crypto');
const [input,keyFile,output]=process.argv.slice(2);
if(!input||!keyFile||!output)throw new Error('Supply unsigned manifest, private Ed25519 key and output paths.');
const bytes=fs.readFileSync(input);if(bytes.length>49152)throw new Error('Release manifest is too large.');
const data=JSON.parse(bytes.toString('utf8'));require('../src/main/services/updates').newer(data.version,'0.0.0');
const key=crypto.createPrivateKey(fs.readFileSync(keyFile));if(key.asymmetricKeyType!=='ed25519')throw new Error('Use an Ed25519 signing key.');
const payload=Buffer.from(JSON.stringify(data)),envelope={payload:payload.toString('base64'),signature:crypto.sign(null,payload,key).toString('base64')};
for(const target of Object.keys(data.files||{})){const separator=target.indexOf('-'),platform=target.slice(0,separator),arch=target.slice(separator+1);
    require('../src/main/services/updates').verify(envelope,{publicKey:crypto.createPublicKey(key),currentVersion:'0.0.0',platform,arch});}
fs.writeFileSync(output,JSON.stringify(envelope,null,2)+'\n',{flag:'wx'});
console.log('Signed release manifest written. Keep the private signing key offline.');
