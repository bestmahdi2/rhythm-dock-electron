(function(root) {
    'use strict';
    const methods = {
        settings:['get','set'], library:['list','get'], sources:['open'],
        metadata:['read'], lyrics:['get','save'], transfer:['pickAudio','exportMetadata'],
        media:['setMetadata','setActions','setPosition']
    };
    class CapabilityError extends Error {
        constructor(capability) { super(`${capability} is not available in this edition yet.`); this.name='CapabilityError'; this.capability=capability; }
    }
    function validate(platform) {
        if (!platform || !['web','electron'].includes(platform.kind)) throw new Error('Invalid platform adapter.');
        for (const [service,names] of Object.entries(methods)) for (const name of names)
            if (typeof platform[service]?.[name] !== 'function') throw new Error(`Missing platform method: ${service}.${name}`);
        return platform;
    }
    const api={methods,CapabilityError,validate};
    if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RhythmPlatformContract=api;
})(globalThis);
