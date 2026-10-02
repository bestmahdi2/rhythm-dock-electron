'use strict';
// Later roadmap UI uses explicit preload operations and the existing transport.
window.RhythmRoadmap = {install};
function install(actions) {
    const api=window.api,engine=actions.engine;
    const call=async(name,value)=>{const r=await api.roadmap(name,value);if(!r.ok)throw new Error(i18nText(r.error));return r.data;};
    const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
    const button=(text,fn,parent)=>{const b=el('button',text);b.type='button';b.addEventListener('click',async()=>{
        if(actions.isLocked())return;
        try{await fn();}catch(error){status.textContent=error.message;}});if(parent)parent.append(b);return b;};
    const field=(label,type='text',value='',parent=body)=>{const l=el('label',null,'rd-field');l.append(el('span',label));
        const input=el(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;input.value=value;l.append(input);parent.append(l);return input;};
    const select=(label,choices,parent=body)=>{const l=el('label',null,'rd-field');l.append(el('span',label));const s=el('select');
        for(const [value,text] of choices){const o=el('option',text);o.value=value;s.append(o);}l.append(s);parent.append(l);return s;};
    const row=(parent=body)=>{const r=el('div',null,'rd-row');parent.append(r);return r;};
    const dialog=el('dialog',null,'rd-dialog');dialog.id='roadmap-dialog';dialog.setAttribute('aria-labelledby','rd-heading');
    const head=el('div',null,'rd-head'),heading=el('h2',i18nText("Tools"));heading.id='rd-heading';head.append(heading);
    const status=el('p',null,'rd-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const nav=el('nav',null,'rd-nav');nav.setAttribute('aria-label',i18nText("Tools"));const body=el('div');body.id='rd-body';
    dialog.append(head,nav,status,body);document.body.append(dialog);button(i18nText("Close"),()=>dialog.close(),head);
    let pageTicket=0,selected=new Set(),appearance={},peaks=null,trackKey='',waveTicket=0,full=null,fullTimer=null,lastFocus;
    let effectPreview=null,effectPreviewPath=null,previewTicket=0;
    function stopEffectPreview(){previewTicket++;if(effectPreview){effectPreview.pause();effectPreview.removeAttribute('src');effectPreview.load();effectPreview.remove();effectPreview=null;}
        if(effectPreviewPath){api.timelinePreviewRelease(effectPreviewPath).catch(()=>{});effectPreviewPath=null;}}
    const names={Library:i18nText('Library'),Appearance:i18nText('Appearance'),Practice:i18nText('Practice'),Editor:i18nText('Audio editor'),Broadcasts:i18nText('Radio & podcasts'),Online:i18nText('Online music'),Files:i18nText('Tags & files'),Accounts:i18nText('Accounts'),Setup:i18nText('Getting started'),Layouts:i18nText('Layouts'),Settings:i18nText('Settings & logs')};
    for(const [key,name] of Object.entries(names))button(name,()=>open(key),nav).dataset.page=key;
    const card=el('section',null,'settings-block');card.id='roadmap-tools-card';
    const brandMark=el('img');brandMark.id='rd-brand-mark';brandMark.alt='';brandMark.width=36;brandMark.height=36;brandMark.src='../assets/branding/rhythm.svg';
    card.append(brandMark,el('h3',i18nText("Library, appearance & more")));
    button(i18nText("Open tools"),()=>open('Library'),card);button(i18nText("Command palette (Ctrl+K)"),()=>palette(),card);
    const settingsPanel=document.getElementById('tab-settings') || document.querySelector('#settings-content') || document.querySelector('.settings-block')?.parentElement;
    settingsPanel?.append(card);
    dialog.addEventListener('close',()=>{pageTicket++;stopEffectPreview();lastFocus?.focus();});
    async function open(page='Library') {
        if(actions.isLocked())return;
        stopEffectPreview();
        if(!dialog.open){lastFocus=document.activeElement;actions.tab('settings');await new Promise(r=>setTimeout(r,80));dialog.showModal();}
        const ticket=++pageTicket;body.replaceChildren();status.textContent='';heading.textContent=names[page]||page;
        for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.page===page?'page':'false');
        try{await pages[page](ticket);}catch(error){if(ticket===pageTicket)status.textContent=error.message;}
    }
    function isCurrent(ticket){return dialog.open&&ticket===pageTicket;}
    function paths(){const list=[...selected];return list.length?list:actions.track()?.filePath?[actions.track().filePath]:[];}
    const pages={Library:library,Appearance:appearancePage,Practice:practice,Editor:editor,Broadcasts:broadcasts,Online:online,Files:filePage,Accounts:accounts,Setup:setup,Layouts:layouts,Settings:settingsPage};
    async function online(ticket){
        body.append(el('h3',i18nText("Spotify")));
        const spotifyState=await call('spotifyStatus');if(!isCurrent(ticket))return;
        const spotifyClient=field(i18nText("Spotify application client ID"),'text',spotifyState.clientId),spotifyInfo=el('p');body.append(spotifyInfo);
        const showSpotify=value=>{spotifyInfo.textContent=value.error||(value.connected?i18nText("Spotify connected."):value.pending?i18nText("Complete sign-in in your browser, then check connection."):i18nText("Spotify is disconnected."));};showSpotify(spotifyState);
        body.append(el('p',i18nText("Register http://127.0.0.1/spotify/callback in your Spotify application settings. Sign-in uses your browser. Playback controls need Premium and an open Spotify player; playlist access depends on ownership and app access.")));
        button(i18nText("Save Spotify client ID"),async()=>showSpotify(await call('spotifyConfigure',spotifyClient.value.trim())),body);
        button(i18nText("Connect Spotify"),async()=>showSpotify(await call('spotifyConnect')),body);
        button(i18nText("Check Spotify connection"),async()=>showSpotify(await call('spotifyStatus')),body);
        button(i18nText("Disconnect Spotify"),async()=>{await call('spotifyDisconnect');showSpotify(await call('spotifyStatus'));},body);
        const spotifyUrl=field(i18nText("Spotify track, album or playlist URL"),'url',''),spotifyDevice=select(i18nText("Spotify player"),[['',i18nText("Active Spotify player")]]);
        button(i18nText("Find Spotify players"),async()=>{const devices=await call('spotifyDevices');if(!isCurrent(ticket))return;spotifyDevice.replaceChildren();
            for(const device of [{id:'',name:i18nText("Active Spotify player")},...devices]){const option=el('option',device.name);option.value=device.id;spotifyDevice.append(option);}},body);
        button(i18nText("Play Spotify link"),async()=>{await call('spotifyPlay',{url:spotifyUrl.value,deviceId:spotifyDevice.value});engine.pause();status.textContent=i18nText("Spotify playback requested.");},body);
        button(i18nText("Open official Spotify player"),()=>call('spotifyOpen',spotifyUrl.value),body);
        const spotifyControls=row();for(const [action,label] of [['play',i18nText("Resume Spotify")],['pause',i18nText("Pause Spotify")],['previous',i18nText("Previous Spotify song")],['next',i18nText("Next Spotify song")]])button(label,()=>call('spotifyControl',{action,deviceId:spotifyDevice.value}),spotifyControls);
        const spotifyList=el('div');body.append(spotifyList);let spotifyOffset=0,spotifyPlaylistUrl='';
        async function spotifyBrowse(reset){if(reset){spotifyOffset=0;spotifyPlaylistUrl=spotifyUrl.value;spotifyList.replaceChildren();}
            const page=await call('spotifyPlaylist',{url:spotifyPlaylistUrl,offset:spotifyOffset});if(!isCurrent(ticket))return;
            for(const track of page.items){const item=row(spotifyList);item.append(el('span',`${track.artists.join(', ')} · ${track.title}`));
                button(i18nText("Open on Spotify"),()=>call('spotifyOpen',track.url),item);
                button(i18nText("Play on Spotify"),async()=>{await call('spotifyPlay',{url:track.url,deviceId:spotifyDevice.value});engine.pause();},item);
                button(i18nText("Find local copy"),async()=>{const matches=await call('spotifyMatches',track);if(!isCurrent(ticket))return;
                    for(const match of matches)button(i18nText("Queue local copy: {0} · {1}",{0:(match.artist),1:(match.title)}),()=>actions.enqueue(match.filePath),item);
                    status.textContent=matches.length?i18nText("Review the local matches before queueing."):i18nText("No matching local file found.");},item);}
            spotifyOffset=page.nextOffset;spotifyMore.disabled=spotifyOffset===null;}
        button(i18nText("Browse Spotify playlist"),()=>spotifyBrowse(true),body);const spotifyMore=button(i18nText("Next Spotify playlist page"),()=>spotifyBrowse(false),body);spotifyMore.disabled=true;
        body.append(el('h3',i18nText("Cast to a DLNA speaker")));
        body.append(el('p',i18nText("Connect your speaker to the same trusted network. Casting sends the selected local file to one speaker using its own decoder; it uses separate playback controls.")));
        const speakers=el('div');body.append(speakers);
        button(i18nText("Find speakers"),async()=>{status.textContent=i18nText("Looking for speakers…");const found=await call('castDiscover');if(!isCurrent(ticket))return;speakers.replaceChildren();
            for(const device of found)button(i18nText('Play on {0}',{0:device.name}),async()=>{
                if(actions.isLocked())return;const track=actions.track();if(!track?.filePath)throw new Error(i18nText("Choose a local song first."));
                const result=await call('castPlay',{deviceId:device.id,filePath:track.filePath,title:track.title});engine.pause();status.textContent=i18nText('Playing on {0}',{0:result.name});},speakers);
            status.textContent=found.length?i18nText("Choose a speaker."):i18nText("No DLNA speakers found. Check Wi-Fi and Windows firewall access.");},body);
        const castControls=row();button(i18nText("Pause speaker"),()=>call('castControl','Pause'),castControls);button(i18nText("Resume speaker"),()=>call('castControl','Play'),castControls);button(i18nText("Stop casting"),()=>call('castControl','Stop'),castControls);
        body.append(el('h3',i18nText("Direct audio links")));
        const direct=field(i18nText("Direct HTTPS audio file URL"),'url','');
        button(i18nText("Play direct audio now"),async()=>{const value=await call('remoteStreamAddress',direct.value);dialog.close();actions.playStream(value.url,value.title);},body);
        button(i18nText("Download into queue"),async()=>{const result=await api.remoteAudioAdd(direct.value);if(!result.ok)throw new Error(result.error);
            await actions.enqueue(result.filePath);status.textContent=i18nText("Downloaded into the two-day cache and queued. Save the cached file to keep it.");},body);
        body.append(el('p',i18nText("Play now buffers progressively; it needs the server to allow browser audio access. Download into queue waits for a complete cached file and can then share it with a room.")));
        body.append(el('h3',i18nText("YouTube")));
        body.append(el('p',i18nText("YouTube opens its visible official player in a separate window. Provider playback uses its own controls and output; shared listening and file downloads use local audio.")));
        const url=field(i18nText("YouTube video or playlist URL"),'url',''),key=field(i18nText("YouTube Data API key (optional for playlist browsing)"),'password','');
        const state=await call('youtubeStatus');if(!isCurrent(ticket))return;
        const info=el('p',state.configured?i18nText("A playlist API key is configured."):i18nText("Opening a video does not require an API key. Configure one to browse playlist items."));body.append(info);
        button(i18nText("Save API key"),async()=>{await call('youtubeKeySave',key.value);key.value='';info.textContent=i18nText("Playlist API key updated in secure account storage.");},body);
        button(i18nText("Disconnect playlist API"),async()=>{await call('youtubeKeySave','');info.textContent=i18nText("Playlist API disconnected.");},body);
        const play=value=>{if(actions.isLocked())return;engine.pause();return call('youtubeOpen',value);};
        button(i18nText("Open visible YouTube player"),()=>play(url.value),body);
        const list=el('div');body.append(list);let nextPageToken='',playlistUrl='';
        async function browse(reset){if(reset){playlistUrl=url.value;nextPageToken='';list.replaceChildren();}
            const result=await call('youtubePlaylist',{url:playlistUrl,pageToken:nextPageToken});if(!isCurrent(ticket))return;
            for(const item of result.items)button(`${item.artist} · ${item.title}`,()=>play(item.url),list);
            nextPageToken=result.nextPageToken;more.disabled=!nextPageToken;status.textContent=i18nText("Playlist page loaded. Select a song to open the official player.");}
        button(i18nText("Browse playlist"),()=>browse(true),body);const more=button(i18nText("Next playlist page"),()=>browse(false),body);more.disabled=true;
    }
    async function library(ticket) {
        const controls=row();const query=field(i18nText("Search"),'search','',controls),sort=select(i18nText("Sort"),[['title',i18nText("Title")],['artist',i18nText("Artist")],['album',i18nText("Album")],['rating',i18nText("Rating")],['added',i18nText("Added")],['played',i18nText("Played")],['duration',i18nText("Duration")],['bpm',i18nText("Estimated tempo")],['key',i18nText("Estimated key")]],controls);
        const view=select(i18nText("Browse"),[['tracks',i18nText("Songs")],['artist',i18nText("Artists")],['album',i18nText("Albums")],['folders',i18nText("Folders")],['history',i18nText("History")],['duplicates',i18nText("Possible duplicates")],['smart',i18nText("Smart playlists")],['playlists',i18nText("Saved playlists")]],controls);
        const desc=button(i18nText("Reverse order"),()=>{descending=!descending;refresh();},controls);let descending=false,rules={},folder='',total=0,ticketQuery=0;
        const bulk=row();button(i18nText("Play selection"),()=>actions.playPaths(paths()),bulk);button(i18nText("Queue selection"),async()=>{for(const p of paths())await actions.enqueue(p);},bulk);
        button(i18nText("Clear selection"),()=>{selected.clear();refresh();},bulk);button(i18nText("Edit selected tags"),()=>open('Files'),bulk);
        const list=el('div',null,'rd-results');list.tabIndex=0;list.setAttribute('aria-label',i18nText("Library results"));body.append(list);
        let timer,lastStart=-1,currentRows=[],anchor=null;
        function choose(p,index,event){if(event.shiftKey&&anchor!==null){for(const r of currentRows.filter(r=>r.index>=Math.min(index,anchor)&&r.index<=Math.max(index,anchor)))selected.add(r.filePath);}
            else if(selected.has(p))selected.delete(p);else selected.add(p);anchor=index;refresh(false);}
        async function render(start=0){
            const request=++ticketQuery;
            const data=await call('catalog',{query:query.value,sort:sort.value,desc:descending,rules,folder,offset:start,limit:40});
            if(!isCurrent(ticket)||request!==ticketQuery)return;
            total=data.total;lastStart=start;currentRows=data.rows.map((r,i)=>({...r,index:start+i}));
            const top=el('div');top.style.height=start*56+'px';const frag=document.createDocumentFragment();frag.append(top);
            for(const r of currentRows){const item=el('div',null,'rd-track');item.dataset.path=r.filePath;
                const check=el('input');check.type='checkbox';check.checked=selected.has(r.filePath);check.setAttribute('aria-label',i18nText('Select {0}',{0:r.title||r.basename}));
                check.addEventListener('click',e=>choose(r.filePath,r.index,e));item.append(check);
                const label=el('span',r.title||r.basename,'rd-label');label.title=r.filePath;label.append(el('small',[r.artist,r.album,r.rating?'★ '+r.rating:''].filter(Boolean).join(' · ')));item.append(label);
                button(i18nText("Play"),()=>actions.playPaths([r.filePath]),item);button('+',()=>actions.enqueue(r.filePath),item).setAttribute('aria-label',i18nText('Queue {0}',{0:r.title||r.basename}));frag.append(item);
            }
            const bottom=el('div');bottom.style.height=Math.max(0,total-start-data.rows.length)*56+'px';frag.append(bottom);list.replaceChildren(frag);
            status.textContent=i18nText("{0} songs · {1} selected",{0:(total),1:(selected.size)});
        }
        async function refresh(reset=true){if(!isCurrent(ticket))return;if(reset){list.scrollTop=0;lastStart=-1;}await render(Math.max(0,Math.floor(list.scrollTop/56)-5));}
        list.addEventListener('scroll',()=>{if(view.value!=='tracks')return;clearTimeout(timer);timer=setTimeout(()=>{
            const start=Math.max(0,Math.floor(list.scrollTop/56)-5);if(Math.abs(start-lastStart)>=5)render(start).catch(e=>status.textContent=e.message);},80);});
        query.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{view.value='tracks';rules={};folder='';refresh();},180);});
        sort.addEventListener('change',()=>refresh());
        view.addEventListener('change',async()=>{
            try{
                ticketQuery++;rules={};folder='';list.scrollTop=0;list.replaceChildren();
                if(view.value==='tracks')return refresh();
                if(['artist','album'].includes(view.value)){
                    const kind=view.value,groups=await call('groups',kind);if(!isCurrent(ticket))return;
                    const grid=el('div',null,'rd-grid');list.append(grid);let index=0;
                    // Art loading stays bounded along with the page; groups are paged in the UI.
                    const show=async()=>{for(const g of groups.slice(index,index+40)){
                        const b=button(`${g.name} (${g.count})`,()=>{rules={[kind]:g.name};view.value='tracks';refresh();},grid);
                        api.getMetadata(g.filePath).then(m=>{if(m.cover&&isCurrent(ticket)){const img=el('img');img.src=m.cover;img.alt='';b.prepend(img);}}).catch(()=>{});
                    }index+=40;};await show();if(groups.length>40)button(i18nText("More"),show,list);
                }else if(view.value==='folders'){
                    const branch=async(parent,target)=>{
                        const folders=await call('folderChildren',parent);if(!isCurrent(ticket))return;
                        for(const f of folders){const details=el('details'),summary=el('summary',`${f.name.split(/[\\/]/).filter(Boolean).at(-1)||f.name} (${f.count})`);
                            details.append(summary);target.append(details);
                            button(i18nText("Browse songs"),()=>{folder=f.name;view.value='tracks';refresh();},details);
                            if(f.hasChildren){const children=el('div');children.style.paddingInlineStart='12px';details.append(children);
                                let loaded=false;details.addEventListener('toggle',()=>{if(details.open&&!loaded){loaded=true;branch(f.name,children).catch(e=>status.textContent=e.message);}});}
                        }
                    };await branch('',list);
                }else if(view.value==='history'){
                    for(const r of await call('history'))button(`${new Date(r.playedAt).toLocaleString()} · ${r.title||r.filePath.split(/[\\/]/).pop()} · ${r.outcome}`,()=>actions.playPaths([r.filePath]),list);
                }else if(view.value==='duplicates'){
                    const audio=row(list),result=el('div');list.append(result);
                    const compare=button(i18nText("Compare selected audio"),async()=>{
                        compare.disabled=true;result.textContent=i18nText("Comparing audio…");
                        try{const report=await call('fingerprintScan',paths());result.replaceChildren(el('p',i18nText("{0} songs compared. {1} possible audio matches. Review before deleting.",{0:(report.analysed),1:(report.pairs.length)})));
                            for(const pair of report.pairs){result.append(el('h3',i18nText("Possible audio match")));for(const p of pair)button(p,()=>api.showFileInFolder(p),result);}
                            for(const error of report.errors)result.append(el('p',`${error.filePath}: ${error.error}`));
                        }catch(error){result.textContent=error.message;}finally{compare.disabled=false;}
                    },audio);
                    button(i18nText("Cancel comparison"),()=>call('fingerprintCancel'),audio);
                    list.append(el('p',i18nText("Select 2–50 songs in Songs, then compare here. Requires the optional Chromaprint fpcalc tool selected in Accounts.")));
                    list.append(el('p',i18nText("Candidates share title, artist and rounded duration. Review the files before deleting anything.")));
                    for(const group of await call('duplicates')){list.append(el('h3',group[0].title));for(const r of group)button(r.filePath,()=>api.showFileInFolder(r.filePath),list);}
                }else if(view.value==='smart'){
                    const fields=row(list),name=field(i18nText("Name"),'text','',fields),genre=field(i18nText("Genre"),'text','',fields),rating=field(i18nText("Minimum rating"),'number','4',fields),days=field(i18nText("Unplayed days"),'number','30',fields);
                    const minBpm=field(i18nText("Minimum BPM"),'number','',fields),maxBpm=field(i18nText("Maximum BPM"),'number','',fields),key=field(i18nText("Estimated key (for example C major)"),'text','',fields);
                    button(i18nText("Save smart playlist"),async()=>{await call('smartSave',{name:name.value,rules:{genre:genre.value,minRating:Number(rating.value),unplayedDays:Number(days.value),
                        ...(minBpm.value?{minBpm:Number(minBpm.value)}:{}),...(maxBpm.value?{maxBpm:Number(maxBpm.value)}:{}),...(key.value?{key:key.value}:{})}});view.dispatchEvent(new Event('change'));},list);
                    for(const p of await call('smartList')){const r=row(list);button(p.name,()=>{rules=p.rules;view.value='tracks';refresh();},r);button(i18nText("Delete"),async()=>{await call('smartDelete',p.id);view.dispatchEvent(new Event('change'));},r);}
                }else{
                    for(const p of await api.playlistList()){const r=row(list);button(p.name,async()=>actions.playPaths((await api.playlistTracks(p.id)).map(t=>t.filePath)),r);
                        const n=field(i18nText("Copy name"),'text',p.name+' copy',r);button(i18nText("Duplicate"),async()=>{await call('playlistDuplicate',{id:p.id,name:n.value});view.dispatchEvent(new Event('change'));},r);
                        button(i18nText("Edit order"),async()=>{const tracks=await api.playlistTracks(p.id);list.replaceChildren();
                            const paint=()=>{list.replaceChildren();tracks.forEach((t,i)=>{const rowEl=row(list);rowEl.append(el('span',t.title||t.filePath.split(/[\\/]/).pop()));
                                button('↑',()=>{if(i){[tracks[i-1],tracks[i]]=[tracks[i],tracks[i-1]];paint();}},rowEl);
                                button('↓',()=>{if(i<tracks.length-1){[tracks[i+1],tracks[i]]=[tracks[i],tracks[i+1]];paint();}},rowEl);});
                                button(i18nText("Save order"),async()=>{await call('playlistReorder',{id:p.id,paths:tracks.map(t=>t.filePath)});status.textContent=i18nText("Playlist order saved.");},list);};paint();},r);
                    }
                }
            }catch(e){status.textContent=e.message;}
        });await refresh();
    }
    function applyAppearance(value){
        appearance=value||{};
        const identity={rhythm:'Rhythm Dock',cadence:'Cadence',vibe:'Vibe Dock'};
        document.title=identity[appearance.brand]||'Rhythm Dock';
        const mark=document.getElementById('rd-brand-mark');if(mark)mark.src='../assets/branding/'+(appearance.brand||'rhythm')+'.svg';
        const root=document.documentElement;
        const tokens={accent:'accent',bg:'bg',text:'text',surface:'surface-2','text-muted':'text-3'};
        for(const key of Object.values(tokens))root.style.removeProperty('--'+key);
        for(const [key,color] of Object.entries(appearance.theme||{}))root.style.setProperty('--'+tokens[key],color);
        let custom=document.getElementById('rd-custom-style');if(!custom){custom=el('style');custom.id='rd-custom-style';document.head.append(custom);}custom.textContent=appearance.css||'';
        visual.hidden=!appearance.visualizer||appearance.visualizer==='none';wave.hidden=!appearance.waveform;
        if(!appearance.waveform)peaks=null;else trackKey='';
        updateArtAccent();
    }
    async function appearancePage(){
        body.append(el('h3',i18nText("App identity")));
        body.append(el('p',i18nText("Choose a name and mark for the player window. Your library and installed app keep their stable identity.")));
        const brand=select(i18nText("Name and logo"),[['rhythm',i18nText("Rhythm Dock")],['cadence',i18nText("Cadence")],['vibe',i18nText("Vibe Dock")]]);brand.value=appearance.brand||'rhythm';
        const preview=row();for(const [key,name] of [['rhythm',i18nText("Rhythm Dock")],['cadence',i18nText("Cadence")],['vibe',i18nText("Vibe Dock")]]){
            const option=button(name,()=>{brand.value=key;},preview),img=el('img');img.src='../assets/branding/'+key+'.svg';img.alt=name+' logo';img.width=48;img.height=48;option.prepend(img);
        }
        const mode=select(i18nText("Visualizer"),[['none',i18nText("Off")],['spectrum',i18nText("Spectrum")],['scope',i18nText("Oscilloscope")],['vu',i18nText("VU meter")],['spectrogram',i18nText("Spectrogram")]]);mode.value=appearance.visualizer||'none';
        const accent=field(i18nText("Accent color"),'color',appearance.theme?.accent||'#1ed760');
        const flags=row(),art=field(i18nText("Accent from album art"),'checkbox','',flags),shape=field(i18nText("Waveform seek bar (FFmpeg)"),'checkbox','',flags);art.checked=appearance.artAccent;shape.checked=appearance.waveform;
        const palette=field(i18nText("Theme JSON (optional)"),'textarea',JSON.stringify(appearance.theme||{},null,2));
        const css=field(i18nText("Local custom CSS (optional)"),'textarea',appearance.css||'');
        button(i18nText("Apply and save"),async()=>{const theme=JSON.parse(palette.value||'{}');theme.accent=accent.value;
            applyAppearance(await call('appearanceSave',{brand:brand.value,visualizer:mode.value,artAccent:art.checked,waveform:shape.checked,theme,css:css.value}));status.textContent=i18nText("Appearance saved.");},body);
        button(i18nText("Now Playing full screen"),()=>nowPlaying(),body);
    }
    const parametric=new window.RhythmParametric.Parametric(engine,actions.equalizer);
    let bpm=120,clickTimer=null,nextBeat=0,countTimer=null,detectedTempo=null;const clickNodes=new Set();
    function stopClick(){clearInterval(clickTimer);clickTimer=null;clearTimeout(countTimer);countTimer=null;
        for(const osc of clickNodes){try{osc.stop();}catch(_) {}}clickNodes.clear();}
    function click(at,strong){const ctx=engine.ctx;if(!ctx)return;
        const osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=strong?1200:800;
        gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(.05,at+.002);gain.gain.exponentialRampToValueAtTime(.0001,at+.045);
        osc.connect(gain);gain.connect(engine.gain);clickNodes.add(osc);osc.start(at);osc.stop(at+.05);osc.onended=()=>{clickNodes.delete(osc);osc.disconnect();gain.disconnect();};}
    async function startClick(){stopClick();engine._ensureGraph();await engine.ctx.resume();nextBeat=engine.ctx.currentTime+.03;let beat=0;
        if(detectedTempo?.filePath===actions.track()?.filePath){const period=60/bpm,position=engine.seek()||0,offset=detectedTempo.beatOffset||0;
            beat=Math.max(0,Math.ceil((position-offset)/period));nextBeat=engine.ctx.currentTime+Math.max(.01,(offset+beat*period-position)/engine.rate);}
        let lastPosition=engine.seek()||0,lastClock=engine.ctx.currentTime,lastRate=engine.rate;
        const schedule=()=>{
            const now=engine.ctx.currentTime,position=engine.seek()||0;
            if(detectedTempo?.filePath===actions.track()?.filePath&&(engine.rate!==lastRate||Math.abs(position-lastPosition-(now-lastClock)*lastRate)>.15)){
                for(const osc of clickNodes){try{osc.stop();}catch(_){}}clickNodes.clear();
                const period=60/bpm,offset=detectedTempo.beatOffset||0;beat=Math.max(0,Math.ceil((position-offset)/period));nextBeat=now+Math.max(.01,(offset+beat*period-position)/engine.rate);
            }
            lastPosition=position;lastClock=now;lastRate=engine.rate;
            const interval=60/(bpm*engine.rate);while(nextBeat<now+.12){click(nextBeat,beat++%4===0);nextBeat+=interval;}
        };
        schedule();clickTimer=setInterval(schedule,40);}
    async function countIn(){stopClick();engine.pause();engine._ensureGraph();await engine.ctx.resume();
        const first=engine.ctx.currentTime+.1,interval=60/bpm;for(let i=0;i<4;i++)click(first+i*interval,i===0);
        countTimer=setTimeout(()=>{countTimer=null;if(!actions.isLocked())engine.play();},(4*interval+.1)*1000);}
    async function practice(){
        body.append(el('h3',i18nText("Native audio output")));
        body.append(el('p',i18nText("An optional mpv player requests exclusive output and negotiates the song format. It bypasses the desktop EQ, live pitch, mixed outputs and shared listening. Use these separate controls; Stop releases the device. Starts at 30% volume. Original-level output needs 100% and matching hardware formats.")));
        const nativeDevice=select(i18nText("Native device"),[['',i18nText("Default native device")]]),nativeInfo=el('p');body.append(nativeInfo);
        const showNative=async()=>{const value=await call('nativeSettings');
            const format=f=>f?`${f.samplerate||'?'} Hz · ${f.channels||f['channel-count']||'?'} · ${f.format||'?'}`:'Not negotiated';
            nativeInfo.textContent=value.error||`${value.executable} · ${value.running?(value.ended?i18nText("Finished"):value.paused?i18nText("Paused"):i18nText("Playing")):i18nText("Stopped")} · Source: ${format(value.sourceFormat)} · Output: ${format(value.outputFormat)} · Volume: ${value.volume??30}%`;};
        await showNative();button(i18nText("Choose mpv executable"),async()=>{await call('nativePick');await showNative();},body);
        button(i18nText("Find native devices"),async()=>{const values=await call('nativeDevices');nativeDevice.replaceChildren();for(const value of [{id:'',name:i18nText("Default native device")},...values]){const option=el('option',value.name);option.value=value.id;nativeDevice.append(option);}},body);
        button(i18nText("Play current song on native output"),async()=>{const track=actions.track();if(!track?.filePath)throw new Error(i18nText("Choose a local song first."));
            const room=await api.roomStatus();if(room?.connected||room?.roomCode)throw new Error(i18nText("Leave shared listening before starting native output."));
            engine.pause();await call('nativePlay',{filePath:track.filePath,device:nativeDevice.value});await showNative();},body);
        const nativeControls=row();for(const [action,label] of [['pause',i18nText("Pause native player")],['resume',i18nText("Resume native player")],['stop',i18nText("Stop native player")]])button(label,async()=>{await call('nativeControl',{action});await showNative();},nativeControls);
        const nativeVolume=field(i18nText("Native volume (%)"),'number','30');nativeVolume.min='0';nativeVolume.max='100';
        button(i18nText("Set native volume"),async()=>{await call('nativeControl',{action:'volume',volume:Number(nativeVolume.value)});await showNative();},body);
        const nativeSeek=field(i18nText("Native position (seconds)"),'number','0');nativeSeek.min='0';button(i18nText("Seek native player"),()=>call('nativeControl',{action:'seek',seconds:Number(nativeSeek.value)}),body);
        button(i18nText("Refresh native format"),showNative,body);
        const midi=await call('midiSettings'),midiInfo=el('p',i18nText("MIDI renderer: {0} · SoundFont: {1}",{0:(midi.synthesizer),1:(midi.soundfont||'Not selected')}));body.append(midiInfo);
        button(i18nText("Choose FluidSynth executable"),async()=>{await call('midiPick','synthesizer');const value=await call('midiSettings');midiInfo.textContent=i18nText("MIDI renderer: {0} · SoundFont: {1}",{0:(value.synthesizer),1:(value.soundfont||'Not selected')});},body);
        button(i18nText("Choose SoundFont (SF2/SF3)"),async()=>{await call('midiPick','soundfont');const value=await call('midiSettings');midiInfo.textContent=i18nText("MIDI renderer: {0} · SoundFont: {1}",{0:(value.synthesizer),1:(value.soundfont||'Not selected')});},body);
        body.append(el('p',i18nText("MIDI is rendered to cached audio before playback. Use a SoundFont whose license permits your use; no synthesizer or SoundFont is bundled.")));
        body.append(el('p',i18nText("Use A–B repeat and pitch-preserving speed on the player. Count-in gives four beats before playback.")));
        const transpose=field(i18nText("Live pitch (semitones)"),'number',String(engine.pitchSemitones||0));transpose.min='-12';transpose.max='12';transpose.step='1';
        button(i18nText("Apply live pitch"),async()=>{await engine.setPitch(Number(transpose.value));status.textContent=i18nText("Live pitch applied without changing tempo.");},body);
        button(i18nText("Reset live pitch"),async()=>{await engine.setPitch(0);transpose.value='0';},body);
        body.append(el('p',i18nText("Live pitch adds a short processing delay and can color the sound. Use zero to bypass it; rendered export remains available in the editor.")));
        const controls=row(),tempo=field(i18nText("Tempo (BPM)"),'number',String(bpm),controls);tempo.min='30';tempo.max='300';
        tempo.addEventListener('change',()=>{bpm=Math.max(30,Math.min(300,Number(tempo.value)||120));tempo.value=bpm;detectedTempo=null;});
        const estimate=el('p',i18nText("Tempo and key estimates use up to the first 90 seconds. Review them; half/double tempo and changing keys can be ambiguous."));body.append(estimate);let features=null,featurePath=null;
        button(i18nText("Estimate tempo and key"),async()=>{featurePath=actions.track()?.filePath;if(!featurePath)throw new Error(i18nText("Choose a local song first."));estimate.textContent=i18nText("Analysing audio…");
            features=await call('musicFeatures',featurePath);estimate.textContent=i18nText("Tempo: {0} BPM ({1}% periodicity) · Key: {2}",{0:(features.bpm||'Unknown'),1:(Math.round(features.tempoConfidence*100)),2:(features.key||'Uncertain')});},controls);
        button(i18nText("Cancel analysis"),()=>call('musicFeaturesCancel'),controls);
        button(i18nText("Use detected tempo and beat alignment"),async()=>{if(!features?.bpm||featurePath!==actions.track()?.filePath)throw new Error(i18nText("Estimate the current song first."));bpm=features.bpm;tempo.value=bpm;
            detectedTempo={filePath:featurePath,beatOffset:features.beatOffset};if(clickTimer)await startClick();status.textContent=i18nText("Detected tempo applied. Adjust it manually if the beat estimate needs correction.");},controls);
        button(i18nText("Start metronome"),startClick,controls);button(i18nText("Stop click"),stopClick,controls);button(i18nText("Four-beat count-in"),countIn,controls);
        const cue=row(),label=field(i18nText("Bookmark name"),'text','Cue',cue);button(i18nText("Bookmark current position"),async()=>{
            await call('bookmark',{filePath:actions.track()?.filePath,seconds:engine.seek(),label:label.value});await showBookmarks();},cue);
        const cues=el('div');body.append(cues);
        async function showBookmarks(){cues.replaceChildren();if(!actions.track()?.filePath)return;
            for(const mark of await call('bookmarks',actions.track().filePath)){const r=row(cues);button(i18nText("{0} · {1}s",{0:(mark.label),1:(mark.seconds.toFixed(1))}),()=>engine.seek(mark.seconds),r);
                button(i18nText("Delete"),async()=>{await call('bookmarkDelete',mark.id);showBookmarks();},r);}}
        await showBookmarks();
        body.append(el('h3',i18nText("Parametric equalizer")));
        const profile=field(i18nText("AutoEQ text profile"),'textarea','Preamp: -6 dB\nFilter 1: ON PK Fc 100 Hz Gain 3 dB Q 1');
        const bands=field(i18nText("Editable bands (JSON)"),'textarea',JSON.stringify(parametric.state,null,2));
        const response=el('canvas',null,'rd-response');response.width=600;response.height=120;body.append(response);
        function draw(){const ctx=response.getContext('2d');ctx.clearRect(0,0,600,120);const freq=Float32Array.from({length:300},(_,i)=>20*(1000**(i/299)));
            const values=parametric.response(freq);ctx.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--accent');ctx.beginPath();
            values.forEach((v,i)=>{const y=60-Math.max(-30,Math.min(30,20*Math.log10(v)))*2;i?ctx.lineTo(i*2,y):ctx.moveTo(0,y);});ctx.stroke();}
        button(i18nText("Read AutoEQ profile"),()=>{bands.value=JSON.stringify(window.RhythmParametric.autoEQ(profile.value),null,2);},body);
        button(i18nText("Apply parametric EQ"),()=>{const state=JSON.parse(bands.value);state.enabled=true;parametric.apply(state);
            api.setStoreValue('parametricEQ',parametric.state);api.setStoreValue('equalizer',actions.equalizer.toJSON());
            const graphic=document.getElementById('eq-enabled');if(graphic)graphic.checked=false;draw();status.textContent=i18nText("Parametric EQ active. Graphic EQ is off.");},body);
        button(i18nText("Bypass parametric EQ"),()=>{parametric.apply({...parametric.state,enabled:false});api.setStoreValue('parametricEQ',parametric.state);draw();},body);draw();
    }
    let editState=null,editUndo=[];
    async function editor(ticket){
        const track=actions.track();if(!track?.filePath)throw new Error(i18nText("Open a song first."));
        if(editState?.filePath!==track.filePath){editState={filePath:track.filePath,sections:[{start:0,end:engine.duration(),gain:0,fadeIn:0,fadeOut:0}],pitch:0};editUndo=[];}
        body.append(el('p',i18nText("Export a new file from one or more sections, in this order. Fades and gain apply to each section. Pitch shift preserves duration and is rendered with FFmpeg; the original song stays untouched.")));
        const history=()=>{editUndo.push(JSON.parse(JSON.stringify(editState)));if(editUndo.length>50)editUndo.shift();};
        const sections=el('div');body.append(sections);
        const paint=()=>{sections.replaceChildren();editState.sections.forEach((s,i)=>{
            const r=row(sections);r.append(el('strong',i18nText("Section {0}",{0:(i+1)})));
            for(const [key,label] of [['start',i18nText("Start (s)")],['end',i18nText("End (s)")],['gain',i18nText("Gain (dB)")],['fadeIn',i18nText("Fade in (s)")],['fadeOut',i18nText("Fade out (s)")]]){
                const input=field(label,'number',String(s[key]),r);input.step='.1';input.addEventListener('change',()=>{history();s[key]=Number(input.value);});}
            button(i18nText("Preview section"),()=>{engine.seek(s.start);engine.setLoop(s.start,s.end);engine.play();},r);
            button('↑',()=>{if(i){history();[editState.sections[i-1],editState.sections[i]]=[s,editState.sections[i-1]];paint();}},r);
            button(i18nText("Remove"),()=>{history();editState.sections.splice(i,1);paint();},r);
        });};paint();
        button(i18nText("Add section from A–B"),()=>{const loop=engine.getLoop();if(loop.start==null||loop.end==null)throw new Error(i18nText("Set A and B on the player first."));
            history();editState.sections.push({start:loop.start,end:loop.end,gain:0,fadeIn:0,fadeOut:0});paint();},body);
        button(i18nText("Add section at playhead"),()=>{history();editState.sections.push({start:engine.seek(),end:engine.duration(),gain:0,fadeIn:0,fadeOut:0});paint();},body);
        button(i18nText("Undo editor change"),()=>{if(editUndo.length){editState=editUndo.pop();pitch.value=editState.pitch;paint();}},body);
        button(i18nText("Stop preview"),()=>{stopEffectPreview();engine.pause();engine.clearLoop();},body);
        const pitch=field(i18nText("Pitch shift (semitones)"),'number',String(editState.pitch));pitch.min='-12';pitch.max='12';pitch.step='1';
        pitch.addEventListener('change',()=>{history();editState.pitch=Number(pitch.value);});
        button(i18nText("Render and hear edits"),async()=>{
            stopEffectPreview();const request=previewTicket;engine.pause();engine.clearLoop();status.textContent=i18nText("Rendering a preview…");
            const result=await api.timelinePreview(structuredClone(editState));
            if(!result.ok)throw new Error(result.error);
            if(request!==previewTicket||!isCurrent(ticket)||actions.isLocked()){await api.timelinePreviewRelease(result.filePath);return;}
            effectPreviewPath=result.filePath;effectPreview=document.createElement('audio');effectPreview.controls=true;effectPreview.setAttribute('aria-label',i18nText("Rendered audio edits preview"));
            const url=new URL('file:///');url.pathname=result.filePath.replace(/\\/g,'/');effectPreview.src=url.href;
            body.append(effectPreview);await effectPreview.play();status.textContent=i18nText("Previewing rendered cuts, gain, fades and pitch. Preview audio uses the system default output.");
        },body);
        const projectName=field(i18nText("Project name"),'text',track.title||'My edit');
        body.append(el('p',i18nText("Saved projects keep your cuts, fades and pitch after restarting. Saving the same name for this song updates that project.")));
        const savedProjects=el('div');body.append(savedProjects);
        const showProjects=async()=>{const saved=await call('editorProjects',track.filePath);if(!isCurrent(ticket))return;
            savedProjects.replaceChildren();for(const p of saved){const r=row(savedProjects);
                button(i18nText('Load {0}',{0:p.name}),()=>{history();editState={filePath:p.filePath,sections:structuredClone(p.sections),pitch:p.pitch};
                    projectName.value=p.name;pitch.value=p.pitch;paint();status.textContent=i18nText("Project loaded. Review sections before export.");},r);
                button(i18nText('Delete {0}',{0:p.name}),async()=>{await call('editorProjectDelete',p.id);await showProjects();},r);}};
        button(i18nText("Save project"),async()=>{await call('editorProjectSave',{...editState,name:projectName.value});await showProjects();status.textContent=i18nText("Project saved. It will be available after restarting.");},body);
        await showProjects();if(!isCurrent(ticket))return;
        const format=select(i18nText("Export format"),[['.flac',i18nText("FLAC")],['.wav',i18nText("WAV")],['.mp3',i18nText("MP3")],['.m4a',i18nText("M4A")],['.ogg',i18nText("OGG")]]);
        button(i18nText("Export edited audio"),async()=>{const result=await api.timelineExport({...editState,extension:format.value});
            if(!result.ok)throw new Error(result.error);if(!result.canceled)status.textContent=i18nText("Exported {0} seconds. Your original is preserved.",{0:(result.duration.toFixed(1))});},body);
        button(i18nText("Cancel export"),()=>api.mediaToolsCancel(),body);
    }
    async function filePage(ticket){
        const list=paths();body.append(el('p',i18nText("{0} selected songs. A preview is required before changes. Backups and undo records stay in your application data.",{0:(list.length)})));
        const mode=select(i18nText("Operation"),[['tags',i18nText("Edit shared tags")],['fromFilename',i18nText("Tags from filename")],['organise',i18nText("Organize filenames and folders")]]);
        const inputs={};const fields=row();for(const key of ['artist','title','album','genre','year','track'])inputs[key]=field(key[0].toUpperCase()+key.slice(1),'text','',fields);
        const template=field(i18nText("Filename pattern"),'text','%artist% - %title%'),destination=field(i18nText("Destination folder"),'text','');destination.readOnly=true;
        button(i18nText("Choose destination"),async()=>{destination.value=await call('folderPick')||'';},body);
        const companions=field(i18nText("Move matching LRC and single-file CUE companions"),'checkbox','');
        let releaseId='',cover=null;
        const showMatches=results=>{if(!isCurrent(ticket))return;const container=el('div');body.append(container);
            for(const r of results)button(`${r.artist} — ${r.title} (${r.album}, ${r.year||''})`,()=>{
                for(const key of Object.keys(inputs))if(r[key])inputs[key].value=r[key];releaseId=r.releaseId;
                status.textContent=i18nText("Match copied into the preview fields. Review before saving.");},container);};
        const lookup=row();button(i18nText("Look up current song"),async()=>{
            showMatches(await call('musicBrainz',actions.track()||{}));
        },lookup);
        button(i18nText("Identify by audio"),async()=>showMatches(await call('acoustID',list[0])),lookup);
        button(i18nText("Fetch cover for chosen match"),async()=>{const result=await call('coverArt',releaseId);if(!isCurrent(ticket))return;cover=result;
            const image=el('img');image.src=`data:${cover.mimeType};base64,${cover.data}`;image.alt=i18nText("Cover to apply");image.width=120;body.append(image);
            status.textContent=i18nText("Cover added to the next tag preview.");},lookup);
        const presets=await call('tagPresetsGet');if(!isCurrent(ticket))return;
        const preset=select(i18nText("Saved tag preset"),[['',i18nText("Choose")],...presets.map(p=>[p.name,p.name])]);preset.addEventListener('change',()=>{
            const p=presets.find(p=>p.name===preset.value);if(p)for(const [key,value] of Object.entries(p.values))if(inputs[key])inputs[key].value=value;});
        const presetName=field(i18nText("Preset name"),'text','');const values=()=>Object.fromEntries(Object.entries(inputs).filter(([,v])=>v.value!=='').map(([k,v])=>[k,v.value]));
        button(i18nText("Save tag preset"),async()=>{await call('tagPresetSave',{name:presetName.value,values:values()});status.textContent=i18nText("Preset saved.");},body);
        const preview=el('pre',null,'rd-preview');body.append(preview);let journal=null;
        button(i18nText("Preview library ratings into files"),async()=>{journal=await call('ratingExportPreview',list);preview.textContent=journal.rows.map(r=>`${r.filePath}: ${r.values.rating} stars`).join('\n');},body);
        let ratingPreview=null;
        button(i18nText("Preview file ratings into library"),async()=>{journal=null;ratingPreview=await call('ratingImportPreview',list);preview.textContent=ratingPreview.map(r=>`${r.filePath}: ${r.before} → ${r.rating===null?i18nText("No stored rating"):r.rating} stars`).join('\n');},body);
        button(i18nText("Apply previewed ratings to library"),async()=>{if(!ratingPreview)throw new Error(i18nText("Preview file ratings first."));await call('ratingImportApply',ratingPreview);ratingPreview=null;status.textContent=i18nText("Library ratings imported; files were preserved.");},body);
        button(i18nText("Preview measured ReplayGain tags"),async()=>{journal=await call('replayGainPreview',list);
            preview.textContent=journal.rows.map(r=>`${r.filePath}\n→ ${JSON.stringify(r.values)}`).join('\n\n');status.textContent=i18nText("Review the loudness tags, then apply this preview. Original bytes are backed up for undo.");},body);
        button(i18nText("Preview changes"),async()=>{journal=await call('filePreview',{files:list,mode:mode.value,values:values(),template:template.value,destination:destination.value,cover,companions:companions.checked});
            preview.textContent=journal.rows.map(r=>`${r.filePath}\n→ ${r.target||JSON.stringify(r.values)}`).join('\n\n');},body);
        const apply=button(i18nText("Apply this preview"),async()=>{if(!journal)throw new Error(i18nText("Preview the changes first."));apply.disabled=true;
            try{journal=await call('fileApply',journal.id);preview.textContent=JSON.stringify(journal.rows.map(r=>({file:r.filePath,state:r.state,error:r.error})),null,2);
                status.textContent=journal.state==='done'?i18nText("Changes saved. Undo is available below."):i18nText("Some files need attention. Review the result; completed files can be undone.");}finally{apply.disabled=false;}},body);
        for(const j of await call('fileJournals'))if(['done','partial'].includes(j.state))button(i18nText("Undo {0} · {1} · {2} songs",{0:(j.mode),1:(new Date(j.createdAt).toLocaleString()),2:(j.count)}),async()=>{
            await call('fileUndo',j.id);status.textContent=i18nText("Changes undone.");},body);
        button(i18nText("Refresh undo list"),()=>open('Files'),body);
    }
    let activeEpisode=null,episodeSaveAt=0;
    const playRadio=station=>{activeEpisode=null;dialog.close();actions.playStream(station.url,station.title);};
    async function broadcasts(ticket){
        body.append(el('h3',i18nText("Internet radio")));
        body.append(el('p',i18nText("Play a direct HTTPS audio stream or find a station. Live radio plays locally; shared rooms use imported audio files. HLS needs public HTTPS station access.")));
        const radio=row(),url=field(i18nText("Station URL"),'url','',radio),title=field(i18nText("Station name"),'text','Radio',radio);
        button(i18nText("Save station"),async()=>{await call('radioSave',{url:url.value,title:title.value});open('Broadcasts');},radio);
        const search=field(i18nText("Find stations"),'search','');
        button(i18nText("Search Radio Browser"),async()=>{const results=await call('radioSearch',search.value);if(!isCurrent(ticket))return;const list=el('div');body.append(list);
            for(const s of results){const r=row(list);button(`${s.title} · ${s.country||''}`,()=>playRadio(s),r);button(i18nText("Save"),async()=>{await call('radioSave',s);status.textContent=i18nText("Station saved.");},r);}},body);
        for(const s of await call('radioList')){if(!isCurrent(ticket))return;const r=row();button(s.title,()=>playRadio(s),r);button(i18nText("Delete"),async()=>{await call('radioDelete',s.url);open('Broadcasts');},r);}
        body.append(el('h3',i18nText("Podcasts")));
        const feed=field(i18nText("RSS or Atom feed address"),'url','');button(i18nText("Follow podcast"),async()=>{await call('podcastSubscribe',feed.value);open('Broadcasts');},body);
        for(const p of await call('podcastList')){if(!isCurrent(ticket))return;
            const details=el('details'),summary=el('summary',i18nText("{0} · {1} episodes",{0:(p.title),1:(p.episodes.length)}));details.append(summary);body.append(details);
            const controls=row(details);button(i18nText("Refresh"),async()=>{await call('podcastSubscribe',p.url);open('Broadcasts');},controls);
            button(i18nText("Unfollow"),async()=>{await call('podcastRemove',p.url);open('Broadcasts');},controls);
            for(const episode of p.episodes){const r=row(details);r.append(el('span',episode.title));
                button(i18nText("Download & resume"),async()=>{status.textContent=i18nText("Downloading episode…");const file=await call('podcastDownload',episode.url);
                    const seconds=await call('podcastPositionGet',episode.url);activeEpisode={url:episode.url,filePath:file.filePath};dialog.close();
                    await actions.playPaths([file.filePath],0,{seekTime:seconds});},r);
                button(i18nText("Save download"),async()=>{const file=await call('podcastDownload',episode.url);const saved=await api.remoteAudioSave(file.filePath);
                    if(!saved.ok)throw new Error(saved.error);status.textContent=i18nText("Episode saved in your incoming music folder.");},r);
            }
        }
        body.append(el('p',i18nText("Unsaved episodes use the existing two-day audio cache. Resume positions are remembered separately.")));
    }
    async function accounts(){
        const state=await call('providerStatus');body.append(el('p',i18nText("Sharing server and account credentials are configured here. Scrobbling is off until enabled. Only song tags and listening times are sent; local paths are excluded.")));
        const lb=field(i18nText("ListenBrainz token"),'password','');lb.autocomplete='off';const enabled=field(i18nText("Submit listens to ListenBrainz"),'checkbox','');enabled.checked=state.listenbrainz.enabled;
        button(i18nText("Save ListenBrainz"),async()=>{await call('providerSave',{provider:'listenbrainz',token:lb.value,enabled:enabled.checked});lb.value='';status.textContent=i18nText("ListenBrainz settings saved.");},body);
        body.append(el('h3',i18nText("Last.fm")));
        const key=field(i18nText("API key"),'password',''),secret=field(i18nText("API secret"),'password','');key.autocomplete=secret.autocomplete='off';
        const lfEnabled=field(i18nText("Submit listens to Last.fm"),'checkbox','');lfEnabled.checked=state.lastfm.enabled;
        button(i18nText("Save Last.fm"),async()=>{await call('providerSave',{provider:'lastfm',enabled:lfEnabled.checked,apiKey:key.value,apiSecret:secret.value});key.value=secret.value='';status.textContent=i18nText("Saved. Connect the account next.");},body);
        button(i18nText("1. Connect Last.fm"),async()=>{await call('lastfmStart');status.textContent=i18nText("Approve Rhythm Dock in your browser, then select Finish connection.");},body);
        button(i18nText("2. Finish connection"),async()=>{await call('lastfmFinish');status.textContent=i18nText("Last.fm connected.");},body);
        body.append(el('h3',i18nText("Discord listening status")));
        const discord=await call('discordGet'),clientId=field(i18nText("Discord application ID"),'text',discord.clientId),showDiscord=field(i18nText("Share song title and artist on Discord"),'checkbox','');
        showDiscord.checked=discord.enabled;
        body.append(el('p',discord.connected?i18nText("Discord connected."):discord.error||'Off by default. Requires the Discord desktop app; song tags become visible on your profile.'));
        button(i18nText("Save Discord preference"),async()=>{await call('discordSave',{enabled:showDiscord.checked,clientId:clientId.value});status.textContent=i18nText("Discord preference saved. Start a song to connect.");},body);
        body.append(el('h3',i18nText("Audio identification")));
        const acoust=field(i18nText("AcoustID application key"),'password','');acoust.autocomplete='off';
        button(i18nText("Save AcoustID key"),async()=>{await call('acoustidSave',acoust.value);acoust.value='';status.textContent=i18nText("AcoustID configured.");},body);
        button(i18nText("Choose Chromaprint fpcalc"),async()=>{if(await call('fpcalcPick'))status.textContent=i18nText("Fingerprint tool saved.");},body);
        button(i18nText("Send pending listens"),async()=>{status.textContent=JSON.stringify(await call('scrobbleFlush'));},body);
        button(i18nText("Discard pending listens"),async()=>{await call('scrobbleClear');status.textContent=i18nText("Pending listens removed.");},body);
        for(const p of ['listenbrainz','lastfm'])button(i18nText('Disconnect {0}',{0:p}),async()=>{await call('providerDisconnect',p);open('Accounts');},body);
        status.textContent=i18nText("ListenBrainz {0} · Last.fm {1}\nPending: {2}",{0:(state.listenbrainz.connected?'connected':i18nText("not connected")),1:(state.lastfm.connected?'connected':i18nText("not connected")),2:(state.pending.reduce((n,p)=>n+p.pending,0))});
        button(i18nText("Find similar local artists online"),async()=>{
            const results=await call('similarArtists',actions.track()?.artist),list=el('div');body.append(list);
            for(const r of results)button(r.artist,async()=>{const data=await call('catalog',{rules:{artist:r.artist},limit:200});if(!data.total)throw new Error(i18nText("This artist is not in your library yet."));actions.playPaths(data.rows.map(t=>t.filePath));},list);
        },body);
    }
    async function setup(){
        body.append(el('h3',i18nText("Listen together on this Wi-Fi")));
        const lanInfo=el('p');body.append(lanInfo);let lan=await call('lanStatus');
        const paintLan=()=>{lanInfo.textContent=lan.running?i18nText("LAN listener running. Phone addresses: {0}",{0:(lan.urls.join(' · ')||'No network address found')}):i18nText("LAN listener is stopped. Start it to create a local room without a VPS.");};paintLan();
        button(i18nText("Start local listening server"),async()=>{lan=await call('lanStart');paintLan();
            document.getElementById('room-server').value=lan.localUrl;document.getElementById('room-secret').value=lan.secret;
            status.textContent=i18nText("Local server ready. Open Sharing and create a room; use a displayed phone address followed by /r/ROOMCODE to join. Local sessions use HTTP on a trusted network.");},body);
        button(i18nText("Stop local listening server"),async()=>{await call('lanStop');lan={running:false};paintLan();status.textContent=i18nText("Local rooms stopped; create a new room after restarting the listener.");},body);
        const saved=await api.roomSavedHost();
        if(saved)button(i18nText("Resume hosted room {0}",{0:(saved.code)}),async()=>{const result=await api.roomResumeHost();
            if(!result.ok)throw new Error(result.error);status.textContent=i18nText("Room resumed. Playback stays paused until you press Play.");},body);
        body.append(el('p',i18nText("Start with your music folder. To listen together, enter the server address once, check the connection, then use Sharing to create or join a room. Your phone can join through the server’s browser page.")));
        button(i18nText("Choose music folder"),async()=>{const r=await api.libraryAddRoot();if(r?.ok===false)throw new Error(r.error);api.setStoreValue('onboardingComplete',true);status.textContent=i18nText("Folder added. Browse Library while the scan finishes.");},body);
        const server=field(i18nText("Sharing server address"),'url',(await api.getStoreValue('roomServerUrl'))||'');server.placeholder='https://music.example.com';
        button(i18nText("Check and save server"),async()=>{const r=await call('serverCheck',server.value.trim());status.textContent=r.message;
            const existing=document.getElementById('room-server');if(existing)existing.value=server.value.trim();},body);
        button(i18nText("Open Sharing settings"),()=>{dialog.close();actions.tab('settings');document.getElementById('room-server')?.scrollIntoView();},body);
        button(i18nText("Set up later"),()=>{api.setStoreValue('onboardingComplete',true);dialog.close();},body);
    }
    async function layouts(){
        const name=field(i18nText("Layout name"),'text','');button(i18nText("Save current window layout"),async()=>{await call('layoutSave',name.value);open('Layouts');},body);
        for(const p of await call('layoutList')){const r=row();button(p.name,async()=>{dialog.close();await call('layoutApply',p.name);actions.tab('player');},r);
            button(i18nText("Delete"),async()=>{await call('layoutDelete',p.name);open('Layouts');},r);}
    }
    async function settingsPage(){
        body.append(el('h3',i18nText('Custom action packs')));
        body.append(el('p',i18nText('Build reusable player controls with JSON. Preview before saving. Packs use only views, speed, seek and transport; transport must be the final step.')));
        const packs=await call('actionPacksGet'),packList=el('div');body.append(packList);
        for(const pack of packs){const r=row(packList);r.append(el('strong',pack.name));for(const action of pack.actions)button(action.label,()=>runPack(pack,action.id),r);
            button(i18nText('Delete'),async()=>{await call('actionPackDelete',pack.id);open('Settings');},r);}
        const packInput=field(i18nText('Action pack JSON'),'textarea',JSON.stringify({format:'rhythm-dock-actions',version:1,id:'practice',name:'Practice',actions:[{id:'slowdown',label:'Slow practice',steps:[{type:'view',value:'player'},{type:'rate',value:.75},{type:'seekRelative',value:-10}]}]},null,2));
        let reviewed=null,reviewedText='';const preview=el('pre',null,'rd-preview');body.append(preview);
        button(i18nText('Preview action pack'),async()=>{reviewed=await call('actionPackPreview',packInput.value);reviewedText=packInput.value;preview.textContent=JSON.stringify(reviewed,null,2);savePack.disabled=false;},body);
        const savePack=button(i18nText('Save reviewed action pack'),async()=>{if(!reviewed||reviewedText!==packInput.value)throw new Error(i18nText('Preview the current action pack first.'));await call('actionPackSave',reviewed);open('Settings');},body);savePack.disabled=true;
        packInput.addEventListener('input',()=>{reviewed=null;savePack.disabled=true;preview.textContent='';});
        body.append(el('h3',i18nText('Interface language')));
        const language=select(i18nText('Interface language'),[['en',i18nText("English")],['fa','فارسی'],['fr',i18nText("Français")],['ar','العربية']]);language.value=window.RhythmI18n.getLocale();
        button(i18nText('Save interface language'),async()=>{await api.setStoreValue('interfaceLanguage',language.value);status.textContent=i18nText('Language saved. Restart the app to apply it.');},body);
        body.append(el('h3',i18nText("Application updates")));
        const updateInfo=el('p');body.append(updateInfo);const updateState=await call('updateStatus');
        const showUpdate=value=>{updateInfo.textContent=!value.configured?i18nText("Release publishing is not configured for this build."):value.availableVersion?i18nText("Version {0} is available{1}.",{0:(value.availableVersion),1:(value.downloaded?i18nText(" and verified"):'')}):i18nText("No newer signed release found.");};showUpdate(updateState);
        if(!updateState.installAllowed)body.append(el('p',i18nText("Installation is disabled until this build passes the installer data-safety test. Existing library data must survive an old-to-new upgrade.")));
        button(i18nText("Check for updates"),async()=>showUpdate(await call('updateCheck')),body);
        button(i18nText("Download verified update"),async()=>showUpdate(await call('updateDownload')),body);
        button(i18nText("Cancel update download"),()=>call('updateCancel'),body);
        const install=button(i18nText("Back up data and open installer"),async()=>{if(!confirm(i18nText("Back up your library and settings, then open the verified installer?")))return;await call('updateInstall');},body);install.disabled=!updateState.installAllowed;
        const automatic=field(i18nText("Check for updates automatically"),'checkbox','');automatic.checked=updateState.automatic;automatic.disabled=!updateState.installAllowed;
        automatic.addEventListener('change',async()=>{try{automatic.checked=await call('updateAutomatic',automatic.checked);}catch(error){automatic.checked=false;status.textContent=error.message;}});
        button(i18nText("Export preferences"),async()=>{if(await call('settingsExport'))status.textContent=i18nText("Preferences exported. Accounts and device routing were excluded.");},body);
        button(i18nText("Import preferences"),async()=>{if(await call('settingsImport'))status.textContent=i18nText("Preferences imported. Restart Rhythm Dock to apply all changes.");},body);
        const login=field(i18nText("Start at login (installed app)"),'checkbox','');login.checked=await call('loginGet');
        login.addEventListener('change',async()=>{try{login.checked=await call('loginSet',login.checked);}catch(e){login.checked=!login.checked;status.textContent=e.message;}});
        const notifications=field(i18nText("Show track-change notifications"),'checkbox','');notifications.checked=Boolean(await api.getStoreValue('trackNotifications'));
        notifications.addEventListener('change',()=>api.setStoreValue('trackNotifications',notifications.checked));
        button(i18nText("Show local diagnostics"),async()=>{const pre=el('pre',await call('diagnostics'),'rd-preview');body.append(pre);},body);
        button(i18nText("Export diagnostics"),()=>api.diagnosticsExport(),body);
        body.append(el('h3',i18nText("Crash reports (off by default)")));
        body.append(el('p',i18nText("When enabled, a crash sends the last 50 diagnostic events to your endpoint. Reports contain app version, event names and codes, without file paths, URLs, account details or error stacks.")));
        const config=await call('crashConfigGet'),endpoint=field(i18nText("Crash-report endpoint"),'url',config.endpoint),enabled=field(i18nText("Send anonymous crash reports"),'checkbox','');enabled.checked=config.enabled;
        button(i18nText("Save crash-report preference"),async()=>{await call('crashConfigSave',{enabled:enabled.checked,endpoint:endpoint.value});status.textContent=i18nText("Crash-report preference saved.");},body);
        button(i18nText("Send a test report"),async()=>{if(!await call('crashReportTest'))throw new Error(i18nText("Reporting is off or the endpoint could not accept the report."));status.textContent=i18nText("Test report accepted.");},body);
    }
    async function palette(){
        if(actions.isLocked())return;await open('Library');body.replaceChildren();heading.textContent=i18nText("Command palette");
        const search=field(i18nText("Find an action"),'search',''),results=el('div');body.append(results);
        const commands=[...Object.keys(names).map(name=>({name:names[name],run:()=>open(name)})),{name:i18nText("Now Playing full screen"),run:()=>nowPlaying()}];
        for(const pack of await call('actionPacksGet'))for(const action of pack.actions)commands.push({name:pack.name+' · '+action.label,run:()=>runPack(pack,action.id)});
        const seen=new Set(commands.map(c=>c.name));
        for(const b of document.querySelectorAll('button')){
            if(b.closest('.rd-dialog,.rd-full')||b.disabled)continue;
            const name=b.getAttribute('aria-label')||b.title||b.textContent.trim();if(!name||seen.has(name))continue;seen.add(name);
            commands.push({name,run:()=>{const panel=b.closest('[id^="tab-"]');if(panel)actions.tab(panel.id.replace('tab-',''));b.click();}});
        }
        let visible=[];
        function paint(){results.replaceChildren();visible=commands.filter(c=>c.name.toLowerCase().includes(search.value.toLowerCase())).slice(0,40);
            for(const c of visible)button(c.name,async()=>{dialog.close();await c.run();},results);}
        search.addEventListener('input',paint);search.addEventListener('keydown',e=>{if(e.key==='Enter'&&visible[0]){e.preventDefault();dialog.close();Promise.resolve(visible[0].run()).catch(error=>{open('Settings').then(()=>status.textContent=error.message);});}});paint();search.focus();
    }
    async function runPack(pack,id){if(dialog.open)dialog.close();try{return await window.RhythmActionPacks.run(pack,id,{trackKey:()=>actions.track()?.filePath||'',isLocked:actions.isLocked,canControl:actions.canControl,
        view:actions.tab,rate:actions.rate,seek:value=>engine.seek(value),duration:()=>engine.duration(),position:()=>engine.seek()||0,transport:actions.transport});}catch(error){actions.notify(error.message);throw error;}}
    const visual=el('canvas');visual.id='rd-visual';visual.width=512;visual.height=64;visual.setAttribute('aria-label',i18nText("Audio visualizer"));visual.hidden=true;
    const wave=el('canvas');wave.id='rd-waveform';wave.width=512;wave.height=52;wave.tabIndex=0;wave.setAttribute('role','slider');wave.setAttribute('aria-label',i18nText("Waveform seek"));wave.hidden=true;
    const progress=document.getElementById('progress-bar');progress?.parentElement.append(wave,visual);
    function updateArtAccent(){if(!appearance.artAccent)return;const image=document.getElementById('album-art');
        if(!image?.complete||!image.naturalWidth)return;
        try{const canvas=el('canvas');canvas.width=canvas.height=32;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,32,32);
            const color=window.RhythmArtAccent.color(ctx.getImageData(0,0,32,32).data);if(color)document.documentElement.style.setProperty('--accent',color);
        }catch(_) {}}
    document.getElementById('album-art')?.addEventListener('load',updateArtAccent);
    wave.addEventListener('click',e=>{if(actions.isLocked()||!actions.canControl())return;engine.seek((e.clientX-wave.getBoundingClientRect().left)/wave.clientWidth*engine.duration());});
    wave.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key)||actions.isLocked()||!actions.canControl())return;
        e.preventDefault();engine.seek(Math.max(0,engine.seek()+(e.key==='ArrowLeft'?-5:5)));});
    function drawVisual(canvas,mode){
        const ctx=canvas.getContext('2d'),a=engine.analyser;if(!a)return;const w=canvas.width,h=canvas.height;
        const color=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#1ed760';
        const bytes=new Uint8Array(a.frequencyBinCount);
        if(mode==='spectrogram'){
            const previous=ctx.getImageData(1,0,w-1,h);ctx.putImageData(previous,0,0);a.getByteFrequencyData(bytes);
            for(let y=0;y<h;y++){const value=bytes[Math.floor((h-y-1)/h*bytes.length)];ctx.fillStyle=`hsl(${240-value*.8} 85% ${value/5}%)`;ctx.fillRect(w-1,y,1,1);}return;
        }
        ctx.clearRect(0,0,w,h);ctx.fillStyle=ctx.strokeStyle=color;
        if(mode==='scope'||mode==='vu'){
            a.getByteTimeDomainData(bytes);
            if(mode==='vu'){const rms=Math.sqrt(bytes.reduce((n,v)=>n+((v-128)/128)**2,0)/bytes.length);ctx.fillRect(0,0,Math.min(w,rms*w*2),h);return;}
            ctx.beginPath();for(let i=0;i<bytes.length;i++){const x=i/bytes.length*w,y=bytes[i]/256*h;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();
        }else{a.getByteFrequencyData(bytes);for(let i=0;i<64;i++){const value=bytes[Math.floor(i/64*bytes.length)]/255*h;ctx.fillRect(i*w/64,h-value,w/64-2,value);}}
    }
    async function nowPlaying(){
        if(actions.isLocked())return;if(full)return;dialog.close();await actions.exitLyricsFullscreen();await api.setFullscreen(true);
        full=el('section',null,'rd-full');full.setAttribute('role','dialog');full.setAttribute('aria-modal','true');full.setAttribute('aria-label',i18nText("Now Playing"));
        const close=button(i18nText("Exit full screen (Esc)"),()=>closeFull(),full),art=el('img'),title=el('h1'),artist=el('p'),line=el('div',null,'rd-current-lyric');art.alt=i18nText("Album art");
        const canvas=el('canvas');canvas.width=800;canvas.height=100;full.append(art,title,artist,line,canvas);const transport=row(full);
        button(i18nText("Previous"),()=>actions.transport('prev'),transport);button(i18nText("Play / Pause"),()=>actions.transport('play-pause'),transport);button(i18nText("Next"),()=>actions.transport('next'),transport);
        document.body.append(full);close.focus();
        fullTimer=setInterval(()=>{if(document.hidden)return;const track=actions.track();title.textContent=track?.title||'Nothing playing';artist.textContent=track?.artist||'';
            const src=document.getElementById('album-art')?.src;if(src&&art.src!==src)art.src=src;line.textContent=actions.lyric();
            line.dir=/[\u0600-\u06ff]/.test(line.textContent)?'rtl':'auto';drawVisual(canvas,appearance.visualizer==='none'?'spectrum':appearance.visualizer||'spectrum');},80);
    }
    async function closeFull(){clearInterval(fullTimer);full?.remove();full=null;await api.setFullscreen(false);document.getElementById('play-pause-btn')?.focus();}
    const drawTimer=setInterval(()=>{
        if(activeEpisode&&actions.track()?.filePath===activeEpisode.filePath&&Date.now()-episodeSaveAt>5000){
            episodeSaveAt=Date.now();call('podcastPositionSet',{url:activeEpisode.url,seconds:engine.hasEnded()?0:engine.seek()}).catch(()=>{});}
        if(document.hidden)return;
        if(!visual.hidden&&engine.isPlaying())drawVisual(visual,appearance.visualizer);
        if(peaks&&!wave.hidden){const ctx=wave.getContext('2d');ctx.clearRect(0,0,512,52);const seek=engine.seek()/engine.duration()*512;
            const color=getComputedStyle(document.documentElement).getPropertyValue('--accent');
            for(let i=0;i<peaks.length;i++){ctx.fillStyle=i<seek?color:'#888';ctx.fillRect(i,26-peaks[i]*25,1,Math.max(1,peaks[i]*50));}
            wave.setAttribute('aria-valuenow',String(Math.round(engine.seek())));wave.setAttribute('aria-valuemax',String(Math.round(engine.duration())));wave.setAttribute('aria-valuemin','0');}
        const track=actions.track();if(!track?.filePath||track.filePath===trackKey)return;
        trackKey=track.filePath;peaks=null;const key=trackKey,ticket=++waveTicket;
        if(appearance.waveform)call('waveform',key).then(r=>{if(ticket===waveTicket){peaks=r.peaks;wave.title=i18nText("Click to seek; arrow keys move five seconds.");}})
            .catch(error=>{if(ticket===waveTicket)wave.title=error.message;});
        updateArtAccent();
    },80);
    engine.on('statechange',({state})=>{if(['ended','paused','error','idle','loading'].includes(state))stopClick();
        if(state==='playing')call('nativeControl',{action:'stop'}).catch(()=>{});});
    document.getElementById('eq-enabled')?.addEventListener('change',()=>{parametric.state.enabled=false;api.setStoreValue('parametricEQ',parametric.state);});
    document.addEventListener('keydown',e=>{
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopImmediatePropagation();palette();}
        if(e.key==='Escape'&&full){e.preventDefault();closeFull();}
        if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='b'){e.preventDefault();open('Practice');}
    });
    api.onFullscreenChanged?.(enabled=>{if(!enabled&&full){clearInterval(fullTimer);full.remove();full=null;}});
    const ready=async()=>{
        for(const b of document.querySelectorAll('button[title]'))if(!b.hasAttribute('aria-label'))b.setAttribute('aria-label',b.title);
        applyAppearance(await call('appearanceGet'));
        const saved=await api.getStoreValue('parametricEQ');if(saved?.enabled)parametric.apply(saved);
        if(!await api.getStoreValue('onboardingComplete')&&!(await api.libraryRoots()).length&&!actions.track())open('Setup');
    };
    const observer=new MutationObserver(()=>{if(document.documentElement.dataset.appReady==='true'){observer.disconnect();ready().catch(()=>{});}});
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-app-ready']});
    if(document.documentElement.dataset.appReady==='true'){observer.disconnect();ready().catch(()=>{});}
    window.addEventListener('beforeunload',()=>{clearInterval(drawTimer);clearInterval(fullTimer);stopClick();observer.disconnect();});
    return {open,palette,parametric,call,selected,nowPlaying,playRadio};
}
