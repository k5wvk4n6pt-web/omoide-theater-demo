export const MAX_CLIP_VOLUME=300;
export const MAX_NORMALIZED_CLIP_VOLUME=3000;
export const MAX_LOCKED_CLIP_VOLUME=20000;
// Automatic matching retains its previous limit; extra gain is a per-clip manual choice.
const MAX_AUTO_NORMALIZED_CLIP_VOLUME=1200;

export function clipGainValue(volume:unknown):number {
 return typeof volume==='number'&&Number.isFinite(volume)?Math.max(0,Math.min(MAX_LOCKED_CLIP_VOLUME,volume))/100:1;
}

export type AudioGainRange={start:number;end:number;volume:number};

export function validAudioGainRange(value:unknown):AudioGainRange|undefined {
 if(!value||typeof value!=='object')return;
 const {start,end,volume}=value as AudioGainRange;
 if(![start,end,volume].every(Number.isFinite)||start<0||end<=start)return;
 return {start,end,volume:Math.max(0,Math.min(MAX_LOCKED_CLIP_VOLUME,volume))};
}
export function hasAudibleClipAudio(base:number,range?:AudioGainRange){
 return base>0||!!range&&range.volume>0;
}
export function clipOutputGain(percent:unknown):number{
 return typeof percent==='number'&&Number.isFinite(percent)?Math.max(0,Math.min(100,percent))/100:1;
}
export function needsAdjustedClipAudio(base:number,normalized:boolean,range?:AudioGainRange,output=1){
 return hasAudibleClipAudio(base,range)&&(normalized||!!range||base!==1||output!==1);
}
export function scheduleClipGain(param:AudioParam,base:number,range:AudioGainRange|undefined,sourceTime:number,now:number){
 param.cancelScheduledValues(now);
 const inside=range&&sourceTime>=range.start&&sourceTime<range.end;
 param.setValueAtTime(inside?clipGainValue(range.volume):base,now);
 if(!range||sourceTime>=range.end)return;
 if(sourceTime<range.start)param.setTargetAtTime(clipGainValue(range.volume),now+range.start-sourceTime,.005);
 param.setTargetAtTime(base,now+range.end-sourceTime,.005);
}

export type VoiceVolumeResult={volume:number;limited:boolean};

// Voice-band, silence-gated loudness estimate. Ignore isolated peaks when
// calculating the gain; a separate compressor/limiter controls those peaks.
export function normalizedClipVolume(
 audio: Pick<AudioBuffer,'sampleRate'|'length'|'numberOfChannels'|'getChannelData'>,
 trimStart:number,duration:number,
):VoiceVolumeResult|null {
 const rate=audio.sampleRate;
 const start=Math.max(0,Math.floor(trimStart*rate));
 const end=Math.min(audio.length,Math.ceil((trimStart+duration)*rate));
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!audio.numberOfChannels)return null;
 const channels=Array.from({length:audio.numberOfChannels},(_,index)=>audio.getChannelData(index));
 const windowSize=Math.max(1,Math.round(rate*.1));
 const windows:number[]=[];
 // Suppress rumble and very high-frequency noise in the measurement only.
 const lowFactor=1-Math.exp(-2*Math.PI*150/rate);
 const highFactor=1-Math.exp(-2*Math.PI*3800/rate);
 const low=new Float64Array(channels.length);
 const high=new Float64Array(channels.length);
 for(let from=start;from<end;from+=windowSize){
  const until=Math.min(end,from+windowSize);
  const count=until-from;
  let energy=0;
  for(let c=0;c<channels.length;c++){
   const channel=channels[c];let a=low[c],b=high[c],squares=0;
   for(let i=from;i<until;i++){
    const x=channel[i];a+=lowFactor*(x-a);b+=highFactor*(x-a-b);squares+=b*b;
   }
   low[c]=a;high[c]=b;
   energy+=squares/count;
  }
  windows.push(Math.sqrt(energy/channels.length));
 }
 const sorted=windows.filter(x=>Number.isFinite(x)&&x>=.0018).sort((a,b)=>a-b);
 if(!sorted.length)return null;
 const reference=sorted[Math.floor((sorted.length-1)*.85)];
 const active=sorted.filter(x=>x>=Math.max(.0018,reference*.1));
 if(!active.length)return null;
 const level=active[Math.floor((active.length-1)*.55)];
 const desired=.13/level;
 const max=MAX_AUTO_NORMALIZED_CLIP_VOLUME/100;
 return {volume:Math.max(1,Math.min(MAX_AUTO_NORMALIZED_CLIP_VOLUME,Math.round(desired*100))),limited:desired>max};
}

