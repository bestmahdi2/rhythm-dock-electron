'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EditorProjects}=require('../src/main/services/editor-projects');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'rd-editor-projects-')),configFile=path.join(root,'settings.json'),song=path.join(root,'song.wav');
const store={get:(_key,fallback)=>fs.existsSync(configFile)?JSON.parse(fs.readFileSync(configFile)).editorProjects:fallback,
    set:(key,value)=>fs.writeFileSync(configFile,JSON.stringify({[key]:value}))};
try{
    const projects=new EditorProjects(store),draft={name:'My cut',filePath:song,pitch:3,sections:[{start:1,end:3,gain:-2,fadeIn:.2,fadeOut:.3}]};
    const saved=projects.save(draft,4);assert.equal(projects.list(song).length,1);
    const reopened=new EditorProjects(store);assert.deepEqual(reopened.list(song)[0],saved);
    assert.equal(reopened.save({...draft,pitch:4},4).id,saved.id,'saving the same named project updates it');
    const before=fs.readFileSync(configFile,'utf8');assert.throws(()=>projects.save({...draft,sections:[{start:3,end:5}]},4));
    assert.equal(fs.readFileSync(configFile,'utf8'),before,'invalid edits cannot alter saved projects');
    assert.throws(()=>projects.save({...draft,filePath:'relative.wav'},4));
    assert.throws(()=>projects.save({...draft,id:'missing'},4));
    const moved=path.join(root,'moved.wav');projects.move(song,moved);assert.equal(projects.list(song).length,0);
    assert.equal(projects.list(moved)[0].id,saved.id);projects.move(moved,song);
    projects.remove(saved.id);assert.equal(projects.list().length,0);
    for(let i=0;i<100;i++)projects.save({...draft,name:'Cut '+i},4);
    assert.throws(()=>projects.save({...draft,name:'Overflow'},4),/100 maximum/);
    projects.save({...draft,name:'Cut 0',pitch:-2},4);assert.equal(projects.list().length,100);
    console.log('PASS: editor projects persist across reopen, update safely, validate cuts, follow moved files, delete and enforce limits');
}finally{fs.rmSync(root,{recursive:true,force:true});}
