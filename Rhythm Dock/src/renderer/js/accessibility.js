'use strict';
(function(){
    const focusable='button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';
    const visible=e=>e.getClientRects().length&&!e.closest('[inert]')&&getComputedStyle(e).visibility!=='hidden';
    let modal=null,returnFocus=null;const savedInert=new Map();
    let keyboardMode=false;
    function updateVolume(){const wrapper=document.querySelector('.volume-control-wrapper');wrapper?.classList.toggle('keyboard-open',keyboardMode&&wrapper.contains(document.activeElement));}
    document.addEventListener('focusin',updateVolume);
    document.addEventListener('pointerdown',()=>{keyboardMode=false;updateVolume();},true);
    function updateModal(){
        const next=[...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].reverse().find(e=>e.tagName!=='DIALOG'&&visible(e))||null;
        if(next===modal)return;
        for(const [e,value] of savedInert)e.inert=value;savedInert.clear();
        const previous=modal,previousFocus=returnFocus;modal=next;
        if(next){returnFocus=previous?previousFocus:document.activeElement;
            for(const e of document.body.children)if(e!==next&&!e.contains(next)&&e.tagName!=='SCRIPT'){savedInert.set(e,e.inert);e.inert=true;}
            if(!next.contains(document.activeElement))next.querySelector(focusable)?.focus();
        }else{ returnFocus=null;if(previousFocus?.isConnected&&!previousFocus.closest('[inert]'))previousFocus.focus();}
    }
    function initialize(){
        const names={'lyrics-font-family':'Lyrics font family','lyrics-genius-token':'Genius access token','translate-endpoint':'Translation endpoint',
            'room-server':'Sharing server URL','room-secret':'Server access secret','room-name':'Your name','room-password':'Room password',
            'room-join-code':'Room code','library-search-input':'Search songs','lyrics-editor-textarea':'Lyrics text','tag-track-count':'Total tracks'};
        for(const [id,key] of Object.entries(names)){const e=document.getElementById(id);if(e){e.setAttribute('data-i18n-aria-label',key);e.setAttribute('aria-label',i18nText(key));}}
        const art=document.getElementById('album-art');if(art){art.tabIndex=0;art.setAttribute('role','button');art.setAttribute('aria-label',i18nText('Open audio files'));}
        const time=document.getElementById('time-remaining');if(time){time.tabIndex=0;time.setAttribute('role','button');time.setAttribute('aria-label',i18nText('Switch remaining or total time'));}
        for(const id of ['tags-status','lyrics-editor-status','room-status','playlist-status','library-status']){const e=document.getElementById(id);if(e){e.setAttribute('role','status');e.setAttribute('aria-live','polite');}}
        const observer=new MutationObserver(updateModal);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class','aria-modal']});
        window.addEventListener('beforeunload',()=>observer.disconnect());updateModal();
    }
    document.addEventListener('keydown',event=>{
        if(event.defaultPrevented)return;const target=event.target;
        keyboardMode=true;updateVolume();
        if(event.key==='Tab'&&modal){const items=[...modal.querySelectorAll(focusable)].filter(visible);if(!items.length){event.preventDefault();return;}
            const first=items[0],last=items.at(-1);if(event.shiftKey&&(target===first||!modal.contains(target))){event.preventDefault();last.focus();}
            else if(!event.shiftKey&&(target===last||!modal.contains(target))){event.preventDefault();first.focus();}return;}
        const list=target.closest('[role="tablist"]');if(list&&target.getAttribute('role')==='tab'&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
            const tabs=[...list.querySelectorAll('[role="tab"]')].filter(e=>!e.disabled),index=tabs.indexOf(target),rtl=document.documentElement.dir==='rtl';
            let next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?(rtl?-1:1):(rtl?1:-1))+tabs.length)%tabs.length;
            event.preventDefault();tabs[next].click();tabs[next].focus();return;}
        if(target.matches('[role="button"]:not(button)')&&['Enter',' '].includes(event.key)){event.preventDefault();target.click();}
    },true);
    window.RhythmI18n.ready.then(initialize);
})();
