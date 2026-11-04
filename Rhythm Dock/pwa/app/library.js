'use strict';
window.RhythmLibrary={async install(platform){
const store=platform.storage,$=id=>document.getElementById(id),audio=$('web-audio');
let tracks=[],lists=[],queue=await store.repos.queue.get('main')||{id:'main',trackIds:[],index:0,position:0,shuffle:false,repeat:false};
let current=null,busy=false,abort=null,worker=null,page=0,controller;
const say=text=>{$('status').textContent=text;};
const error=e=>say(e.name==='QuotaExceededError'?'Not enough storage. Free device space or remove app-owned copies.':e.message);
const button=(text,fn)=>{const node=document.createElement('button');node.type='button';node.textContent=text;node.addEventListener('click',()=>Promise.resolve(fn()).catch(error));return node;};
const save=()=>controller.persist();
async function refresh(){tracks=await platform.library.list();lists=await store.repos.playlists.list();
    const selected=queue.trackIds[queue.index],retained=queue.trackIds.filter(id=>tracks.some(t=>t.id===id));
    if(retained.length!==queue.trackIds.length){queue.trackIds=retained;queue.index=Math.max(0,retained.indexOf(selected));if(controller)await save();}
    render();}
function render(){
    const selected=$('playlist-view').value;const select=$('playlist-view');select.replaceChildren();
    for(const [id,name]of [['all','All tracks'],['liked','Liked tracks'],...lists.map(p=>[p.id,p.name])]){const option=document.createElement('option');option.value=id;option.textContent=name;select.append(option);}select.value=[...select.options].some(o=>o.value===selected)?selected:'all';
    const query=$('library-search').value.toLocaleLowerCase();let rows=tracks.filter(t=>([t.originalName,...Object.values(t.metadata||{})].join(' ').toLocaleLowerCase().includes(query))&&($('availability').value==='all'||t.availability===$('availability').value));
    if(select.value==='liked')rows=rows.filter(t=>t.liked);else if(select.value!=='all'){const ids=lists.find(p=>p.id===select.value)?.trackIds||[];rows=ids.map(id=>rows.find(t=>t.id===id)).filter(Boolean);}
    if($('library-sort').value==='title')rows.sort((a,b)=>(a.metadata?.title||a.originalName).localeCompare(b.metadata?.title||b.originalName,undefined,{numeric:true}));else rows.sort((a,b)=>b.createdAt-a.createdAt);
    const pages=Math.max(1,Math.ceil(rows.length/40));page=Math.min(page,pages-1);$('library-page').textContent=`${rows.length} tracks · page ${page+1}/${pages}`;
    $('library-prev').disabled=page===0;$('library-next').disabled=page+1>=pages;
    const list=$('library-rows');list.replaceChildren();
    for(const track of rows.slice(page*40,page*40+40)){
        const row=document.createElement('li'),label=document.createElement('p');label.textContent=`${track.metadata?.title||track.originalName} · ${track.metadata?.artist||'Unknown artist'} · ${track.availability}`;label.dir='auto';row.append(label);
        const play=button('Play',()=>playIDs(rows.filter(t=>t.availability==='ready-offline').map(t=>t.id),track.id));play.disabled=track.availability!=='ready-offline'||busy;
        row.append(play,button(track.liked?'Unlike':'Like',async()=>{await store.updateTrack(track.id,{liked:!track.liked});await refresh();}),button('Queue',async()=>{queue.trackIds.push(track.id);await save();renderQueue();}),button('Edit metadata',()=>edit(track)),button('Lyrics',()=>lyrics(track)));
        if(select.value!=='all'&&select.value!=='liked')row.append(button('Remove from playlist',async()=>{const p=lists.find(p=>p.id===select.value);await store.repos.playlists.put({...p,trackIds:p.trackIds.filter(id=>id!==track.id)});await refresh();}));
        else row.append(button('Add to playlist',async()=>{
            const choice=await choose('Choose playlist',lists.map(p=>({id:p.id,label:p.name})));if(!choice)return;
            const p=lists.find(p=>p.id===choice);await store.repos.playlists.put({...p,trackIds:[...new Set([...p.trackIds,track.id])]});await refresh();
        }));
        if(['missing','failed','unsupported'].includes(track.availability))row.append(button('Reimport',async()=>{
            const files=await platform.transfer.pickAudio();if(!files.length)return;
            const result=await importBatch(files);if(result?.length){await remap(track.id,result[0]);say('References moved to the imported track. Old entry retained until removed in Storage.');}
        }));
        list.append(row);
    }
    renderQueue();
}
function renderQueue(){
    const list=$('queue-rows');list.replaceChildren();
    // Bounded page around current item; queue metadata remains durable in full.
    const start=Math.max(0,queue.index-10);
    queue.trackIds.slice(start,start+40).forEach((id,offset)=>{const i=start+offset,t=tracks.find(t=>t.id===id),row=document.createElement('li');
        row.append(button(`${i+1}. ${t?.metadata?.title||t?.originalName||'Missing track'}`,()=>load(i,true)),button('Up',async()=>{if(i>0){const selected=queue.trackIds[queue.index];[queue.trackIds[i-1],queue.trackIds[i]]=[queue.trackIds[i],queue.trackIds[i-1]];queue.index=queue.trackIds.indexOf(selected);await save();renderQueue();}}),button('Remove',async()=>{const selected=queue.trackIds[queue.index];queue.trackIds.splice(i,1);if(id===current?.id)await stop();queue.index=Math.max(0,queue.trackIds.indexOf(selected));await save();renderQueue();}));list.append(row);});
    $('queue-count').textContent=`${queue.trackIds.length} queued · showing ${Math.min(40,Math.max(0,queue.trackIds.length-start))} around current track`;
}
function stop(){current=null;return controller.stop();}
async function load(index,play,position=0){
    const track=tracks.find(t=>t.id===queue.trackIds[index]);if(!track)throw new Error('Queued track no longer exists. Choose another saved track.');
    await save();queue.index=index;await controller.load(track,play,position);renderQueue();
}
async function playIDs(ids,id){await save();queue.trackIds=ids;queue.index=Math.max(0,ids.indexOf(id));await load(queue.index,true);}
async function next(delta,automatic=false){if(!queue.trackIds.length)return;let index=queue.index+delta;
    const ready=queue.trackIds.map((id,i)=>({id,i})).filter(row=>tracks.find(t=>t.id===row.id)?.availability==='ready-offline');
    if(!ready.length){await stop();say('No queued tracks are available offline. Reimport missing audio.');return;}
    if(queue.shuffle&&ready.length>1){const choices=ready.filter(row=>row.i!==queue.index);index=choices[Math.floor(Math.random()*choices.length)].i;}
    if(index>=queue.trackIds.length&&automatic&&!queue.repeat){await save();return;}
    index=(index+queue.trackIds.length)%queue.trackIds.length;
    for(let attempts=0;attempts<queue.trackIds.length;attempts++){
        if(ready.some(row=>row.i===index)){await load(index,true);return;}
        index=(index+delta+queue.trackIds.length)%queue.trackIds.length;
        if(automatic&&!queue.repeat&&index===0){await save();return;}
    }
}
function parse(file,signal){return new Promise((resolve,reject)=>{
    worker=new Worker(new URL('./metadata-worker.js',document.querySelector('link[rel=manifest]').href));
    const finish=()=>{clearTimeout(timer);worker?.terminate();worker=null;signal.removeEventListener('abort',cancel);};
    const cancel=()=>{finish();reject(new DOMException('Import cancelled','AbortError'));};
    const timer=setTimeout(()=>{finish();reject(new Error('Metadata parsing timed out.'));},30000);
    signal.addEventListener('abort',cancel,{once:true});worker.onmessage=e=>{finish();e.data.ok?resolve(e.data):reject(new Error(e.data.error));};worker.onerror=()=>{finish();reject(new Error('Metadata worker failed.'));};worker.postMessage(file);
});}
async function decode(file,signal){
    signal.throwIfAborted();
    const element=document.createElement('audio'),url=URL.createObjectURL(file);element.preload='metadata';
    try{await new Promise((resolve,reject)=>{
        const done=fn=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);element.onloadedmetadata=element.onerror=null;fn();};
        const cancel=()=>done(()=>reject(new DOMException('Import cancelled','AbortError')));
        const timer=setTimeout(()=>done(()=>reject(new Error('Audio probe timed out.'))),15000);
        element.onloadedmetadata=()=>done(resolve);element.onerror=()=>done(()=>reject(new Error('This browser cannot decode the selected audio.')));signal.addEventListener('abort',cancel,{once:true});element.src=url;
    });}finally{element.removeAttribute('src');element.load();URL.revokeObjectURL(url);}
}
async function importBatch(files){
    if(!files.length)return [];
    if(busy)return;const bytes=files.reduce((sum,f)=>sum+f.size,0);
    if(!confirm(`Import ${files.length} files (${(bytes/1048576).toFixed(1)} MiB)? This creates app-owned copies. Keep this page open.`))return;
    busy=true;abort=new AbortController();$('import').disabled=true;$('cancel-batch').hidden=false;const report=$('import-report');report.replaceChildren();const imported=[];
    // Cap item count and per-file size independently of origin quota; parser and
    // fingerprint hold at most one file's slices, never an entire batch.
    let unlock;
    try{
        await new Promise((resolve,reject)=>navigator.locks.request('rhythm-web-import-batch',{ifAvailable:true},lock=>{
            if(!lock){reject(new Error('Another tab is importing. Wait for it to finish.'));return;}
            return new Promise(done=>{unlock=done;resolve();});
        }).catch(reject));
        if(files.length>5000)throw new Error('Import at most 5,000 files per batch.');await store.reserve(bytes);
        for(let i=0;i<files.length;i++){
            if(abort.signal.aborted)break;const file=files[i];let message;
            try{
                if(!file.size||file.size>2*1024*1024*1024)throw new Error('File must be between 1 byte and 2 GiB.');
                say(`Reading ${i+1}/${files.length}: ${file.name}`);const parsed=await parse(file,abort.signal);await decode(file,abort.signal);
                abort.signal.throwIfAborted();
                const duplicate=(await store.all('tracks')).find(t=>t.fingerprint===parsed.fingerprint&&t.byteSize===file.size&&t.availability==='ready-offline');
                if(duplicate){message=`Skipped possible duplicate: ${file.name} matches ${duplicate.originalName} (sampled fingerprint).`;}
                else{
                    const track=await store.importFile(file,{signal:abort.signal,onProgress:(done,total)=>{$('import-progress').value=(i+done/total)/files.length;}});
                    await store.updateTrack(track.id,{metadata:parsed.metadata,duration:parsed.duration,container:parsed.container||'',fingerprint:parsed.fingerprint});
                    if(parsed.artwork)try{await store.saveArtwork(track.id,parsed.artwork);}catch(e){message=`Saved ${file.name}; artwork omitted: ${e.message}`;}
                    if(parsed.lyrics)await platform.lyrics.save(track.id,parsed.lyrics.slice(0,200000));imported.push(track.id);message=message||`Saved offline: ${file.name}${!/^audio\//.test(file.type)?' (identified from content)':''}${file.size>64*1024*1024?' · artwork skipped for large-file memory safety':''}`;
                }
            }catch(e){if(e.name==='AbortError')break;message=`Failed/unsupported: ${file.name}: ${e.message}`;if(e.name==='QuotaExceededError'){const row=document.createElement('li');row.textContent=message;report.append(row);break;}}
            const row=document.createElement('li');row.textContent=message;report.append(row);$('import-progress').value=(i+1)/files.length;
        }
        say(`${imported.length} imported${abort.signal.aborted?' · cancelled':''}. Review per-file results below.`);
    }catch(e){error(e);}finally{unlock?.();busy=false;abort=null;$('import').disabled=!platform.capabilities.localImport;$('cancel-batch').hidden=true;await refresh();window.dispatchEvent(new Event('web-library-changed'));}
    return imported;
}
async function remap(oldId,newId){const previous=await store.get('tracks',oldId);if(previous?.liked)await store.updateTrack(newId,{liked:true});const oldLyrics=await platform.lyrics.get(oldId);if(oldLyrics?.text&&!((await platform.lyrics.get(newId))?.text))await platform.lyrics.save(newId,oldLyrics.text);for(const p of await store.repos.playlists.list())await store.repos.playlists.put({...p,trackIds:[...new Set(p.trackIds.map(id=>id===oldId?newId:id))]});queue.trackIds=queue.trackIds.map(id=>id===oldId?newId:id);await save();await refresh();}
function choose(title,options){return new Promise(resolve=>{
    const dialog=$('library-dialog'),body=$('dialog-body');body.replaceChildren();$('dialog-title').textContent=title;
    let settled=false;const finish=value=>{if(settled)return;settled=true;dialog.close();resolve(value);};
    for(const option of options)body.append(button(option.label,()=>finish(option.id)));body.append(button('Cancel',()=>finish(null)));dialog.addEventListener('cancel',()=>finish(null),{once:true});dialog.showModal();
});}
async function edit(track){const dialog=$('library-dialog'),body=$('dialog-body');body.replaceChildren();$('dialog-title').textContent='Edit library metadata (original audio is unchanged)';
    const inputs={};for(const key of ['title','artist','album','genre']){const label=document.createElement('label');label.textContent=key;const input=document.createElement('input');input.value=track.metadata?.[key]||'';input.maxLength=1000;label.append(input);body.append(label);inputs[key]=input;}
    body.append(button('Save',async()=>{await store.updateTrack(track.id,{metadata:Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]))});dialog.close();await refresh();}),button('Cancel',()=>dialog.close()));dialog.showModal();
}
async function lyrics(track){const dialog=$('library-dialog'),body=$('dialog-body');body.replaceChildren();$('dialog-title').textContent='Lyrics for '+(track.metadata?.title||track.originalName);
    const text=document.createElement('textarea');text.rows=10;text.maxLength=200000;text.value=(await platform.lyrics.get(track.id))?.text||'';
    body.append(text,button('Save lyrics',async()=>{await platform.lyrics.save(track.id,text.value);dialog.close();if(current?.id===track.id){$('playing-lyrics').textContent=text.value;window.currentWebLyrics=RhythmLyrics.processLyrics(text.value);}}),button('Cancel',()=>dialog.close()));dialog.showModal();
}
async function importLyrics(file){if(file.size>1024*1024)throw new Error('Lyrics must be at most 1 MiB.');const stem=file.name.replace(/\.[^.]+$/,'').toLocaleLowerCase();
    const matches=tracks.filter(t=>t.originalName.replace(/\.[^.]+$/,'').toLocaleLowerCase()===stem);const candidates=matches.length?matches:tracks;
    const id=await choose(matches.length===1?'Confirm lyric match':matches.length>1?'Ambiguous match — choose a track':'Choose track for lyrics',candidates.map(t=>({id:t.id,label:`${t.metadata?.title||t.originalName} · ${t.originalName}`})));
    if(id){await platform.lyrics.save(id,await file.text());say('Lyrics saved locally.');}
}
async function importPlaylist(file){
    if(file.size>1024*1024)throw new Error('Playlist exceeds 1 MiB.');const text=await file.text();let entries;
    if(/\.json$/i.test(file.name)){const parsed=JSON.parse(text);if(parsed.format!=='rhythm-playlist'||!Array.isArray(parsed.tracks))throw new Error('Unsupported playlist JSON.');entries=parsed.tracks;}
    else if(/\.pls$/i.test(file.name))entries=[...text.matchAll(/^File\d+\s*=\s*(.+)$/gim)].map(m=>({name:m[1].trim()}));
    else if(/\.xspf$/i.test(file.name)){const xml=new DOMParser().parseFromString(text,'application/xml');if(xml.querySelector('parsererror'))throw new Error('Invalid XSPF');entries=[...xml.getElementsByTagName('location')].map(n=>({name:n.textContent}));}
    else entries=text.split(/\r?\n/).filter(s=>s.trim()&&!s.trimStart().startsWith('#')).map(name=>({name:name.trim()}));
    if(entries.length>10000)throw new Error('Playlist exceeds 10,000 entries.');const ids=[],unresolved=[];
    for(const entry of entries){if(typeof entry!=='object'||typeof(entry.name||entry.id)!=='string')throw new Error('Invalid playlist entry');
        const exact=tracks.find(t=>t.id===entry.id);if(exact){ids.push(exact.id);continue;}
        const base=(entry.name||'').split(/[\\/]/).pop();const matches=tracks.filter(t=>t.originalName===base);
        // Absolute desktop paths are never automatically treated as phone paths.
        if(/^(?:[a-z]:|\/|file:|https?:)/i.test(entry.name||'')||matches.length!==1){unresolved.push(entry.name||entry.id);continue;}ids.push(matches[0].id);
    }
    await store.repos.playlists.put({id:crypto.randomUUID(),name:file.name,trackIds:ids,unresolved});await refresh();say(`Playlist imported: ${ids.length} mapped, ${unresolved.length} unresolved desktop paths/ambiguous entries. Originals remain unchanged.`);
    $('playlist-unresolved').textContent=unresolved.map(name=>'Unresolved: '+name).join('\n');
}
$('import').addEventListener('click',async()=>{try{await importBatch(await platform.transfer.pickAudio());}catch(e){error(e);}});
$('cancel-batch').addEventListener('click',()=>abort?.abort());
for(const id of ['library-search','library-sort','availability','playlist-view'])$(id).addEventListener(id==='library-search'?'input':'change',()=>{page=0;render();});
$('playlist-view').addEventListener('change',()=>{$('playlist-unresolved').textContent=(lists.find(p=>p.id===$('playlist-view').value)?.unresolved||[]).map(name=>'Unresolved: '+name).join('\n');});
$('library-prev').addEventListener('click',()=>{page--;render();});$('library-next').addEventListener('click',()=>{page++;render();});
$('new-playlist').addEventListener('click',async()=>{const name=prompt('Playlist name');if(!name?.trim())return;try{await store.repos.playlists.put({id:crypto.randomUUID(),name:name.trim().slice(0,100),trackIds:[]});await refresh();}catch(e){error(e);}});
$('export-playlist').addEventListener('click',()=>{const p=lists.find(p=>p.id===$('playlist-view').value);if(!p){say('Choose a named playlist first.');return;}const blob=new Blob([JSON.stringify({format:'rhythm-playlist',version:1,name:p.name,tracks:p.trackIds.map(id=>({id,name:tracks.find(t=>t.id===id)?.originalName||''})),unresolved:p.unresolved||[]})],{type:'application/json'});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='rhythm-playlist.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);});
for(const [id,handler]of [['lyrics-file',importLyrics],['playlist-file',importPlaylist]])$(id).addEventListener('change',async event=>{try{if(event.target.files[0])await handler(event.target.files[0]);}catch(e){error(e);}event.target.value='';});
$('web-prev').addEventListener('click',()=>next(-1).catch(error));$('web-next').addEventListener('click',()=>next(1).catch(error));
$('web-stop').addEventListener('click',async()=>{try{await save();stop();say('Stopped and released audio. Select a queue track to play again.');}catch(e){error(e);}});
$('queue-shuffle').checked=queue.shuffle;$('queue-repeat').checked=queue.repeat;
for(const [id,key]of [['queue-shuffle','shuffle'],['queue-repeat','repeat']])$(id).addEventListener('change',()=>{queue[key]=$(id).checked;save().catch(error);});
controller=new RhythmPlayback({audio,platform,getState:()=>queue,save:snapshot=>store.repos.queue.put(snapshot),onError:error,onEnded:next,
    onTrack:async(track,artURL,valid)=>{
        const text=(await platform.lyrics.get(track.id))?.text||'';if(!valid())return;current=track;
        $('player-title').textContent=track.metadata?.title||track.originalName;$('player-artist').textContent=track.metadata?.artist||'';
        $('track-art').hidden=!artURL;if(artURL)$('track-art').src=artURL;else $('track-art').removeAttribute('src');
        $('playing-lyrics').textContent=text;$('lyric-line').textContent='';window.currentWebLyrics=RhythmLyrics.processLyrics(text);
    },onState:kind=>{
        if(!controller?.track)current=null;
        if(kind==='availability')refresh().catch(error);
        $('playback-state').textContent=!controller?.track?'Stopped':audio.error?'Playback error':audio.ended?'Finished':audio.paused?'Paused':audio.readyState<3?'Buffering':'Playing';
        if(kind==='stop'){current=null;$('track-art').hidden=true;$('lyric-line').textContent='';}
        $('web-speed').value=String(controller?.rate||1);
        if(!document.hidden){const parsed=window.currentWebLyrics;if(parsed?.isSynced){const line=[...parsed.lines].reverse().find(l=>l.time<=audio.currentTime);$('lyric-line').textContent=line?.text||'';}}
    }});
$('web-speed').value=String(controller.rate);$('web-speed').addEventListener('change',()=>controller.setRate(Number($('web-speed').value)).catch(error));
window.addEventListener('web-library-removed',()=>refresh().catch(error));
await refresh();if(queue.trackIds[queue.index])try{await load(queue.index,false,queue.position);}catch(e){error(e);}
return{refresh};
}};
