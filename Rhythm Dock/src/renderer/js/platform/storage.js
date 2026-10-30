(function(root){
'use strict';
const NAME='rhythm-web-library',VERSION=2;
const STORES=['tracks','playlists','queue','lyrics','artwork','settings','importJobs','downloadJobs','media'];
const STATES=['importing','ready-offline','online-only','downloading','missing','failed','unsupported'];
const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
class WebLibrary {
    async open(){
        const req=indexedDB.open(NAME,VERSION);
        req.onupgradeneeded=()=>{
            const db=req.result;
            for(const name of STORES)if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath:'id'});
            const tracks=req.transaction.objectStore('tracks');
            if(!tracks.indexNames.contains('availability'))tracks.createIndex('availability','availability');
            if(!tracks.indexNames.contains('createdAt'))tracks.createIndex('createdAt','createdAt');
            // v1 -> v2 migration stays inside the upgrade transaction. Interrupted
            // upgrades abort atomically, never erase/recreate a user's database.
            const cursor=tracks.openCursor();cursor.onsuccess=()=>{
                const row=cursor.result;if(!row)return;
                const value=row.value;if(value.availability==='ready')value.availability='ready-offline';
                value.updatedAt=value.updatedAt||value.createdAt||Date.now();row.update(value);row.continue();
            };
        };
        this.db=await new Promise((resolve,reject)=>{
            let blocked=false;
            req.onsuccess=()=>{if(blocked){req.result.close();return;}resolve(req.result);};
            req.onerror=()=>reject(req.error?.name==='VersionError'?new Error('This library was opened by a newer app. Update the app; do not clear site data.'):req.error);
            req.onblocked=()=>{blocked=true;reject(new Error('Close older web player tabs to upgrade the library, then reload.'));};
        });
        this.db.onversionchange=()=>{this.db.close();this.closed=true;};
        this.repos=Object.fromEntries(STORES.filter(name=>!['media','tracks'].includes(name)).map(name=>[name,{
            get:id=>this.get(name,id),list:()=>this.all(name),put:value=>name==='artwork'?this.saveArtwork(value.id,value.blob):this.lock(()=>this.put(name,value)),
            remove:id=>this.lock(()=>this.transaction([name],tx=>tx.objectStore(name).delete(id)))
        }]));
        try{
            const dir=await navigator.storage?.getDirectory?.();this.directory=dir&&await dir.getDirectoryHandle('rhythm-web-audio',{create:true});
            if(this.directory){const handle=await this.directory.getFileHandle('.probe',{create:true});const writer=await handle.createWritable();await writer.close();await this.directory.removeEntry('.probe');}
        }catch(_){this.directory=null;}
        this.leases=new Set();
        if(navigator.locks)await this.recover();
        return this;
    }
    async lock(work){
        if(this.closed)throw new Error('Library changed in another tab. Reload this page.');
        if(!navigator.locks)throw new Error('Safe cross-tab writes require Web Locks. Use a supported browser.');
        return navigator.locks.request('rhythm-web-library-write',work);
    }
    transaction(names,work){
        return new Promise((resolve,reject)=>{
            const tx=this.db.transaction(names,'readwrite');let result;
            tx.oncomplete=()=>resolve(result?.result);tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Library transaction aborted.'));
            try{result=work(tx);}catch(error){tx.abort();reject(error);}
        });
    }
    get(name,id){return request(this.db.transaction(name).objectStore(name).get(id));}
    all(name){return request(this.db.transaction(name).objectStore(name).getAll());}
    put(name,value){
        if(!value||typeof value.id!=='string'||!value.id||value.id.length>200)throw new Error('Invalid repository record ID.');
        // Blob URLs are transient source leases, never durable identifiers.
        if(JSON.stringify(value).includes('blob:'))throw new Error('Blob URLs cannot be stored in library records.');
        return this.transaction([name],tx=>tx.objectStore(name).put(value));
    }
    async bytes(track){
        if(track.backend==='opfs'){
            if(!this.directory)throw new Error('OPFS unavailable; saved audio cannot be read in this session.');
            try{return await(await this.directory.getFileHandle(track.storageKey)).getFile();}
            catch(error){if(error.name==='NotFoundError')return null;throw error;}
        }
        return(await this.get('media',track.storageKey))?.blob||null;
    }
    async deleteBytes(track){
        if(track.backend==='opfs'){
            if(!this.directory)throw new Error('OPFS unavailable. Retry deletion in a supported session.');
            try{await this.directory.removeEntry(track.storageKey);}catch(error){if(error.name!=='NotFoundError')throw error;}
        }else await this.transaction(['media'],tx=>tx.objectStore('media').delete(track.storageKey));
    }
    async estimate(){
        const estimate=await navigator.storage?.estimate?.()||{};
        const tracks=await this.all('tracks'),art=await this.all('artwork');
        return{...estimate,persistent:await navigator.storage?.persisted?.()||false,
            audioBytes:tracks.filter(t=>t.availability==='ready-offline').reduce((sum,t)=>sum+t.byteSize,0),
            artworkBytes:art.reduce((sum,a)=>sum+(a.blob?.size||0),0),
            backend:this.directory?'opfs':'indexeddb',safeWrites:Boolean(navigator.locks)};
    }
    async reserve(bytes){
        const estimate=await navigator.storage?.estimate?.();
        const margin=Math.max(16*1024*1024,bytes*.1);
        if(estimate?.quota!==undefined&&estimate?.usage!==undefined&&estimate.quota-estimate.usage<bytes+margin)
            throw new DOMException('Not enough estimated space; keep at least 16 MiB or 10% free.','QuotaExceededError');
    }
    async importFile(file,{signal,onProgress=()=>{}}={}){
        return this.lock(async()=>{
            if(!file||!Number.isSafeInteger(file.size)||file.size<=0)throw new Error('Choose a non-empty audio file.');
            await this.reserve(file.size);signal?.throwIfAborted();
            const id=crypto.randomUUID(),now=Date.now();
            const track={id,sourceType:'imported',originalName:file.name||'Audio',mime:file.type||'',container:'',byteSize:file.size,
                metadata:{},duration:null,storageKey:id,backend:this.directory?'opfs':'indexeddb',availability:'importing',createdAt:now,updatedAt:now,fingerprint:null};
            const job={id,trackId:id,status:'writing',createdAt:now,updatedAt:now};
            await this.transaction(['tracks','importJobs'],tx=>{tx.objectStore('tracks').put(track);tx.objectStore('importJobs').put(job);});
            try{
                if(this.directory){
                    const handle=await this.directory.getFileHandle(id,{create:true});const writer=await handle.createWritable();
                    let received=0;
                    const progress=new TransformStream({transform(chunk,controller){signal?.throwIfAborted();received+=chunk.byteLength;onProgress(received,file.size);controller.enqueue(chunk);}});
                    await file.stream().pipeThrough(progress).pipeTo(writer,{signal});
                }else{signal?.throwIfAborted();await this.transaction(['media'],tx=>tx.objectStore('media').put({id,blob:file}));onProgress(file.size,file.size);}
                signal?.throwIfAborted();
                if((await this.bytes(track))?.size!==file.size)throw new Error('Incomplete audio write.');
                track.availability='ready-offline';track.updatedAt=Date.now();job.status='complete';job.updatedAt=Date.now();
                await this.transaction(['tracks','importJobs'],tx=>{tx.objectStore('tracks').put(track);tx.objectStore('importJobs').put(job);});
                return track;
            }catch(error){
                track.availability='failed';track.error=error.name==='AbortError'?'Import cancelled; select the original again.':'Import failed; select the original again.';
                // Mark non-ready before cleanup, retaining a recoverable job even
                // if quota/IO failure prevents subsequent metadata writes.
                job.status='failed';
                try{await this.deleteBytes(track);}catch(_){job.status='cleanup-pending';}
                await this.transaction(['tracks','importJobs'],tx=>{tx.objectStore('tracks').put(track);tx.objectStore('importJobs').put(job);});
                throw error;
            }
        });
    }
    async recover(){return this.lock(async()=>{
        const tracks=await this.all('tracks');
        const pending=new Set([...(await this.all('importJobs')),...(await this.all('downloadJobs'))].filter(job=>job.status==='cleanup-pending').map(job=>job.trackId||job.id));
        for(const track of tracks){
            if(!STATES.includes(track.availability))throw new Error('Library contains an unsupported availability state.');
            if(track.availability==='importing'||track.availability==='downloading'||track.deleting||pending.has(track.id)){
                await this.deleteBytes(track);
                track.availability='failed';track.error=track.deleting?'Interrupted deletion; remove this entry to finish.':'Interrupted write; reimport the original.';
                await this.put('tracks',track);
                for(const name of ['importJobs','downloadJobs']){const job=await this.get(name,track.id);if(job)await this.put(name,{...job,status:'failed',updatedAt:Date.now()});}
            }else if(track.availability==='ready-offline'){
                // Unavailable OPFS does not mean data was deleted; fail open()
                // with actionable guidance, never silently downgrade/erase it.
                const bytes=await this.bytes(track);
                if(!bytes||bytes.size!==track.byteSize)await this.put('tracks',{...track,availability:'missing',updatedAt:Date.now(),error:'Saved audio is missing. Reimport the original.'});
            }
        }
        const keys=new Set(tracks.map(t=>t.storageKey));
        if(this.directory)for await(const [name,handle]of this.directory.entries())if(handle.kind==='file'&&!keys.has(name))await this.directory.removeEntry(name);
        const mediaKeys=await request(this.db.transaction('media').objectStore('media').getAllKeys());
        for(const id of mediaKeys)if(!keys.has(id))await this.transaction(['media'],tx=>tx.objectStore('media').delete(id));
    });}
    async source(id){
        if(!navigator.locks)throw new Error('Playback coordination requires Web Locks.');
        const releases=[];
        const hold=(name,mode='exclusive')=>new Promise((resolve,reject)=>{
            navigator.locks.request(name,{mode,ifAvailable:true},lock=>{
                if(!lock){reject(new Error('Audio is in use by another player or storage operation.'));return;}
                return new Promise(done=>{releases.push(done);resolve();});
            }).catch(reject);
        });
        try{
            await hold('rhythm-web-playback');await hold('rhythm-web-track:'+id,'shared');
            const track=await this.get('tracks',id);if(!track||track.availability!=='ready-offline')throw new Error('This track is not ready offline.');
            const file=await this.bytes(track);if(!file||file.size!==track.byteSize){await this.lock(()=>this.put('tracks',{...track,availability:'missing'}));throw new Error('Audio is missing; reimport the original.');}
            const url=URL.createObjectURL(file);let released=false;
            const lease={url,release:()=>{if(released)return;released=true;URL.revokeObjectURL(url);releases.forEach(done=>done());this.leases.delete(lease);}};
            this.leases.add(lease);return lease;
        }catch(error){releases.forEach(done=>done());throw error;}
    }
    async remove(id){return this.lock(()=>navigator.locks.request('rhythm-web-track:'+id,{ifAvailable:true},async lock=>{
        if(!lock)throw new Error('Stop playback and release this track before deleting it.');
        const track=await this.get('tracks',id);if(!track)return;
        await this.put('tracks',{...track,availability:'failed',deleting:true});await this.deleteBytes(track);
        const lists=await this.all('playlists'),queues=await this.all('queue');
        await this.transaction(['tracks','lyrics','artwork','importJobs','downloadJobs','playlists','queue'],tx=>{
            for(const name of ['tracks','lyrics','artwork','importJobs','downloadJobs'])tx.objectStore(name).delete(id);
            for(const [name,rows]of [['playlists',lists],['queue',queues]])for(const row of rows)tx.objectStore(name).put({...row,trackIds:(row.trackIds||[]).filter(value=>value!==id)});
        });
    }));}
    async saveArtwork(id,blob){return this.lock(async()=>{
        if(!(blob instanceof Blob)||blob.size>2*1024*1024)throw new Error('Artwork must be a Blob no larger than 2 MiB.');
        const all=await this.all('artwork');if(all.reduce((sum,a)=>sum+(a.id===id?0:a.blob.size),0)+blob.size>32*1024*1024)throw new Error('Artwork budget reached (32 MiB). Remove artwork before adding more.');
        await this.reserve(blob.size);await this.put('artwork',{id,blob});
    });}
    async updateTrack(id,patch){return this.lock(async()=>{
        const track=await this.get('tracks',id);if(!track)throw new Error('Track no longer exists.');
        const allowed=['metadata','duration','container','fingerprint','liked','availability','error'];
        for(const key of Object.keys(patch))if(!allowed.includes(key))throw new Error('Invalid track update.');
        if(patch.availability&&!STATES.includes(patch.availability))throw new Error('Invalid availability.');
        await this.put('tracks',{...track,...patch,updatedAt:Date.now()});
    });}
    close(){for(const lease of this.leases)lease.release();this.db.close();this.closed=true;}
}
root.RhythmWebStorage={WebLibrary,NAME,VERSION,STORES,STATES};
})(globalThis);
