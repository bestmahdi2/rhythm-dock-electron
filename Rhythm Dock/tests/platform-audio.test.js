'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const audio=require('../src/main/services/platform-audio');

(async()=>{
    const youtube='https://www.youtube.com/watch?v=abcdefghijk';
    assert.equal(audio.source('https://music.youtube.com/watch?v=abcdefghijk&list=unused').url,youtube);
    assert.equal(audio.source('https://youtu.be/abcdefghijk?t=20').url,youtube);
    assert.equal(audio.source('https://youtube.com/shorts/abcdefghijk').url,youtube);
    assert.equal(audio.source('https://example.com/song.mp3'),null);
    assert.throws(()=>audio.source('https://youtube.com/playlist?list=foo'),/video/);
    assert.throws(()=>audio.source('https://open.spotify.com/playlist/abc'),/playlist/);
    assert.throws(()=>audio.source('file:///tmp/file'),/HTTPS/);
    const spotify='https://open.spotify.com/track/1234567890123456789012';
    assert.equal(audio.source(spotify).provider,'spotify');
    const youtubeCommand=audio.commandFor(audio.source(youtube),'/cache',{ffmpeg:'/tools/ffmpeg'});
    for(const flag of ['--ignore-config','--no-playlist','--embed-metadata','--embed-thumbnail','--extract-audio'])assert.ok(youtubeCommand.args.includes(flag));
    assert.equal(youtubeCommand.args.at(-1),youtube);
    const spotifyCommand=audio.commandFor(audio.source(spotify),'/cache',{});
    assert.equal(spotifyCommand.executable,'spotdl');assert.ok(spotifyCommand.args.includes('--headless'));
    const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'rhythm-platform-audio-'));
    try{
        let downloads=0;
        const fakeRun=async(_executable,_args,{directory})=>{
            downloads++;fs.writeFileSync(path.join(directory,'Artist - Title.mp3'),'ID3-tagged-audio');
        };
        const first=await audio.download(youtube,temporary,{runImpl:fakeRun});
        assert.equal(first.cached,false);
        const cached=await audio.download('https://youtu.be/abcdefghijk',temporary,{runImpl:fakeRun});
        assert.equal(cached.cached,true);assert.equal(downloads,1);
        assert.equal(fs.readFileSync(cached.files[0],'utf8'),'ID3-tagged-audio');
        assert.equal(audio.cachedFile(cached.files[0],[temporary]),fs.realpathSync(cached.files[0]));
        assert.throws(()=>audio.cachedFile(__filename,[temporary]),/cached/);
        const outside=path.join(temporary,'..',path.basename(temporary)+'-outside.mp3');
        fs.writeFileSync(outside,'external');
        try{assert.throws(()=>audio.cachedFile(outside,[temporary]),/cached/);}finally{fs.rmSync(outside);}
        const list = 'https://www.youtube.com/playlist?list=PLabcdefghijk';
        assert.equal(audio.source('https://music.youtube.com/watch?v=abcdefghijk&list=PLabcdefghijk').url,list);
        assert.ok(audio.commandFor(audio.source(list),'/cache').args.includes('--playlist-end'));
        const items=await audio.download(list,temporary,{runImpl:async(_exe,_args,{directory})=>{
            fs.writeFileSync(path.join(directory,'002 - Alpha.mp3'),'second');
            fs.writeFileSync(path.join(directory,'001 - Zulu.mp3'),'first');
        }});
        assert.deepEqual(items.files.map(file=>fs.readFileSync(file,'utf8')),['first','second']);
        const hit=await audio.download(list,temporary,{runImpl:async()=>assert.fail('expected a cache hit')});
        assert.deepEqual(hit.files,items.files);
        const spotifyList='https://open.spotify.com/playlist/1234567890123456789012';
        const spotifyItems=await audio.download(spotifyList,temporary,{runImpl:async(_exe,args,{directory})=>{
            if(args[0]==='save') {
                fs.writeFileSync(args[args.indexOf('--save-file')+1],JSON.stringify(Array.from({length:51},(_,index)=>({name:String(index)}))));
            } else {
                const profile=JSON.parse(fs.readFileSync(args[1],'utf8'));
                assert.equal(profile.length,50);
                assert.equal(profile[49].list_position,50);
                assert.match(args[args.indexOf('--output')+1],/\{list-position\}/);
                fs.writeFileSync(path.join(directory,'01 - Test.mp3'),'first');
            }
        }});
        assert.equal(spotifyItems.provider,'spotify');
        assert.equal(spotifyItems.files.length,1);
        for(const file of items.files)fs.utimesSync(file,new Date(0),new Date(0));
        require('../src/main/services/remote-cache').prune(temporary);
        assert.ok(items.files.every(file=>!fs.existsSync(file)));
        const resolved=await audio.stream(spotify,{runImpl:async(_exe,args)=>{
            if(args[0]==='url')return youtube;
            assert.equal(args.at(-1),youtube);
            return '"Playable fixture"\nhttps://media.example/stream.webm';
        }});
        assert.deepEqual(resolved,{title:'Playable fixture',url:'https://media.example/stream.webm'});
        await assert.rejects(audio.stream(list),/playlists/);
        const aborted=new AbortController();aborted.abort();
        await assert.rejects(audio.download(spotify,temporary,{signal:aborted.signal,runImpl:fakeRun}),/cancelled/);
        assert.equal(fs.readdirSync(path.join(temporary,'.jobs')).length,0,'cancelled jobs must clean up');
        await assert.rejects(audio.run('not-installed',[],{spawnImpl:()=>{
            const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();
            process.nextTick(()=>child.emit('error',Object.assign(new Error('missing'),{code:'ENOENT'})));
            return child;
        }}),/not installed/);
        let usedShell;
        await audio.run('fake',[],{spawnImpl:(_exe,_args,options)=>{
            usedShell=options.shell;
            const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();
            process.nextTick(()=>child.emit('close',0));return child;
        }});
        assert.equal(usedShell,false);
    }finally{fs.rmSync(temporary,{recursive:true,force:true});}
    console.log('PASS: platform URLs, downloader arguments, metadata flags, cache reuse, cancellation, cleanup and export boundaries');
})().catch(error=>{console.error(error);process.exitCode=1;});
