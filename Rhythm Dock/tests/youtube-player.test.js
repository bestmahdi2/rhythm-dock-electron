'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),youtube=require('../src/main/services/youtube-player');
const video='abcdefghijk',playlist='PLabcdefghijk123';
assert.equal(youtube.address('https://youtu.be/'+video+'?list='+playlist).video,video);
assert.equal(youtube.address('https://www.youtube.com/shorts/'+video).video,video);
assert.equal(youtube.address('https://www.youtube.com/playlist?list='+playlist).playlist,playlist);
for(const value of ['http://youtube.com/watch?v='+video,'https://youtube.com.evil/watch?v='+video,'https://user@youtube.com/watch?v='+video,'https://www.youtube.com/watch?v=bad','file:///secret'])assert.throws(()=>youtube.address(value));
(async()=>{
    await assert.rejects(youtube.discover('https://youtube.com/playlist?list='+playlist,''),/API key/);
    const result=await youtube.discover('https://youtube.com/playlist?list='+playlist,'fixture-key',{pageToken:'next',fetchImpl:async url=>{
        assert.equal(url.hostname,'www.googleapis.com');assert.equal(url.searchParams.get('pageToken'),'next');assert.equal(url.searchParams.get('maxResults'),'50');
        return new Response(JSON.stringify({items:[{snippet:{title:'Track',videoOwnerChannelTitle:'Artist',resourceId:{videoId:video}}},{snippet:{title:'Private video',resourceId:{videoId:video}}}],nextPageToken:'page2'}));}});
    assert.equal(result.items.length,1);assert.equal(result.nextPageToken,'page2');assert(result.items[0].url.includes('list='+playlist));
    let window;
    class Window extends EventEmitter{
        constructor(options){super();window=this;this.options=options;this.webContents=new EventEmitter();this.webContents.session=new EventEmitter();
            this.webContents.session.setPermissionRequestHandler=fn=>this.permission=fn;this.webContents.setWindowOpenHandler=fn=>this.popup=fn;}
        isDestroyed(){return false;}async loadURL(url){this.url=url;}show(){this.visible=true;}close(){this.emit('closed');}
    }
    const player=youtube.create({BrowserWindow:Window,getWindow:()=>null});await player.open(video);
    assert(window.visible);assert.equal(window.options.webPreferences.sandbox,true);assert.equal(window.options.webPreferences.nodeIntegration,false);assert(!window.options.webPreferences.preload);
    assert.equal(window.popup().action,'deny');let allowed;window.permission(null,'camera',value=>allowed=value);assert.equal(allowed,false);
    let blocked=false;window.webContents.emit('will-navigate',{preventDefault:()=>blocked=true},'https://evil.example');assert(blocked);
    player.close();console.log('YouTube URL validation, bounded playlist discovery and isolated visible-player security tests passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
