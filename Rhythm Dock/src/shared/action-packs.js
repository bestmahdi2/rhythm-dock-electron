'use strict';
(function(root){
    const text=typeof module==='object'?require('./i18n-core').t:root.i18nText;
    function fail(){throw new Error(text('Invalid action pack. Use the documented controls and limits.'));}
    function fields(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))fail();}
    function number(value,min,max){if(!Number.isFinite(value)||value<min||value>max)fail();return value;}
    function string(value,limit){if(typeof value!=='string'||!value.trim()||value.length>limit||/[\u0000-\u001f]/.test(value))fail();return value.trim();}
    function validate(input){if(typeof input==='string'){if(BufferLength(input)>65536)fail();try{input=JSON.parse(input);}catch(_){fail();}}
        fields(input,['format','version','id','name','actions']);if(input.format!=='rhythm-dock-actions'||input.version!==1)fail();
        const id=string(input.id,48),name=string(input.name,80);if(!/^[a-z][a-z0-9-]*$/.test(id)||!Array.isArray(input.actions)||!input.actions.length||input.actions.length>20)fail();
        const ids=new Set();const actions=input.actions.map(action=>{fields(action,['id','label','steps']);const id=string(action.id,48),label=string(action.label,80);
            if(!/^[a-z][a-z0-9-]*$/.test(id)||ids.has(id)||!Array.isArray(action.steps)||!action.steps.length||action.steps.length>8)fail();ids.add(id);
            const steps=action.steps.map((step,index)=>{fields(step,['type','value']);switch(step.type){
                case 'view':if(!['player','playlist','settings'].includes(step.value))fail();break;
                case 'rate':number(step.value,.5,2);break;
                case 'seek':number(step.value,0,43200);break;
                case 'seekRelative':number(step.value,-600,600);break;
                case 'transport':if(!['prev','next','play-pause'].includes(step.value)||index!==action.steps.length-1)fail();break;
                default:fail();}return {type:step.type,value:step.value};});return {id,label,steps};});
        const output={format:'rhythm-dock-actions',version:1,id,name,actions};if(BufferLength(JSON.stringify(output))>65536)fail();return output;
    }
    function BufferLength(value){return new TextEncoder().encode(value).length;}
    async function run(pack,actionId,host){const action=validate(pack).actions.find(a=>a.id===actionId);if(!action)fail();const source=host.trackKey();
        for(const step of action.steps){if(host.isLocked())throw new Error(text('Unlock controls before running an action.'));
            if(host.trackKey()!==source)throw new Error(text('The song changed. Action stopped.'));
            if(step.type!=='view'&&!host.canControl())throw new Error(text('This action needs control of local playback.'));
            switch(step.type){case 'view':await host.view(step.value);break;case 'rate':await host.rate(step.value);break;
                case 'seek':case 'seekRelative':{const duration=host.duration();if(!Number.isFinite(duration)||duration<=0)throw new Error(text('Open a local song before seeking.'));
                    await host.seek(Math.max(0,Math.min(duration,step.type==='seek'?step.value:host.position()+step.value)));break;}
                case 'transport':await host.transport(step.value);break;}}
        return true;
    }
    const api={validate,run};if(typeof module==='object')module.exports=api;else root.RhythmActionPacks=api;
})(typeof window==='object'?window:globalThis);
