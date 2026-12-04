(function(root){
'use strict';
function validate(state) {
    if(!state || !Array.isArray(state.bands) || state.bands.length>16) throw new Error('Use at most 16 equalizer bands.');
    const preamp=Number(state.preamp || 0);
    if(!Number.isFinite(preamp)||preamp>0||preamp< -36) throw new Error('Preamp must be between −36 and 0 dB.');
    const bands=state.bands.map(b=>{
        const frequency=Number(b.frequency),gain=Number(b.gain),q=Number(b.q);
        if(!['peaking','lowshelf','highshelf'].includes(b.type)||!Number.isFinite(frequency)||frequency<10||frequency>22000||
            !Number.isFinite(gain)||Math.abs(gain)>24||!Number.isFinite(q)||q<0.1||q>20)throw new Error('A band has invalid frequency, gain or Q.');
        return {type:b.type,frequency,gain,q};
    });return {preamp,bands,enabled:Boolean(state.enabled)};
}
function autoEQ(text) {
    const bands=[];let preamp=0;
    for(const line of String(text).split(/\r?\n/)) {
        const p=/^Preamp:\s*([+-]?[\d.]+)\s*dB/i.exec(line.trim());if(p){preamp=Number(p[1]);continue;}
        const b=/^Filter\s+\d+:\s+ON\s+(PK|LSC?|HSC?)\s+Fc\s+([\d.]+)\s+Hz\s+Gain\s+([+-]?[\d.]+)\s+dB\s+Q\s+([\d.]+)/i.exec(line.trim());
        if(b)bands.push({type:b[1]==='PK'?'peaking':b[1].startsWith('LS')?'lowshelf':'highshelf',frequency:Number(b[2]),gain:Number(b[3]),q:Number(b[4])});
        else if(/^Filter\s+\d+:\s+ON/i.test(line.trim()))throw new Error('This AutoEQ profile uses an unsupported filter.');
    }
    if(!bands.length)throw new Error('Paste an AutoEQ parametric profile with enabled filters.');
    return validate({preamp,bands,enabled:true});
}
class Parametric {
    constructor(engine,graphic){this.engine=engine;this.graphic=graphic;this.nodes=[];this.state={enabled:false,preamp:0,bands:[]};}
    filterFor(ctx, band) {
        const node = ctx.createBiquadFilter();
        node.type = band.type;
        node.frequency.value = Math.min(band.frequency, ctx.sampleRate / 2 - 1);
        node.gain.value = band.gain;
        node.Q.value = band.q;
        return node;
    }

    apply(value) {
        const state = validate(value);
        const previous = this.nodes;
        if (state.enabled) {
            this.engine._ensureGraph();
            const ctx = this.engine.ctx;
            const preamp = ctx.createGain();
            preamp.gain.value = 10 ** (state.preamp / 20);
            const nodes = [preamp, ...state.bands.map(band => this.filterFor(ctx, band))];
            this.graphic.setEnabled(false);
            this.engine.setInsertChain(nodes);
            this.nodes = nodes;
        } else {
            if (previous.length && this.engine.insertChain[0] === previous[0]) this.engine.setInsertChain([]);
            this.nodes = [];
        }
        previous.forEach(node => node.disconnect());
        this.state = state;
    }

    response(frequencies, value = this.state) {
        const state = validate(value);
        this.engine._ensureGraph();
        const ctx = this.engine.ctx;
        const values = new Float32Array(frequencies.length).fill(10 ** (state.preamp / 20));
        const magnitude = new Float32Array(values.length);
        const phase = new Float32Array(values.length);
        for (const band of state.bands) {
            this.filterFor(ctx, band).getFrequencyResponse(frequencies, magnitude, phase);
            for (let i = 0; i < values.length; i++) values[i] *= magnitude[i];
        }
        return values;
    }
}
const api={validate,autoEQ,Parametric};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RhythmParametric=api;
})(typeof window!=='undefined'?window:globalThis);
