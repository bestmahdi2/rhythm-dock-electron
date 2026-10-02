'use strict';
// Opt-in profiling, not an automated cross-platform acceptance gate.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{performance}=require('node:perf_hooks');
const {app,BrowserWindow,ipcMain}=require('electron'),Database=require('better-sqlite3');
const seconds=Number(process.env.RHYTHM_PROFILE_SECONDS||60),count=Number(process.env.RHYTHM_PROFILE_TRACKS||20000);
if(!Number.isInteger(seconds)||seconds<10||seconds>3600||!Number.isInteger(count)||count<1||count>100000)throw Error('Profile duration must be 10–3600 seconds, with 1–100000 synthetic tracks.');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-profile-')),data=path.join(scratch,'app-data'),user=path.join(data,'test-user');fs.mkdirSync(user,{recursive:true});app.setPath('appData',data);app.setPath('userData',user);
const legacy=new Database(path.join(user,'lyrics.db'));legacy.exec('CREATE TABLE marker (id INTEGER)');legacy.close();fs.writeFileSync(path.join(user,'config.json'),JSON.stringify({onboardingComplete:true,lyrics:{providerOrder:['sidecar']}}));
const visible=process.env.RHYTHM_PROFILE_VISIBLE==='1';if(!visible)BrowserWindow.prototype.show=function(){};
const delay=ms=>new Promise(r=>setTimeout(r,ms));process.argv.splice(1);
app.whenReady().then(async()=>{try{
    const db=require('../src/main/services/database'),handle=db.initialize();
    const insert=handle.prepare(`INSERT INTO tracks(filePath,basename,title,artist,album,genre,durationSeconds,addedAt,lastSeenAt) VALUES(?,?,?,?,?,?,180,datetime('now'),datetime('now'))`);
    handle.transaction(()=>{for(let i=0;i<count;i++)insert.run(path.join(scratch,'synthetic',`song-${i}.mp3`),`song-${i}.mp3`,`Song ${String(i).padStart(6,'0')}`,`Artist ${i%100}`,`Album ${i%200}`,'Test');})();db.close();
    const started=performance.now(),ready=new Promise(resolve=>ipcMain.once('renderer-ready',resolve));require('../src/main/index');
    await Promise.race([ready,delay(20000).then(()=>{throw Error('Renderer startup timed out');})]);const win=BrowserWindow.getAllWindows()[0];win.webContents.setBackgroundThrottling(false);
    for(let i=0;i<200;i++){if(await win.webContents.executeJavaScript('document.documentElement.dataset.appReady === "true"'))break;await delay(50);}
    if(!await win.webContents.executeJavaScript('document.documentElement.dataset.appReady === "true"'))throw Error('Session startup timed out');
    const mainStartupMs=Math.round(performance.now()-started);
    await win.webContents.executeJavaScript(`setActiveTab('settings');document.querySelector('#roadmap-tools-card button').click()`);await delay(200);
    const page=await win.webContents.executeJavaScript(`({rows:document.querySelectorAll('.rd-track').length,text:document.querySelector('.rd-status').textContent})`);
    if(page.rows>40||!page.text.includes(String(count)))throw Error('The synthetic catalog did not load correctly');
    await win.webContents.executeJavaScript(`document.getElementById('roadmap-dialog').close();setActiveTab('player')`);await delay(1000);
    const samples=[];for(let i=0;i<seconds;i++){await delay(1000);const metrics=app.getAppMetrics();samples.push({atSeconds:i+1,cpuPercent:metrics.reduce((sum,m)=>sum+(m.cpu?.percentCPUUsage||0),0),
        workingSetMiB:metrics.reduce((sum,m)=>sum+(m.memory?.workingSetSize||0)/1024,0),privateMiB:metrics.reduce((sum,m)=>sum+(m.memory?.privateBytes||0)/1024,0),
        processes:metrics.map(m=>({type:m.type,cpuPercent:m.cpu?.percentCPUUsage||0,workingSetKiB:m.memory?.workingSetSize||0,privateKiB:m.memory?.privateBytes||0}))});
        if(i%15===0)console.log(`Profiling isolated ${visible?'visible':'hidden'} player: ${i+1}/${seconds}s`);}
    const cpu=samples.map(s=>s.cpuPercent).sort((a,b)=>a-b),first=samples[0],last=samples.at(-1);
    const report={platform:process.platform,arch:process.arch,electron:process.versions.electron,syntheticTracks:count,seconds,visible,mainStartupMs,catalogWindowRows:page.rows,
        idleCpuMeanPercent:samples.reduce((s,m)=>s+m.cpuPercent,0)/samples.length,idleCpuP95Percent:cpu[Math.floor((cpu.length-1)*.95)],
        workingSetStartMiB:first.workingSetMiB,workingSetEndMiB:last.workingSetMiB,privateStartMiB:first.privateMiB,privateEndMiB:last.privateMiB,
        limitations:'Synthetic catalog; source launch after fixture preparation, excludes Electron bootstrap and migrations. No artwork scan, playback or real-library IO. Working set/private metrics are platform dependent. Short hidden runs do not establish long-session or packaged-platform acceptance.',samples};
    const output=path.join(__dirname,'../../.tmp','performance-'+process.platform+'.json');fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,samples:undefined,output},null,2));app.exit(0);
}catch(error){console.error(error);app.exit(1);}});
