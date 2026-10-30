'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {build,files}=require('./build-pwa');
function createServer(){
    const root=build(),allowed=new Set([...Object.keys(files),'assets.json']);
    return http.createServer(async(req,res)=>{
        try{
            if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
            const url=new URL(req.url,'http://localhost');let name=decodeURIComponent(url.pathname).slice(1)||'index.html';
            if(!allowed.has(name)){res.writeHead(404);res.end('Not found');return;}
            const bytes=await fs.promises.readFile(path.join(root,name));
            const type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[path.extname(name)];
            res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
            res.end(req.method==='HEAD'?undefined:bytes);
        }catch(_){res.writeHead(404);res.end();}
    });
}
if(require.main===module)createServer().listen(Number(process.env.PORT||4174),'127.0.0.1',()=>console.log('Web shell: http://localhost:'+(process.env.PORT||4174)));
module.exports={createServer};
