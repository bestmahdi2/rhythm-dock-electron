'use strict';
const assert=require('node:assert/strict'),{LanListening}=require('../src/main/services/lan-listening'),{RoomClient}=require('../src/main/services/room-client');
(async()=>{
    const listener=new LanListening(),host=new RoomClient(),friend=new RoomClient();
    try{
        assert.equal(listener.status().running,false);const [started,second]=await Promise.all([listener.start(),listener.start()]);assert.equal(started.port,second.port);assert(started.secret);
        assert.equal((await fetch(started.localUrl+'/healthz')).status,200);
        const rejected=await fetch(started.localUrl+'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Unauthorized'})});assert.equal(rejected.status,401);
        const created=await host.createRoom(started.localUrl,{name:'LAN Host',secret:started.secret});assert(created.code);
        await friend.joinRoom(started.localUrl,created.code,{name:'LAN Friend'});assert(friend.connected);
        const page=await fetch(started.localUrl+'/r/'+created.code);assert.equal(page.status,200);assert((await page.text()).includes('Rhythm'));
        const another=await fetch(started.localUrl+'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Second',secret:started.secret})});assert.equal(another.status,503);
        host.leave();friend.leave();const port=started.port;await listener.stop();assert.equal(listener.status().running,false);
        await assert.rejects(fetch('http://127.0.0.1:'+port+'/healthz'));
        const restarted=await listener.start();assert.notEqual(restarted.secret,started.secret,'fresh launch rotates the creation secret');await listener.stop();
        console.log('Actual standalone LAN server start/auth/room/browser/member/limit/stop/restart tests passed.');
    }finally{host.leave();friend.leave();await listener.stop();}
})().catch(error=>{console.error(error);process.exitCode=1;});
