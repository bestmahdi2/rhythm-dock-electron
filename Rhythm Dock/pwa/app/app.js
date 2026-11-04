'use strict';
(async()=>{
    RhythmOffline.start();
    const status=document.getElementById('status');
    try {
        const platform=await RhythmWebPlatform.create();
        let active='player';
        const show=async(tab,focus=false)=>{
            if(!['player','library','settings'].includes(tab))tab='player';
            active=tab;
            for(const name of ['player','library','settings'])document.getElementById(name).hidden=name!==tab;
            document.getElementById('storage-panel').hidden=tab!=='settings';
            for(const button of document.querySelectorAll('[data-tab]')){
                if(button.dataset.tab===tab)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
            }
            if(focus){const heading=document.querySelector(`#${tab} h2`);heading.tabIndex=-1;heading.focus();}
            await platform.settings.set('activeTab',tab);
        };
        for(const button of document.querySelectorAll('[data-tab]'))button.addEventListener('click',()=>show(button.dataset.tab,true).catch(error=>{status.textContent=error.message;}));
        const theme=document.getElementById('theme');
        const saved=await platform.settings.get('theme','dark');theme.value=['dark','light'].includes(saved)?saved:'dark';
        document.documentElement.dataset.theme=theme.value;
        theme.addEventListener('change',()=>{
            document.documentElement.dataset.theme=theme.value;
            platform.settings.set('theme',theme.value).catch(error=>{status.textContent=error.message;});
        });
        const route=location.pathname.split('/').pop();
        await show(['player','library','settings'].includes(route)?route:await platform.settings.get('activeTab','player'));
        document.getElementById('import').disabled=!platform.capabilities.localImport;
        document.getElementById('edition').textContent=`Local music library · platform contract v${platform.version}. Imports, playlists, likes and lyrics stay on this device. Full backups arrive in a later phase.`;
        const libraryUI=await RhythmLibrary.install(platform);
        const format=bytes=>`${(bytes/1048576).toFixed(1)} MiB`;
        const storageSummary=document.getElementById('storage-summary');
        const refreshStorage=async()=>{
            const usage=await platform.storage.estimate();
            storageSummary.textContent=`Audio ${format(usage.audioBytes)} · artwork ${format(usage.artworkBytes)} · origin usage ${usage.usage===undefined?'unavailable':format(usage.usage)} · shell/cache ${usage.usageDetails?.caches===undefined?'unavailable':format(usage.usageDetails.caches)} · quota ${usage.quota===undefined?'unavailable':format(usage.quota)} · persistence ${usage.persistent?'granted':'not granted'} · ${usage.backend}${usage.safeWrites?'':' · safe writes unavailable in this browser'}. Estimates are approximate.`;
            const list=document.getElementById('storage-tracks');list.replaceChildren();
            for(const track of await platform.library.list()){
                const row=document.createElement('li'),text=document.createElement('span'),remove=document.createElement('button');
                text.textContent=`${track.originalName} · ${track.availability} · ${format(track.byteSize)}${track.error?' · '+track.error:''}`;
                remove.textContent='Remove';remove.addEventListener('click',async()=>{
                    if(!confirm('Delete this app-owned audio copy? The original file is kept.'))return;
                    try{await platform.storage.remove(track.id);await refreshStorage();window.dispatchEvent(new Event('web-library-removed'));}catch(error){storageSummary.textContent=error.message;}
                });row.append(text,remove);list.append(row);
            }
        };
        document.getElementById('storage-refresh').addEventListener('click',async()=>{try{await platform.storage.recover();await refreshStorage();}catch(error){storageSummary.textContent=error.message;}});
        document.getElementById('storage-persist').addEventListener('click',async()=>{try{await navigator.storage?.persist?.();await refreshStorage();}catch(error){storageSummary.textContent=error.message;}});
        await refreshStorage();
        window.addEventListener('web-library-changed',()=>refreshStorage().catch(error=>{storageSummary.textContent=error.message;}));
        status.textContent='Web shell ready. Your preferences stay on this device.';
        document.body.dataset.ready='true';
        // IndexedDB connections follow document lifetime. Do not close them in
        // pagehide: lifecycle saves may still be committing and BFCache can resume.
    }catch(error){status.textContent=`Could not open browser storage: ${error.message}. Check whether site storage is allowed, then reload. Keep site data if an upgrade or temporary API failure is involved.`;}
})();