// Shared by the preview and final video export. This controls momentary
// peaks independently of the static voice-level gain.
export function createVoiceDynamics(context:BaseAudioContext){
 const compressor=context.createDynamicsCompressor();
 compressor.threshold.value=-15;
 compressor.knee.value=14;
 compressor.ratio.value=6;
 compressor.attack.value=.003;
 compressor.release.value=.12;
 const limiter=context.createWaveShaper();
 const curve=new Float32Array(2049);
 for(let i=0;i<curve.length;i++){
  const x=2*i/(curve.length-1)-1;
  const level=Math.abs(x);
  const limited=level<=.55?level:.55+.36*(1-Math.exp(-(level-.55)/.36));
  curve[i]=Math.sign(x)*limited;
 }
 limiter.curve=curve;
 limiter.oversample='2x';
 compressor.connect(limiter);
 return {compressor,limiter};
}

// Measure the same gain and peak protection as playback, without changing the clip.
export async function measureClipVolumeChange(audio:AudioBuffer,start:number,duration:number,gainValue:number,normalized:boolean,range?:AudioGainRange,outputLevel=1){
 const seconds=Math.min(30,duration,audio.duration-start);
 if(!Number.isFinite(seconds)||seconds<=0)throw Error('No audio range');
 const rate=audio.sampleRate;
 const channels=Math.min(2,audio.numberOfChannels);
 const offline=new OfflineAudioContext(channels,Math.max(1,Math.floor(seconds*rate)),rate);
 const source=offline.createBufferSource();source.buffer=audio;
 const gain=offline.createGain();scheduleClipGain(gain.gain,gainValue,range,start,0);source.connect(gain);
 const outputGain=offline.createGain();outputGain.gain.value=outputLevel;outputGain.connect(offline.destination);
 if(normalized||range){const dynamics=createVoiceDynamics(offline);gain.connect(dynamics.compressor);dynamics.limiter.connect(outputGain);}
 else gain.connect(outputGain);
 source.start(0,start,seconds);
 const output=await offline.startRendering();
 function db(buffer:AudioBuffer,offset:number,length:number){
  const first=Math.max(0,Math.floor(offset*buffer.sampleRate));
  const last=Math.min(buffer.length,first+Math.floor(length*buffer.sampleRate));
  let energy=0,count=0;
  for(let c=0;c<Math.min(channels,buffer.numberOfChannels);c++){
   const samples=buffer.getChannelData(c);
   for(let i=first;i<last;i++){energy+=samples[i]*samples[i];count++;}
  }
  return 20*Math.log10(Math.max(0.000001,Math.sqrt(energy/Math.max(1,count))));
 }
 const original=db(audio,start,seconds),adjusted=db(output,0,seconds);
 return {original,adjusted,delta:adjusted-original};
}

export const MAX_BGM_VOLUME=300;
export function readBgmVolume(value:unknown,fallback=100):number{
 return typeof value==='number'&&Number.isFinite(value)?Math.min(MAX_BGM_VOLUME,Math.max(0,value)):fallback;
}
export function bgmGainValue(percent:number):number{
 return readBgmVolume(percent)/100;
}
// The overall and track controls multiply, but their combined boost stays <= 300%.
export function bgmTrackGainValue(percent:number,overall:number):number{
 const master=bgmGainValue(overall);
 return Math.min(bgmGainValue(percent),master>0?MAX_BGM_VOLUME/100/master:MAX_BGM_VOLUME/100);
}
export function createBgmDynamics(context:BaseAudioContext){
 const compressor=context.createDynamicsCompressor();
 compressor.threshold.value=-3;
 compressor.knee.value=3;
 compressor.ratio.value=20;
 compressor.attack.value=.003;
 compressor.release.value=.12;
 // A gentle peak ceiling is a final safeguard, independent of voice processing.
 const limiter=context.createWaveShaper();
 const curve=new Float32Array(4097);
 for(let i=0;i<curve.length;i++){
  const x=2*i/(curve.length-1)-1;
  const a=Math.abs(x);
  curve[i]=Math.sign(x)*(a<=.88?a:.88+.09*(1-Math.exp(-(a-.88)/.09)));
 }
 limiter.curve=curve;
 limiter.oversample='2x';
 compressor.connect(limiter);
 return {compressor,limiter};
}
