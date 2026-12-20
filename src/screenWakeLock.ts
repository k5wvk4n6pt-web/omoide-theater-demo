import {useEffect} from 'react';

// Keep the display awake while the slideshow or an explicitly marked video
// is playing. Never hold a lock for thumbnail videos or idle editing.
export function useScreenWakeLock(slideshowActive:boolean){
 useEffect(()=>{
  if(!('wakeLock' in navigator))return;
  let lock:WakeLockSentinel|null=null;
  let pending=false;
  let disposed=false;
  let pageHidden=false;
  let watchingMedia=false;
  const selector='video[data-screen-awake]';
  const mediaPlaying=()=>Array.from(document.querySelectorAll<HTMLVideoElement>(selector)).some(v=>!v.paused&&!v.ended);
  const wanted=()=>!disposed&&!pageHidden&&document.visibilityState==='visible'&&(slideshowActive||mediaPlaying());
  function release(){
   const previous=lock;lock=null;
   if(previous&&!previous.released)void previous.release().catch(()=>{});
  }
  async function acquire(){
   if(pending||lock||!wanted())return;
   pending=true;
   try{
    const next=await navigator.wakeLock.request('screen');
    if(!wanted()){await next.release().catch(()=>{});return}
    if(next.released)return;
    lock=next;
    next.addEventListener('release',()=>{if(lock===next)lock=null},{once:true});
   }catch{
    // Unsupported, denied or low-power devices can still play normally.
   }finally{pending=false}
  }
  const observer=new MutationObserver(()=>{
   if(!mediaPlaying()){
    observer.disconnect();watchingMedia=false;
    if(!wanted())release();
   }
  });
  function sync(){
   if(disposed)return;
   const nativeActive=mediaPlaying();
   if(nativeActive&&!watchingMedia){observer.observe(document.body,{childList:true,subtree:true});watchingMedia=true}
   if(!nativeActive&&watchingMedia){observer.disconnect();watchingMedia=false}
   if(wanted())void acquire();else release();
  }
  const mediaChanged=(event:Event)=>{if(event.target instanceof HTMLVideoElement&&event.target.matches(selector))sync()};
  const events=['play','pause','ended','emptied'] as const;
  events.forEach(name=>document.addEventListener(name,mediaChanged,true));
  const hide=()=>{pageHidden=true;release()};
  const show=()=>{pageHidden=false;sync()};
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',hide);
  window.addEventListener('pageshow',show);
  sync();
  return ()=>{
   disposed=true;
   observer.disconnect();
   events.forEach(name=>document.removeEventListener(name,mediaChanged,true));
   document.removeEventListener('visibilitychange',sync);
   window.removeEventListener('pagehide',hide);
   window.removeEventListener('pageshow',show);
   release();
  };
 },[slideshowActive]);
}
