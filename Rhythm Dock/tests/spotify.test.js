'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const {Spotify,address,matchLocal}=require('../src/main/services/spotify');
const id='4iV5W9uYEdYUVa79Axb7Rh';assert.equal(address('https://open.spotify.com/track/'+id+'?si=abc').uri,'spotify:track:'+id);
for(const value of ['http://open.spotify.com/track/'+id,'https://evil.test/track/'+id,'spotify:track:bad','https://user@open.spotify.com/track/'+id])assert.throws(()=>address(value));
assert.deepEqual(matchLocal({title:'Song!',artists:['Artist'],durationSeconds:100},[{filePath:'a',title:'Song',artist:'artist',durationSeconds:101},{filePath:'b',title:'Song',artist:'Other'},{filePath:'c',title:'Song',artist:'Artist',durationSeconds:120}]).map(row=>row.filePath),['a']);
const get=url=>new Promise((resolve,reject)=>http.get(url,res=>{res.resume();res.on('end',()=>resolve(res.statusCode));}).on('error',reject));
(async()=>{
    let config={clientId:'a'.repeat(32)},opened='',calls=[];
    const spotify=new Spotify({getConfig:()=>config,saveConfig:value=>{config=value;},openExternal:async url=>{opened=url;},fetchImpl:async(url,options)=>{
        calls.push({url,options});
        if(url.includes('/api/token'))return new Response(JSON.stringify({access_token:'private-access',refresh_token:'private-refresh',expires_in:3600}));
        if(url.includes('/items'))return new Response(JSON.stringify({items:[{item:{id,type:'track',name:'Song',artists:[{name:'Artist'}],duration_ms:100000}},{item:null}],next:null}));
        if(url.endsWith('/devices'))return new Response(JSON.stringify({devices:[{id:'device-1',name:'Laptop',is_active:true}]}));
        return new Response(null,{status:204});
    }});
    try{
        await spotify.start();const authorization=new URL(opened),callback=authorization.searchParams.get('redirect_uri');
        assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');assert(callback.startsWith('http://127.0.0.1:'));
        assert.equal(await get(callback+'?code=bad&state=wrong'),400);assert.equal(spotify.status().pending,true);
        assert.equal(await get(callback+'?code=fixture-code&state='+authorization.searchParams.get('state')),200);
        assert.equal(spotify.status().connected,true);assert.equal(JSON.stringify(spotify.status()).includes('private-'),false);
        const tokenBody=calls[0].options.body;assert.equal(crypto.createHash('sha256').update(tokenBody.get('code_verifier')).digest('base64url'),authorization.searchParams.get('code_challenge'));
        assert.equal((await spotify.playlist('spotify:playlist:'+id)).items[0].title,'Song');assert(calls.at(-1).url.includes('/items?limit=50'));
        assert.equal((await spotify.devices())[0].id,'device-1');await spotify.play('spotify:track:'+id,'device-1');assert.deepEqual(JSON.parse(calls.at(-1).options.body),{uris:['spotify:track:'+id]});
        config.expiresAt=0;await Promise.all([spotify.devices(),spotify.devices()]);assert.equal(calls.filter(c=>c.url.includes('/api/token')).length,2,'refresh is deduplicated');
        config.expiresAt=0;let release;spotify.fetchImpl=async()=>new Promise(resolve=>{release=()=>resolve(new Response(JSON.stringify({access_token:'late-token',refresh_token:'late-refresh',expires_in:3600})));});
        const late=spotify.devices();spotify.disconnect();release();await assert.rejects(late,/disconnected/);
        assert.equal(spotify.status().connected,false,'a late refresh cannot resurrect a disconnected account');await assert.rejects(spotify.devices(),/Connect/);
        console.log('Spotify actual loopback PKCE callback/state, token privacy/refresh, playlist/current API, Connect transport and local matching tests passed.');
    }finally{spotify.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
