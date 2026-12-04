'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const cache = require('./remote-cache');
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_BATCH_BYTES = 512 * 1024 * 1024;
const MAX_TRACKS = 50;
const pending = new Map();

function source(value) {
    const url = cache.validateUrl(value);
    const host = url.hostname.toLowerCase();
    if (['youtube.com','www.youtube.com','music.youtube.com','m.youtube.com','youtu.be'].includes(host)) {
        const list = url.searchParams.get('list');
        if (/^\/(playlist|watch)\/?$/.test(url.pathname) && /^[\w-]{10,100}$/.test(list || '')) {
            return {provider:'youtube', url:`https://www.youtube.com/playlist?list=${list}`, playlist:true};
        }
        let id = host === 'youtu.be' ? url.pathname.slice(1).split('/')[0] : url.searchParams.get('v');
        if (!id) id = /^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1];
        if (!/^[\w-]{11}$/.test(id || '')) throw new Error('Paste a YouTube video, song or playlist link.');
        return {provider:'youtube',url:`https://www.youtube.com/watch?v=${id}`};
    }
    if (['open.spotify.com','www.open.spotify.com'].includes(host)) {
        const match = /^\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname);
        if (!match) throw new Error('Paste a Spotify track, playlist or album link.');
        return {provider:'spotify', url:`https://open.spotify.com/${match[1]}/${match[2]}`, playlist:match[1] !== 'track'};
    }
    if (['soundcloud.com','www.soundcloud.com','m.soundcloud.com','on.soundcloud.com'].includes(host)) {
        return {provider:'soundcloud', url:url.href, playlist:/\/sets\//.test(url.pathname)};
    }
    if (host.endsWith('.bandcamp.com')) {
        return {provider:'bandcamp', url:url.href, playlist:url.pathname.startsWith('/album/')};
    }
    return null;
}

function commandFor(item, directory, tools={}) {
    if(item.provider==='spotify') return {executable:tools.spotdl||'spotdl',args:[
        'download',item.url,'--format','mp3','--bitrate','0','--threads','1',
        '--output',path.join(directory,'{artists} - {title}.{output-ext}'),'--restrict',
        '--ffmpeg',tools.ffmpeg||'ffmpeg','--headless','--lyrics',
    ]};
    const playlistArgs = item.playlist ? ['--yes-playlist', '--playlist-end', String(MAX_TRACKS), '--ignore-errors'] : ['--no-playlist'];
    const args=['--ignore-config',...playlistArgs,'--no-progress','--newline','--no-warnings',
        '--socket-timeout','30','--retries','3','--max-filesize',String(MAX_BYTES),
        '--match-filter','!is_live','-f','bestaudio/best','--extract-audio','--audio-format','mp3',
        '--audio-quality','0','--embed-metadata','--embed-thumbnail','--convert-thumbnails','jpg',
        '--windows-filenames','--trim-filenames','180','--paths',directory,
        '--output',item.playlist ? '%(playlist_index)03d - %(title).140B [%(id)s].%(ext)s' : '%(title).140B [%(id)s].%(ext)s'];
    if(tools.ffmpeg)args.push('--ffmpeg-location',tools.ffmpeg);
    args.push('--print','after_move:filepath','--',item.url);
    return {executable:tools.ytdlp||'yt-dlp',args};
}

