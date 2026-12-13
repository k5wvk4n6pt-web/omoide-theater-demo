export type Cut = {start:number; end:number; fade:number};
export type Song = {name:string; url:string; seconds:number; cuts?:Cut[]};

export function readCuts(value:unknown, seconds:number):Cut[]{
 if(!Array.isArray(value)) return [];
 const cuts:Cut[]=[];
 for(const item of value){
  if(!item) continue;
  const {start,end,fade}=item;
  if(![start,end,fade].every(Number.isFinite) || start<0 || end<=start || end>seconds || fade<0 || fade>2) continue;
  if(cuts.some(c=>start<c.end && end>c.start)) continue;
  if(remaining(seconds,[...cuts,item])>=0.1) cuts.push({start,end,fade});
 }
 return cuts;
}

export function remaining(seconds:number,cuts:Cut[]=[]){
 return Math.round(cuts.reduce((length,c)=>length-c.end+c.start,seconds)*1000)/1000;
}

export async function loadSong(ctx:BaseAudioContext,url:string,cuts:Cut[]=[]){
 const response=await fetch(url);
 if(!response.ok) throw Error('BGMを読み込めませんでした');
 const input=await ctx.decodeAudioData(await response.arrayBuffer());
 if(!cuts.length) return input;
 const rate=input.sampleRate;
 const frame=(time:number)=>Math.min(input.length,Math.round(time*rate));
 const sorted=[...cuts].sort((a,b)=>a.start-b.start);
 const length=sorted.reduce((n,c)=>n-frame(c.end)+frame(c.start),input.length);
 if(length<=0) throw Error('カット範囲を確認してください');
 const output=ctx.createBuffer(input.numberOfChannels,length,rate);
 let from=0,write=0,fadeIn=0;
 for(const cut of [...sorted,{start:input.duration,end:input.duration,fade:0}]){
  const to=frame(cut.start);
  const count=to-from;
  const up=Math.min(fadeIn,Math.floor(count/2));
  const down=Math.min(frame(cut.fade),Math.floor(count/2));
  for(let channel=0;channel<input.numberOfChannels;channel++){
   const samples=output.getChannelData(channel);
   samples.set(input.getChannelData(channel).subarray(from,to),write);
   for(let i=0;i<up;i++) samples[write+i]*=i/up;
   for(let i=0;i<down;i++) samples[write+count-i-1]*=i/down;
  }
  write+=count;
  from=frame(cut.end);
  fadeIn=frame(cut.fade);
 }
 return output;
}
