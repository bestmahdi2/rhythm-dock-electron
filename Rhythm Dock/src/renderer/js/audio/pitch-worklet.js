'use strict';
// Two overlapping delay read-heads. Changing their read speed transposes audio;
// complementary windows hide each read-head's wrap while output time stays fixed.
class RhythmPitch extends AudioWorkletProcessor {
    static get parameterDescriptors(){return [{name:'semitones',defaultValue:0,minValue:-12,maxValue:12,automationRate:'k-rate'}];}
    constructor(){super();this.buffers=[new Float32Array(32768),new Float32Array(32768)];this.write=0;this.phase=.25;
        this.port.onmessage=event=>{if(event.data==='reset'){for(const buffer of this.buffers)buffer.fill(0);this.write=0;this.phase=.25;}};}
    process(inputs,outputs,parameters){
        const input=inputs[0]||[],output=outputs[0],semitones=parameters.semitones[0],ratio=2**(semitones/12),step=(1-ratio)/8192;
        for(let i=0;i<output[0].length;i++){
            const first=this.phase,second=(first+.5)%1,weight=Math.sin(Math.PI*first)**2;
            for(let channel=0;channel<output.length;channel++){
                const sample=input[channel]?.[i]??input[0]?.[i]??0,buffer=this.buffers[channel]||this.buffers[0];buffer[this.write]=sample;
                if(Math.abs(semitones)<.001){output[channel][i]=sample;continue;}
                const read=phase=>{const offset=(this.write-64-phase*8192+32768)%32768,index=Math.floor(offset),fraction=offset-index;
                    return buffer[index]*(1-fraction)+buffer[(index+1)%32768]*fraction;};
                output[channel][i]=read(first)*weight+read(second)*(1-weight);
            }
            this.write=(this.write+1)%32768;this.phase=(this.phase+step+1)%1;
        }
        return true;
    }
}
registerProcessor('rhythm-pitch',RhythmPitch);
