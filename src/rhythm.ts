import {loadSong,type Song} from './musicCuts';

export const rhythmFadeSeconds=0.36;

type Accent={time:number;strength:number};
type Rhythm={length:number;accents:Accent[]};
type Track={start:number;offset:number;rhythm?:Rhythm;period?:number};

export async function analyzeSong(song:Song):Promise<Rhythm>{
 const context=new OfflineAudioContext(1,1,22050);
 const buffer=await loadSong(context,song.url,song.cuts);
 const samples=buffer.getChannelData(0);
 const hop=Math.round(buffer.sampleRate*0.01);
 const attacks:number[]=[];
 let bass=0,previous=0;
 // Track sudden increases in both bass and full-band energy in 10 ms windows.
 for(let start=0;start<samples.length;start+=hop){
  let energy=0;
  for(let i=start;i<Math.min(samples.length,start+hop);i++){
   bass+=0.05*(samples[i]-bass);
   energy+=samples[i]*samples[i]+3*bass*bass;
  }
  const level=Math.log1p(energy*30);
  attacks.push(Math.max(0,level-previous));
  previous=level;
 }
 const accents:Accent[]=[];
 for(let i=0;i<attacks.length;i++){
  if(attacks[i]<0.15)continue;
  const nearby=attacks.slice(Math.max(0,i-8),i+9);
  if(attacks[i]<Math.max(...nearby))continue;
  const mean=nearby.reduce((sum,n)=>sum+n,0)/nearby.length;
  if(attacks[i]>mean*2)accents.push({time:i*hop/buffer.sampleRate,strength:attacks[i]});
 }
 // Prefer repeated beats over isolated syllables or a single loud hit.
 const peaks=new Float32Array(attacks.length);
 for(const accent of accents){
  const frame=Math.round(accent.time*buffer.sampleRate/hop);
  for(let delta=-3;delta<=3;delta++){
   const i=frame+delta;
   if(i>=0&&i<peaks.length)peaks[i]=Math.min(1,accent.strength)*(1-Math.abs(delta)/5);
  }
 }
 for(const accent of accents){
  const frame=Math.round(accent.time*buffer.sampleRate/hop);
  let support=0;
  for(let period=32;period<=85;period++){
   let hits=0;
   for(let beat=1;beat<=4;beat++){
    hits+=(peaks[frame-period*beat]??0)+(peaks[frame+period*beat]??0);
   }
   support=Math.max(support,hits);
  }
  accent.strength=Math.sqrt(accent.strength)*(1+support*support/8);
 }
 return {length:buffer.duration,accents};
}

function nearestAccent(time:number,tracks:Track[],windowSize:number){
 let best:number|undefined,score=0;
 function consider(at:number,strength:number){
  const distance=Math.abs(at-time);
  const weight=strength/(1+distance*4);
  if(distance<=windowSize&&weight>score){
   best=at;
   score=weight;
  }
 }
 tracks.forEach(({start,offset,rhythm,period},index)=>{
  const end=tracks[index+1]?.start??Infinity;
  if(start>time+windowSize||end<time-windowSize)return;
  consider(start,100);
  if(period){
   consider(start+Math.max(0,Math.round((time-start)/period))*period,1);
  }
  if(!rhythm)return;
  const origin=start-offset;
  for(const accent of rhythm.accents){
   const first=origin+accent.time;
   const at=first+Math.round((time-first)/rhythm.length)*rhythm.length;
   if(at>=start&&at<end)consider(at,accent.strength);
  }
 });
 return best;
}

export function alignPhotos(durations:number[],starts:number[],tracks:Track[],fixed:Set<number>,midpoints:number[]){
 const result=[...durations];
 for(let i=1;i<durations.length;i++){
  if(fixed.has(i))continue;
  const radius=Math.min(0.55,durations[i-1]*0.2,durations[i]*0.2);
  const midpoint=midpoints[i-1];
  const beat=nearestAccent(starts[i]+midpoint,tracks,radius);
  if(beat===undefined)continue;
  const target=beat-midpoint;
  const shift=Math.round((target-starts[i])*1000)/1000;
  result[i-1]+=shift;
  result[i]-=shift;
 }
 return result;
}
