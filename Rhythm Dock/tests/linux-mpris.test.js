'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {create}=require('../src/main/services/linux-mpris');
const commands=[],player=new EventEmitter();player.objectPath=p=>'/org/test/'+p;player.seeked=p=>player.lastSeek=p;
const controls=create({send:(channel,value)=>commands.push(value),raise:()=>commands.push('raise'),factory:()=>player});
const state={trackId:'/music/song.mp3',title:'Song',artist:'Singer',duration:120,position:20,isPlaying:false,rate:1,volume:.5};
controls.update(state);assert.equal(player.playbackStatus,'Paused');assert.equal(player.getPosition(),20000000);
assert.equal(player.metadata['mpris:length'],120000000);assert.deepEqual(player.metadata['xesam:artist'],['Singer']);
player.emit('seek',5000000);assert.deepEqual(commands.pop(),{type:'seek',seconds:25});
player.emit('position',{trackId:'/wrong',position:1000000});assert.equal(commands.length,0);
player.emit('position',{trackId:player.metadata['mpris:trackid'],position:3000000});assert.equal(commands.pop().seconds,3);
player.emit('rate',20);assert.equal(commands.length,0);player.emit('volume',2);assert.equal(commands.pop().value,1);
player.emit('next');assert.equal(commands.pop(),'next');player.emit('raise');assert.equal(commands.pop(),'raise');
controls.update({...state,position:45,locked:true});assert.equal(player.canControl,false);assert.equal(player.lastSeek,45000000);
controls.update({});assert.equal(player.playbackStatus,'Stopped');assert.equal(player.canSeek,false);controls.close();
(async()=>{
    if(process.argv.includes('--integration')){
        const dbus=require('dbus-next'),bus=dbus.sessionBus(),received=[];
        const real=create({send:(_channel,value)=>received.push(value),raise:()=>received.push('raise')});
        try{
            real.update(state);await new Promise(resolve=>setTimeout(resolve,300));
            const proxy=await bus.getProxyObject('org.mpris.MediaPlayer2.rhythmdock','/org/mpris/MediaPlayer2');
            const transport=proxy.getInterface('org.mpris.MediaPlayer2.Player'),properties=proxy.getInterface('org.freedesktop.DBus.Properties');
            assert.equal((await properties.Get('org.mpris.MediaPlayer2.Player','PlaybackStatus')).value,'Paused');
            assert.equal((await properties.Get('org.mpris.MediaPlayer2.Player','Position')).value.toString(),'20000000');
            await transport.Play();await transport.Next();await transport.Seek(5000000);
            await properties.Set('org.mpris.MediaPlayer2.Player','Volume',new dbus.Variant('d',.6));
            await new Promise(resolve=>setTimeout(resolve,50));
            assert(received.includes('play'));assert(received.includes('next'));assert(received.some(v=>v.type==='seek'&&v.seconds===25));assert(received.some(v=>v.type==='volume'&&v.value===.6));
            real.update({...state,isPlaying:true});assert.equal((await properties.Get('org.mpris.MediaPlayer2.Player','PlaybackStatus')).value,'Playing');
            console.log('Real Linux session-bus metadata, position, transport, seek, volume and state updates passed.');
        }finally{real.close();bus.disconnect();}
    }
    console.log('MPRIS transport, stale-track seek protection, lock and metadata tests passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
