'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const autostart=require('../src/main/services/linux-autostart');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-autostart-')),options={env:{XDG_CONFIG_HOME:root},home:root};
try{
    assert.equal(autostart.get(options),false);
    const executable=path.join(root,'Player $name% "test"');
    assert(autostart.set(true,executable,options));assert(autostart.get(options));
    const text=fs.readFileSync(autostart.location(options.env,options.home),'utf8');
    assert(text.includes(' --hidden'));assert(text.includes('%%'));assert(text.includes('\\\\$'));assert(text.includes('\\\\"'));
    assert.equal(autostart.set(false,executable,options),false);assert.equal(autostart.get(options),false);
    fs.writeFileSync(autostart.location(options.env,options.home),'[Desktop Entry]\nName=Unmanaged\n');
    assert.throws(()=>autostart.set(false,executable,options),/unmanaged/);assert.throws(()=>autostart.quote('relative'),/absolute/);
    assert.throws(()=>autostart.quote(executable+'\nmalicious'),/absolute/);
    assert.equal(autostart.location({XDG_CONFIG_HOME:'relative'},root),path.join(root,'.config','autostart','rhythm-dock.desktop'));
    console.log('Linux autostart enable/disable, executable escaping and unmanaged-entry preservation passed.');
}finally{fs.rmSync(root,{recursive:true,force:true});}