function run(executable,args,{signal,directory,onProgress=()=>{},spawnImpl=spawn,timeoutMs=20*60000,maxBytes=MAX_BYTES}={}) {
    return new Promise((resolve,reject)=>{
        if(signal?.aborted)return reject(new Error('Link download cancelled.'));
        const child=spawnImpl(executable,args,{shell:false,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
        let output='',failure=null;
        const stop=message=>{
            failure=new Error(message);
            if(process.platform==='win32'&&child.pid){
                const killer=spawn('taskkill',['/pid',String(child.pid),'/T','/F'],{shell:false,windowsHide:true,stdio:'ignore'});
                killer.once('error',()=>child.kill());
            }else{
                try{if(child.pid)process.kill(-child.pid,'SIGTERM');else child.kill();}
                catch(_){child.kill();}
            }
        };
        const abort=()=>stop('Link download cancelled.');
        signal?.addEventListener('abort',abort,{once:true});
        const timer=setTimeout(()=>stop('Link download timed out.'),timeoutMs);
        const sizeTimer=directory&&setInterval(()=>{
            try {
                const total=fs.readdirSync(directory).reduce((sum,name)=>{
                    const stat=fs.statSync(path.join(directory,name));return sum+(stat.isFile()?stat.size:0);
                },0);
                if(total>maxBytes)stop('Link download exceeds the temporary cache limit.');
            }catch(_){/* A downloader may rename a temporary file during inspection. */}
        },500);
        const clean=()=>{clearTimeout(timer);clearInterval(sizeTimer);signal?.removeEventListener('abort',abort);};
        for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{
            output=(output+String(data).replace(/\x1b\[[0-9;]*m/g,'')).slice(-8192);
            onProgress({stage:'Downloading and tagging audio…'});
        });
        child.once('error',error=>{clean();reject(new Error(error.code==='ENOENT'
            ? `${path.basename(executable)} is not installed. Choose its executable in Settings → YouTube & Spotify links.`:error.message));});
        child.once('close',code=>{
            clean();
            if(failure)return reject(failure);
            if(code!==0)return reject(new Error(output.trim().slice(-1200)||'The provider could not download this track. Update yt-dlp/spotDL and check FFmpeg and Deno.'));
            resolve(output);
        });
    });
}

async function download(value, root, {tools={}, signal, onProgress=()=>{}, runImpl=run}={}) {
    const item = source(value);
    if (!item) throw new Error('Unsupported platform link.');
    if (signal?.aborted) throw new Error('Link download cancelled.');
    const key = crypto.createHash('sha256').update(item.url).digest('hex');
    const pendingKey = path.join(root, key);
    if (pending.has(pendingKey)) return pending.get(pendingKey);
    const task = (async () => {
        const directory = pendingKey;
        const manifest = path.join(directory, 'source.json');
        cache.prune(root);
        try {
            const entry = JSON.parse(fs.readFileSync(manifest, 'utf8'));
            const files = (entry.files || [entry.fileName]).map(name => path.join(directory, path.basename(name)));
            if (files.length && files.every(file => path.extname(file) === '.mp3' && fs.statSync(file).size > 0)) {
                return {files, errors:[], cached:true, provider:item.provider};
            }
        } catch { /* Missing or expired files are downloaded again. */ }
        const work = path.join(root, '.jobs', `${key}-${crypto.randomUUID()}`);
        fs.mkdirSync(work, {recursive:true});
        try {
            onProgress({stage:item.provider==='spotify'?'Matching Spotify links to public audio…':'Fetching platform audio…'});
            let command = commandFor(item, work, tools);
            if (item.provider === 'spotify' && item.playlist) {
                const profile = path.join(work, 'playlist.spotdl');
                await runImpl(command.executable, ['save', item.url, '--save-file', profile, '--headless', '--lyrics'],
                    {directory:work, signal, onProgress});
                const tracks = JSON.parse(fs.readFileSync(profile, 'utf8'));
                if (!Array.isArray(tracks) || !tracks.length) throw new Error('The Spotify list has no tracks.');
                const boundedTracks = tracks.filter(Boolean).slice(0, MAX_TRACKS);
                const limited = boundedTracks.map((track, index) =>
                    ({...track, list_position:index + 1, list_length:boundedTracks.length}));
                fs.writeFileSync(profile, JSON.stringify(limited));
                command = commandFor({...item,url:profile}, work, tools);
                command.args[command.args.indexOf('--output') + 1] = path.join(work, '{list-position} - {artists} - {title}.{output-ext}');
            }
            await runImpl(command.executable, command.args, {directory:work, signal, onProgress,
                maxBytes:item.playlist ? MAX_BATCH_BYTES : MAX_BYTES});
            if (signal?.aborted) throw new Error('Link download cancelled.');
            const names = fs.readdirSync(work, {withFileTypes:true})
                .filter(entry => entry.isFile() && entry.name.endsWith('.mp3')).map(entry => entry.name).sort();
            if (!names.length || (!item.playlist && names.length !== 1) || names.length > MAX_TRACKS) {
                throw new Error('The platform did not return a playable track list.');
            }
            let bytes = 0;
            for (const name of names) {
                const size = fs.statSync(path.join(work, name)).size;
                if (!size || size > MAX_BYTES) throw new Error('Invalid or oversized downloaded audio.');
                bytes += size;
            }
            if (bytes > MAX_BATCH_BYTES) throw new Error('Try a smaller playlist. The temporary cache limit is 512 MB.');
            fs.mkdirSync(directory, {recursive:true});
            const files = [];
            try {
                for (const name of names) {
                    const target = path.join(directory, name);
                    fs.renameSync(path.join(work, name), target);
                    files.push(target);
                }
                fs.writeFileSync(manifest, JSON.stringify({...item, files:names}));
                if (cache.prune(root, [...files, manifest]) > MAX_BATCH_BYTES) {
                    throw new Error('Temporary cache is full. Save tracks or try again later.');
                }
            } catch (error) {
                for (const file of [...files, manifest]) fs.rmSync(file, {force:true});
                throw error;
            }
            return {files, errors:[], cached:false, provider:item.provider};
        } finally {
            fs.rmSync(work, {recursive:true, force:true});
        }
    })();
    pending.set(pendingKey, task);
    try { return await task; } finally { pending.delete(pendingKey); }
}

async function stream(value, {tools={}, signal, runImpl=run}={}) {
    const item = source(value);
    if (!item) {
        const url = cache.validateUrl(value);
        if (!/\.(mp3|m4a|flac|wav|ogg|opus|aac|webm|mp4)$/i.test(url.pathname)) {
            throw new Error('Use Play & cache for playlists or paste a direct audio file link.');
        }
        return {url:url.href, title:path.posix.basename(url.pathname)};
    }
    if (item.playlist) throw new Error('Use Play & cache or Add to queue for playlists.');
    let link = item.url;
    if (item.provider === 'spotify') {
        const output = await runImpl(tools.spotdl || 'spotdl', ['url', link, '--audio', 'youtube', '--headless', '--lyrics'], {signal});
        const match = output.split(/\r?\n/).map(line => line.trim()).find(line => /^https:\/\/(?:www\.|music\.)?(?:youtube\.com|youtu\.be)\//.test(line));
        const matched = match && source(match);
        if (!matched || matched.playlist) throw new Error('No public YouTube audio match was found.');
        link = matched.url;
    }
    const output = await runImpl(tools.ytdlp || 'yt-dlp', ['--ignore-config', '--no-playlist', '--no-warnings',
        '--socket-timeout', '20', '--match-filter', '!is_live', '-f', 'bestaudio[protocol=https]/best[protocol=https]',
        '--print', '%(title)j', '--print', '%(url)s', '--', link], {signal, timeoutMs:45000});
    const lines = output.trim().split(/\r?\n/).map(line => line.trim());
    const address = lines.find(line => line.startsWith('https://'));
    if (!address) throw new Error('A direct stream is unavailable. Try Play & cache.');
    const title = lines.find(line => line.startsWith('"'));
    return {url:cache.validateUrl(address).href, title:title ? JSON.parse(title) : 'Audio link'};
}

function cachedFile(filePath,roots) {
    if(typeof filePath!=='string'||!path.isAbsolute(filePath))throw new Error('Choose a cached link track.');
    const resolved=fs.realpathSync(filePath);
    const inside=roots.some(root=>{
        if(!fs.existsSync(root))return false;
        const relative=path.relative(fs.realpathSync(root),resolved);
        return relative&&!relative.startsWith('..')&&!path.isAbsolute(relative);
    });
    if(!inside||!fs.statSync(resolved).isFile())throw new Error('Choose a cached link track.');
    return resolved;
}
module.exports={source,commandFor,run,download,stream,cachedFile};
