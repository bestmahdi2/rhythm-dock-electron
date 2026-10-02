'use strict';
const path=require('node:path'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
module.exports=async context=>{
    if(context.electronPlatformName!=='darwin')return;
    const architecture={1:'x86_64',3:'arm64'}[context.arch];
    if(!architecture)throw new Error('Build the Now Playing helper for x64 or arm64 separately.');
    const resources=path.join(context.appOutDir,context.packager.appInfo.productFilename+'.app','Contents','Resources');
    fs.mkdirSync(resources,{recursive:true});
    execFileSync('/usr/bin/xcrun',['swiftc','-O','-target',architecture+'-apple-macosx11.0',
        path.join(__dirname,'../src/main/native/NowPlaying.swift'),'-framework','AppKit','-framework','MediaPlayer',
        '-o',path.join(resources,'rhythm-now-playing')],{stdio:'inherit',timeout:120000});
};
