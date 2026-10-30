'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {build,files}=require('./build-pwa');
function createServer({base='/',transform,buildAssets=true}={}){
    if(!base.startsWith('/')||!base.endsWith('/'))throw new Error('Base path must start/end with slash.');
    const root=buildAssets?build():path.resolve(__dirname,'../dist/web'),allowed=new Set([...Object.keys(files),'assets.json','sw.js','metadata-worker.js']);
    return http.createServer(async(req,res)=>{
        try{
            if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
            const url=new URL(req.url,'http://localhost');
            if(base!=='/'&&url.pathname===base.slice(0,-1)){res.writeHead(302,{Location:base});res.end();return;}
            if(!url.pathname.startsWith(base)){res.writeHead(404);res.end();return;}
            let name=decodeURIComponent(url.pathname).slice(base.length)||'index.html';
            if(['player','library','settings'].includes(name))name='index.html';
            if(!allowed.has(name)){res.writeHead(404);res.end('Not found');return;}
            const bytes=await fs.promises.readFile(path.join(root,name));
            const body=transform?transform(name,bytes):bytes;
            const type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json'}[path.extname(name)];
            res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache, max-age=0, must-revalidate','X-Content-Type-Options':'nosniff',...(name==='sw.js'?{'Service-Worker-Allowed':base}:{})});
            res.end(req.method==='HEAD'?undefined:body);
        }catch(_){res.writeHead(404);res.end();}
    });
}
if(require.main===module)createServer().listen(Number(process.env.PORT||4174),'127.0.0.1',()=>console.log('Web shell: http://localhost:'+(process.env.PORT||4174)));
module.exports={createServer};
