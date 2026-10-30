'use strict';
window.RhythmPlayback=class {
    constructor({audio,platform,onTrack,onState,onError,onEnded,save,getState}){
        Object.assign(this,{audio,platform,onTrack,onState,onError,onEnded,save,getState});
        this.track=null;this.lease=null;this.artURL=null;this.generation=0;this.opening=Promise.resolve();this.writes=Promise.resolve();this.loading=false;this.lastSave=0;this.restorePosition=0;this.positionPending=false;this.lastSeek=0;this.hiddenSnapshot=null;
        const options=getState();this.rate=[.5,.75,1,1.25,1.5,2].includes(options.rate)?options.rate:1;
        audio.defaultPlaybackRate=this.rate;audio.playbackRate=this.rate;audio.volume=Number.isFinite(options.volume)?Math.max(0,Math.min(1,options.volume)):1;
        const handlers={play:()=>this.play(),pause:()=>this.pause(),stop:()=>this.stop(),
            previoustrack:()=>onEnded(-1,false),nexttrack:()=>onEnded(1,false),
            seekto:data=>this.seek(data.seekTime,data.fastSeek),seekbackward:data=>this.seek(audio.currentTime-(data.seekOffset||10)),seekforward:data=>this.seek(audio.currentTime+(data.seekOffset||10))};
        // Wrap handlers centrally so rejected source/play/lock requests are visible.
        this.actions=platform.media.setActions(Object.fromEntries(Object.entries(handlers).map(([action,handler])=>[action,data=>{
            Promise.resolve().then(()=>handler(data)).catch(onError);
        }])));
        for(const name of ['play','playing','pause','waiting','stalled','ended','loadedmetadata','durationchange','seeked','ratechange','volumechange','error','emptied'])audio.addEventListener(name,()=>this.event(name));
        audio.addEventListener('timeupdate',()=>{
            if(performance.now()-this.lastSave>=5000&&!this.loading){this.lastSave=performance.now();this.persist();this.sync();}
            if(!document.hidden)this.onState('timeupdate');
        });
        document.addEventListener('visibilitychange',()=>{
            this.persist();this.sync();if(!document.hidden)this.reconcile().catch(onError);
            // Hiding is not an interruption. Native audio remains the clock;
            // no timer/watchdog tries to resurrect playback while hidden.
        });
        document.addEventListener('freeze',()=>{this.persist();});
        document.addEventListener('resume',()=>{this.reconcile().catch(onError);});
        window.addEventListener('pagehide',()=>{
            this.hiddenSnapshot={track:this.track,position:this.audio.currentTime};
            this.persist();this.reset();this.sync();
        });
        window.addEventListener('pageshow',event=>{
            if(event.persisted&&this.hiddenSnapshot?.track){const snapshot=this.hiddenSnapshot;this.hiddenSnapshot=null;this.load(snapshot.track,false,snapshot.position).catch(onError);}
            else this.sync();
        });
        this.sync();
    }
    snapshot(){
        const state=this.getState(),activeIndex=this.track?state.trackIds.indexOf(this.track.id):-1;
        return {...state,index:activeIndex>=0?activeIndex:state.index,
            position:this.track?(activeIndex<0?0:this.positionPending?this.restorePosition:(Number.isFinite(this.audio.currentTime)?this.audio.currentTime:0)):(state.position||0),rate:this.rate,volume:this.audio.volume};
    }
    persist(){
        if(this.loading)return this.writes;
        this.pendingSnapshot=structuredClone(this.snapshot());
        if(!this.saving){
            this.saving=true;
            this.writes=(async()=>{try{while(this.pendingSnapshot){const snapshot=this.pendingSnapshot;this.pendingSnapshot=null;await this.save(snapshot);}}finally{this.saving=false;}})();
            this.writes.catch(this.onError);
        }
        return this.writes;
    }
    reset(){
        this.generation++;this.loading=true;this.audio.pause();this.audio.removeAttribute('src');this.audio.load();
        this.lease?.release();this.lease=null;this.track=null;if(this.artURL)URL.revokeObjectURL(this.artURL);this.artURL=null;
        this.positionPending=false;this.loading=false;
    }
    async stop(){await this.persist();this.reset();this.platform.media.setMetadata({title:'Rhythm Dock'});this.sync();this.onState('stop');}
    async load(track,play=false,position=0){
        this.reset();const token=this.generation;this.loading=true;
        try{
            // Resolve/release any stale source before acquiring the next global
            // playback lock. Rapid next/previous cannot leak or steal leases.
            const opening=this.opening.catch(()=>{}).then(async()=>{
                if(token!==this.generation)return null;
                const source=await this.platform.sources.open(track.id);
                if(token!==this.generation){source.release();return null;}return source;
            });this.opening=opening;
            const source=await opening;if(!source||token!==this.generation)return;
            this.lease=source;this.track=track;this.restorePosition=Number.isFinite(position)?Math.max(0,position):0;this.positionPending=this.restorePosition>0;
            this.audio.src=source.url;this.audio.playbackRate=this.rate;
            const art=await this.platform.storage.repos.artwork.get(track.id);
            if(token!==this.generation)return;
            if(art?.blob)this.artURL=URL.createObjectURL(art.blob);
            this.platform.media.setMetadata({title:track.metadata?.title||track.originalName,artist:track.metadata?.artist||'',album:track.metadata?.album||'',artwork:this.artURL?[{src:this.artURL,type:art.blob.type}]:[]});
            await this.onTrack(track,this.artURL,()=>token===this.generation);
            if(token!==this.generation)return;this.loading=false;this.applyPosition();this.sync();this.onState('source');await this.persist();
            if(play&&token===this.generation)await this.play();
        }catch(error){if(token===this.generation){this.loading=false;this.reset();this.sync();throw error;}}
    }
    applyPosition(){if(this.positionPending&&Number.isFinite(this.audio.duration)&&this.audio.duration>0){this.audio.currentTime=Math.min(this.restorePosition,Math.max(0,this.audio.duration-.1));this.positionPending=false;}}
    async play(){
        if(!this.track)throw new Error('Choose a saved queue or library track first.');
        try{await this.audio.play();}catch(error){
            if(error.name==='NotAllowedError')throw new Error('Tap the audio Play control to allow playback.');
            if(error.name==='AbortError')return;throw error;
        }
    }
    pause(){this.audio.pause();return this.persist();}
    async reconcile(){
        const track=this.track,token=this.generation;if(!track||this.loading){this.sync();return;}
        const bytes=await this.platform.storage.bytes(track);
        if(token!==this.generation)return;
        if(!bytes||bytes.size!==track.byteSize){
            await this.persist();await this.platform.storage.updateTrack(track.id,{availability:'missing',error:'Saved audio disappeared; reimport the original.'});
            if(token!==this.generation)return;this.reset();this.sync();this.onState('availability');
            throw new Error('Saved audio is missing. Reimport the original in Library.');
        }
        if(!this.audio.hasAttribute('src')){await this.load(track,false,this.audio.currentTime);return;}
        this.sync();this.onState('reconcile');
    }
    seek(value,fast=false){if(!Number.isFinite(value)||!Number.isFinite(this.audio.duration))return;
        const target=Math.max(0,Math.min(value,this.audio.duration));
        if(fast&&typeof this.audio.fastSeek==='function')this.audio.fastSeek(target);else this.audio.currentTime=target;
        this.sync();return this.persist();
    }
    setRate(rate){if(![.5,.75,1,1.25,1.5,2].includes(rate))throw new Error('Unsupported playback speed.');this.rate=rate;this.audio.defaultPlaybackRate=rate;this.audio.playbackRate=rate;return this.persist();}
    sync(){
        if('mediaSession'in navigator)navigator.mediaSession.playbackState=!this.track?'none':this.audio.paused?'paused':'playing';
        try{
            if(this.track&&Number.isFinite(this.audio.duration)&&this.audio.duration>0)this.platform.media.setPosition({duration:this.audio.duration,position:Math.min(this.audio.currentTime,this.audio.duration),playbackRate:this.audio.playbackRate});
            else this.platform.media.setPosition();
        }catch(_){/* Position state independently optional on each browser. */}
    }
    event(name){
        if(name==='loadedmetadata'){this.applyPosition();}
        if(name==='ratechange'&&!this.loading)this.rate=this.audio.playbackRate;
        this.sync();
        if(this.loading)return;
        if(['pause','seeked','ratechange','volumechange','loadedmetadata'].includes(name))this.persist();
        if(name==='ended'){this.persist();Promise.resolve(this.onEnded(1,true)).catch(this.onError);}
        if(name==='error'&&this.track){
            const code=this.audio.error?.code;
            this.onError(new Error(code===2?'Saved audio could not be read. Check storage and reimport if missing.':code===1?'Playback was interrupted. Tap Play to retry.':'This browser could not decode this file. Try another format.'));
            if(code===3||code===4)this.platform.storage.updateTrack(this.track.id,{availability:'unsupported',error:'Browser decode failed; original bytes retained.'}).then(()=>this.onState('availability')).catch(this.onError);
            if(code===2)this.reconcile().catch(this.onError);
        }
        this.onState(name);
    }
};
