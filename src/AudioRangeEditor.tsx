import {useEffect,useMemo,useRef,useState} from 'react';
import type {PointerEvent} from 'react';
import {clipGainValue,createVoiceDynamics,MAX_LOCKED_CLIP_VOLUME,validAudioGainRange,type AudioGainRange} from './audioVolume';
import {decodeVideoAudio} from './mixVideoAudio';

type Props={url:string;trimStart:number;duration:number;volume:number;range?:AudioGainRange;disabled:boolean;onChange:(range:AudioGainRange|undefined)=>void;onOutsideOriginal:()=>void};

export function AudioRangeEditor({url,trimStart,duration,volume,range,disabled,onChange,onOutsideOriginal}:Props){
 const [open,setOpen]=useState(false);
 const [audio,setAudio]=useState<AudioBuffer|null>(null);
 const [notice,setNotice]=useState('');
 const [draft,setDraft]=useState<AudioGainRange|null>(null);
 const [listening,setListening]=useState(false);
 const player=useRef<AudioContext|null>(null);
 const anchor=useRef<number|null>(null);
 const end=trimStart+duration;
 const gap=Math.min(.05,duration);
 const clamp=(x:number)=>Math.max(trimStart,Math.min(end,x));
 const saved=validAudioGainRange(range);
 const active=saved&&saved.end>trimStart&&saved.start<end?saved:undefined;
 const selection=draft??(active?{start:clamp(active.start),end:clamp(active.end),volume:active.volume}:undefined);
 useEffect(()=>{
  if(!open)return;
  let live=true;
  let ctx:AudioContext|undefined;
  setAudio(null);setNotice('音声の波形を読み込み中…');
  (async()=>{
   try{ctx=new AudioContext();const blob=await (await fetch(url)).blob();const buffer=await decodeVideoAudio(ctx,blob);if(live){setAudio(buffer);setNotice('');}}
   catch{if(live)setNotice('音声の波形を読み込めませんでした。');}
   finally{if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});}
  })();
  return()=>{live=false;};
 },[open,url]);
 function stop(){
  const ctx=player.current;player.current=null;
  if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});
  setListening(false);
 }
 useEffect(()=>{if(disabled||!open)stop();},[disabled,open]);
 useEffect(()=>()=>{const ctx=player.current;player.current=null;if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});},[url]);
 const bars=useMemo(()=>{
  if(!audio)return [];
  const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
  const count=180;
  const out=Array.from({length:count},(_,i)=>{
   const start=Math.max(0,Math.floor((trimStart+duration*i/count)*audio.sampleRate));
   const end=Math.min(audio.length,Math.ceil((trimStart+duration*(i+1)/count)*audio.sampleRate));
   let peak=0;
   for(const data of channels)for(let j=start;j<end;j++)peak=Math.max(peak,Math.abs(data[j]));
   return peak;
  });
  const peak=Math.max(.000001,...out);
  return out.map(p=>Math.max(.025,p/peak));
 },[audio,trimStart,duration]);
 function point(e:PointerEvent<HTMLDivElement>){
  const r=e.currentTarget.getBoundingClientRect();
  return clamp(trimStart+Math.round((e.clientX-r.left)/Math.max(1,r.width)*duration*100)/100);
 }
 function make(a:number,b:number):AudioGainRange{
  const start=Math.min(clamp(Math.min(a,b)),end-gap);
  return {start,end:Math.max(start+gap,clamp(Math.max(a,b))),volume:selection?.volume??volume};
 }
 function begin(e:PointerEvent<HTMLDivElement>){
  if(disabled||!audio||duration<=0)return;
  stop();e.currentTarget.setPointerCapture(e.pointerId);
  anchor.current=point(e);const r=make(anchor.current,anchor.current);setDraft(r);
 }
 function move(e:PointerEvent<HTMLDivElement>){
  if(anchor.current===null)return;
  const r=make(anchor.current,point(e));setDraft(r);
 }
 function finish(e:PointerEvent<HTMLDivElement>){
  if(anchor.current===null)return;
  const r=make(anchor.current,point(e));anchor.current=null;setDraft(null);onChange(r);
 }
 function change(r:AudioGainRange|undefined){stop();onChange(r);}
 async function listen(adjusted:boolean){
  if(!audio||!selection||disabled)return;
  stop();
  let ctx:AudioContext|undefined;
  try{
   ctx=new AudioContext();player.current=ctx;setListening(true);
   await ctx.resume();
   if(player.current!==ctx)return;
   const source=ctx.createBufferSource();source.buffer=audio;
   const gain=ctx.createGain();gain.gain.value=adjusted?clipGainValue(selection.volume):1;source.connect(gain);
   if(adjusted){const dynamics=createVoiceDynamics(ctx);gain.connect(dynamics.compressor);dynamics.limiter.connect(ctx.destination);}
   else gain.connect(ctx.destination);
   source.onended=()=>{if(player.current===ctx)stop();};
   const length=Math.min(selection.end,audio.duration)-selection.start;
   if(length<=0)throw Error('No audio');
   source.start(0,selection.start,length);
  }catch{if(player.current===ctx)stop();setNotice('選択区間を再生できませんでした。');}
 }
 const relative=(n:number)=>Math.max(0,n-trimStart).toFixed(2);
 const percent=(n:number)=>duration>0?100*(n-trimStart)/duration:0;
 return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)} style={{marginTop:12,border:'1px solid #e7d5e0',borderRadius:14,padding:12,background:'#fff'}}>
  <summary style={{fontWeight:700,color:'#8b3559',cursor:'pointer'}}>音声の波形・区間ごとの音量{saved?'（設定済み）':''}</summary>
  <p className="note">声が入っている部分を波形上で指でなぞって選択します。波形には元の雑音も含まれます。</p>
  {notice&&<p className="note" role="status">{notice}</p>}
  {audio&&<><div role="img" aria-label="元の音声波形。ドラッグして音量調整する時間を選択" onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={()=>{anchor.current=null;setDraft(null);}} style={{position:'relative',height:106,background:'#f3eef3',overflow:'hidden',borderRadius:8,touchAction:'none',userSelect:'none',cursor:'crosshair',display:'flex',alignItems:'center',gap:1,padding:'0 1px'}}>
   {bars.map((bar,i)=><span key={i} style={{flex:1,minWidth:0,height:(bar*92)+'%',background:'#756279',borderRadius:1,pointerEvents:'none'}}/>)}
   {selection&&<div style={{position:'absolute',top:0,bottom:0,left:percent(selection.start)+'%',width:(percent(selection.end)-percent(selection.start))+'%',background:'#e79cc34d',borderLeft:'2px solid #9b4875',borderRight:'2px solid #9b4875',pointerEvents:'none'}}/>}
  </div><div style={{display:'flex',justifyContent:'space-between',fontSize:12}}><span>0.00秒</span><span>{(duration/2).toFixed(2)}秒</span><span>{duration.toFixed(2)}秒</span></div>
  {!selection&&<button type="button" disabled={disabled} onClick={()=>change(make(trimStart,end))}>時間指定で選択する</button>}
  {selection&&<>
   <label>開始：{relative(selection.start)}秒<input type="range" min={trimStart} max={Math.max(trimStart,selection.end-gap)} step=".01" value={selection.start} disabled={disabled} onChange={e=>change({...selection,start:Math.min(selection.end-gap,Number(e.currentTarget.value))})}/></label>
   <label>終了：{relative(selection.end)}秒<input type="range" min={Math.min(end,selection.start+gap)} max={end} step=".01" value={selection.end} disabled={disabled} onChange={e=>change({...selection,end:Math.max(selection.start+gap,Number(e.currentTarget.value))})}/></label>
   <label>選択区間の音量：{Math.round(selection.volume)}%<input type="range" min="0" max={MAX_LOCKED_CLIP_VOLUME} step="1" value={selection.volume} disabled={disabled} onChange={e=>change({...selection,volume:Number(e.currentTarget.value)})}/></label>
   <label>音量を数値で指定（%）<input type="number" min="0" max={MAX_LOCKED_CLIP_VOLUME} step="1" value={Math.round(selection.volume)} disabled={disabled} onChange={e=>change({...selection,volume:Math.max(0,Math.min(MAX_LOCKED_CLIP_VOLUME,Number(e.currentTarget.value)))})}/></label>
   <div className="actions"><button type="button" disabled={disabled} onClick={()=>void listen(false)}>元の音を聴く</button><button type="button" disabled={disabled} onClick={()=>void listen(true)}>調整後を聴く</button>{listening&&<button type="button" onClick={stop}>停止</button>}</div>
   <p className="note">区間外の音量：{Math.round(volume)}%。上の通常の音量スライダーで調整できます。</p>
   <div className="actions"><button type="button" disabled={disabled} onClick={()=>{stop();onOutsideOriginal();}}>区間外を100%に戻す</button><button type="button" disabled={disabled} onClick={()=>change(undefined)}>選択を解除</button></div>
  </>}</>}
 </details>;
}
