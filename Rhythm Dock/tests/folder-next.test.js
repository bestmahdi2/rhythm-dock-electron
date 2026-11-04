'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const scanner=require('../src/main/library/scanner');
const source=fs.readFileSync(path.join(__dirname,'../src/renderer/js/renderer.js'),'utf8');
const begin=source.indexOf('async function discoverNextFromFolder()');
const end=source.indexOf('\nfunction updateCurrentPlaylistLabel',begin);
function setup(){
    let finish;const deep=new Promise(resolve=>{finish=resolve;});const played=[];
    const state={playlist:['/music/02.mp3'],originalPlaylist:['/music/02.mp3'],currentIndex:0,currentPlaylistName:'Queue',neighborDiscovery:null,
        playRequest:0,room:{connected:false},isPlaylistVisible:false,window:{api:{getExclusions:async()=>[],scanFolderPath:async(_dir,options)=>options?.shallow?['/music/01.mp3','/music/02.mp3','/music/03.mp3']:deep}},
        updateNextTrackHint(){},publishRoomLibrary(){},renderActiveLibraryView(){},setPlaylistStatus(){},
        playTrack(index){state.playRequest++;state.currentIndex=index;played.push(state.playlist[index]);}};
    vm.createContext(state);vm.runInContext(source.slice(begin,end),state);
    return {state,played,finish};
}
(async()=>{
    const fast=setup();const work=fast.state.discoverNextFromFolder();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(fast.played,['/music/03.mp3'],'next plays before deep scan resolves');
    fast.finish(['/music/01.mp3','/music/02.mp3','/music/03.mp3','/music/sub/04.mp3']);await work;
    assert.ok(fast.state.playlist.includes('/music/sub/04.mp3'));assert.ok(fast.state.playlist.includes('/music/01.mp3'));
    assert.equal(fast.state.playlist.length,4);assert.equal(fast.played.length,1);
    const stale=setup();const pending=stale.state.discoverNextFromFolder();await new Promise(resolve=>setImmediate(resolve));
    stale.state.playlist=['/other.mp3'];stale.finish(['/music/sub/04.mp3']);await pending;
    assert.deepEqual(stale.state.playlist,['/other.mp3'],'late result cannot replace a new queue');
    const only=setup();only.state.window.api.scanFolderPath=async(_dir,options)=>options?.shallow?['/music/02.mp3']:['/music/02.mp3','/music/sub/04.mp3'];
    await only.state.discoverNextFromFolder();assert.deepEqual(only.played,['/music/sub/04.mp3']);
    const named=setup();named.state.currentPlaylistName='Saved playlist';await named.state.discoverNextFromFolder();assert.equal(named.played.length,0);
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-deep-next-'));
    let nested=root;for(let i=0;i<15;i++){nested=path.join(nested,'level');fs.mkdirSync(nested);}
    fs.writeFileSync(path.join(root,'02.mp3'),'');fs.writeFileSync(path.join(nested,'03.flac'),'');
    assert.equal((await scanner.scanDirectory(root,['.mp3','.flac'],{maxDepth:0})).files.length,1);
    assert.equal((await scanner.scanDirectory(root,['.mp3','.flac'],{maxDepth:Number.MAX_SAFE_INTEGER})).files.length,2);
    console.log('PASS: immediate sibling playback before deep completion, full queue, stale queue protection, nested successor, saved-playlist boundary and depth >12.');
})().catch(error=>{console.error(error);process.exitCode=1;});
