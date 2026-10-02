'use strict';
(function(){
    const api=window.RhythmI18n;
    function apply(root=document){
        for(const node of root.querySelectorAll('[data-i18n]'))node.textContent=api.t(node.dataset.i18n);
        for(const attribute of ['title','aria-label','placeholder','alt'])for(const node of root.querySelectorAll('[data-i18n-'+attribute+']'))node.setAttribute(attribute,api.t(node.getAttribute('data-i18n-'+attribute)));
    }
    async function initialize(){const locale=api.setLocale(await window.api.getStoreValue('interfaceLanguage'));
        document.documentElement.lang=locale;document.documentElement.dir=['fa','ar'].includes(locale)?'rtl':'ltr';apply();
        const observer=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1){if(node.matches('[data-i18n]'))node.textContent=api.t(node.dataset.i18n);apply(node);}});
        observer.observe(document.body,{childList:true,subtree:true});window.addEventListener('beforeunload',()=>observer.disconnect());}
    api.apply=apply;api.ready=initialize();
})();
