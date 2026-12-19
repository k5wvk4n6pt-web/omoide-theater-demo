export const MAX_CLIP_VOLUME=300;

export function clipGainValue(volume:unknown):number {
 return typeof volume==='number'&&Number.isFinite(volume)?Math.max(0,Math.min(MAX_CLIP_VOLUME,volume))/100:1;
}

export type VoiceVolumeResult={volume:number;limited:boolean};

// Estimate active audio level using 100 ms windows, rejecting silence and
// very quiet passages. Check the full sample peak separately for headroom.
// The result is an absolute slider value, not a multiplier of a previous edit.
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
 let peak=0;
 for(let from=start;from<end;from+=windowSize){
  const until=Math.min(end,from+windowSize);
  const count=until-from;
  let energy=0;
  for(const channel of channels){
   let sum=0,squares=0;
   for(let i=from;i<until;i++){
    const x=channel[i];
    peak=Math.max(peak,Math.abs(x));
    sum+=x;squares+=x*x;
   }
   // Remove DC offset: it is not audible speech.
   energy+=Math.max(0,squares/count-(sum/count)**2);
  }
  windows.push(Math.sqrt(energy/channels.length));
 }
 const sorted=windows.filter(x=>Number.isFinite(x)&&x>=.003).sort((a,b)=>a-b);
 if(!sorted.length||!Number.isFinite(peak)||peak<=0)return null;
 const reference=sorted[Math.floor((sorted.length-1)*.9)];
 const active=sorted.filter(x=>x>=Math.max(.003,reference*.18));
 if(!active.length)return null;
 const level=active[Math.floor((active.length-1)*.7)];
 const desired=.12/level;
 const safe=Math.min(MAX_CLIP_VOLUME/100,.85/peak);
 const volume=Math.max(1,Math.min(MAX_CLIP_VOLUME,Math.floor(Math.min(desired,safe)*100)));
 return {volume,limited:desired>safe+.01};
}
