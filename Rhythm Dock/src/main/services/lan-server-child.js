'use strict';
const {server}=require(process.env.RHYTHM_LAN_ENTRY);
server.on('listening',()=>process.send?.({type:'ready',port:server.address().port}));
server.on('error',()=>{process.send?.({type:'failed'});process.exit(1);});
process.on('disconnect',()=>process.kill(process.pid,'SIGTERM'));
