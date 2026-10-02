'use strict';
class RhythmHlsLoader{
    constructor(){this.id='hls-'+crypto.randomUUID();this.stats={aborted:false,loaded:0,total:0,retry:0,chunkCount:0,bwEstimate:0,loading:{start:0,first:0,end:0},parsing:{start:0,end:0},buffering:{start:0,first:0,end:0}};}
    load(context,_config,callbacks){this.context=context;this.stats.loading.start=performance.now();
        window.api.roadmap('hlsFetch',{id:this.id,url:context.url,binary:context.responseType==='arraybuffer',start:context.rangeStart,end:context.rangeEnd}).then(result=>{
            if(this.stats.aborted)return;if(!result.ok)throw new Error(result.error);
            const value=result.data,data=typeof value.data==='string'?value.data:new Uint8Array(value.data).buffer;
            this.stats.loaded=this.stats.total=value.size;this.stats.loading.first=this.stats.loading.end=performance.now();
            callbacks.onSuccess({url:value.url,data},this.stats,context,null);
        }).catch(error=>{if(!this.stats.aborted)callbacks.onError({code:0,text:error.message},context,null,this.stats);});
    }
    abort(){this.stats.aborted=true;window.api.roadmap('hlsCancel',this.id).catch(()=>{});}
    destroy(){this.abort();}
}
window.RhythmHls={attach(engine,url){
    if(!window.Hls?.isSupported())throw new Error(i18nText("HLS playback is unavailable in this build."));
    const hls=new window.Hls({loader:RhythmHlsLoader,enableWorker:false,maxBufferLength:30,maxMaxBufferLength:60,maxBufferSize:30*1024*1024});
    hls.on(window.Hls.Events.ERROR,(_event,data)=>{if(data.fatal){engine.pause();engine.emit('error',{error:new Error('HLS playback failed: '+data.details)});hls.destroy();}});
    hls.attachMedia(engine.element);hls.loadSource(url);return hls;
}};
