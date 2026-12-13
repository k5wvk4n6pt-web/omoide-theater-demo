import {useState,useRef} from 'react';
import {remaining,type Song,type Cut} from './musicCuts';

type Props={
 song:Song;
 change:(cuts:Cut[])=>void;
 listen:(cuts:Cut[],join?:number)=>void;
 stop:()=>void;
 playing:boolean;
};

function clock(seconds:number){
 const ticks=Math.round(seconds*10);
 return Math.floor(ticks/600)+':'+String(Math.floor(ticks/10)%60).padStart(2,'0')+'.'+ticks%10;
}

export function MusicCuts({song,change,listen,stop,playing}:Props){
 const {seconds,cuts=[]}=song;
 const [start,setStart]=useState(Math.floor(seconds*3)/10);
 const [end,setEnd]=useState(Math.ceil(seconds*6)/10);
 const [fade,setFade]=useState(0.1);
 const next={start,end,fade};
 const saved=cuts.find(c=>c.start===start && c.end===end);
 const error=end<=start?'終了を開始より後にしてください。':
  cuts.some(c=>start<c.end && end>c.start)?'次のカットは、灰色の部分を避けて選んでください。':
  remaining(seconds,[...cuts,next])<0.1?'曲を0.1秒以上残してください。':'';
 const rail=useRef<HTMLDivElement>(null);
 const drag=useRef<{x:number;time:number}|null>(null);
 const percent=(time:number)=>time/seconds*100+'%';
 function previewJoin(cut:Cut,list:Cut[]){
  const join=remaining(cut.start,list.filter(c=>c.end<=cut.start));
  listen(list,join);
 }
 function handle(left:boolean){
  const value=left?start:end;
  const label=left?'ここから':'ここまで';
  const min=left?0:Math.round((start+0.1)*10)/10;
  const max=left?Math.round((end-0.1)*10)/10:seconds;
  function update(time:number){
   const set=left?setStart:setEnd;
   set(Math.min(max,Math.max(min,Math.round(time*10)/10)));
  }
  return <div role="slider" tabIndex={0} aria-label={label} aria-valuetext={clock(value)}
   aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
   className={'cutGrip '+(left?'cutLeft':'cutRight')} style={{left:percent(value)}}
   onPointerDown={event=>{
    if(!event.isPrimary)return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current={x:event.clientX,time:value};
   }}
   onLostPointerCapture={()=>{drag.current=null}}
   onPointerMove={event=>{
    if(!drag.current||!rail.current||!event.currentTarget.hasPointerCapture(event.pointerId))return;
    const distance=event.clientX-drag.current.x;
    update(drag.current.time+distance*seconds/rail.current.getBoundingClientRect().width);
   }}
   onKeyDown={event=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='Home')update(min);
    else if(event.key==='End')update(max);
    else update(value+(['ArrowRight','ArrowUp'].includes(event.key)?0.1:-0.1));
   }}>Ⅱ</div>;
 }
 if(!seconds)return null;
 return <details className="musicCuts">
  <summary>曲の途中をカット{cuts.length>0 && '（'+cuts.length+'か所）'}</summary>
  <p>左右のつまみを動かして、ピンクの部分をカットします。</p>
  <div className="cutTimes">
   <span>ここから<strong>{clock(start)}</strong></span>
   <span>ここまで<strong>{clock(end)}</strong></span>
  </div>
  <div className="cutRail" ref={rail}>
   {cuts.map(c=><span key={c.start} className="cutRemoved" style={{left:percent(c.start),width:percent(c.end-c.start)}}/>)}
   <span className="cutSelected" style={{left:percent(start),width:percent(end-start)}}/>
   {handle(true)}{handle(false)}
  </div>
  <div className="cutTimes"><span>0:00</span><span>{clock(seconds)}</span></div>
  <details>
   <summary>秒数で微調整</summary>
   <div className="cutTimes">
    {['ここから','ここまで'].map((label,i)=><label key={label}>{label}（秒）
     <input type="number" inputMode="decimal" min={0} max={seconds} step={0.1}
      value={i?end:start} onChange={e=>{
       const set=i?setEnd:setStart;
       set(Math.min(seconds,Math.max(0,Math.round(Number(e.target.value)*10)/10)));
      }}/>
    </label>)}
   </div>
  </details>
  {saved?<p role="status">この範囲をカットしました。</p>:<>
  <label>つなぎ目のフェード
   <select value={fade} onChange={e=>setFade(Number(e.target.value))}>
    {[0,0.1,0.3,0.5,1,2].map(n=><option key={n} value={n}>{n?n+'秒':'なし'}</option>)}
   </select>
  </label>
  <button className="cutAction" disabled={!!error} onClick={()=>previewJoin(next,[...cuts,next])}>▶ つなぎ目を試聴（前後3秒）</button>
  <button className="primary cutAction" disabled={!!error} onClick={()=>change([...cuts,next])}>この範囲をカット{!error && `（${(end-start).toFixed(1)}秒）`}</button>
  {error && <p role="status">{error}</p>}
  </>}
  {cuts.map((cut,index)=>{

   return <div className="cutRow" key={cut.start}>
    <strong>カット済み　{clock(cut.start)}〜{clock(cut.end)}</strong>
    <div className="actions">
     <button onClick={()=>previewJoin(cut,cuts)}>▶ つなぎ目を試聴</button>
     <button onClick={()=>change(cuts.filter((_,i)=>i!==index))}>取り消し</button>
    </div>
   </div>;
  })}
  <p>再生時間　{remaining(seconds,cuts)}秒</p>
  <button onClick={playing?stop:()=>listen(cuts)}>{playing?'■ 試聴を停止':'▶ 最初から試聴'}</button>
 </details>;
}
