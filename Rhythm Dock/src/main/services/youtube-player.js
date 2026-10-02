'use strict';
const i18nText = require("../../shared/i18n-core").t;
const VIDEO=/^[a-zA-Z0-9_-]{11}$/,PLAYLIST=/^[a-zA-Z0-9_-]{10,100}$/;
function address(input){
    const value=String(input||'').trim();let video='',playlist='';
    if(VIDEO.test(value))video=value;
    else{
        let url;try{url=new URL(value);}catch(_){throw new Error(i18nText("Enter a YouTube video or playlist URL."));}
        if(url.protocol!=='https:'||url.username||url.password||url.port||!['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtube-nocookie.com'].includes(url.hostname))throw new Error(i18nText("Use an HTTPS YouTube link."));
        video=url.hostname==='youtu.be'?url.pathname.slice(1):url.searchParams.get('v')||(/^\/(?:shorts|embed)\/([^/]+)/.exec(url.pathname)?.[1])||'';
        playlist=url.searchParams.get('list')||'';
    }
    if((video&&!VIDEO.test(video))||(playlist&&!PLAYLIST.test(playlist))||(!video&&!playlist))throw new Error(i18nText("This YouTube link has no valid video or playlist."));
    const url=new URL(video?'https://www.youtube.com/watch':'https://www.youtube.com/playlist');if(video)url.searchParams.set('v',video);if(playlist)url.searchParams.set('list',playlist);
    return {video,playlist,url:url.href};
}
async function discover(input,key,{pageToken='',fetchImpl=fetch}={}){
    if(typeof key!=='string'||!key.trim())throw new Error(i18nText("Configure a YouTube Data API key in Online music first."));
    if(typeof pageToken!=='string'||pageToken.length>500)throw new Error(i18nText("Invalid results page."));
    const parsed=address(input);if(!parsed.playlist)throw new Error(i18nText("Enter a playlist URL to browse its songs."));
    const url=new URL('https://www.googleapis.com/youtube/v3/playlistItems');
    url.search=new URLSearchParams({part:'snippet',playlistId:parsed.playlist,maxResults:'50',key,...(pageToken?{pageToken}:{})}).toString();
    let data;try{data=await require('./connected-providers').jsonRequest(url,{redirect:'error'},fetchImpl);}catch(_){throw new Error(i18nText("YouTube could not load this playlist. Check the API key, quota and playlist visibility."));}
    if(!Array.isArray(data.items))throw new Error(i18nText("YouTube returned an invalid playlist."));
    return {items:data.items.slice(0,50).flatMap(item=>{
        const snippet=item.snippet||{},id=snippet.resourceId?.videoId;
        if(!VIDEO.test(id||'')||['Private video',i18nText("Deleted video")].includes(snippet.title))return [];
        return [{video:id,title:String(snippet.title||'Video').slice(0,300),artist:String(snippet.videoOwnerChannelTitle||snippet.channelTitle||'').slice(0,200),
            url:address(`https://www.youtube.com/watch?v=${id}&list=${parsed.playlist}`).url}];
    }),nextPageToken:typeof data.nextPageToken==='string'?data.nextPageToken.slice(0,500):''};
}
function create({BrowserWindow,getWindow,onOpen}){
    let window=null;
    async function open(input){
        const value=address(input);onOpen?.();
        if(!window||window.isDestroyed()){
            window=new BrowserWindow({parent:getWindow(),width:1000,height:720,title:i18nText("YouTube · Rhythm Dock"),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,partition:'rhythm-youtube'}});
            window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
            window.webContents.session.on('will-download',event=>event.preventDefault());
            const allowed=url=>{try{return ['www.youtube.com','youtube.com','m.youtube.com'].includes(new URL(url).hostname)&&new URL(url).protocol==='https:';}catch(_){return false;}};
            window.webContents.on('will-navigate',(event,url)=>{if(!allowed(url))event.preventDefault();});
            window.webContents.on('will-redirect',(event,url)=>{if(!allowed(url))event.preventDefault();});
            window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
            window.on('closed',()=>{window=null;});
        }
        await window.loadURL(value.url);window.show();return true;
    }
    return {open,close:()=>window?.close()};
}
module.exports={address,discover,create};
