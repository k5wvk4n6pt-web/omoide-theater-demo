export const MAX_CLIP_VOLUME=300;
export const MAX_NORMALIZED_CLIP_VOLUME=3000;
export const MAX_LOCKED_CLIP_VOLUME=20000;
// Automatic matching retains its previous limit; extra gain is a per-clip manual choice.
const MAX_AUTO_NORMALIZED_CLIP_VOLUME=1200;

export function clipGainValue(volume:unknown):number {
 return typeof volume==='number'&&Number.isFinite(volume)?Math.max(0,Math.min(MAX_LOCKED_CLIP_VOLUME,volume))/100:1;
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
