import {loadSong,type Song} from './musicCuts';
import {readSwitchDelay} from './musicSwitchFade';

export type BeatCount=1|4|8|16;
export function readBeatCount(value:unknown):BeatCount{
 return value===1||value===4||value===16?value:8;
}
export const fadeLength=(beats:BeatCount)=>beats===1?0.16:0.36;

export function sceneFadeSeconds(duration:number,rhythmFade?:number){
 return Math.min(rhythmFade??0.85,duration*0.6);
}

type Accent={time:number;strength:number};
type Rhythm={length:number;period:number;downbeat:number};
type Track={start:number;page?:number;offset:number;rhythm?:Rhythm;beats?:BeatCount|null;shift?:number;startDelay?:number};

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
 // Score repeated onsets over eight beats. Refine the winning lag below
 // the 10 ms analysis resolution to avoid cumulative drift on long songs.
 const scores=new Map<number,number>();
 let best=0,lag=0;
 for(let step=30;step<=100;step+=0.25){
  let score=0;
  for(const accent of accents){
   const frame=Math.round(accent.time*buffer.sampleRate/hop);
   for(let n=1;n<=8;n++)score+=(peaks[frame+Math.round(n*step)]??0)*Math.sqrt(accent.strength)/n;
  }
  scores.set(step,score);
  if(score>best*1.08){best=score;lag=step}
 }
 if(!lag||accents.length<3)throw new Error('拍を検出できませんでした');
 // Fast subdivisions can outscore the main pulse. Prefer a slower
 // pulse only if it also has strong support across the recording.
 const doubleLag=lag*2;
 if(lag*hop/buffer.sampleRate<0.36&&(scores.get(doubleLag)??0)>=best*0.75){
  lag=doubleLag;
 }
 const rough=lag*hop/buffer.sampleRate;
 let period=rough,downbeat=0,confidence=-1;
 // Project onsets onto candidate beat grids. Their circular mean gives
 // the beat phase, even when the file starts with silence.
 for(let delta=-100;delta<=100;delta++){
  const candidate=rough+delta*0.0001;
  let x=0,y=0;
  for(const accent of accents){
   const angle=2*Math.PI*accent.time/candidate;
   x+=Math.cos(angle)*accent.strength;
   y+=Math.sin(angle)*accent.strength;
  }
  const magnitude=Math.hypot(x,y);
  if(magnitude>confidence){
   confidence=magnitude;
   period=candidate;
   downbeat=Math.atan2(y,x)*period/(2*Math.PI);
  }
 }
 // Choose the strongest recurring position in a four-beat bar.
 const weights=[0,0,0,0];
 for(const accent of accents){
  const beat=Math.round((accent.time-downbeat)/period);
  if(Math.abs(accent.time-downbeat-beat*period)<period*0.2)weights[beat%4]+=accent.strength;
 }
 const strongest=Math.max(...weights);
 const firstBeat=Math.round((accents[0].time-downbeat)/period);
 const barStart=weights[firstBeat%4]>=strongest*0.95?firstBeat%4:weights.indexOf(strongest);
 return {length:buffer.duration,period,downbeat:downbeat+barStart*period};
}

type Scene={duration:number;rhythmDuration?:number;durationOverride?:number;lead:number;fixed:boolean;midpoint:number};

export function alignPhotos(opening:number,videoOpening:boolean,scenes:Scene[],tracks:Track[],beats:BeatCount,defaultEnabled=true){
 const timed=tracks.filter(track=>track.page===undefined).sort((a,b)=>a.start-b.start);
 const anchored=new Map(tracks.filter(track=>track.page!==undefined).map(track=>[track.page,track]));
 let track:Track|undefined;
 let next=0;
 function advance(time:number){
  while(next<timed.length&&timed[next].start<=time)track=timed[next++];
 }
 function trackBeats(track:Track|undefined){return track?(track.beats===undefined?beats:track.beats):defaultEnabled?beats:null;}
 function midpoint(scene:Scene|undefined,count:BeatCount|null){return scene?.midpoint&&count?fadeLength(count)/2:0;}
 function boundary(track:Track,time:number,nearest:boolean,countBeats:BeatCount){
  if(!track.rhythm)return;
  const {period,downbeat,length}=track.rhythm;
  // Start on a bar line, then allow two or four full bars per photo.
  const spacing=period*Math.min(countBeats,4);
  const delay=readSwitchDelay(track);
  if(delay>0)time=Math.max(time,track.start+delay);
  const origin=track.start+delay-track.offset;
  const loop=length===Infinity?0:Math.floor((time-origin)/length)*length;
  // Shift the photo beat grid, not the track's actual playback start.
  const shift=typeof track.shift==='number'&&Number.isFinite(track.shift)?Math.max(-2,Math.min(2,track.shift)):0;
  const first=origin+loop+downbeat+period*shift;
  const count=(time-first)/spacing;
  const index=nearest?Math.round(count):Math.round(count)+Math.max(1,countBeats/4);
  return first+index*spacing;
 }
 let intro=opening;
 advance(opening);
 const openingBeats=trackBeats(track);
 if(track&&openingBeats&&opening>0&&!videoOpening&&scenes.length&&!scenes[0].fixed&&!anchored.has(0)){
  const half=midpoint(scenes[0],openingBeats);
  const beat=boundary(track,opening+half,true,openingBeats);
  if(beat!==undefined&&beat-half>=Math.max(0.5,track.start)&&beat-half<(timed[next]?.start??Infinity)){
   intro=beat-half;
  }
 }
 let time=intro;
 const rhythmBeats:(BeatCount|null)[]=[];
 const computed=scenes.map((scene,index)=>{
  advance(time);
  const change=anchored.get(index);
  if(change)track={...change,start:time};
  const count=trackBeats(track);
  rhythmBeats.push(scene.fixed?null:count);
  let duration=!scene.fixed&&count?(scene.rhythmDuration??scene.duration):scene.duration;
  if(!scene.fixed&&typeof scene.durationOverride==='number'&&Number.isFinite(scene.durationOverride)){
   duration=Math.max(.5,Math.min(30,scene.durationOverride));
  }else if(!scene.fixed){
   const nextMidpoint=anchored.has(index+1)?0:midpoint(scenes[index+1],count);
   const beat=track&&count?boundary(track,time+midpoint(scene,count),false,count):undefined;
   const switchTime=timed[next]?.start??Infinity;
   if(beat!==undefined&&track?.rhythm&&count){
    const minimum=Math.max(0.14,track.rhythm.period*count*0.5);
    // Avoid flashing a photo briefly just before a timed music change.
    const end=switchTime-time>=minimum?Math.min(beat-nextMidpoint,switchTime):beat-nextMidpoint;
    duration=end-time;
    if(duration<0.14)duration+=track.rhythm.period*count;
   }else if(switchTime-time>=0.14)duration=Math.min(duration,switchTime-time);
  }
  time+=duration+scene.lead;
  return duration;
 });
 return {intro,computed,rhythmBeats};
}
