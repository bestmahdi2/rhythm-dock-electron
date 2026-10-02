'use strict';
// Development tool: node --expose-internals scripts/interface-inventory.js
const fs=require('node:fs'),path=require('node:path'),acorn=require('internal/deps/acorn/acorn/dist/acorn');
const root=path.join(__dirname,'../src'),strings=new Set(),records=[];
const uiCalls=new Map([['audioText',0],['i18nText',0],['showToast',0],['el',1],['field',0],['button',0],['select',0],['alert',0],['confirm',0],['prompt',0],['createTextNode',0],['setPlaylistStatus',0],['setLyricsStatus',0]]);
const properties=new Set(['textContent','innerText','title','placeholder','ariaLabel','alt']);
const labels=new Set(['label','name','title','message','detail','text','tooltip','error']);
function literal(node){if(node.type==='Literal'&&typeof node.value==='string')return node.value;
    if(node.type==='TemplateLiteral')return node.quasis.map((part,i)=>part.value.cooked+(i<node.expressions.length?'{'+i+'}':'')).join('');return null;}
function add(value){if(typeof value==='string'&&/[A-Za-z]/.test(value)&&value.length<3000&&!/[<>]/.test(value)){strings.add(value);return true;}return false;}
function walk(node,parent,ancestors,source,file){
    if(!node||typeof node!=='object'||!node.type)return;
    const value=literal(node);let ui=false;
    if(value!==null&&parent){
        if(parent.type==='CallExpression'){const name=parent.callee.property?.name||parent.callee.name;
            ui=parent.arguments[uiCalls.get(name)]===node||/^set\w*Status$/.test(name)&&parent.arguments[0]===node;
            if(name==='setAttribute')ui=parent.arguments[1]===node&&['title','aria-label','placeholder','alt'].includes(parent.arguments[0]?.value);}
        if(parent.type==='AssignmentExpression'&&parent.right===node)ui=properties.has(parent.left.property?.name);
        if(parent.type==='Property'&&parent.value===node)ui=labels.has(parent.key.name||parent.key.value);
        if(parent.type==='ArrayExpression'&&parent.elements[1]===node&&parent.elements.length===2&&parent.elements[0]?.type==='Literal')ui=true;
        if(parent.type==='NewExpression'&&parent.callee.name==='Error')ui=true;
        // Human branches of a displayed conditional are separate catalog entries.
        if(parent.type==='ConditionalExpression'&&parent.test!==node)ui=ancestors.some(a=>a.type==='AssignmentExpression'&&properties.has(a.left.property?.name)||a.type==='CallExpression'&&(uiCalls.has(a.callee.name)||/^set\w*Status$/.test(a.callee.name)));
        if(ui&&add(value)&&!(parent.type==='CallExpression'&&parent.callee.name==='i18nText'))records.push({file,start:node.start,end:node.end,key:value,expressions:node.expressions?.map(expression=>({start:expression.start,end:expression.end}))});
    }
    for(const [key,child] of Object.entries(node)){if(['start','end','type','loc'].includes(key))continue;
        if(Array.isArray(child))for(const item of child)walk(item,node,[...ancestors,node],source,file);else walk(child,node,[...ancestors,node],source,file);}
}
function visit(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isDirectory()){
    if(!['vendor','native'].includes(entry.name))visit(file);
}else if(entry.name.endsWith('.js')&&!entry.name.startsWith('i18n')&&!file.includes(path.sep+'shared'+path.sep)){
    const source=fs.readFileSync(file,'utf8');try{walk(acorn.parse(source,{ecmaVersion:'latest',sourceType:'script'}),null,[],source,file);}catch(error){throw new Error(file+': '+error.message);}
}else if(entry.name.endsWith('.html')){const source=fs.readFileSync(file,'utf8');
    for(const match of source.matchAll(/>([^<>]+)</g)){const value=match[1].trim();if(!value.includes('\n')&&!value.includes('=')&&!value.startsWith('//'))add(value);}
    for(const match of source.matchAll(/(?:title|aria-label|placeholder|alt)="([^"]+)"/g))add(match[1]);
}}}
visit(root);const target=path.resolve(__dirname,'../../.tmp/interface-strings.json');fs.mkdirSync(path.dirname(target),{recursive:true});
fs.writeFileSync(target,JSON.stringify({strings:[...strings].sort(),records},null,2));console.log(`${strings.size} unique interface strings; ${records.length} code locations. Inventory: ${target}`);
