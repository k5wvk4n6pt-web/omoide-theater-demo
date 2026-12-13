import {useState} from 'react';
import {remaining,type Song,type Cut} from './musicCuts';

type Props={
 song:Song;
 change:(cuts:Cut[])=>void;
 listen:(offset:number)=>void;
 stop:()=>void;
 playing:boolean;
};

export function MusicCuts({song,change,listen,stop,playing}:Props){
 const {seconds,cuts=[]}=song;
 const [start,setStart]=useState(0);
 const [end,setEnd]=useState(Math.min(seconds,1));
 const [fade,setFade]=useState(0.1);
 const next={start,end,fade};
 const error=end<=start?'終了を開始より後にしてください。':
  cuts.some(c=>start<c.end && end>c.start)?'すでにカットした範囲と重なっています。':
  remaining(seconds,[...cuts,next])<0.1?'曲を0.1秒以上残してください。':'';
 function position(label:string,value:number,set:(time:number)=>void){
  const props={min:0,max:seconds,step:0.1,value,onChange:(e:React.ChangeEvent<HTMLInputElement>)=>{
   set(Math.min(seconds,Math.max(0,Number(e.target.value))));
  }};
  return <div className="cutPosition">
   <span>{label}</span>
   <input aria-label={label+'位置'} type="range" {...props}/>
   <input aria-label={label+'秒'} type="number" inputMode="decimal" {...props}/>秒
  </div>;
 }
 if(!seconds)return null;
 return <details className="musicCuts">
  <summary>曲の途中をカット{cuts.length>0 && '（'+cuts.length+'か所）'}</summary>
  <p>元の曲の秒数で、取り除く範囲を選びます。</p>
  {position('開始',start,setStart)}
  {position('終了',end,setEnd)}
  <label>つなぎ目のフェード
   <select value={fade} onChange={e=>setFade(Number(e.target.value))}>
    {[0,0.1,0.3,0.5,1,2].map(n=><option key={n} value={n}>{n?n+'秒':'なし'}</option>)}
   </select>
  </label>
  <button disabled={!!error} onClick={()=>change([...cuts,next])}>この範囲をカット</button>
  {error && <p role="status">{error}</p>}
  {cuts.map((cut,index)=>{
   const join=remaining(cut.start,cuts.filter(c=>c.end<=cut.start));
   return <div className="cutRow" key={cut.start}>
    <strong>{cut.start}〜{cut.end}秒</strong>
    <div className="actions">
     <button onClick={()=>listen(Math.max(0,join-3))}>▶ つなぎ目を試聴</button>
     <button onClick={()=>change(cuts.filter((_,i)=>i!==index))}>取り消し</button>
    </div>
   </div>;
  })}
  <p>再生時間　{remaining(seconds,cuts)}秒</p>
  <button onClick={playing?stop:()=>listen(0)}>{playing?'■ 試聴を停止':'▶ 最初から試聴'}</button>
 </details>;
}
