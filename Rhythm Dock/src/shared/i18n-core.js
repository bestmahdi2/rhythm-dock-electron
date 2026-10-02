'use strict';
(function(root){
    const catalogs=typeof module==='object'?require('./interface-catalogs.json'):root.RhythmMessages;
    let locale='en';const supported=['en','fa','fr','ar'];
    function setLocale(value){locale=supported.includes(value)?value:'en';return locale;}
    function t(key,values={}){const source=String(key??''),message=catalogs[locale]?.[source]||catalogs.en?.[source]||source;
        return message.replace(/\{(\d+)\}/g,(match,index)=>{
            if(['fa','ar'].includes(locale)&&index==='1'&&values[index]==='s'&&/(?:track|song)\{1\}/.test(source))return '';
            return Object.prototype.hasOwnProperty.call(values,index)?String(values[index]):match;});}
    const api={t,setLocale,getLocale:()=>locale,supported,catalogs};
    if(typeof module==='object')module.exports=api;else{root.RhythmI18n=api;root.i18nText=t;}
})(typeof window==='object'?window:globalThis);
