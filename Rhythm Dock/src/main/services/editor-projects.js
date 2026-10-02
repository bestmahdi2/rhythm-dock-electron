'use strict';
const i18nText = require("../../shared/i18n-core").t;
const path=require('node:path'),crypto=require('node:crypto');
const {plan}=require('./timeline');
class EditorProjects {
    constructor(store){this.store=store;}
    list(filePath){return this.store.get('editorProjects',[]).filter(p=>!filePath||p.filePath===filePath);}
    save(value,duration){
        const name=String(value.name||'').trim().slice(0,80);
        if(!name||!path.isAbsolute(value.filePath||''))throw new Error(i18nText("Name the project and choose a local song."));
        const edit=plan(value.sections,duration,value.pitch??0),all=this.list();
        const existing=value.id?all.find(p=>p.id===value.id):all.find(p=>p.filePath===value.filePath&&p.name===name);
        if(value.id&&!existing)throw new Error(i18nText("This project no longer exists. Save a new project."));
        const project={id:existing?.id||crypto.randomUUID(),name,filePath:value.filePath,sections:edit.sections,
            pitch:value.pitch??0,updatedAt:new Date().toISOString()};
        const next=all.filter(p=>p.id!==project.id);if(next.length>=100)throw new Error(i18nText("Delete a saved project before adding more (100 maximum)."));
        next.push(project);this.store.set('editorProjects',next);return project;
    }
    remove(id){this.store.set('editorProjects',this.list().filter(p=>p.id!==id));return true;}
    move(oldPath,newPath){const projects=this.list();if(!projects.some(p=>p.filePath===oldPath))return;
        this.store.set('editorProjects',projects.map(p=>p.filePath===oldPath?{...p,filePath:newPath}:p));}
}
module.exports={EditorProjects};
