'use strict';
const i18nText = require("../../shared/i18n-core").t;
const http=require('node:http'),crypto=require('node:crypto');
const ID=/^[a-zA-Z0-9]{22}$/,CLIENT=/^[a-f0-9]{32}$/i;
function address(value){
    let kind,id;const uri=/^spotify:(track|album|playlist):([a-zA-Z0-9]{22})$/.exec(String(value));
    if(uri)[,kind,id]=uri;else{const url=new URL(value);if(url.protocol!=='https:'||url.hostname!=='open.spotify.com'||url.port||url.username||url.password)throw new Error(i18nText("Enter a Spotify track, album or playlist link."));
        const match=/^\/(?:intl-[a-z]{2}\/)?(track|album|playlist)\/([a-zA-Z0-9]{22})\/?$/.exec(url.pathname);if(!match)throw new Error(i18nText("Enter a Spotify track, album or playlist link."));[,kind,id]=match;}
    return {kind,id,uri:`spotify:${kind}:${id}`,url:`https://open.spotify.com/${kind}/${id}`};
}
const normalize=value=>String(value||'').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function matchLocal(track,candidates){
    const title=normalize(track.title),artists=(track.artists||[]).map(normalize);
    if(!title||!artists.length)return [];
    return candidates.filter(row=>normalize(row.title)===title&&artists.includes(normalize(row.artist))&&
        (!track.durationSeconds||!row.durationSeconds||Math.abs(track.durationSeconds-row.durationSeconds)<=Math.max(3,track.durationSeconds*.02))).slice(0,5)
        .map(row=>({filePath:row.filePath,title:row.title,artist:row.artist}));
}
class Spotify{
    constructor({getConfig,saveConfig,openExternal,fetchImpl=fetch}){Object.assign(this,{getConfig,saveConfig,openExternal,fetchImpl});this.pending=null;this.error='';this.epoch=0;this.refreshing=null;}
    status(){const c=this.getConfig();return {clientId:c.clientId||'',connected:Boolean(c.refreshToken),pending:Boolean(this.pending),error:this.error,redirectUri:'http://127.0.0.1/spotify/callback'};}
    configure(clientId){if(!CLIENT.test(clientId))throw new Error(i18nText("Enter your Spotify application client ID."));this.cancel();this.epoch++;this.saveConfig({clientId});this.error='';return this.status();}
    cancel(){const pending=this.pending;this.pending=null;if(pending){clearTimeout(pending.timer);pending.server.closeAllConnections();pending.server.close();}}
    disconnect(){this.cancel();this.epoch++;this.saveConfig({clientId:this.getConfig().clientId||''});this.error='';return true;}
    async json(url,options={}){
        const response=await this.fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
        if(!response.ok){const messages={401:'Spotify authorization expired. Reconnect your account.',403:'Spotify denied access. Check Premium, app access and playlist ownership.',404:'Spotify could not find an active player. Open Spotify on your device first.',429:'Spotify is busy. Wait before trying again.'};
            throw new Error(messages[response.status]||`Spotify request failed (${response.status}).`);}
        if(response.status===204)return {};
        const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>2*1024**2)throw new Error(i18nText("Spotify response is too large."));chunks.push(Buffer.from(chunk));}
        try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch(_){throw new Error(i18nText("Spotify returned an invalid response."));}
    }
    async start(){
        const c=this.getConfig();if(!CLIENT.test(c.clientId||''))throw new Error(i18nText("Save a Spotify client ID first."));this.cancel();this.error='';const epoch=++this.epoch;
        const verifier=crypto.randomBytes(48).toString('base64url'),state=crypto.randomBytes(24).toString('hex');
        const pending={state,verifier,server:null,timer:null,used:false,epoch};
        const server=http.createServer(async(req,res)=>{
            const url=new URL(req.url,'http://127.0.0.1');
            if(req.method!=='GET'||url.pathname!=='/spotify/callback'||req.headers.host!==`127.0.0.1:${server.address()?.port}`){res.writeHead(404);res.end();return;}
            if(this.pending!==pending||pending.used||url.searchParams.get('state')!==state){res.writeHead(400);res.end('Invalid or expired sign-in.');return;}
            pending.used=true;const code=url.searchParams.get('code');
            res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');
            try{
                if(url.searchParams.has('error')||!code||code.length>4096)throw new Error(i18nText("Spotify sign-in was cancelled."));
                const data=await this.json('https://accounts.spotify.com/api/token',{method:'POST',body:new URLSearchParams({grant_type:'authorization_code',client_id:c.clientId,code,redirect_uri:pending.redirectUri,code_verifier:verifier})});
                if(epoch!==this.epoch)throw new Error(i18nText("Spotify sign-in was cancelled."));this.storeToken(data,c,true);res.end('Spotify connected. You can close this page and return to Rhythm Dock.');
            }catch(error){if(epoch===this.epoch)this.error=error.message;res.writeHead(400);res.end('Could not connect. Return to Rhythm Dock for details.');}
            finally{if(this.pending===pending)this.cancel();}
        });pending.server=server;this.pending=pending;
        try{
            await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
            pending.redirectUri=`http://127.0.0.1:${server.address().port}/spotify/callback`;
            pending.timer=setTimeout(()=>{if(this.pending===pending){this.error='Spotify sign-in timed out. Try again.';this.cancel();}},180000);pending.timer.unref();
            const url=new URL('https://accounts.spotify.com/authorize');url.search=new URLSearchParams({response_type:'code',client_id:c.clientId,redirect_uri:pending.redirectUri,state,
                code_challenge_method:'S256',code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),scope:'playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state'}).toString();
            await this.openExternal(url.href);return this.status();
        }catch(error){this.cancel();throw error;}
    }
    storeToken(data,previous,requireRefresh=false){
        if(typeof data.access_token!=='string'||data.access_token.length>4096||!data.access_token||!Number.isFinite(data.expires_in)||data.expires_in<=0||
            (requireRefresh&&!data.refresh_token))throw new Error(i18nText("Spotify returned an invalid authorization."));
        const refreshToken=data.refresh_token||previous.refreshToken;if(typeof refreshToken!=='string'||refreshToken.length>4096)throw new Error(i18nText("Spotify returned an invalid authorization."));
        this.saveConfig({...previous,accessToken:data.access_token,refreshToken,expiresAt:Date.now()+Math.min(data.expires_in,86400)*1000});return data.access_token;
    }
    async token(){
        const c=this.getConfig();if(!c.refreshToken)throw new Error(i18nText("Connect your Spotify account first."));if(c.accessToken&&c.expiresAt>Date.now()+30000)return c.accessToken;
        if(!this.refreshing){const epoch=this.epoch;this.refreshing=this.json('https://accounts.spotify.com/api/token',{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',refresh_token:c.refreshToken,client_id:c.clientId})})
            .then(data=>{if(epoch!==this.epoch)throw new Error(i18nText("Spotify account disconnected."));return this.storeToken(data,c);}).finally(()=>{this.refreshing=null;});}
        return this.refreshing;
    }
    async api(route,options={}){if(!/^\/[a-zA-Z0-9_/?=&-]+$/.test(route))throw new Error(i18nText("Invalid Spotify request."));const token=await this.token();
        return this.json('https://api.spotify.com/v1'+route,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});}
    async playlist(value,offset=0){const parsed=address(value);if(parsed.kind!=='playlist')throw new Error(i18nText("Enter a Spotify playlist link."));
        if(!Number.isInteger(offset)||offset<0||offset>100000)throw new Error(i18nText("Invalid playlist page."));
        const data=await this.api(`/playlists/${parsed.id}/items?limit=50&offset=${offset}`);if(!Array.isArray(data.items))throw new Error(i18nText("Spotify returned an invalid playlist."));
        return {items:data.items.slice(0,50).flatMap(row=>{const t=row.item||row.track;if(!t||t.type!=='track'||!ID.test(t.id||'')||row.is_local)return [];
            return [{id:t.id,title:String(t.name||'').slice(0,300),artists:(t.artists||[]).slice(0,20).map(a=>String(a.name||'').slice(0,200)),durationSeconds:Number(t.duration_ms)/1000||0,url:address(`spotify:track:${t.id}`).url}];}),nextOffset:data.next?offset+50:null};
    }
    async devices(){const data=await this.api('/me/player/devices');return (data.devices||[]).slice(0,50).filter(d=>typeof d.id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(d.id)&&!d.is_restricted).map(d=>({id:d.id,name:String(d.name||'Spotify player').slice(0,100),active:Boolean(d.is_active)}));}
    async play(value,deviceId=''){const p=address(value);if(deviceId&&!/^[a-zA-Z0-9_-]{1,128}$/.test(deviceId))throw new Error(i18nText("Select a Spotify player."));
        await this.api('/me/player/play'+(deviceId?'?device_id='+deviceId:''),{method:'PUT',body:JSON.stringify(p.kind==='track'?{uris:[p.uri]}:{context_uri:p.uri})});return true;}
    async control(action,deviceId=''){if(!['play','pause','next','previous'].includes(action)||!(/^[a-zA-Z0-9_-]{0,128}$/.test(deviceId)))throw new Error(i18nText("Invalid Spotify playback action."));
        await this.api('/me/player/'+action+(deviceId?'?device_id='+deviceId:''),{method:['next','previous'].includes(action)?'POST':'PUT'});return true;}
    close(){this.cancel();this.epoch++;}
}
module.exports={Spotify,address,matchLocal,normalize};
