'use strict';
const crypto=require('node:crypto');
function create({send,raise,factory=()=>require('mpris-service')({name:'rhythmdock',identity:'Rhythm Dock',desktopEntry:'rhythm-dock',supportedUriSchemes:[],supportedMimeTypes:[]})}){
    let player=null,state={},clock=Date.now(),failed=false;
    const position=()=>Math.round(Math.max(0,Math.min(Number(state.duration)||Infinity,(Number(state.position)||0)+(state.isPlaying?(Date.now()-clock)/1000*(Number(state.rate)||1):0)))*1e6);
    function start(){
        if(player||failed)return;
        try{
            player=factory();player.on('error',error=>{console.warn('[mpris]',error.message);failed=true;close();});
            player.getPosition=position;player.minimumRate=.25;player.maximumRate=3;
            for(const [event,command] of Object.entries({next:'next',previous:'prev',playpause:'play-pause',pause:'pause',play:'play',stop:'stop'}))player.on(event,()=>send('media-key-event',command));
            player.on('raise',raise);player.canRaise=true;player.canQuit=false;
            player.on('seek',offset=>{if(Number.isFinite(offset)&&player.canSeek)send('media-key-event',{type:'seek',seconds:Math.max(0,(position()+offset)/1e6)});});
            player.on('position',value=>{if(value.trackId===player.metadata['mpris:trackid']&&Number.isFinite(value.position)&&player.canSeek)send('media-key-event',{type:'seek',seconds:Math.max(0,value.position/1e6)});});
            player.on('volume',volume=>{if(Number.isFinite(volume))send('media-key-event',{type:'volume',value:Math.max(0,Math.min(1,volume))});});
            player.on('rate',rate=>{if(Number.isFinite(rate)&&rate>=.25&&rate<=3)send('media-key-event',{type:'rate',value:rate});});
        }catch(error){failed=true;console.warn('[mpris]',error.message);close();}
    }
    function update(value){
        const old=state;state={...value};clock=Date.now();start();if(!player)return;
        player.metadata=value.trackId?{'mpris:trackid':player.objectPath('track/'+crypto.createHash('sha256').update(String(value.trackId)).digest('hex')),
            'mpris:length':Math.round(Math.max(0,Number(value.duration)||0)*1e6),'xesam:title':String(value.title||''),'xesam:artist':[String(value.artist||'')],'xesam:album':String(value.album||'')}:{};
        player.playbackStatus=value.trackId?(value.isPlaying?'Playing':'Paused'):'Stopped';
        player.canPlay=player.canPause=Boolean(value.trackId);player.canSeek=Boolean(value.trackId&&Number.isFinite(value.duration)&&value.duration>0);
        player.canGoNext=player.canGoPrevious=Boolean(value.trackId);player.canControl=!value.locked;
        player.rate=Number(value.rate)||1;player.volume=Math.max(0,Math.min(1,Number(value.volume)||0));
        if(old.trackId===value.trackId&&Math.abs((Number(value.position)||0)-(Number(old.position)||0))>3)player.seeked(position());
    }
    function close(){try{player?._bus?.disconnect();}catch(_){}player=null;}
    return {update,close};
}
module.exports={create};
