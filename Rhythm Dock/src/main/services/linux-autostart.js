'use strict';
const i18nText = require("../../shared/i18n-core").t;
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const MARKER='X-RhythmDock-Managed=true';
function location(env=process.env,home=os.homedir()){
    const root=env.XDG_CONFIG_HOME&&path.isAbsolute(env.XDG_CONFIG_HOME)?env.XDG_CONFIG_HOME:path.join(home,'.config');
    return path.join(root,'autostart','rhythm-dock.desktop');
}
function quote(executable){
    if(typeof executable!=='string'||!path.isAbsolute(executable)||/[=\r\n\x00]/.test(executable))throw new Error(i18nText("Choose an absolute installed application path without an equals sign or newline."));
    // Desktop Exec escaping has two layers: quoted command then string-value backslashes.
    return '"'+executable.replace(/%/g,'%%').replace(/[\\"`$]/g,'\\$&').replace(/\\/g,'\\\\')+'"';
}
function get(options={}){
    const file=location(options.env,options.home);
    try{const text=fs.readFileSync(file,'utf8');return text.split(/\r?\n/).includes(MARKER)&&!/^Hidden=true$/m.test(text);}catch(error){if(error.code==='ENOENT')return false;throw error;}
}
function set(enabled,executable,options={}){
    const file=location(options.env,options.home);
    if(fs.existsSync(file)&&(fs.lstatSync(file).isSymbolicLink()||!fs.readFileSync(file,'utf8').split(/\r?\n/).includes(MARKER)))throw new Error(i18nText("An unmanaged Rhythm Dock startup entry already exists. Review it before changing this setting."));
    if(!enabled){if(fs.existsSync(file))fs.unlinkSync(file);return false;}
    const content=`[Desktop Entry]\nType=Application\nName=Rhythm Dock\nComment=Start Rhythm Dock in the background\nExec=${quote(executable)} --hidden\nTerminal=false\n${MARKER}\n`;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const temporary=file+'.'+require('node:crypto').randomUUID()+'.tmp';
    try{fs.writeFileSync(temporary,content,{flag:'wx',mode:0o600});fs.renameSync(temporary,file);}finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
    return true;
}
module.exports={get,set,quote,location};
