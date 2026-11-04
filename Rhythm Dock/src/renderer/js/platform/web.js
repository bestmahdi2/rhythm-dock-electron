(function(root) {
    'use strict';
    const {CapabilityError,validate}=root.RhythmPlatformContract;
    const unavailable = name => async () => {throw new CapabilityError(name);};
    async function create() {
        // Phase 2 stores only shell preferences. Production library/audio schemas,
        // migrations and staged import jobs belong to Phase 4, never this store.
        const request=indexedDB.open('rhythm-web-shell',1);
        request.onupgradeneeded=()=>request.result.createObjectStore('preferences');
        const db=await new Promise((resolve,reject)=>{
            request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
            request.onblocked=()=>reject(new Error('Close other web player tabs to open settings.'));
        });
        db.onversionchange=()=>db.close();
        const preference=(mode,key,value)=>new Promise((resolve,reject)=>{
            const tx=db.transaction('preferences',mode),store=tx.objectStore('preferences');
            const operation=mode==='readonly'?store.get(key):store.put(value,key);
            tx.oncomplete=()=>resolve(operation.result);tx.onabort=tx.onerror=()=>reject(tx.error||operation.error);
        });
        const supportedActions=[];
        const library=await new root.RhythmWebStorage.WebLibrary().open();
        return validate({kind:'web',version:1,
            capabilities:Object.freeze({settings:true,library:true,localImport:Boolean(navigator.locks&&root.Worker),metadata:true,lyrics:true,
                backup:false,mediaSession:'mediaSession' in navigator,nativeWindows:false,systemProxy:false,onlineServices:false}),
            settings:{get:async(key,fallback)=>(await preference('readonly',key))??fallback,
                set:async(key,value)=>{if(!['theme','activeTab'].includes(key))throw new Error('Unknown shell preference.');
                    if(key==='theme'&&!['dark','light'].includes(value))throw new Error('Invalid theme.');
                    if(key==='activeTab'&&!['player','library','settings'].includes(value))throw new Error('Invalid tab.');
                    await preference('readwrite',key,value);}},
            library:{list:()=>library.all('tracks'),get:id=>library.get('tracks',id)},
            sources:{open:id=>library.source(id)},metadata:{read:async id=>(await library.get('tracks',id))?.metadata},
            lyrics:{get:id=>library.repos.lyrics.get(id),save:(id,text)=>library.repos.lyrics.put({id,text})},
            storage:library,
            transfer:{pickAudio:()=>new Promise(resolve=>{
                // Selection is not durable import. The caller must copy File
                // bytes through the future import repository before marking ready.
                const input=document.createElement('input');input.type='file';input.accept='audio/*';input.multiple=true;input.hidden=true;
                const finish=files=>{input.remove();resolve(files);};
                input.addEventListener('change',()=>finish([...input.files]),{once:true});
                input.addEventListener('cancel',()=>finish([]),{once:true});
                document.body.append(input);input.click();
            }),exportMetadata:unavailable('Library backup')},
            media:{setMetadata:value=>{if('mediaSession' in navigator&&'MediaMetadata' in root)navigator.mediaSession.metadata=new MediaMetadata(value);},
                setActions:handlers=>{if(!('mediaSession' in navigator))return [];for(const [action,handler]of Object.entries(handlers)){
                    try{navigator.mediaSession.setActionHandler(action,handler);supportedActions.push(action);}catch(_){/* Optional action. */}
                }return [...supportedActions];},
                setPosition:value=>{if('mediaSession' in navigator&&navigator.mediaSession.setPositionState)navigator.mediaSession.setPositionState(value);}},
            close:()=>{library.close();db.close();}
        });
    }
    root.RhythmWebPlatform={create};
})(globalThis);
