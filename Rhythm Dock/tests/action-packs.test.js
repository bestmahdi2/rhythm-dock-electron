'use strict';
const assert=require('node:assert/strict'),{validate,run}=require('../src/shared/action-packs');
const pack={format:'rhythm-dock-actions',version:1,id:'practice',name:'Practice',actions:[{id:'slow',label:'Slow <test>',steps:[{type:'view',value:'player'},{type:'rate',value:.75},{type:'seekRelative',value:-10},{type:'transport',value:'play-pause'}]}]};
assert.deepEqual(validate(JSON.stringify(pack)),pack);
for(const change of [p=>p.script='process.exit()',p=>p.version=2,p=>p.id='../escape',p=>p.actions[0].steps[0]={type:'shell',value:'command'},p=>p.actions[0].steps[1].value=NaN,p=>p.actions.push(p.actions[0]),p=>p.actions[0].steps.reverse(),p=>p.actions[0].label='x'.repeat(81)]){
    const copy=structuredClone(pack);change(copy);assert.throws(()=>validate(copy));}
assert.throws(()=>validate('{"__proto__":{},"format":"rhythm-dock-actions"}'));assert.throws(()=>validate(' '.repeat(65537)));assert.throws(()=>validate('{'));
(async()=>{let locked=false,canControl=true,key='song',calls=[];
    const host={isLocked:()=>locked,canControl:()=>canControl,trackKey:()=>key,duration:()=>100,position:()=>3,view:v=>calls.push(['view',v]),rate:v=>calls.push(['rate',v]),seek:v=>calls.push(['seek',v]),transport:v=>calls.push(['transport',v])};
    await run(pack,'slow',host);assert.deepEqual(calls,[['view','player'],['rate',.75],['seek',0],['transport','play-pause']]);
    calls=[];locked=true;await assert.rejects(run(pack,'slow',host),/Unlock/);assert.deepEqual(calls,[]);locked=false;canControl=false;
    await assert.rejects(run(pack,'slow',host),/control/);assert.deepEqual(calls,[['view','player']]);canControl=true;calls=[];
    await assert.rejects(run(pack,'slow',{...host,view:()=>{key='other';}}),/song changed/);assert.deepEqual(calls,[]);
    await assert.rejects(run(pack,'missing',host));await assert.rejects(run(pack,'slow',{...host,duration:()=>Infinity}),/local song/);
    console.log('Action-pack bounds/allowlist, last-transport ordering, unknown-code rejection, lock/room guards, source-change cancellation and clamped seeking passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
