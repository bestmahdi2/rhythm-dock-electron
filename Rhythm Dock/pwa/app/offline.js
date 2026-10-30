'use strict';
window.RhythmOffline=(()=>{
    let registration,prompt;
    const badge=()=>document.getElementById('offline-state');
    const state=(name,text)=>{badge().dataset.state=name;badge().textContent=text;};
    async function check(){
        if(!navigator.serviceWorker.controller)return;
        const result=await new Promise((resolve,reject)=>{
            const channel=new MessageChannel();
            const timer=setTimeout(()=>{channel.port1.close();reject(new Error('Offline verification timed out.'));},6000);
            channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data);};
            navigator.serviceWorker.controller.postMessage({type:'SHELL_STATUS'},[channel.port2]);
        });
        if(!result.complete)throw new Error('Offline shell is incomplete. Reconnect and reload to repair it.');
        state('ready','App shell ready offline');badge().dataset.version=result.version;
        if(registration?.waiting)updateAvailable();
    }
    function updateAvailable(){
        document.getElementById('update-state').textContent='Update ready. After saving your work, close every web player window and reopen to apply it.';
    }
    function failed(error){
        document.getElementById('update-state').textContent=`Offline preparation/update failed: ${error.message}. Reconnect and reload to retry.`;
        if(badge().dataset.state!=='ready')state('failed','App shell not ready offline');
    }
    async function start(){
        window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;document.getElementById('install-app').hidden=false;});
        document.getElementById('install-app').addEventListener('click',async()=>{
            if(!prompt)return;
            try{await prompt.prompt();await prompt.userChoice;}catch(error){failed(error);}
            prompt=null;document.getElementById('install-app').hidden=true;
        });
        window.addEventListener('appinstalled',()=>{document.getElementById('install-app').hidden=true;document.getElementById('install-help').textContent='Installed. Wait for offline readiness before disconnecting.';});
        if(!isSecureContext||!('serviceWorker'in navigator)){failed(new Error('Use HTTPS or localhost in a browser with service workers'));return;}
        try{
            const base=new URL('./',document.querySelector('link[rel=manifest]').href);
            registration=await navigator.serviceWorker.register(new URL('sw.js',base),{scope:base.href,updateViaCache:'none'});
            const watch=worker=>{
                if(!worker)return;
                worker.addEventListener('statechange',()=>{
                    if(worker.state==='installed'&&navigator.serviceWorker.controller)updateAvailable();
                    if(worker.state==='redundant')failed(new Error('A shell asset could not be verified'));
                });
            };
            watch(registration.installing);
            registration.addEventListener('updatefound',()=>watch(registration.installing));
            navigator.serviceWorker.addEventListener('controllerchange',()=>check().catch(failed));
            if(registration.waiting)updateAvailable();
            await check();
        }catch(error){failed(error);}
    }
    return{start};
})();
