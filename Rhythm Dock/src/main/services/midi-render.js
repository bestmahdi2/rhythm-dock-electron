'use strict';
const i18nText = require("../../shared/i18n-core").t;
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
async function prepare(filePath,root,{synthesizer='fluidsynth',soundfont,signal}={}){
    if(!path.isAbsolute(filePath)||!['.mid','.midi'].includes(path.extname(filePath).toLowerCase()))throw new Error(i18nText("Choose a local MIDI file."));
    const source=fs.statSync(filePath);if(!source.isFile()||source.size>16*1024*1024)throw new Error(i18nText("MIDI files must be under 16 MB."));
    const header=Buffer.alloc(4),handle=fs.openSync(filePath,'r');try{fs.readSync(handle,header,0,4,0);}finally{fs.closeSync(handle);}
    if(header.toString()!=='MThd')throw new Error(i18nText("This file has no valid MIDI header."));
    if(!soundfont||!path.isAbsolute(soundfont)||!['.sf2','.sf3'].includes(path.extname(soundfont).toLowerCase()))throw new Error(i18nText("Choose a SoundFont in Tools → Practice before playing MIDI."));
    const font=fs.statSync(soundfont);if(!font.isFile())throw new Error(i18nText("The chosen SoundFont no longer exists."));
    if(signal?.aborted)throw new Error(i18nText("Operation cancelled."));
    const key=crypto.createHash('sha256').update(JSON.stringify([filePath,source.size,source.mtimeMs,soundfont,font.size,font.mtimeMs,synthesizer,'midi-v1'])).digest('hex');
    fs.mkdirSync(root,{recursive:true});const target=path.join(root,key+'.wav');
    if(!fs.existsSync(target)){
        const temporary=path.join(root,'.midi-'+crypto.randomUUID()+'.wav');
        try{
            await require('./media-tools').run(synthesizer,['-ni','-q','-r','48000','-g','0.2','-T','wav','-O','s16','-F',temporary,soundfont,filePath],
                {signal,outputPath:temporary,timeoutMs:120000,toolName:'FluidSynth'});
            const after=fs.statSync(filePath),fontAfter=fs.statSync(soundfont),bytes=fs.statSync(temporary).size;
            if(after.size!==source.size||after.mtimeMs!==source.mtimeMs||fontAfter.size!==font.size||fontAfter.mtimeMs!==font.mtimeMs)throw new Error(i18nText("MIDI or SoundFont changed during rendering. Try again."));
            if(bytes<44||bytes>1024*1024*1024)throw new Error(i18nText("Invalid or oversized MIDI rendering."));
            const wave=Buffer.alloc(12),output=fs.openSync(temporary,'r');try{fs.readSync(output,wave,0,12,0);}finally{fs.closeSync(output);}
            if(wave.toString('ascii',0,4)!=='RIFF'||wave.toString('ascii',8,12)!=='WAVE')throw new Error(i18nText("The synthesizer did not return a valid WAV file."));
            fs.copyFileSync(temporary,target,fs.constants.COPYFILE_EXCL);
        }finally{fs.rmSync(temporary,{force:true});}
    }
    require('./media-tools').pruneCache(root,[target]);return {filePath:target,sourcePath:filePath,decoded:true};
}
module.exports={prepare};
