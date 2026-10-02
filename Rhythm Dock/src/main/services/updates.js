'use strict';
const i18nText = require("../../shared/i18n-core").t;
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function version(value){if(!/^\d+\.\d+\.\d+$/.test(value||''))throw new Error(i18nText("Use a stable release version."));const parts=value.split('.').map(Number);if(parts.some(n=>!Number.isSafeInteger(n)||n>100000))throw new Error(i18nText("Invalid release version."));return parts;}
function newer(next,current){const a=version(next),b=version(current);for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];return false;}
function https(value){const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.port)throw new Error(i18nText("Updates require a public HTTPS address."));return url.href;}
function verify(envelope,{publicKey,currentVersion,platform=process.platform,arch=process.arch,now=Date.now()}){
    if(typeof envelope?.payload!=='string'||envelope.payload.length>65536||typeof envelope.signature!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.payload)||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.signature))throw new Error(i18nText("Invalid signed release manifest."));
    const payload=Buffer.from(envelope.payload,'base64'),key=publicKey?.type==='public'?publicKey:crypto.createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519'||!crypto.verify(null,payload,key,Buffer.from(envelope.signature,'base64')))throw new Error(i18nText("Release signature verification failed."));
    const data=JSON.parse(payload.toString('utf8'));version(data.version);
    if(!Number.isFinite(data.expiresAt)||!Number.isFinite(data.issuedAt)||data.issuedAt>now+300000||data.expiresAt<=now||data.expiresAt-data.issuedAt>31*86400000)throw new Error(i18nText("This release manifest is expired or invalid."));
    if(!newer(data.version,currentVersion))return null;
    const file=data.files?.[platform+'-'+arch];if(!file)return null;
    if(!/^[a-f0-9]{64}$/.test(file.sha256||'')||!Number.isSafeInteger(file.size)||file.size<1||file.size>1024**3)throw new Error(i18nText("Invalid installer size or hash."));
    const url=https(file.url),extension={win32:'.exe',darwin:'.dmg',linux:'.AppImage'}[platform];if(!extension||!new URL(url).pathname.endsWith(extension))throw new Error(i18nText("Invalid installer type for this platform."));
    return {version:data.version,url,size:file.size,sha256:file.sha256,extension,expiresAt:data.expiresAt};
}
class Updates{
    constructor({policy,currentVersion,root,platform=process.platform,arch=process.arch,packaged=false,portable=false,fetchImpl=fetch,backup,openInstaller}){Object.assign(this,{policy,currentVersion,root,platform,arch,packaged,portable,fetchImpl,backup,openInstaller});this.release=null;this.file=null;this.busy=false;this.controller=null;}
    status(){return {configured:Boolean(this.policy.manifestUrl&&this.policy.publicKey),installAllowed:Boolean(this.packaged&&!this.portable&&this.policy.installerSafety?.[this.platform]===true),
        currentVersion:this.currentVersion,availableVersion:this.release?.version||'',downloaded:Boolean(this.file),busy:this.busy};}
    async bounded(url,limit){const response=await this.fetchImpl(https(url),{redirect:'error',signal:AbortSignal.timeout(12000)});if(!response.ok)throw new Error(i18nText("Could not reach the update service."));
        const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>limit)throw new Error(i18nText("Update response is too large."));chunks.push(Buffer.from(chunk));}return Buffer.concat(chunks);}
    async check(){if(this.busy)throw new Error(i18nText("An update operation is running."));if(!this.status().configured)throw new Error(i18nText("Release publishing is not configured for this build."));this.busy=true;
        try{const next=verify(JSON.parse((await this.bounded(this.policy.manifestUrl,98304)).toString('utf8')),{...this,currentVersion:this.currentVersion,publicKey:this.policy.publicKey});
            if(next?.sha256!==this.release?.sha256)this.file=null;this.release=next;return this.status();}finally{this.busy=false;}}
    async download(){if(this.busy)throw new Error(i18nText("An update operation is running."));if(!this.release||this.release.expiresAt<=Date.now())throw new Error(i18nText("Check for a new release first."));this.busy=true;this.controller=new AbortController();
        const release=this.release,temp=path.join(this.root,crypto.randomUUID()+'.partial');let descriptor;
        const timer=setTimeout(()=>this.controller?.abort(),180000);
        try{fs.mkdirSync(this.root,{recursive:true,mode:0o700});descriptor=fs.openSync(temp,'wx',0o600);
            const response=await this.fetchImpl(release.url,{redirect:'error',signal:this.controller.signal});if(!response.ok)throw new Error(i18nText("Installer download failed."));
            let size=0;const hash=crypto.createHash('sha256');for await(const chunk of response.body){if(this.controller.signal.aborted)throw new Error(i18nText("Update download cancelled."));size+=chunk.length;if(size>release.size)throw new Error(i18nText("Installer size does not match its signed manifest."));hash.update(chunk);let offset=0;while(offset<chunk.length)offset+=fs.writeSync(descriptor,chunk,offset,chunk.length-offset);}
            fs.closeSync(descriptor);descriptor=null;if(size!==release.size||hash.digest('hex')!==release.sha256)throw new Error(i18nText("Installer hash verification failed."));
            const target=path.join(this.root,release.version+'-'+release.sha256.slice(0,12)+release.extension);fs.renameSync(temp,target);this.file=target;return this.status();
        }catch(error){if(descriptor!=null)fs.closeSync(descriptor);try{fs.unlinkSync(temp);}catch(_){}throw error;}
        finally{clearTimeout(timer);this.controller=null;this.busy=false;}}
    cancel(){this.controller?.abort();return true;}
    async install(){
        if(!this.status().installAllowed)throw new Error(i18nText("Installer safety acceptance is pending for this build. Automatic installation is disabled."));
        if(this.busy||!this.file||!this.release||this.release.expiresAt<=Date.now())throw new Error(i18nText("Check and download a verified installer first."));
        this.busy=true;try{
            const hash=crypto.createHash('sha256');let size=0;for await(const chunk of fs.createReadStream(this.file)){size+=chunk.length;hash.update(chunk);}
            if(size!==this.release.size||hash.digest('hex')!==this.release.sha256)throw new Error(i18nText("The downloaded installer changed. Download it again."));
            await this.backup();await this.openInstaller(this.file);return true;
        }finally{this.busy=false;}
    }
}
module.exports={Updates,verify,newer};
