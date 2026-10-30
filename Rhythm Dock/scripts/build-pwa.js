'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),output=path.join(root,'dist/web');
const files={
    'index.html':'pwa/app/index.html','app.js':'pwa/app/app.js','style.css':'pwa/app/style.css',
    'shared/platform-contract.js':'src/shared/platform-contract.js',
    'platform/web.js':'src/renderer/js/platform/web.js','assets/icon.svg':'pwa/phase1/icon.svg'
    ,'platform/storage.js':'src/renderer/js/platform/storage.js'
    ,'offline.js':'pwa/app/offline.js','manifest.webmanifest':'pwa/app/manifest.webmanifest',
    'assets/icon-192.png':'pwa/phase1/icon-192.png','assets/icon-512.png':'pwa/phase1/icon-512.png',
    'assets/icon-maskable.png':'pwa/phase1/icon-maskable.png'
    ,'library.js':'pwa/app/library.js','lyrics-parser.js':'src/renderer/js/lyrics-parser.js'
    ,'playback.js':'pwa/app/playback.js'
};
function build(){
    const hashes={};
    const bundle=require('../pwa/node_modules/esbuild').buildSync({entryPoints:[path.join(root,'pwa/app/metadata-worker.js')],bundle:true,platform:'browser',format:'iife',write:false,minify:true,legalComments:'inline',metafile:true});
    for(const input of Object.keys(bundle.metafile.inputs))if(/\bnode:/.test(input))throw new Error('Node dependency in worker');
    const notices=new Map();
    for(const input of Object.keys(bundle.metafile.inputs)){
        let directory=path.dirname(path.resolve(input));
        while(directory!==path.dirname(directory)){
            if(fs.existsSync(path.join(directory,'package.json'))){
                const pkg=JSON.parse(fs.readFileSync(path.join(directory,'package.json'),'utf8'));
                const license=fs.readdirSync(directory).find(name=>/^licen[sc]e(?:\.|$)/i.test(name));
                if(license)notices.set(pkg.name,`${pkg.name} ${pkg.version}\n${fs.readFileSync(path.join(directory,license),'utf8')}`);
                break;
            }directory=path.dirname(directory);
        }
    }
    const notice='/* Bundled dependency notices\n'+[...notices.values()].join('\n\n').replace(/\*\//g,'* /')+'\n*/\n';
    fs.mkdirSync(output,{recursive:true});const workerBytes=Buffer.concat([Buffer.from(notice),Buffer.from(bundle.outputFiles[0].contents)]);
    fs.writeFileSync(path.join(output,'metadata-worker.js'),workerBytes);hashes['metadata-worker.js']=crypto.createHash('sha256').update(workerBytes).digest('hex');
    for(const[target,source]of Object.entries(files)){
        const bytes=fs.readFileSync(path.join(root,source));
        if(/\.(js|html|css)$/.test(target)&&/\brequire\s*\(|window\.api\b|https?:\/\//.test(bytes.toString()))throw new Error(`Nonportable web dependency: ${source}`);
        const filename=path.join(output,target);fs.mkdirSync(path.dirname(filename),{recursive:true});fs.writeFileSync(filename,bytes);
        hashes[target]=crypto.createHash('sha256').update(bytes).digest('hex');
    }
    // Fail closed on leftover outputs rather than ship an old service worker or
    // script. No recursive cleanup can accidentally target desktop dist files.
    const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(path.join(dir,entry.name)):[path.relative(output,path.join(dir,entry.name)).replace(/\\/g,'/')]);
    for(const file of walk(output))if(!(file in files)&&!['assets.json','sw.js','metadata-worker.js'].includes(file))throw new Error(`Unexpected web output: ${file}; review it before building.`);
    const template=fs.readFileSync(path.join(root,'pwa/app/sw.template.js'),'utf8');
    const version=crypto.createHash('sha256').update(JSON.stringify(hashes)+template).digest('hex').slice(0,20);
    const worker=template.replace('__SHELL_VERSION__',version).replace('__SHELL_ENTRIES__',JSON.stringify(hashes));
    fs.writeFileSync(path.join(output,'sw.js'),worker);
    hashes['sw.js']=crypto.createHash('sha256').update(worker).digest('hex');
    fs.writeFileSync(path.join(output,'assets.json'),JSON.stringify({format:'rhythm-web-assets',version:1,files:hashes},null,2)+'\n');
    return output;
}
if(require.main===module)console.log(`Web shell built: ${build()}`);
module.exports={build,files};
