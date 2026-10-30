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
        document.getElementById('edition').textContent=`Web foundation · platform contract v${platform.version}. Local settings available; library, imports and backups are not implemented yet.`;
        status.textContent='Web shell ready. Your preferences stay on this device.';
        document.body.dataset.ready='true';
        window.addEventListener('pagehide',()=>platform.close(),{once:true});
    }catch(error){status.textContent=`Could not open browser preferences: ${error.message}. Check whether site storage is allowed, then reload.`;}
})();
