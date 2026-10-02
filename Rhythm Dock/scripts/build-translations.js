'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../src/shared'),catalogs=JSON.parse(fs.readFileSync(path.join(root,'interface-catalogs.json'),'utf8'));
for(const line of fs.readFileSync(path.join(root,'translations.tsv'),'utf8').split(/\r?\n/)){if(!line.trim()||line.startsWith('#'))continue;const values=line.split('|');if(values.length!==4)throw new Error('Expected English, Persian, French and Arabic: '+line);
    const [key,...translations]=values.map(value=>value.replace(/\\n/g,'\n').replace(/&amp;/g,'&').replace(/&quot;/g,'"'));catalogs.en[key]=key;for(const [index,locale] of ['fa','fr','ar'].entries()){
        const expected=[...key.matchAll(/\{\d+\}/g)].map(match=>match[0]).sort(),actual=[...translations[index].matchAll(/\{\d+\}/g)].map(match=>match[0]).sort();
        if(expected.join()!==actual.join()||!translations[index])throw new Error('Missing translation or placeholders: '+locale+' '+key);catalogs[locale][key]=translations[index];}}
fs.writeFileSync(path.join(root,'interface-catalogs.json'),JSON.stringify(catalogs,null,2)+'\n');fs.writeFileSync(path.join(root,'interface-catalogs.js'),'window.RhythmMessages='+JSON.stringify(catalogs)+';\n');
console.log('Built catalogs:',Object.fromEntries(Object.entries(catalogs).map(([locale,values])=>[locale,Object.keys(values).length])));
