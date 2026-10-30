import {parseBlob} from 'music-metadata';
self.onmessage=async event=>{
    try{
        const file=event.data;
        // Parser reads Blob slices, not a whole-library buffer. Full content hash
        // uses bounded chunks; versioned sampled policy avoids giant hash buffers.
        const sample=1024*1024;
        const chunks=[await file.slice(0,sample).arrayBuffer(),await file.slice(Math.max(0,file.size-sample)).arrayBuffer()];
        const combined=new Uint8Array(chunks[0].byteLength+chunks[1].byteLength+8);
        new DataView(combined.buffer).setBigUint64(0,BigInt(file.size));combined.set(new Uint8Array(chunks[0]),8);combined.set(new Uint8Array(chunks[1]),8+chunks[0].byteLength);
        const fingerprint='sample-v1:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',combined)),b=>b.toString(16).padStart(2,'0')).join('');
        const parsed=await parseBlob(file,{duration:true,skipCovers:file.size>64*1024*1024});
        if(!parsed.format.codec||!parsed.format.duration||!Number.isFinite(parsed.format.duration))throw new Error('No valid audio duration/codec was found.');
        const common=parsed.common,cover=common.picture?.find(p=>p.data.byteLength<=2*1024*1024);
        const lyricText=value=>{
            if(typeof value==='string')return value;if(value.text)return value.text;
            if(value.timeStampFormat===2&&value.syncText?.length)return value.syncText.map(line=>{
                const seconds=(line.timestamp||0)/1000;return `[${String(Math.floor(seconds/60)).padStart(2,'0')}:${(seconds%60).toFixed(2).padStart(5,'0')}]${line.text}`;
            }).join('\n');return '';
        };
        self.postMessage({ok:true,fingerprint,container:parsed.format.container,codec:parsed.format.codec,duration:parsed.format.duration,
            metadata:{title:common.title||file.name,artist:common.artist||'',album:common.album||'',genre:common.genre?.join('; ')||''},
            lyrics:common.lyrics?.map(lyricText).join('\n')||'',
            artwork:cover?new Blob([cover.data],{type:cover.format}):null});
    }catch(error){self.postMessage({ok:false,error:error.message});}
};
