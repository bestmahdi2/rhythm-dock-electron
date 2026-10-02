'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-live-verifier-'));
    const preload = path.join(root, 'bot-stub.js');
    fs.writeFileSync(preload, `const real=fetch;global.fetch=async(url,options)=>{
        if(!String(url).startsWith('https://api.telegram.org/'))return real(url,options);
        if(String(url).endsWith('/getUpdates'))await new Promise(r=>setTimeout(r,1000));
        return {ok:true,json:async()=>({ok:true,result:String(url).endsWith('/getMe')?{username:'rhythemmusicbot'}:[]})};};`);
    const env = {...process.env, HOST: '127.0.0.1', PORT: '0', CREATE_SECRET: 'fixture', TELEGRAM_BOT_TOKEN: 'fixture',
        TELEGRAM_STATE_FILE: '', ROOM_STATE_FILE: path.join(root, 'rooms.json'), CRASH_REPORTS_DIR: ''};
    const start = `const {server}=require(${JSON.stringify(path.resolve(__dirname, '../src/index.js'))});server.on('listening',()=>console.log('fixture-port='+server.address().port));`;
    const child = spawn(process.execPath, ['-r', preload, '-e', start], {env, windowsHide: true});
    let output = '';
    child.stdout.on('data', chunk => output += chunk);
    child.stderr.on('data', () => {});
    try {
        const started = Date.now();
        while (!/fixture-port=\d+/.test(output)) {
            if (Date.now() - started > 10000 || child.exitCode !== null) throw new Error('Fixture startup failed');
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        const url = 'http://127.0.0.1:' + output.match(/fixture-port=(\d+)/)[1];
        const verifier = spawn(process.execPath, [path.resolve(__dirname, '../deploy/verify-live.js')], {
            env: {...env, RHYTHM_VERIFY_URL: url}, windowsHide: true});
        let checks = '';
        verifier.stdout.on('data', chunk => checks += chunk);
        verifier.stderr.on('data', chunk => checks += chunk);
        const code = await new Promise(resolve => verifier.once('exit', resolve));
        assert.equal(code, 0, checks);
        assert.equal((await (await fetch(url + '/healthz')).json()).rooms, 0, 'verification must remove its own durable room');
        console.log('PASS: deployment verifier covers real HTTP/WebSocket relay and cleans its fixture; Bot API stubbed only in this test');
    } finally {
        if (child.exitCode === null) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
        fs.rmSync(root, {recursive: true, force: true});
    }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
