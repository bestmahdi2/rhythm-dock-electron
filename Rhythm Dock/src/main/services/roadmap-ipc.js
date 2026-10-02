'use strict';
const i18nText = require("../../shared/i18n-core").t;
const {ipcMain,dialog,app,safeStorage,shell,BrowserWindow,Notification} = require('electron');
const fs=require('node:fs');
const path=require('node:path');
const database=require('./database');
const libraryTools=require('./library-tools');
const libraryStore=require('./library-store');
const settings=require('./settings-transfer');
const providers=require('./connected-providers');
const tags=require('../library/tags');
const {FileTools}=require('./file-tools');
const paths=require('../core/paths');
function install({getStore,getWindow,getLayout,applyLayout,updated,discordPresence}) {
    const store=()=>getStore();
    const projects=()=>new (require('./editor-projects').EditorProjects)(store());
    const credentials=()=> {
        try {const encrypted=store().get('providerCredentials','');
            return encrypted?JSON.parse(safeStorage.decryptString(Buffer.from(encrypted,'base64'))):{};} catch(_) {return {};}
    };
    const saveCredentials=data=> {
        if(!safeStorage.isEncryptionAvailable()||safeStorage.getSelectedStorageBackend?.()==='basic_text')
            throw new Error(i18nText("Secure account storage is unavailable on this computer. Enable the system keyring first."));
        store().set('providerCredentials',safeStorage.encryptString(JSON.stringify(data)).toString('base64'));
    };
    const scrobbler=new providers.Scrobbler({getConfig:credentials});
    const youtube=require('./youtube-player').create({BrowserWindow,getWindow});
    const spotifyModule=require('./spotify');
    const spotify=new spotifyModule.Spotify({getConfig:()=>credentials().spotify||{},saveConfig:value=>{const c=credentials();c.spotify=value;saveCredentials(c);},openExternal:url=>shell.openExternal(url)});
    const casting=new (require('./dlna-casting').Casting)();
    const nativeOutput=new (require('./native-output').NativeOutput)({getExecutable:()=>store().get('mpvPath','')||'mpv'});
    const updatePolicy=require('./update-policy.json');
    const updates=new (require('./updates').Updates)({policy:updatePolicy,currentVersion:app.getVersion(),root:path.join(paths.getDataRoot(),'updates'),packaged:app.isPackaged,
        portable:require('../core/launch-options').dataRoot({packaged:app.isPackaged,exePath:app.getPath('exe'),portableDir:process.env.PORTABLE_EXECUTABLE_DIR,appData:app.getPath('appData')}).portable,
        backup:async()=>{const root=path.join(paths.getBackupDir(),'pre-update-'+Date.now());fs.mkdirSync(root,{recursive:true,mode:0o700});
            await database.handle().backup(path.join(root,'lyrics.db'));fs.writeFileSync(path.join(root,'settings.json'),JSON.stringify(store().store),{flag:'wx',mode:0o600});},
        openInstaller:async file=>{const error=await shell.openPath(file);if(error)throw new Error(i18nText("Could not open the verified installer."));if(process.platform==='win32')app.quit();}});
    const hlsRequests=new Map();
    const lan=new (require('./lan-listening').LanListening)({entry:app.isPackaged?path.join(process.resourcesPath,'lan-server','src','index.js'):undefined});
    let fileTools;
    const files=()=>fileTools ||= new FileTools(path.join(paths.getDataRoot(),'file-operations'),{
        validateTarget:target=>{
            for(const table of ['tracks','track_stats','track_ratings','track_preferences','book_positions','bookmarks','playlist_items','play_history'])
                if(database.handle().prepare(`SELECT 1 FROM ${table} WHERE filePath=? LIMIT 1`).get(target))
                    throw new Error(i18nText("A destination has existing library history. Choose another filename pattern."));
        },onCompanionChange:(oldPath,newPath)=>{
            database.handle().prepare('UPDATE lyrics_prefs SET sidecarPath=? WHERE sidecarPath=?').run(newPath,oldPath);
        },onChange:(oldPath,newPath)=>{
        if(oldPath!==newPath) {
            projects().move(oldPath,newPath);
            const db=database.handle();
            db.transaction(()=>{
                for(const table of ['tracks','track_stats','track_ratings','track_preferences','book_positions','bookmarks','playlist_items','play_history'])
                    db.prepare(`UPDATE OR IGNORE ${table} SET filePath=? WHERE filePath=?`).run(newPath,oldPath);
                // These are disposable derived caches, unlike user library history.
                for(const table of ['audio_fingerprints','music_features']) {
                    db.prepare(`DELETE FROM ${table} WHERE filePath=?`).run(newPath);
                    db.prepare(`UPDATE ${table} SET filePath=? WHERE filePath=?`).run(newPath,oldPath);
                }
                const root=libraryStore.listRoots().sort((a,b)=>b.path.length-a.path.length).find(r=>{
                    const relative=path.relative(r.path,newPath);return !relative.startsWith('..')&&!path.isAbsolute(relative);
                })||libraryStore.addRoot(path.dirname(newPath));
                db.prepare('UPDATE tracks SET basename=?,missing=0,rootId=? WHERE filePath=?').run(path.basename(newPath),root?.id||null,newPath);
            })();
        }
        const read=tags.read(newPath); if(read.ok) libraryStore.updateTrackMetadata(newPath,{...read.tags,durationSeconds:read.durationSeconds});
        updated(oldPath,newPath);
    }});
    let lastfmToken=null,waveAbort=null,fingerprintAbort=null,featureAbort=null;
    let reporting=false;
    const reportCrash=async()=>{
        const config=store().get('crashReporting',{});
        if(!config.enabled||!config.endpoint||reporting)return false;
        reporting=true;
        try {
            const logFile=path.join(paths.getDataRoot(),'logs','diagnostics.jsonl');
            const rows=fs.readFileSync(logFile,'utf8').trim().split(/\r?\n/).slice(-50).map(line=>JSON.parse(line));
            const events=require('./diagnostics').sanitizeEvents(rows);
            await providers.jsonRequest(config.endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({events})});return true;
        }catch(_){return false;}finally{reporting=false;}
    };
    const handlers={
        actionPacksGet:()=>{const packs=store().get('actionPacks',[]);if(!Array.isArray(packs)||packs.length>10)throw new Error(i18nText('Invalid saved action packs.'));
            return packs.map(pack=>require('../../shared/action-packs').validate(pack));},
        actionPackPreview:value=>require('../../shared/action-packs').validate(value),
        actionPackSave:value=>{const pack=require('../../shared/action-packs').validate(value),packs=store().get('actionPacks',[]);
            if(!Array.isArray(packs))throw new Error(i18nText('Invalid saved action packs.'));const next=packs.filter(p=>p.id!==pack.id);if(next.length>=10)throw new Error(i18nText('Keep at most ten action packs. Delete one first.'));
            next.push(pack);store().set('actionPacks',next);return next;},
        actionPackDelete:id=>{if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id))throw new Error(i18nText('Invalid saved action packs.'));
            const packs=store().get('actionPacks',[]);if(!Array.isArray(packs))throw new Error(i18nText('Invalid saved action packs.'));store().set('actionPacks',packs.filter(p=>p.id!==id));return true;},
        updateStatus:()=>({...updates.status(),automatic:Boolean(store().get('automaticUpdateChecks',false))}),updateCheck:()=>updates.check(),updateDownload:()=>updates.download(),updateCancel:()=>updates.cancel(),updateInstall:()=>updates.install(),
        updateAutomatic:enabled=>{if(enabled&&!updates.status().installAllowed)throw new Error(i18nText("Automatic updates remain disabled until installer safety acceptance."));store().set('automaticUpdateChecks',Boolean(enabled));return Boolean(enabled);},
        nativeSettings:()=>({executable:store().get('mpvPath','')||'mpv',...nativeOutput.status()}),nativeDevices:()=>nativeOutput.devices(),nativePlay:value=>nativeOutput.play(value),nativeControl:value=>nativeOutput.control(value),
        nativePick:async()=>{const result=await dialog.showOpenDialog(getWindow(),{properties:['openFile']});if(!result.canceled){await nativeOutput.close();store().set('mpvPath',result.filePaths[0]);}return !result.canceled;},
        spotifyStatus:()=>spotify.status(),spotifyConfigure:clientId=>spotify.configure(clientId),spotifyConnect:()=>spotify.start(),spotifyDisconnect:()=>spotify.disconnect(),
        spotifyPlaylist:value=>spotify.playlist(value.url,value.offset||0),spotifyDevices:()=>spotify.devices(),spotifyPlay:value=>spotify.play(value.url,value.deviceId),spotifyControl:value=>spotify.control(value.action,value.deviceId),
        spotifyOpen:value=>shell.openExternal(spotifyModule.address(value).url),
        spotifyMatches:track=>{
            const term=String(track?.title||'').split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort((a,b)=>b.length-a.length)[0];
            if(!term)return [];const rows=libraryTools.catalog({query:term,limit:200}).rows;return spotifyModule.matchLocal(track,rows);
        },
        castDiscover:()=>casting.discover(),castPlay:value=>casting.play(value),castControl:action=>casting.control(action),
        remoteStreamAddress:value=>{const url=require('./remote-cache').validateUrl(value);
            if(!/\.(mp3|m4a|flac|wav|ogg|opus|aac)(?:$)/i.test(url.pathname))throw new Error(i18nText("Use a direct MP3, M4A, FLAC, WAV, OGG, Opus or AAC file URL."));
            return {url:url.href,title:decodeURIComponent(url.pathname.split('/').pop()).slice(0,200)};},
        lanStatus:()=>lan.status(),lanStart:()=>lan.start(),lanStop:async()=>{await lan.stop();return true;},
        hlsFetch:async value=>{
            if(typeof value?.id!=='string'||!/^hls-[a-f0-9-]{36}$/.test(value.id)||hlsRequests.has(value.id)||hlsRequests.size>=12)throw new Error(i18nText("Invalid or excessive stream requests."));
            const controller=new AbortController();hlsRequests.set(value.id,controller);
            try{return await require('./hls-network').request(value.url,{binary:value.binary===true,start:value.start,end:value.end,signal:controller.signal});}finally{hlsRequests.delete(value.id);}
        },
        hlsCancel:id=>{hlsRequests.get(id)?.abort();return true;},
        youtubeOpen:value=>youtube.open(value),
        youtubeStatus:()=>({configured:Boolean(credentials().youtube?.key)}),
        youtubeKeySave:key=>{const c=credentials();if(typeof key!=='string'||key.length>200)throw new Error(i18nText("Enter a valid API key."));
            if(key.trim())c.youtube={key:key.trim()};else delete c.youtube;saveCredentials(c);return true;},
        youtubePlaylist:value=>require('./youtube-player').discover(value.url,credentials().youtube?.key,{pageToken:value.pageToken||''}),
        editorProjects:filePath=>projects().list(filePath),
        editorProjectSave:async value=>{const meta=await require('music-metadata').parseFile(value.filePath,{duration:true,skipCovers:true});
            return projects().save(value,meta.format.duration);},
        editorProjectDelete:id=>projects().remove(id),
        discordGet:()=>({...store().get('discordPresence',{enabled:false,clientId:''}),...discordPresence.status()}),
        discordSave:value=>{const result=require('./discord-presence').config(value);store().set('discordPresence',result);discordPresence.configure();return result;},
        catalog:libraryTools.catalog, smartList:libraryTools.smartList, smartSave:libraryTools.saveSmart,smartDelete:libraryTools.deleteSmart,
        groups:libraryTools.groups,folders:libraryTools.folders,history:libraryTools.history,duplicates:libraryTools.duplicates,
        musicFeatures:async filePath=>{
            if(featureAbort)throw new Error(i18nText("Music analysis is already running."));featureAbort=new AbortController();
            try{return await require('./music-features').analyse(filePath,{db:database.handle(),executable:store().get('ffmpegPath','')||'ffmpeg',signal:featureAbort.signal});}finally{featureAbort=null;}
        },
        musicFeaturesCancel:()=>{featureAbort?.abort();return true;},
        fingerprintScan:async files=>{
            if(fingerprintAbort)throw new Error(i18nText("An audio comparison is already running."));
            fingerprintAbort=new AbortController();
            try{return await require('./audio-fingerprints').scan(files,{db:database.handle(),executable:store().get('fpcalcPath','')||'fpcalc',signal:fingerprintAbort.signal});}
            finally{fingerprintAbort=null;}
        },
        fingerprintCancel:()=>{fingerprintAbort?.abort();return true;},
        folderChildren:libraryTools.folderChildren,
        bookmark:libraryTools.bookmark,bookmarks:libraryTools.bookmarks,bookmarkDelete:libraryTools.deleteBookmark,
        playlistReorder:libraryTools.reorderPlaylist,
        playlistDuplicate:({id,name})=>libraryStore.createPlaylist(name,libraryStore.playlistTracks(id).map(t=>t.filePath)),
        waveform:filePath=>{waveAbort?.abort();waveAbort=new AbortController();return require('./visual-analysis').waveform(filePath,
            {executable:store().get('ffmpegPath','')||'ffmpeg',signal:waveAbort.signal});},
        diagnostics:()=>getStore() && require('node:fs').readFileSync(path.join(paths.getDataRoot(),'logs','diagnostics.jsonl'),'utf8').slice(-65536),
        crashConfigGet:()=>store().get('crashReporting',{enabled:false,endpoint:''}),
        crashConfigSave:value=>{
            const endpoint=String(value?.endpoint||'').trim();
            if(endpoint){const u=new URL(endpoint);if(u.username||u.password||u.hash||u.search||
                (u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))))throw new Error(i18nText("Use an HTTPS crash-report endpoint."));}
            if(value.enabled&&!endpoint)throw new Error(i18nText("Enter a crash-report endpoint first."));
            const config={enabled:Boolean(value.enabled),endpoint};store().set('crashReporting',config);return config;
        },
        crashReportTest:()=>reportCrash(),
        appearanceGet:()=>store().get('roadmapAppearance',{}),
        appearanceSave:value=>{
            const result=require('./appearance').validate(value);
            store().set('roadmapAppearance',result); return result;
        },
        layoutList:()=>store().get('layoutPresets',[]),
        layoutSave:name=>{
            name=String(name||'').trim().slice(0,60); if(!name) throw new Error(i18nText("Name this layout."));
            const presets=store().get('layoutPresets',[]).filter(p=>p.name!==name);
            presets.push({name,...getLayout(),bounds:getWindow().getBounds(),pinned:getWindow().isAlwaysOnTop()});
            if(presets.length>20) throw new Error(i18nText("At most 20 layouts can be saved.")); store().set('layoutPresets',presets);return presets;
        },
        layoutApply:name=>{const preset=store().get('layoutPresets',[]).find(p=>p.name===name);
            if(!preset) throw new Error(i18nText("Choose a saved layout.")); applyLayout(preset); return true;},
        layoutDelete:name=>{const list=store().get('layoutPresets',[]).filter(p=>p.name!==name);store().set('layoutPresets',list);return list;},
        settingsExport:async()=>{
            const result=await dialog.showSaveDialog(getWindow(),{defaultPath:'Rhythm-Dock-settings.json',filters:[{name:i18nText("Settings"),extensions:['json']}]});
            if(result.canceled)return false;
            fs.writeFileSync(result.filePath,JSON.stringify(settings.exportSettings(store().store),null,2)); return true;
        },
        settingsImport:async()=>{
            const result=await dialog.showOpenDialog(getWindow(),{properties:['openFile'],filters:[{name:i18nText("Settings"),extensions:['json']}]});
            if(result.canceled)return false;
            if(fs.statSync(result.filePaths[0]).size>1024*1024) throw new Error(i18nText("Settings file exceeds 1 MB."));
            const values=settings.importSettings(JSON.parse(fs.readFileSync(result.filePaths[0],'utf8')));
            const confirm=await dialog.showMessageBox(getWindow(),{type:'question',buttons:['Cancel',i18nText("Import")],defaultId:0,
                message:i18nText("Import {0} preferences?",{0:(Object.keys(values).length)}),detail:i18nText("Accounts, device routing and the play queue are preserved. Restart the app to apply all imported preferences.")});
            if(confirm.response!==1)return false;
            for(const [key,value] of Object.entries(values))store().set(key,value); return true;
        },
        loginGet:()=>process.platform==='linux'?require('./linux-autostart').get():['win32','darwin'].includes(process.platform)?app.getLoginItemSettings().openAtLogin:false,
        loginSet:enabled=>{if(!['win32','darwin','linux'].includes(process.platform))throw new Error(i18nText("Launch at login is unavailable on this platform."));
            if(!app.isPackaged) throw new Error(i18nText("Launch at login is available in the installed app."));
            if(process.platform==='linux')return require('./linux-autostart').set(Boolean(enabled),process.env.APPIMAGE||app.getPath('exe'));
            app.setLoginItemSettings({openAtLogin:Boolean(enabled),args:['--hidden']});return app.getLoginItemSettings().openAtLogin;},
        midiSettings:()=>({synthesizer:store().get('fluidsynthPath','')||'fluidsynth',soundfont:store().get('soundfontPath','')}),
        midiPick:async type=>{if(!['synthesizer','soundfont'].includes(type))throw new Error(i18nText("Choose a MIDI tool."));
            const result=await dialog.showOpenDialog(getWindow(),{properties:['openFile'],...(type==='soundfont'?{filters:[{name:i18nText("SoundFont"),extensions:['sf2','sf3']}]}:{})});
            if(!result.canceled)store().set(type==='soundfont'?'soundfontPath':'fluidsynthPath',result.filePaths[0]);return !result.canceled;},
        folderPick:async()=>{const r=await dialog.showOpenDialog(getWindow(),{properties:['openDirectory']});return r.canceled?null:r.filePaths[0];},
        filePreview:async options=>{
            const preview=await files().preview(options);
            if(preview.mode==='organise'&&preview.rows.some(r=>database.handle().prepare('SELECT 1 FROM tracks WHERE filePath=?').get(r.target)))
                throw new Error(i18nText("A destination has existing library history. Choose another filename pattern."));
            return preview;
        },
        ratingExportPreview:async selected=>{
            if(!Array.isArray(selected)||selected.length<1||selected.length>50)throw new Error(i18nText("Select 1–50 songs."));
            return files().preview({files:selected,valuesByFile:Object.fromEntries(selected.map(filePath=>[filePath,{rating:libraryStore.getRating(filePath)}]))});
        },
        ratingImportPreview:selected=>{
            if(!Array.isArray(selected)||selected.length<1||selected.length>50)throw new Error(i18nText("Select 1–50 songs."));
            return selected.map(filePath=>{const value=tags.read(filePath);if(!value.ok)throw new Error(value.error);return {filePath,rating:value.tags.rating,before:libraryStore.getRating(filePath)};});
        },
        ratingImportApply:rows=>{
            if(!Array.isArray(rows)||rows.length>50)throw new Error(i18nText("Select at most 50 songs."));
            for(const row of rows){const value=tags.read(row.filePath);if(!value.ok||value.tags.rating!==row.rating||libraryStore.getRating(row.filePath)!==row.before)throw new Error(i18nText("A rating changed after preview. Create a new preview."));}
            database.handle().transaction(()=>{for(const row of rows)if(row.rating!==null)libraryStore.setRating(row.filePath,row.rating);})();return true;
        },
        replayGainPreview:async selected=>{
            if(!Array.isArray(selected)||selected.length<1||selected.length>50)throw new Error(i18nText("Select 1–50 analysed songs."));
            const valuesByFile={};
            for(const filePath of selected){
                const value=require('./audio-analysis').get(filePath),stat=fs.statSync(filePath);
                if(!value||value.fileSize!==stat.size||value.fileMtimeMs!==stat.mtimeMs)throw new Error(i18nText("Measure loudness for every selected song first. Changed files need a fresh measurement."));
                // R128 measurement expressed at the common -18 LUFS ReplayGain reference.
                valuesByFile[filePath]={replayGainTrackGain:-18-value.integratedLufs,replayGainTrackPeak:10**(value.truePeakDb/20)};
                if(Number.isFinite(value.albumGainDb))valuesByFile[filePath].replayGainAlbumGain=value.albumGainDb+(-18-value.targetLufs);
            }
            return files().preview({files:selected,valuesByFile});
        },fileApply:id=>files().apply(id),fileUndo:id=>files().undo(id),fileJournals:()=>files().journals(),
        tagPresetsGet:()=>store().get('tagPresets',[]),
        tagPresetSave:({name,values})=>{name=String(name||'').trim().slice(0,80);if(!name)throw new Error(i18nText("Name this preset."));
            const list=store().get('tagPresets',[]).filter(p=>p.name!==name);list.push({name,values:Object.fromEntries(Object.entries(values||{}).filter(([k,v])=>
                tags.TEXT_FIELDS.includes(k)||['artist','albumArtist'].includes(k)).map(([k,v])=>[k,String(v).slice(0,500)]))});
            if(list.length>50)throw new Error(i18nText("At most 50 presets can be saved."));store().set('tagPresets',list);return list;},
        musicBrainz:providers.musicBrainz,
        acoustID:filePath=>providers.acoustID({filePath,executable:store().get('fpcalcPath','')||'fpcalc',client:credentials().acoustid?.token}),
        coverArt:providers.coverArt,
        fpcalcPick:async()=>{const r=await dialog.showOpenDialog(getWindow(),{properties:['openFile']});
            if(!r.canceled)store().set('fpcalcPath',r.filePaths[0]);return !r.canceled;},
        acoustidSave:token=>{const c=credentials();c.acoustid={token:String(token||'').trim().slice(0,200)};saveCredentials(c);return true;},
        radioSearch:require('./broadcasts').radioSearch,
        radioList:()=>store().get('radioStations',[]),
        radioSave:value=>{const url=require('./remote-cache').validateUrl(value.url).href;
            const list=store().get('radioStations',[]).filter(s=>s.url!==url);list.push({url,title:String(value.title||'Radio').slice(0,300)});
            if(list.length>100)throw new Error(i18nText("At most 100 stations can be saved."));store().set('radioStations',list);return list;},
        radioDelete:url=>{const list=store().get('radioStations',[]).filter(s=>s.url!==url);store().set('radioStations',list);return list;},
        podcastList:()=>store().get('podcasts',[]),
        podcastSubscribe:async url=>{const data=await require('./broadcasts').feed(url);const list=store().get('podcasts',[]).filter(p=>p.url!==data.url);
            list.push(data);if(list.length>50)throw new Error(i18nText("At most 50 podcasts can be followed."));store().set('podcasts',list);return data;},
        podcastRemove:url=>{const list=store().get('podcasts',[]).filter(p=>p.url!==url);store().set('podcasts',list);return list;},
        podcastDownload:async url=>require('./remote-cache').download(url,path.join(paths.getDataRoot(),'remote-cache')),
        podcastPositionGet:url=>store().get('podcastPositions',{})[url]||0,
        podcastPositionSet:({url,seconds})=>{require('./remote-cache').validateUrl(url);
            if(!Number.isFinite(seconds)||seconds<0||seconds>604800)throw new Error(i18nText("Invalid episode position."));
            const positions=store().get('podcastPositions',{});positions[url]=seconds;
            const keys=Object.keys(positions);for(const key of keys.slice(0,Math.max(0,keys.length-1000)))delete positions[key];
            store().set('podcastPositions',positions);return true;},
        similarArtists:artist=>providers.similarArtists(artist,credentials().lastfm?.apiKey),
        providerStatus:()=>{
            const c=credentials();return {listenbrainz:{enabled:Boolean(c.listenbrainz?.enabled),connected:Boolean(c.listenbrainz?.token)},
                lastfm:{enabled:Boolean(c.lastfm?.enabled),configured:Boolean(c.lastfm?.apiKey&&c.lastfm?.apiSecret),connected:Boolean(c.lastfm?.sessionKey)},
                acoustid:{configured:Boolean(c.acoustid?.token)},pending:scrobbler.status()};},
        providerSave:({provider,enabled,token,apiKey,apiSecret})=>{
            if(!['listenbrainz','lastfm'].includes(provider))throw new Error(i18nText("Choose a service."));
            const c=credentials(); c[provider]||={};c[provider].enabled=Boolean(enabled);
            for(const [k,v] of Object.entries({token,apiKey,apiSecret}))if(v)c[provider][k]=String(v).trim().slice(0,200);
            saveCredentials(c); return true;},
        providerDisconnect:provider=>{if(!['listenbrainz','lastfm'].includes(provider))throw new Error(i18nText("Choose a service."));
            const c=credentials();delete c[provider];saveCredentials(c);database.handle().prepare('DELETE FROM delivery_jobs WHERE provider=?').run(provider);return true;},
        lastfmStart:async()=>{const c=credentials().lastfm||{},data=await providers.lastfm('auth.getToken',{},c);lastfmToken=data.token;
            const url=new URL('https://www.last.fm/api/auth/');url.search=new URLSearchParams({api_key:c.apiKey,token:data.token}).toString();
            await shell.openExternal(url.href);return true;},
        lastfmFinish:async()=>{if(!lastfmToken)throw new Error(i18nText("Start account connection first."));const c=credentials();
            const data=await providers.lastfm('auth.getSession',{token:lastfmToken},c.lastfm);c.lastfm.sessionKey=data.session.key;
            saveCredentials(c);lastfmToken=null;return true;},
        scrobbleFlush:()=>scrobbler.flush(),scrobbleClear:()=>scrobbler.clear(),
        serverCheck:async value=>{
            const url=new URL(value);if(!['https:','wss:','http:','ws:'].includes(url.protocol)||url.username||url.password)throw new Error(i18nText("Enter the sharing server URL."));
            if(['http:','ws:'].includes(url.protocol)&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error(i18nText("Use HTTPS/WSS for an online server."));
            url.protocol=['wss:','https:'].includes(url.protocol)?'https:':'http:';url.pathname='/healthz';url.search='';url.hash='';
            const data=await providers.jsonRequest(url,{redirect:'error'});if(data.ok!==true)throw new Error(i18nText("This is not a healthy Rhythm Dock server."));
            if(data.storageHealthy===false)throw new Error(i18nText("The server is reachable but cannot save room state. Check its state folder and disk space."));
            store().set('roomServerUrl',value);return {ok:true,message:i18nText("Server reached. Create a room or enter your friend’s room code in Sharing.")};
        },
    };
    ipcMain.handle('roadmap-call',async(_event,operation,value)=>{
        try {if(!Object.prototype.hasOwnProperty.call(handlers,operation))throw new Error(i18nText("Unknown action."));
            return {ok:true,data:await handlers[operation](value)};}catch(error){return {ok:false,error:error.message||'Could not complete this action.'};}
    });
    const timer=setInterval(()=>{if(database.handle()&&store())scrobbler.flush().catch(()=>{});},60000);timer.unref();
    let notifiedVersion='';const updateTimer=setInterval(()=>{if(store()?.get('automaticUpdateChecks',false)&&updates.status().installAllowed&&updates.status().configured&&!updates.busy)updates.check().then(value=>{
        if(!value.availableVersion||value.availableVersion===notifiedVersion)return;notifiedVersion=value.availableVersion;
        if(Notification.isSupported()){const notice=new Notification({title:i18nText("Rhythm Dock update available"),body:`Version ${value.availableVersion} is ready. Open Settings & logs to review and download it.`,silent:true});
            notice.on('click',()=>{const window=getWindow();if(window){window.show();window.focus();}});notice.show();}
    }).catch(()=>{});},30*60000);updateTimer.unref();
    app.on('before-quit',()=>{updates.cancel();clearInterval(updateTimer);nativeOutput.close();spotify.close();casting.stop();lan.stop();waveAbort?.abort();fingerprintAbort?.abort();featureAbort?.abort();for(const controller of hlsRequests.values())controller.abort();youtube.close();clearInterval(timer);});
    return {scrobbler,reportCrash};
}
module.exports={install};
