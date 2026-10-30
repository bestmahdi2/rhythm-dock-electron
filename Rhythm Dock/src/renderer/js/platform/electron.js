(function(root) {
    'use strict';
    // Opt-in adapter; existing desktop renderer/IPC remains unchanged. Paths stay
    // inside this closure. A renderer consumer receives only session-stable IDs.
    function create(api) {
        const {CapabilityError,validate}=root.RhythmPlatformContract;
        const paths=new Map(), ids=new Map();
        const idFor=path=>{if(!ids.has(path)){const id=crypto.randomUUID();ids.set(path,id);paths.set(id,path);}return ids.get(path);};
        const resolve=id=>{if(!paths.has(id))throw new Error('Unknown track ID. Refresh the desktop library.');return paths.get(id);};
        const track=row=>({id:idFor(row.filePath),title:row.title||row.basename||'Untitled',artist:row.artist||'',album:row.album||'',
            duration:row.durationSeconds,availability:row.missing?'missing':'ready',sourceType:'desktop'});
        return validate({kind:'electron',version:1,
            capabilities:Object.freeze({settings:true,library:true,localImport:true,metadata:true,lyrics:true,backup:true,
                mediaSession:'mediaSession' in navigator,nativeWindows:true,systemProxy:true,onlineServices:true}),
            settings:{get:(key,fallback)=>api.getStoreValue(key,fallback),set:async(key,value)=>api.setStoreValue(key,value)},
            library:{list:async()=>(await api.libraryCatalog()).map(track),get:async id=>track(await api.libraryGetTrack(resolve(id)))},
            sources:{open:async id=>{
                const path=resolve(id).replace(/\\/g,'/');
                const url='file://'+encodeURI(path.startsWith('/')?path:'/'+path).replace(/[?#]/g,c=>'%'+c.charCodeAt(0).toString(16));
                return {url,release:()=>{}};
            }},
            metadata:{read:async id=>{const value=await api.getMetadata(resolve(id));
                return {title:value?.title,artist:value?.artist,album:value?.album,duration:value?.durationSeconds};}},
            lyrics:{get:id=>api.getLyrics(resolve(id)),save:(id,text)=>api.saveLyrics(resolve(id),text)},
            transfer:{pickAudio:async()=>{const result=await api.openFiles();
                if(result===null)return [];
                // Native dialog returns an application-specific import result.
                // Do not leak its paths through the portable boundary.
                const files=Array.isArray(result)?result:result?.files;
                if(!Array.isArray(files))throw new CapabilityError('Desktop portable file import result');
                return files.map(file=>({id:idFor(typeof file==='string'?file:file.filePath),sourceType:'desktop'}));},
                exportMetadata:()=>api.libraryExport()},
            media:{setMetadata:value=>{if('mediaSession'in navigator&&'MediaMetadata'in root)navigator.mediaSession.metadata=new MediaMetadata(value);},
                setActions:handlers=>{const actions=[];if('mediaSession'in navigator)for(const[action,handler]of Object.entries(handlers)){
                    try{navigator.mediaSession.setActionHandler(action,handler);actions.push(action);}catch(_){/* Optional. */}
                }return actions;},setPosition:value=>{if(navigator.mediaSession?.setPositionState)navigator.mediaSession.setPositionState(value);}}
        });
    }
    root.RhythmElectronPlatform={create};
})(globalThis);
