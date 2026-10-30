'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),output=path.join(root,'dist/web');
const files={
    'index.html':'pwa/app/index.html','app.js':'pwa/app/app.js','style.css':'pwa/app/style.css',
    'shared/platform-contract.js':'src/shared/platform-contract.js',
    'platform/web.js':'src/renderer/js/platform/web.js','assets/icon.svg':'pwa/phase1/icon.svg'
};
function build(){
    const hashes={};
    for(const[target,source]of Object.entries(files)){
        const bytes=fs.readFileSync(path.join(root,source));
        if(/\.(js|html|css)$/.test(target)&&/\brequire\s*\(|window\.api\b|https?:\/\//.test(bytes.toString()))throw new Error(`Nonportable web dependency: ${source}`);
        const filename=path.join(output,target);fs.mkdirSync(path.dirname(filename),{recursive:true});fs.writeFileSync(filename,bytes);
        hashes[target]=crypto.createHash('sha256').update(bytes).digest('hex');
    }
    // Fail closed on leftover outputs rather than ship an old service worker or
    // script. No recursive cleanup can accidentally target desktop dist files.
    const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(path.join(dir,entry.name)):[path.relative(output,path.join(dir,entry.name)).replace(/\\/g,'/')]);
    for(const file of walk(output))if(!(file in files)&&file!=='assets.json')throw new Error(`Unexpected web output: ${file}; review it before building.`);
    fs.writeFileSync(path.join(output,'assets.json'),JSON.stringify({format:'rhythm-web-assets',version:1,files:hashes},null,2)+'\n');
    return output;
}
if(require.main===module)console.log(`Web shell built: ${build()}`);
module.exports={build,files};
