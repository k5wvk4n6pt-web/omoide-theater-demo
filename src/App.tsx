import {readSwitchFade,readSwitchDelay,switchFadeLevel} from './musicSwitchFade';
import {useScreenWakeLock} from './screenWakeLock';
import {trackUsage,trackOpen,trackPage,trackWatch} from './usageAnalytics';
import {toneFilter, type MediaTone} from './mediaTone';
import {defaultVideoFade, readVideoFade, videoBgmLevel} from './videoBgm';
import {alignPhotos,analyzeSong,sceneFadeSeconds,fadeLength,readBeatCount,type BeatCount} from './rhythm';
import {MusicCuts} from './MusicCuts';
import {loadSong,readCuts,remaining,type Song,type Cut} from './musicCuts';
import {endingTransitions,readEndingTransition} from './endingTransition';
import type {EndingTransition} from './endingTransition';
import {pageTurnVideoLead} from './pageTurn';
import {nameplateArtwork,nameplateWidth,nameplateRatio,nameplateCanvasWidth,nameplateCanvasHeight,pinkNameplateClip,drawNameplateArtwork,drawNameplateText} from './nameplate';
import type {Nameplate} from './nameplate';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {ChangeEvent,CSSProperties} from 'react';
import {MAX_BGM_VOLUME,readBgmVolume,bgmGainValue,bgmTrackGainValue,createBgmDynamics,clipGainValue,clipOutputGain,MAX_CLIP_VOLUME,MAX_NORMALIZED_CLIP_VOLUME,MAX_LOCKED_CLIP_VOLUME,normalizedClipVolume,createVoiceDynamics,measureClipVolumeChange,validAudioGainRange,hasAudibleClipAudio,needsAdjustedClipAudio,scheduleClipGain,type AudioGainRange} from './audioVolume';
import {AudioRangeEditor} from './AudioRangeEditor';
import {decodeVideoAudio,mixVideoAudio} from './mixVideoAudio';
import type {VoiceMixClip,VoiceMixMode} from './mixVideoAudio';
import {listProjects,saveProject as persistProject,loadProject,deleteProject,duplicateProject} from './draftStore';
import type {ProjectSummary,StoredProject} from './draftStore';
import {PasswordRequired,unlockProject,loadSharedProject,loadWatchProject,type WatchAssetLoaders,getWatchToken,newShareToken,saveSharedProject,shareTokenFromHash,SharedProjectConflict} from './sharedProject';
type CardSide='opening'|'ending';
type CardMedia={id:string;name:string;kind:'image'|'video';url:string;duration:number;effect:'none'};
const cardFileId=(side:CardSide)=>'title-card:'+side;
const compactMediaButton:CSSProperties={flex:'1 1 0',minWidth:0,minHeight:44,padding:'9px 3px',fontSize:'clamp(12px,3.5vw,16px)',lineHeight:1.3,whiteSpace:'nowrap',borderRadius:12};
const defaultPhotoDuration=3;
function ShortTimingControl({label,value,disabled,onChange}:{label:string;value:number;disabled?:boolean;onChange:(value:number)=>void}){
 const seconds=Math.round(Math.max(0,Math.min(5,value))*10)/10;
 const change=(next:number)=>onChange(Math.max(0,Math.min(5,Math.round(next*10)/10)));
 return <div style={{margin:'16px 0'}}>
  <label style={{margin:'0 0 6px'}}>{label}：{seconds}秒
   <input type="range" min="0" max="5" step="0.1" value={seconds} disabled={disabled} onChange={e=>change(e.currentTarget.valueAsNumber)}/>
  </label>
  <div style={{display:'flex',gap:8,alignItems:'center'}}>
   <button type="button" aria-label={label+'を0.1秒短くする'} disabled={disabled||seconds<=0} onClick={()=>change(seconds-.1)} style={{minHeight:44,flex:'1 1 0'}}>− 0.1秒</button>
   <button type="button" aria-label={label+'を0.1秒長くする'} disabled={disabled||seconds>=5} onClick={()=>change(seconds+.1)} style={{minHeight:44,flex:'1 1 0'}}>＋ 0.1秒</button>
  </div>
 </div>;
}
function DecimalTimingInput({value,min,max,step,disabled,onCommit}:{value:number;min:number;max:number;step?:number;disabled?:boolean;onCommit:(value:number)=>void}){
 // Keep an independent text draft so clearing a zero does not reinsert it.
 const [draft,setDraft]=useState(String(value));
 useEffect(()=>{setDraft(String(value))},[value]);
 function commit(){
  const entered=draft.trim()===''?NaN:Number(draft);
  const bounded=Number.isFinite(entered)?Math.max(min,Math.min(max,entered)):value;
  const next=step?Math.max(min,Math.min(max,Number((Math.round(bounded/step)*step).toFixed(6)))):bounded;
  setDraft(String(next));
  if(next!==value)onCommit(next);
 }
 return <input type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" value={draft} disabled={disabled} onFocus={e=>e.currentTarget.select()} onChange={e=>{
  const next=e.currentTarget.value.normalize('NFKC').replace(/^0+(?=\d)/,'');
  if(/^\d*(?:\.\d*)?$/.test(next))setDraft(next);
 }} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}}/>;
}
function PageTopButton(){
 const [visible,setVisible]=useState(()=>window.scrollY>320);
 useEffect(()=>{
  const update=()=>setVisible(window.scrollY>320);
  update();
  window.addEventListener('scroll',update,{passive:true});
  return()=>window.removeEventListener('scroll',update);
 },[]);
 return visible?<button type="button" className="pageTopButton" onClick={()=>window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}>↑ ページトップへ</button>:null;
}
function readEndingDuration(value:unknown){
 return typeof value==='number'&&Number.isFinite(value)&&value>=1&&value<=30?value:6;
}

type SubtitleCue={id:string;text:string;start:number;end:number};
type MusicSwitch=Song & {reuseMain?:boolean;id:string;start:number;anchor:'time'|'photo';photoId?:string;offset:number;volume:number;fade:number;fadeOut?:number;fadeIn?:number;syncRhythm?:boolean;photoBeats?:BeatCount;rhythmShift?:number;startDelay?:number};
type Photo=MediaTone&{submitterName?:string;pauseBgm?:boolean;nameplate?:Nameplate;subtitles?:SubtitleCue[];subtitleColor?:string;subtitleSize?:number;subtitleOutline?:string;trimStart?:number;sourceDuration?:number;keepAudio?:boolean;audioVolume?:number;audioOutputVolume?:number;audioNormalized?:boolean;audioVolumeLocked?:boolean;audioGainRange?:AudioGainRange;kind?:'image'|'video';id:string;name:string;url:string;duration:number;rhythmDurationOverride?:number;effect:'fade'|'zoom'|'slide'|'page'|'heart'|'curtain'|'none'|'wipe'|'slideUp'|'circle'|'blinds'|'flash'|'blur'|'mosaic'|'random';sticker?:string;caption?:string;zoom?:number;offsetX?:number;offsetY?:number;captionX?:number;captionY?:number;captionFont?:string;captionColor?:string;captionSize?:number;captionWeight?:number;captionOutline?:boolean;captionOutlineColor?:string;captionBackground?:boolean;captionMotion?:'none'|'fade'|'rise'|'slide'};
function useNameplateImage(color:Nameplate['color'],needed:boolean){
 const [decoded,setDecoded]=useState<HTMLImageElement|null>();
 useEffect(()=>{
  if(!needed)return;
  let active=true;
  const image=new Image();
  image.src=nameplateArtwork[color];
  // Let the visible image retry a failed request without blocking playback.
  image.decode().then(()=>{
   if(active)setDecoded(image);
  },()=>{
   if(active)setDecoded(null);
  });
  return ()=>{active=false};
 },[color,needed]);
 return needed?decoded:null;
}

function PreviewNameplate({plate,image}:{plate:Nameplate;image?:HTMLImageElement|null}){
 const canvas=useRef<HTMLCanvasElement>(null);
 const {text,color}=plate;
 useLayoutEffect(()=>{
  const ctx=canvas.current?.getContext('2d');
  if(!ctx)return;
  ctx.clearRect(0,0,nameplateCanvasWidth,nameplateCanvasHeight);
  if(image)drawNameplateArtwork(ctx,image,color,0,0,nameplateCanvasWidth,nameplateCanvasHeight);
  drawNameplateText(ctx,{text,color},0,0,nameplateCanvasWidth,nameplateCanvasHeight);
 },[text,color,image]);
 return <>
  {image===null&&<img src={nameplateArtwork[color]} alt="" style={color==='pink'?{clipPath:pinkNameplateClip}:undefined}/>}
  <canvas ref={canvas} width={nameplateCanvasWidth} height={nameplateCanvasHeight} role="img" aria-label={text}/>
 </>;
}
const id=()=>Math.random().toString(36).slice(2);
function VoiceTrimEditor({clip,disabled,onChange}:{clip:VoiceMixClip;disabled:boolean;onChange:(clip:VoiceMixClip)=>void}){
 const player=useRef<HTMLVideoElement>(null);
 const [url,setUrl]=useState('');
 const [length,setLength]=useState<number|null>(null);
 const [notice,setNotice]=useState('');
 useEffect(()=>{
  const source=URL.createObjectURL(clip.file);
  setUrl(source);
  return()=>URL.revokeObjectURL(source);
 },[clip.file]);
 const end=clip.end??length;
 const speed=clip.speed??1;
 const trimGap=Math.min(.05,length??.05);
 function change(start:number,finish:number|null){
  player.current?.pause();
  setNotice('');
  onChange({...clip,start,end:finish});
 }
 function audition(){
  const video=player.current;
  if(!video||video.readyState<1)return;
  setNotice('');
  try{
   video.currentTime=clip.start;
   video.playbackRate=speed;
   video.preservesPitch=false;
   void video.play().catch(()=>setNotice('試聴できませんでした。'));
  }catch{setNotice('試聴できませんでした。')}
 }
 return <div className="videoTrim">
  <div role="group" aria-label="音声を使う範囲">
   <div className="voiceTrimTimes">
    <span>開始 {clip.start.toFixed(2)} 秒</span>
    <span>終了 {end===null?'読み込み中':end.toFixed(2)+' 秒'}</span>
   </div>
   <div className="voiceTrimRange" style={{
    '--trim-start':(length?clip.start/length*100:0)+'%',
    '--trim-end':(length&&end!==null?end/length*100:100)+'%',
   } as CSSProperties}>
    <input type="range" aria-label="音声の開始位置" aria-valuetext={clip.start.toFixed(2)+' 秒'}
     min={0} max={length??0} step="any" value={clip.start} disabled={disabled||!length}
     onChange={e=>change(Math.min(e.currentTarget.valueAsNumber,(end??0)-trimGap),clip.end)}/>
    <input type="range" aria-label="音声の終了位置" aria-valuetext={end?.toFixed(2)+' 秒'}
     min={0} max={length??0} step="any" value={end??0} disabled={disabled||!length}
     onChange={e=>{
      const finish=Math.max(e.currentTarget.valueAsNumber,clip.start+trimGap);
      change(clip.start,finish===length?null:finish);
     }}/>
   </div>
  </div>
  <label>この動画の音声速度（{speed.toFixed(2)}倍）
   <input type="range" min=".5" max="2" step=".05" value={speed} disabled={disabled}
    aria-valuetext={speed.toFixed(2)+' 倍'}
    onChange={e=>{
     player.current?.pause();
     setNotice('');
     onChange({...clip,speed:e.currentTarget.valueAsNumber});
    }}/>
  </label>
  <video data-screen-awake ref={player} src={url||undefined} playsInline preload="metadata" style={{width:'100%',maxHeight:180}} aria-label={clip.file.name+'の試聴'}
   onLoadedMetadata={e=>{const duration=e.currentTarget.duration;if(Number.isFinite(duration))setLength(duration)}}
   onTimeUpdate={e=>{if(end!==null&&e.currentTarget.currentTime>=end)e.currentTarget.pause()}}
   onError={()=>setNotice('この動画は個別に試聴できません。合成後のプレビューで確認してください。')}/>
  <div className="actions">
   <button type="button" disabled={disabled||length===null||end!==null&&clip.start>=end} onClick={audition}>▶ 選んだ範囲を試聴</button>
   <button type="button" disabled={disabled} onClick={()=>player.current?.pause()}>停止</button>
   <button type="button" disabled={disabled||clip.start===0&&clip.end===null} onClick={()=>change(0,null)}>全体に戻す</button>
  </div>
  {notice?<p role="status">{notice}</p>:null}
 </div>;
}
// A restored mobile tab can retain an interrupted system audio session.
function setPlaybackSession(active:boolean){
 try{
  const session=(navigator as Navigator & {audioSession?:{type:string}}).audioSession;
  if(session)session.type=active?'playback':'auto';
 }catch{/* Older browsers do not expose the Audio Session API. */}
}
function clearNowPlaying(){
 if(!('mediaSession' in navigator))return;
 try{
  navigator.mediaSession.playbackState='none';
  navigator.mediaSession.metadata=null;
  navigator.mediaSession.setPositionState?.();
 }catch{ /* Some browsers only implement part of Media Session. */ }
}

function PhotoThumbnail({url,name,nearby}:{url:string;name:string;nearby:boolean}){
 const [thumbnail,setThumbnail]=useState<string|null>();
 function capture(image:HTMLImageElement){
  // Keep a small, independent copy while the preview decodes full-size photos.
  const side=Math.min(image.naturalWidth,image.naturalHeight);
  if(!side)return;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=Math.min(side,224);
  try{
   const ctx=canvas.getContext('2d');
   if(!ctx)return;
   ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,
    side,side,0,0,canvas.width,canvas.height);
   const data=canvas.toDataURL('image/png');
   if(data.startsWith('data:image/'))setThumbnail(data);
  }catch{
   // Keep showing the original when the browser cannot copy the image.
  }finally{
   canvas.width=canvas.height=0;
  }
 }
 return <img src={thumbnail??url} alt={name} loading={nearby?'eager':'lazy'}
  onError={thumbnail?()=>setThumbnail(null):undefined}
  onLoad={thumbnail===undefined?event=>capture(event.currentTarget):undefined}/>;
}

function VideoThumbnail({url,name}:{url:string;name:string}){
 const [poster,setPoster]=useState<string|null>(null);
 const videoRef=useRef<HTMLVideoElement>(null);
 useEffect(()=>{setPoster(null)},[url]);
 function capture(){
  const v=videoRef.current;if(!v||v.videoWidth===0||v.videoHeight===0)return;
  try{
   const canvas=document.createElement('canvas');
   const ratio=Math.min(1,320/Math.max(v.videoWidth,v.videoHeight));
   canvas.width=Math.max(1,Math.round(v.videoWidth*ratio));canvas.height=Math.max(1,Math.round(v.videoHeight*ratio));
   const ctx=canvas.getContext('2d');if(!ctx)return;
   ctx.drawImage(v,0,0,canvas.width,canvas.height);
   setPoster(canvas.toDataURL('image/jpeg',.8));
  }catch{ /* Keep the paused frame if a poster cannot be captured. */ }
 }
 return <div className="videoThumb">
  {poster?<img src={poster} alt={name+'のサムネイル'}/>:<video ref={videoRef} src={url} muted playsInline preload="auto"
   onLoadedMetadata={event=>{
    const video=event.currentTarget;
    if(video.duration>0)video.currentTime=Math.min(.3,video.duration/2);
   }}
   onLoadedData={event=>{if(!event.currentTarget.seeking)capture()}}
   onSeeked={capture} aria-label={name+'の動画プレビュー'}/>}
  <span className="videoThumbPlay" aria-hidden="true">▶</span>
 </div>
}
function MoviePassword({token,onUnlock}:{token:string;onUnlock:()=>void}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 return <form onSubmit={async event=>{
  event.preventDefault();
  if(busy)return;
  const input=event.currentTarget.elements.namedItem('password') as HTMLInputElement;
  setBusy(true);
  setError('');
  try{
   await unlockProject(token,input.value);
   input.value='';
   onUnlock();
  }catch(e){
   setError(e instanceof Error?e.message:'認証できませんでした。');
   input.select();
  }finally{setBusy(false)}
 }}>
  <label>{token.includes('.')?'視聴専用パスワード':'共有作品のパスワード'}
   <input type="password" name="password" autoComplete="current-password" autoCapitalize="none"
    required maxLength={64} style={{width:'100%',fontSize:16,padding:12,boxSizing:'border-box'}}/>
  </label>
  <p className="note">同じブラウザでは30日間、入力を省略できます。</p>
  {error&&<p role="alert">{error}</p>}
  <button className="primary" type="submit" disabled={busy}>{busy?'確認中…':'認証する'}</button>
 </form>;
}

export default function App(){
const [photos,setPhotos]=useState<Photo[]>([]);
const pink=useNameplateImage('pink',photos.some(photo=>photo.nameplate?.color==='pink'));
const blue=useNameplateImage('blue',photos.some(photo=>photo.nameplate?.color==='blue'));
const plateImages={pink,blue};
const preparingPlates=pink===undefined||blue===undefined;
const [importing,setImporting]=useState(false);
 const [normalizing,setNormalizing]=useState(false);
 const [normalizeIds,setNormalizeIds]=useState<string[]|null>(null);
 const [normalizeNotice,setNormalizeNotice]=useState('');
 const [messageOutputPercent,setMessageOutputPercent]=useState(80);
const [mixOpen,setMixOpen]=useState(false);
const [mixVideos,setMixVideos]=useState<VoiceMixClip[]>([]);
const [mixImage,setMixImage]=useState<File|null>(null);
const [mixMode,setMixMode]=useState<VoiceMixMode>('together');
const [mixNotice,setMixNotice]=useState('');
const [mixResult,setMixResult]=useState<{blob:Blob;url:string;extension:string;duration:number}|null>(null);
useEffect(()=>()=>{if(mixResult)URL.revokeObjectURL(mixResult.url)},[mixResult]);

const [importNotice,setImportNotice]=useState('');
const [draftInfo,setDraftInfo]=useState('');
const [draftBusy,setDraftBusy]=useState(false);
const [projects,setProjects]=useState<ProjectSummary[]>([]);
const [projectId,setProjectId]=useState<string|null>(null);
const snapshotBlobs=useRef(new Map<string,Blob>());
 const [localSaveSignature,setLocalSaveSignature]=useState<string|null>(null);
 const [sharedSaveSignature,setSharedSaveSignature]=useState<string|null>(null);
 const pendingSaveBaseline=useRef<{source:'new'|'local'|'shared';targetId:string|null;paired?:boolean}|null>(null);
const [shared,setShared]=useState<{token:string;etag:string}|null>(null);
const [shareNotice,setShareNotice]=useState('');
const [shareConflict,setShareConflict]=useState(false);
const pendingShareToken=useRef<string|null>(null);
const shareLinkField=useRef<HTMLInputElement>(null);
 const [viewOnly,setViewOnly]=useState(()=>window.location.hash.startsWith('#watch='));
 const watchLoaders=useRef(new Map<string,()=>Promise<Blob>>());
 const watchResolved=useRef(new Map<string,string>());
 const watchPending=useRef(new Map<string,Promise<string>>());
 const watchSeq=useRef(0);
 const [,setWatchVersion]=useState(0);
 const [watchBuffering,setWatchBuffering]=useState(false);
 const [watchError,setWatchError]=useState('');
 const [watchRetry,setWatchRetry]=useState(0);
 function resolveWatchUrl(url?:string){return url?.startsWith('watch-asset:')?watchResolved.current.get(url):url;}
 function clearWatchAssets(){
  watchLoaders.current.clear();watchPending.current.clear();
  watchResolved.current.forEach(url=>URL.revokeObjectURL(url));watchResolved.current.clear();
 }
 useEffect(()=>()=>clearWatchAssets(),[]);
 function ensureWatchAsset(url:string):Promise<string>{
  const ready=resolveWatchUrl(url);
  if(ready)return Promise.resolve(ready);
  const existing=watchPending.current.get(url);
  if(existing)return existing;
  const load=watchLoaders.current.get(url);
  if(!load)return Promise.reject(Error('素材を読み込めませんでした。'));
  const promise=load().then(blob=>{
   if(watchLoaders.current.get(url)!==load)throw Error('読み込みが中断されました。');
   const actual=URL.createObjectURL(blob);
   watchResolved.current.set(url,actual);
   setWatchVersion(n=>n+1);
   return actual;
  }).finally(()=>{if(watchPending.current.get(url)===promise)watchPending.current.delete(url)});
  watchPending.current.set(url,promise);
  return promise;
 }
 function watchErrorMessage(error:unknown){
  return error instanceof PasswordRequired?'パスワードの確認が必要です。「最新版を読み込む」を押してください。':error instanceof SharedProjectConflict?'作品が更新されました。「最新版を読み込む」を押してください。':'素材を読み込めませんでした。通信状態を確認して再試行してください。';
 }
 const [watchLink,setWatchLink]=useState('');
 const [watchPassword,setWatchPassword]=useState('');
 const watchPasswordField=useRef<HTMLInputElement>(null);
 const watchingRef=useRef(window.location.hash.startsWith('#watch='));
const [thumbUrls,setThumbUrls]=useState<Record<string,string>>({});
const thumbRef=useRef<Record<string,string>>({});
async function refreshProjects(){const list=await listProjects();setProjects(list);Object.values(thumbRef.current).forEach(url=>URL.revokeObjectURL(url));const urls:Record<string,string>={};list.forEach(p=>{if(p.thumbnail)urls[p.id]=URL.createObjectURL(p.thumbnail)});thumbRef.current=urls;setThumbUrls(urls)}

const [title,setTitle]=useState('');
const [endingTransition,setEndingTransition]=useState<EndingTransition>('none');
const [lastVideoFrame,setLastVideoFrame]=useState('');
const [endingStyle,setEndingStyle]=useState<'message'|'fuji_graduation'|'none'|'upload'>('message');
const [ending,setEnding]=useState('ありがとう、たくさんの思い出');
const [sticker,setSticker]=useState('none');
const [curtainColor,setCurtainColor]=useState<'red'|'pink'|'navy'|'gold'>('red');
const [opening,setOpening]=useState<'curtain'|'sparkle'|'sakura'|'album'|'countdown'|'rainbow'|'fade'|'gold_light'|'floral_wedding'|'sakura_tunnel'|'balloon_party'|'starry_story'|'retro_cinema'|'fuji_graduation'|'none'|'upload'>('fuji_graduation');
const [openingDuration,setOpeningDuration]=useState(6);
const [endingDuration,setEndingDuration]=useState(6);
const [openingMedia,setOpeningMedia]=useState<CardMedia|null>(null);
const [endingMedia,setEndingMedia]=useState<CardMedia|null>(null);
const [cardError,setCardError]=useState('');
const openingRequest=useRef(0),endingRequest=useRef(0);
useEffect(()=>()=>{if(openingMedia)URL.revokeObjectURL(openingMedia.url)},[openingMedia?.url]);
useEffect(()=>()=>{if(endingMedia)URL.revokeObjectURL(endingMedia.url)},[endingMedia]);

const [step,setStep]=useState<'home'|'edit'>('home');
const [selected,setSelected]=useState(0);
// Locate sections from the saved material names/captions rather than page numbers,
// so add/remove/reorder operations never leave stale jump destinations.
const sectionJumps=useMemo(()=>{
 const text=(photo:Photo)=>[photo.name,photo.caption].filter(Boolean).join(' ').normalize('NFKC');
 const growth=photos.findIndex(photo=>photo.kind!=='video'&&/(成長アルバム|成長の記録|成長写真|小さい頃と今)/.test(text(photo)));
 const events=photos.findIndex(photo=>photo.kind!=='video'&&/(行事写真|園生活の写真|たのしい思い出|楽しい思い出)/.test(text(photo)));
 const namedVideo=photos.findIndex(photo=>photo.kind==='video'&&/(メッセージ動画|動画メッセージ)/.test(text(photo)));
 const video=namedVideo>=0?namedVideo:photos.findIndex(photo=>photo.kind==='video');
 return [{label:'成長写真',index:growth},{label:'行事写真',index:events},{label:'動画メッセージ',index:video}];
},[photos]);
const [transitionScope,setTransitionScope]=useState<'one'|'all'|'chosen'>('one');
const [transitionTargets,setTransitionTargets]=useState<string[]>([]);
const [transitionChoice,setTransitionChoice]=useState<Photo['effect']>('fade');
const [transitionNotice,setTransitionNotice]=useState('');
const [editPage,setEditPage]=useState<'opening'|'main'|'ending'|'finish'>('opening');
const [editTool,setEditTool]=useState<'text'|'sticker'|'transition'|'duration'|'position'|'apply'|'subtitles'|'nameplate'|null>(null);
const [undoStack,setUndoStack]=useState<Photo[][]>([]);
const [redoStack,setRedoStack]=useState<Photo[][]>([]);
const [mode,setMode]=useState<'photo'|'music'>('photo');
const [musicSeconds,setMusicSeconds]=useState(180);
const [duration,setDuration]=useState(defaultPhotoDuration);
const [aspect,setAspect]=useState<'wide'|'vertical'|'square'>('wide');
const [playing,setPlaying]=useState(false);
const [previewPosition,setPreviewPosition]=useState(0);
const [scrubbing,setScrubbing]=useState(false);
const [sceneOffset,setSceneOffset]=useState(0);
const [playIndex,setPlayIndex]=useState(0);
const [phase,setPhase]=useState<'intro'|'photos'|'outro'>('intro');
const [sceneKey,setSceneKey]=useState(0);
const [settledPhotoScene,setSettledPhotoScene]=useState<number|null>(null);
const [subtitleTime,setSubtitleTime]=useState(0);
const previewVideo=useRef<HTMLVideoElement|null>(null);
const previewClipAudio=useRef<{context:AudioContext;gain:GainNode;output:GainNode;normalized:boolean;baseLevel:number;range?:AudioGainRange;dynamics?:ReturnType<typeof createVoiceDynamics>;clip?:{url:string;buffer?:AudioBuffer;ready?:Promise<void>};source?:AudioBufferSourceNode}|null>(null);
const [clipVolumeError,setClipVolumeError]=useState('');
function releaseClipContext(){
 stopAdjustedClipAudio();
 const graph=previewClipAudio.current;
 previewClipAudio.current=null;
 if(graph){graph.context.onstatechange=null;if(graph.context.state!=='closed')void graph.context.close().catch(()=>{});}
}
useEffect(()=>()=>releaseClipContext(),[step]);

function stopAdjustedClipAudio(){
 const graph=previewClipAudio.current;
 if(!graph?.source)return;
 const source=graph.source;
 graph.source=undefined;
 try{source.stop()}catch{/* May already have stopped during suspension. */}
 source.disconnect();
  graph.gain.gain.cancelScheduledValues(graph.context.currentTime);
}
function syncAdjustedClipAudio(){
 const graph=previewClipAudio.current;
 const video=previewVideo.current;
 if(!video||!graph||!needsAdjustedClipAudio(graph.baseLevel,graph.normalized,graph.range,graph.output.gain.value)||!graph.clip?.buffer||graph.clip.url!==video.src||video.paused||video.seeking||video.readyState<2||video.ended||graph.context.state!=='running'||graph.source)return;
 if(video.currentTime>=graph.clip.buffer.duration)return;
 video.muted=true;
 const source=graph.context.createBufferSource();
 source.buffer=graph.clip.buffer;
 source.connect(graph.gain);
 const now=graph.context.currentTime;
  scheduleClipGain(graph.gain.gain,graph.baseLevel,graph.range,video.currentTime,now);
  source.start(now,video.currentTime);
 graph.source=source;
}
function setPreviewClipVolume(volume:unknown,activate=false,normalized=false,audioRange?:AudioGainRange,outputLevel=1){
 const video=previewVideo.current;
 if(!video)return;
 const level=clipGainValue(volume);
 const range=validAudioGainRange(audioRange);
  normalized=normalized||!!range;
  const adjusted=needsAdjustedClipAudio(level,normalized,range,outputLevel);
  const reduced=outputLevel<1;
  // iOS may ignore video.volume. Never let the native track bypass a reduced output gain.
  if(reduced)video.muted=true;
  const audible=hasAudibleClipAudio(level,range)&&outputLevel>0;
  let graph=previewClipAudio.current;
 if(!graph&&activate&&adjusted){
  try{
   const context=new AudioContext();
   const gain=context.createGain();
   const output=context.createGain();output.connect(context.destination);gain.connect(output);
   graph={context,gain,output,normalized:false,baseLevel:level};
   previewClipAudio.current=graph;
   watchAudio(context);
  }catch{setClipVolumeError('このブラウザで動画の音量を調整できませんでした。');}
 }
 if(graph){
  graph.output.gain.value=outputLevel;
  if(graph.baseLevel!==level||JSON.stringify(graph.range)!==JSON.stringify(range))stopAdjustedClipAudio();
   if(graph.normalized!==normalized){
   stopAdjustedClipAudio();
   graph.gain.disconnect();
   if(graph.dynamics){graph.dynamics.compressor.disconnect();graph.dynamics.limiter.disconnect();graph.dynamics=undefined;}
   if(normalized){
    const dynamics=createVoiceDynamics(graph.context);
    graph.gain.connect(dynamics.compressor);dynamics.limiter.connect(graph.output);
    graph.dynamics=dynamics;
   }else graph.gain.connect(graph.output);
   graph.normalized=normalized;
  }
  graph.baseLevel=level;graph.range=range;
   if(!graph.source){graph.gain.gain.cancelScheduledValues(graph.context.currentTime);graph.gain.gain.value=level;}
  if(activate&&graph.context.state!=='running')void graph.context.resume().then(syncAdjustedClipAudio).catch(()=>setClipVolumeError('音量を調整した音声を再生できませんでした。'));
 }
 if(!adjusted||!graph||!video.src){
  stopAdjustedClipAudio();
  video.muted=!audible||reduced;
  video.volume=Math.min(1,level*outputLevel);
  if(adjusted&&activate&&!graph)setClipVolumeError('音量を調整した音声を準備できませんでした。再生をやり直してください。');
  return;
 }
 if(graph.clip?.url===video.src){syncAdjustedClipAudio();return graph.clip.ready;}
 stopAdjustedClipAudio();
 video.muted=!audible||reduced;
 video.volume=Math.min(1,level*outputLevel);
 setClipVolumeError('');
 const clip:{url:string;buffer?:AudioBuffer;ready?:Promise<void>}={url:video.src};
 graph.clip=clip;
 const activeGraph=graph;
 clip.ready=fetch(clip.url).then(response=>response.blob()).then(blob=>decodeVideoAudio(activeGraph.context,blob)).then(buffer=>{
  if(previewClipAudio.current!==activeGraph||activeGraph.clip!==clip)return;
  clip.buffer=buffer;
  syncAdjustedClipAudio();
 }).catch(()=>{
  if(previewClipAudio.current!==activeGraph||activeGraph.clip!==clip)return;
  activeGraph.clip=undefined;
  setClipVolumeError('この動画の音量を調整した音声を読み込めませんでした。');
 });
 return clip.ready;
}
const dragRef=useRef<{x:number;y:number;startX:number;startY:number;kind:'photo'|'caption'|'nameplate';width:number;height:number}|null>(null);
const touchesRef=useRef<Map<number,{x:number;y:number}>>(new Map());
const pinchRef=useRef<{distance:number;zoom:number}|null>(null);
const gestureStartRef=useRef<Photo[]|null>(null);
const [movingNameplate,setMovingNameplate]=useState(false);
function beginDrag(e:React.PointerEvent<HTMLElement>,kind:'photo'|'caption'|'nameplate'){
 if(playing||!current)return;
 if(kind==='nameplate'&&(!current.nameplate||touchesRef.current.size))return;
 e.preventDefault();e.stopPropagation();
 const rect=e.currentTarget.closest('.previewFrame')?.getBoundingClientRect();
 if(!rect)return;
 if(!gestureStartRef.current)gestureStartRef.current=photos;
 touchesRef.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(touchesRef.current.size===1){
  if(kind==='nameplate')setMovingNameplate(true);
  dragRef.current={x:e.clientX,y:e.clientY,startX:kind==='photo'?(current.offsetX??0):(kind==='nameplate'?current.nameplate?.x??50:current.captionX??50),startY:kind==='photo'?(current.offsetY??0):(kind==='nameplate'?current.nameplate?.y??88:current.captionY??83),kind,width:rect.width,height:rect.height};
 }else if(kind==='photo'&&touchesRef.current.size===2){
  const [a,b]=Array.from(touchesRef.current.values());
  pinchRef.current={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:current.zoom??1};
  dragRef.current=null;
 }
 e.currentTarget.setPointerCapture(e.pointerId);
}
function moveDrag(e:React.PointerEvent<HTMLElement>){
 if(!touchesRef.current.has(e.pointerId)||!current)return;
 touchesRef.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
 const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
 if(touchesRef.current.size===2&&pinchRef.current){
  const [a,b]=Array.from(touchesRef.current.values());
  const distance=Math.hypot(a.x-b.x,a.y-b.y);
  const zoom=clamp(pinchRef.current.zoom*distance/Math.max(1,pinchRef.current.distance),1,3);
  setPhotos(p=>p.map((x,i)=>i===selected?{...x,zoom}:x));
  return;
 }
 const d=dragRef.current;if(!d)return;
 const dx=(e.clientX-d.x)/d.width*100,dy=(e.clientY-d.y)/d.height*100;
 if(d.kind==='photo')setPhotos(p=>p.map((x,i)=>i===selected?{...x,offsetX:clamp(d.startX+dx,-60,60),offsetY:clamp(d.startY+dy,-60,60)}:x));
 else if(d.kind==='nameplate'){
  const snap=(value:number,min:number,max:number)=>Math.abs(value-50)<=2?50:clamp(value,min,max);
  const halfWidth=nameplateWidth/2,halfHeight=halfWidth*d.width/(nameplateRatio*d.height);
  const x=snap(d.startX+dx,halfWidth,100-halfWidth);
  const y=snap(d.startY+dy,halfHeight,100-halfHeight);
  setPhotos(p=>p.map((photo,i)=>i===selected&&photo.nameplate?{...photo,nameplate:{...photo.nameplate,x,y}}:photo));
 }
 else setPhotos(p=>p.map((x,i)=>i===selected?{...x,captionX:clamp(d.startX+dx,5,95),captionY:clamp(d.startY+dy,8,92)}:x));
}
function endDrag(e?:React.PointerEvent<HTMLElement>){
 if(e&&!touchesRef.current.delete(e.pointerId))return;
 if(touchesRef.current.size===1){
  pinchRef.current=null;
  const remaining=Array.from(touchesRef.current.values())[0];
  const rect=e?.currentTarget.closest('.previewFrame')?.getBoundingClientRect();
  if(rect&&current)dragRef.current={x:remaining.x,y:remaining.y,startX:current.offsetX??0,startY:current.offsetY??0,kind:'photo',width:rect.width,height:rect.height};
  return;
 }
 if(touchesRef.current.size>0)return;
 if(dragRef.current?.kind==='nameplate')setMovingNameplate(false);
 dragRef.current=null;pinchRef.current=null;
 const before=gestureStartRef.current;
 gestureStartRef.current=null;
 if(before&&before!==photos){setUndoStack(stack=>[...stack.slice(-19),before]);setRedoStack([])}

}

const musicInput=useRef<HTMLInputElement>(null);
const previewBgmSource=useRef<AudioBufferSourceNode|null>(null);
const previewBgmRequest=useRef(0);
const decodedSong=useRef<{key:string;buffer:Promise<AudioBuffer>}|null>(null);
const preloadedSong=useRef<{key:string;buffer:Promise<AudioBuffer>}|null>(null);
const soundCtx=useRef<AudioContext|null>(null);
const bgmMaster=useRef<GainNode|null>(null);
const synthOutput=useRef<GainNode|null>(null);
const activeSwitchGain=useRef<{id:string;node:GainNode;fadeNode?:GainNode}|null>(null);
const synthTimer=useRef<number|null>(null);
const [bgm,setBgm]=useState<'none'|'gentle'|'bright'|'file'>('gentle');
const [musicLoading,setMusicLoading]=useState(false);
const [audioFile,setAudioFile]=useState<Song|null>(null);
const [volume,setVolume]=useState(65);
const [bgmStart,setBgmStart]=useState(0);
const [bgmOffset,setBgmOffset]=useState(0);
const [musicSwitches,setMusicSwitches]=useState<MusicSwitch[]>([]);
const switchInput=useRef<HTMLInputElement>(null);
const switchTimers=useRef<number[]>([]);

const bgmDelay=useRef<number|null>(null);
const [pauseBgmDuringVideo,setPauseBgmDuringVideo]=useState(true);
const [videoFade,setVideoFade]=useState(defaultVideoFade);
const previewBgmLevel=useRef(1);
const [previewVideoScene,setPreviewVideoScene]=useState<number|null>(null);
const [previewVideoBlocked,setPreviewVideoBlocked]=useState(false);
 const [singlePreviewPlaying,setSinglePreviewPlaying]=useState(false);
 useScreenWakeLock(playing||singlePreviewPlaying);
 const singlePreviewRange=useRef<{url:string;start:number;end:number}|null>(null);
const [audioInterrupted,setAudioInterrupted]=useState(false);
const interruptPreview=useRef(()=>{});
const [musicError,setMusicError]=useState('');
const [musicPlaying,setMusicPlaying]=useState(false);
const [exporting,setExporting]=useState(false);
const [exportProgress,setExportProgress]=useState(0);
const [exportError,setExportError]=useState('');
const [exportResult,setExportResult]=useState<{url:string;name:string;blob:Blob}|null>(null);
const exportUrl=useRef<string|null>(null);
useEffect(()=>()=>{if(exportUrl.current)URL.revokeObjectURL(exportUrl.current)},[]);
useEffect(()=>{void refreshProjects().catch(()=>setDraftInfo('保存作品を読み取れませんでした'))},[]);
useEffect(()=>{if(step==='home'&&!shared&&!viewOnly)trackOpen()},[step,shared,viewOnly]);
 useEffect(()=>{
  const linked=/^#(?:share|watch)=/.test(window.location.hash);
  if(step==='home'&&!linked&&!shared&&!viewOnly)trackPage('home');
  else if(step==='edit'&&shared)trackPage(viewOnly?'watch':'shared');
  else if(step==='edit'&&!linked&&!viewOnly)trackPage('create');
 },[step,shared?.token,viewOnly]);
useEffect(()=>()=>{Object.values(thumbRef.current).forEach(url=>URL.revokeObjectURL(url))},[]);
const photosRef=useRef<Photo[]>([]);
const photoStrip=useRef<HTMLDivElement>(null);
useEffect(()=>{photosRef.current=photos},[photos]);
useEffect(()=>()=>{photosRef.current.forEach(p=>URL.revokeObjectURL(p.url))},[]);
useEffect(()=>()=>{if(audioFile)URL.revokeObjectURL(audioFile.url)},[audioFile?.url]);
useEffect(()=>{if(bgmMaster.current)bgmMaster.current.gain.value=previewBgmLevel.current*bgmGainValue(volume)},[volume]);
useEffect(()=>{
 const active=activeSwitchGain.current;
 const track=active&&musicSwitches.find(m=>m.id===active.id);
 if(active&&track)active.node.gain.value=bgmTrackGainValue(track.volume,volume);
},[musicSwitches,volume]);
const openingClip=opening==='upload'?openingMedia:null;
const endingClip=endingStyle==='upload'?endingMedia:null;
const [syncRhythm,setSyncRhythm]=useState(false);
const manualIntro=opening==='none'?0:opening==='upload'?openingClip?.duration??0:openingDuration;
const baseIntro=syncRhythm&&manualIntro>0&&openingClip?.kind!=='video'?6:manualIntro;
const endingLead=endingClip?pageTurnVideoLead({...endingClip,effect:endingTransition},photos.length>0):0;
const outro=endingStyle==='none'?0:endingStyle==='upload'?(endingClip?.duration??0)+endingLead:endingDuration;
const playingCard=phase==='intro'?openingClip:phase==='outro'?endingClip:null;
const playingVideo=phase==='photos'?photos[playIndex]?.kind==='video':playingCard?.kind==='video';
const baseDurations=useMemo(()=>{
 if(mode==='photo')return photos.map(p=>p.duration);
 const videos=photos.filter(p=>p.kind==='video');
 const available=musicSeconds-baseIntro-outro-videos.reduce((sum,p)=>sum+p.duration,0);
 const seconds=Math.max(1,available/Math.max(1,photos.length-videos.length));
 return photos.map(p=>p.kind==='video'?p.duration:seconds);
},[photos,mode,musicSeconds,baseIntro,outro]);
const videoLeads=useMemo(()=>photos.map((photo,index)=>pageTurnVideoLead(photo,index>0||baseIntro>0)),[photos,baseIntro]);
const [beatCount,setBeatCount]=useState<BeatCount>(8);
function changeRhythm(enabled:boolean,count:BeatCount){
 stopMusic();
 setPlaying(false);
 setScrubbing(false);
 setPreviewPosition(0);
 setBeatCount(count);
 setSyncRhythm(enabled);
}
const [analysis,setAnalysis]=useState<{key:string;data:Map<string,Awaited<ReturnType<typeof analyzeSong>>>;failed:boolean}>();
const trackRhythm=(song:MusicSwitch)=>song.syncRhythm??syncRhythm;
const anyRhythm=syncRhythm||musicSwitches.some(trackRhythm);
const songKey=(song:Song)=>JSON.stringify([song.url,song.cuts??[]]);
const rhythmKey=anyRhythm?JSON.stringify([...new Map([
 ...(syncRhythm&&bgm==='file'&&audioFile?[audioFile]:[]),...musicSwitches.filter(trackRhythm)
].map(song=>[songKey(song),{url:song.url,cuts:song.cuts}])).values()]):'';
useEffect(()=>{
 if(!rhythmKey)return;
 let cancelled=false;
 async function analyze(){
  const data=new Map<string,Awaited<ReturnType<typeof analyzeSong>>>();
  let failed=false;
  for(const song of JSON.parse(rhythmKey)){
   if(cancelled)return;
   try{data.set(songKey(song),await analyzeSong(song))}
   catch{failed=true}
  }
  if(!cancelled)setAnalysis({key:rhythmKey,data,failed});
 }
 void analyze();
 return ()=>{cancelled=true};
},[rhythmKey]);
const analyzing=anyRhythm&&analysis?.key!==rhythmKey;
const {intro,computed,rhythmBeats}=useMemo(()=>{
 if(!anyRhythm||analyzing||!analysis)return {intro:baseIntro,computed:baseDurations.map((seconds,index)=>photos[index].kind!=='video'&&Number.isFinite(photos[index].rhythmDurationOverride)?Math.max(.5,Math.min(30,photos[index].rhythmDurationOverride!)):seconds),rhythmBeats:photos.map(()=>null as BeatCount|null)};
 const scenes=photos.map((photo,index)=>{
  const fixed=photo.kind==='video';
  const fade=photo.effect==='fade'||(photo.effect==='random'&&index%4===0);
  return {duration:baseDurations[index],rhythmDuration:defaultPhotoDuration,durationOverride:fixed?undefined:photo.rhythmDurationOverride,lead:videoLeads[index],fixed,midpoint:fade&&!fixed?1:0};
 });
 const tracks=musicSwitches.map(song=>{
  const index=song.anchor==='photo'?photos.findIndex(photo=>photo.id===song.photoId):-1;
  const enabled=song.syncRhythm??syncRhythm;
  return {start:song.start,page:index>=0?index:undefined,offset:song.offset,rhythm:enabled?analysis.data.get(songKey(song)):undefined,beats:enabled?readBeatCount(song.photoBeats??beatCount):null,shift:song.rhythmShift,startDelay:song.startDelay};
 });
 const period=bgm==='gentle'?1.3:0.85;
 const rhythm=bgm==='file'?audioFile&&analysis.data.get(songKey(audioFile)):{period,downbeat:0,length:Infinity};
 const first={start:bgmStart,offset:bgm==='file'?bgmOffset:0,rhythm:syncRhythm?rhythm??undefined:undefined,beats:syncRhythm?beatCount:null};
 const includeFirst=bgm!=='none'&&!tracks.some(song=>song.page===undefined&&song.start<=bgmStart);
 return alignPhotos(baseIntro,openingClip?.kind==='video',scenes,includeFirst?[first,...tracks]:tracks,beatCount,syncRhythm);
},[anyRhythm,syncRhythm,beatCount,analyzing,analysis,baseDurations,baseIntro,openingClip?.kind,photos,videoLeads,musicSwitches,bgm,bgmStart,bgmOffset,audioFile]);
const sceneDurations=useMemo(()=>computed.map((seconds,index)=>seconds+videoLeads[index]),[computed,videoLeads]);
const sceneStarts=useMemo(()=>{
 const starts=[intro];
 for(const seconds of sceneDurations)starts.push(starts[starts.length-1]+seconds);
 return starts;
},[sceneDurations,intro]);
const outroStart=sceneStarts[sceneStarts.length-1];
const total=outroStart+outro;
function previewSceneAt(position:number){
 if(position<intro)return {phase:'intro',index:0,offset:position} as const;
 if(position>=outroStart&&outro>0)return {phase:'outro',index:0,offset:position-outroStart} as const;
 if(position>=outroStart){const index=computed.length-1;return {phase:'photos',index,offset:sceneDurations[index]??0} as const;}
 const index=sceneStarts.findIndex(start=>start>position)-1;
 return {phase:'photos',index,offset:position-sceneStarts[index]} as const;
}
// Fetch only the selected scene, and one upcoming scene while playing.
const watchScene=photos.length?(playing?{phase,index:playIndex}:previewSceneAt(previewPosition>=total?0:previewPosition)):null;
const watchCurrentUrl=viewOnly&&watchScene?(watchScene.phase==='intro'?(openingClip?.url??(opening==='curtain'&&photos[0]?.kind!=='video'?photos[0]?.url:undefined)):watchScene.phase==='outro'?endingClip?.url:photos[watchScene.index]?.url):undefined;
const watchNextUrl=viewOnly&&playing?(phase==='intro'?photos[0]?.url:phase==='photos'?(photos[playIndex+1]?.url??(outro>0?endingClip?.url:undefined)):undefined):undefined;
const watchMediaPending=!!watchCurrentUrl&&!resolveWatchUrl(watchCurrentUrl);
useEffect(()=>{
 if(!viewOnly||!watchCurrentUrl||resolveWatchUrl(watchCurrentUrl))return;
 let active=true;
 setWatchError('');
 void ensureWatchAsset(watchCurrentUrl).catch(error=>{if(active)setWatchError(watchErrorMessage(error))});
 return()=>{active=false};
},[viewOnly,watchCurrentUrl,watchRetry]);
useEffect(()=>{
 if(!viewOnly||!playing||!watchNextUrl||watchNextUrl===watchCurrentUrl||resolveWatchUrl(watchNextUrl))return;
 void ensureWatchAsset(watchNextUrl).catch(()=>{/* Retry at the scene boundary. */});
},[viewOnly,playing,watchNextUrl,watchCurrentUrl]);
const positionLabel=(seconds:number)=>{
 const whole=Math.floor(seconds);
 return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0');
};
const switchAt=(m:MusicSwitch)=>m.anchor==='photo'&&m.photoId?sceneStarts[Math.max(0,photos.findIndex(p=>p.id===m.photoId))]:m.start;
const previewEpoch=useRef(0);
const watchAttempt=useRef<{started:boolean;fromBeginning:boolean}|null>(null);
const lastVideoKey=useRef<number|null>(null);
const orderedSwitches=[...musicSwitches].sort((a,b)=>switchAt(a)-switchAt(b));
// Rebuild pending track switches when editing changes the movie timeline.
const musicTimeline=JSON.stringify([sceneStarts,outro,bgm,bgmStart,bgmOffset,audioFile?.url,audioFile?.cuts,
 orderedSwitches.map(m=>[m.url,switchAt(m),m.offset,m.cuts,m.fade,m.fadeOut,m.fadeIn,m.startDelay])]);
useEffect(()=>{
 if(!playing)return;
 const start=phase==='intro'?0:phase==='outro'?outroStart:sceneStarts[playIndex];
 if(start===undefined)return;
 stopMusic('reschedule');

 scheduleMusic(start+sceneOffset);
},[musicTimeline]);

useEffect(()=>{
if(!playing||photos.length===0)return;
if(playingVideo&&previewVideoScene!==sceneKey)return;
if(viewOnly&&watchAttempt.current&&!watchAttempt.current.started){
 watchAttempt.current.started=true;trackWatch('start');
}
const seconds=phase==='intro'?intro:phase==='outro'?outro:sceneDurations[playIndex];
const offset=phase==='photos'?Math.max(sceneOffset,videoLeads[playIndex]??0):phase==='outro'?Math.max(sceneOffset,endingLead):sceneOffset;
const sceneStart=phase==='intro'?0:phase==='outro'?outroStart:sceneStarts[playIndex];
// Keep every photo on the same clock as the music, including after a seek.
const plannedStart=previewEpoch.current+(sceneStart+offset)*1000;
if(playingVideo&&performance.now()-plannedStart>50&&lastVideoKey.current!==sceneKey){
 // Preserve the full clip if the browser needed extra time to start it.
 stopMusic('reschedule');

 scheduleMusic(sceneStart+offset);
}
if(playingVideo)lastVideoKey.current=sceneKey;
const startedAt=previewEpoch.current+(sceneStart+offset)*1000;
setPreviewPosition(sceneStart+offset);
const progress=window.setInterval(()=>setPreviewPosition(Math.min(sceneStart+seconds,sceneStart+offset+(performance.now()-startedAt)/1000)),100);
let cancelled=false;
const timer=window.setTimeout(()=>{
  window.clearInterval(progress);
  const video=previewVideo.current;
  if(playingVideo)setLastVideoFrame('');
  if(playingVideo&&video?.videoWidth&&video.readyState>=2){
   const canvas=document.createElement('canvas');
   canvas.width=Math.min(640,video.videoWidth);
   canvas.height=Math.round(canvas.width*video.videoHeight/video.videoWidth);
   try{canvas.getContext('2d')?.drawImage(video,0,0,canvas.width,canvas.height);setLastVideoFrame(canvas.toDataURL('image/jpeg',.85));}catch{}
  }
 const advance=()=>{
 setSceneOffset(0);
 if(phase==='intro'){setPhase('photos');setPlayIndex(0)}
 else if(phase==='photos'&&playIndex<photos.length-1){setPlayIndex(i=>i+1)}
 else if(phase==='photos'&&outro>0){
  setPhase('outro');
 }
 else{
  if(viewOnly&&watchAttempt.current?.started&&watchAttempt.current.fromBeginning)trackWatch('complete');
  watchAttempt.current=null;setPlaying(false);setPhase('intro');setPlayIndex(0);setPreviewPosition(0)
 }
 setSceneKey(k=>k+1);
 };
 const nextUrl=viewOnly?(phase==='intro'?photos[0]?.url:phase==='photos'?(photos[playIndex+1]?.url??(outro>0?endingClip?.url:undefined)):undefined):undefined;
 if(nextUrl&&!resolveWatchUrl(nextUrl)){
  const nextStart=sceneStart+seconds;
  setWatchBuffering(true);
  stopMusic('reschedule');
  video?.pause();
  setPreviewPosition(nextStart);
  void ensureWatchAsset(nextUrl).then(()=>{
   if(cancelled)return;
   setWatchBuffering(false);
   scheduleMusic(nextStart);
   advance();
  }).catch(error=>{
   if(cancelled)return;
   setWatchBuffering(false);
   seekPreview(nextStart);
   setWatchError(watchErrorMessage(error));
  });
 }else advance();
},Math.max(0,startedAt+(seconds-offset)*1000-performance.now()));
return()=>{cancelled=true;window.clearTimeout(timer);window.clearInterval(progress)};
},[playing,phase,playIndex,photos,sceneDurations,videoLeads,previewVideoScene,sceneKey,sceneOffset,sceneStarts,outroStart,intro,outro,playingVideo,endingLead,endingTransition,musicTimeline]);
function readVideoDuration(url:string){
 return new Promise<number>(resolve=>{
  const video=document.createElement('video');
  video.preload='metadata';
  const timer=window.setTimeout(()=>finish(5),5000);
  function finish(seconds:number){
   window.clearTimeout(timer);
   video.onloadedmetadata=null;
   video.onerror=null;
   video.removeAttribute('src');
   video.load();
   resolve(seconds);
  }
  video.onloadedmetadata=()=>finish(Number.isFinite(video.duration)?Math.max(0.001,video.duration):5);
  video.onerror=()=>finish(5);
  video.src=url;
  video.load();
 });
}
function readCardMedia(url:string,kind:CardMedia['kind']):Promise<number>{
 return new Promise((resolve,reject)=>{
  const media=kind==='video'?document.createElement('video'):new Image();
  const timer=window.setTimeout(()=>finish(0),10000);
  function finish(seconds:number){
   clearTimeout(timer);
   media.removeAttribute('src');
   if(seconds>0)resolve(seconds);else reject(Error('画像または動画を読み込めませんでした。'));
  }
  media.onerror=()=>finish(0);
  if(media instanceof HTMLVideoElement){
   media.preload='metadata';
   media.onloadedmetadata=()=>finish(Number.isFinite(media.duration)?media.duration:0);
  }else media.onload=()=>finish(6);
  media.src=url;
 });
}
async function uploadCard(side:CardSide,file:File|undefined){
 if(!file)return;
 const request=side==='opening'?openingRequest:endingRequest;
 const sequence=++request.current;
 const kind=file.type.startsWith('video/')||/\.(mov|mp4|m4v|webm)$/i.test(file.name)?'video':'image';
 const url=URL.createObjectURL(file);
 setCardError('');
 try{
  const duration=await readCardMedia(url,kind);
  if(sequence!==request.current){URL.revokeObjectURL(url);return;}
  const media:CardMedia={id:cardFileId(side),name:file.name,kind,url,duration,effect:'none'};
  setPlaying(false);stopMusic();setScrubbing(false);setPreviewPosition(0);
  if(side==='opening')setOpeningMedia(media);else setEndingMedia(media);
  if(!shared&&!viewOnly&&!pendingShareToken.current)trackUsage('add');
 }catch(error){
  URL.revokeObjectURL(url);
  if(sequence===request.current)setCardError(error instanceof Error?error.message:'素材を読み込めませんでした。');
 }
}
function changeEndingDuration(value:number){
 if(!Number.isFinite(value)||playing||exporting)return;
 const seconds=Math.round(Math.min(30,Math.max(1,value))*10)/10;
 if(endingStyle==='upload'&&endingMedia?.kind==='image')setEndingMedia({...endingMedia,duration:seconds});
 else setEndingDuration(seconds);
 setScrubbing(false);setPreviewPosition(outroStart);
}
function cardPicker(side:CardSide,media:CardMedia|null){
 return <><label>画像・動画を選ぶ
  <input type="file" accept="image/*,video/*,.mov,.mp4,.m4v,.webm" onChange={e=>{
   const file=e.currentTarget.files?.[0];e.currentTarget.value='';
   void uploadCard(side,file);
  }}/>
 </label>{media?<p className="note">{media.name}（{media.duration.toFixed(1)}秒）</p>:null}
 {cardError?<p className="musicError" role="alert">{cardError}</p>:null}</>;
}
function prependDirectMedia(items:Photo[]){
 if(items.length&&!shared&&!viewOnly&&!pendingShareToken.current)trackUsage('add');
 const previous=photosRef.current;
 if(previous.length)setUndoStack(stack=>[...stack.slice(-19),previous]);
 setRedoStack([]);
 setPhotos(current=>[...items,...current]);
 selectPreviewScene(0);
 setEditPage('main');
 setStep('edit');
 if(photoStrip.current)photoStrip.current.scrollLeft=0;
}
async function addPhotos(files:FileList|null){
 if(!files?.length||importing)return;
 const chosenFiles=Array.from(files);
 const selectedFiles=chosenFiles.flatMap(file=>{
  const video=file.type.startsWith('video/')||/\.(mov|mp4|m4v|webm)$/i.test(file.name);
  const photo=file.type.startsWith('image/')||/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?)$/i.test(file.name);
  return video||photo?[{file,video}]:[];
 });
 if(!selectedFiles.length){
  setImportNotice('追加できる写真や動画を選んでください。');
  return;
 }
 setImporting(true);
 setImportNotice('写真・動画を読み込み中…');
 const urls:string[]=[];
 try {
  const items=await Promise.all(selectedFiles.map(async ({file,video}):Promise<Photo>=>{
   const url=URL.createObjectURL(file);
   urls.push(url);
   const seconds=video?await readVideoDuration(url):defaultPhotoDuration;
   return {id:id(),kind:video?'video':'image',name:file.name,url,duration:seconds,sourceDuration:video?seconds:undefined,trimStart:0,keepAudio:video,effect:video?'none':'fade'};
  }));
  prependDirectMedia(items);
  setImportNotice(items.length+'件を本編の先頭に追加しました。'+(selectedFiles.length<chosenFiles.length?' 対応していないファイルは追加できませんでした。':''));
 } catch {
  urls.forEach(url=>URL.revokeObjectURL(url));
  setImportNotice('写真・動画を読み込めませんでした。ファイルを選び直してください。');
 } finally {
  setImporting(false);
 }
}
async function prepareVoiceMix(){
 if(!mixImage||mixVideos.length<2||importing)return;
 setImporting(true);
 setPlaying(false);stopMusic();
 setMixResult(null);
 setMixNotice('動画の音声を読み込んでいます…');
 let context:AudioContext|undefined;
 const imageUrl=URL.createObjectURL(mixImage);
 try{
  context=new AudioContext();
  await context.resume();
  const audio=await mixVideoAudio(context,mixVideos,mixMode);
  const duration=audio.duration;
  const {exportMovie}=await import('./exportMovie');
  const {blob,extension}=await exportMovie({
   photos:[{url:imageUrl,kind:'image',duration,effect:'none'}],durations:[duration],
   opening:'none',endingStyle:'none',title:'',ending:'',sticker:'none',curtainColor:'red',aspect,
   bgm:'none',volume:0,voiceMix:{context,buffer:audio},
   onProgress:value=>setMixNotice('音声と画像を合成中… '+value+'%'),
  });
  setMixResult({blob,url:URL.createObjectURL(blob),extension,duration});
  setMixNotice('合成できました。再生してご確認ください。');
 }catch(error){
  setMixNotice(error instanceof Error?error.message:'音声を合成できませんでした。');
 }finally{
  URL.revokeObjectURL(imageUrl);
  if(context&&context.state!=='closed')void context.close().catch(()=>{});
  setImporting(false);
 }
}
function addVoiceMix(){
 if(!mixResult||importing||draftBusy)return;
 const {blob,extension,duration}=mixResult;
 prependDirectMedia([{
  id:id(),kind:'video',name:'音声合成.'+extension,url:URL.createObjectURL(blob),
  duration,sourceDuration:duration,trimStart:0,keepAudio:true,effect:'none',
 }]);
 setMixVideos([]);setMixImage(null);setMixResult(null);setMixOpen(false);
 setImportNotice('音声と画像を合成し、本編の先頭に追加しました。');
}
function importSelectedMedia(event:ChangeEvent<HTMLInputElement>){
 const input=event.currentTarget;
 void addPhotos(input.files);
 input.value='';
}
function remove(i:number){
 const photo=photos[i];
 if(!photo||!window.confirm((i+1)+'番目の'+(photo.kind==='video'?'動画':'写真')+'を本編から削除しますか？'))return;
 setUndoStack(stack=>[...stack.slice(-19),photos]);
 setRedoStack([]);
 restorePhotoList(photos.filter(item=>item.id!==photo.id));
}
function restorePhotoList(next:Photo[]){
 previewVideo.current?.pause();
 stopMusic();
 setPlaying(false);
 setScrubbing(false);
 setPreviewPosition(0);
 setPhotos(next);
 setSelected(index=>Math.max(0,Math.min(index,next.length-1)));
 setSceneKey(key=>key+1);
}
function revealThumbnail(index:number){
 const strip=photoStrip.current;
 const thumb=strip?.children[index];
 if(strip&&thumb){
  const bounds=strip.getBoundingClientRect();
  const target=thumb.getBoundingClientRect();
  if(target.left<bounds.left)strip.scrollLeft+=target.left-bounds.left;
  else if(target.right>bounds.right)strip.scrollLeft+=target.right-bounds.right;
 }
}
const pendingMove=useRef(false);
function moveSelected(to:number){
 if(to<0||to>=photos.length||to===selected)return;
 const next=[...photos];
 const [item]=next.splice(selected,1);
 next.splice(to,0,item);
 setUndoStack(stack=>[...stack.slice(-19),photos]);
 setRedoStack([]);
 pendingMove.current=true;
 setPhotos(next);
 selectPreviewScene(to);
}
useEffect(()=>{
 if(!pendingMove.current)return;
 // Durations and transition leads depend on the new order.
 setPreviewPosition(sceneStarts[selected]);
 pendingMove.current=false;
},[sceneStarts,selected]);
const toneGesture=useRef<'idle'|'start'|'editing'>('idle');
function endToneGesture(){toneGesture.current='idle'}
function update(i:number,patch:Partial<Photo>,record=true){setPhotos(p=>{
 if(record){setUndoStack(stack=>[...stack.slice(-19),p]);setRedoStack([])}
 return p.map((v,j)=>j===i?{...v,...patch}:v)})}
function undo(){if(!undoStack.length)return;setRedoStack(x=>[...x,photos]);restorePhotoList(undoStack[undoStack.length-1]);setUndoStack(x=>x.slice(0,-1))}
function redo(){if(!redoStack.length)return;setUndoStack(x=>[...x,photos]);restorePhotoList(redoStack[redoStack.length-1]);setRedoStack(x=>x.slice(0,-1))}
function applyTransition(scope:typeof transitionScope,effect:Photo['effect']){
 const targets=photos.filter((photo,index)=>scope==='all'||(scope==='one'&&index===selected)||(scope==='chosen'&&transitionTargets.includes(photo.id)));
 if(!targets.length)return;
 const ids=new Set(targets.map(photo=>photo.id));
 if(targets.some(photo=>photo.effect!==effect)){
  setUndoStack(stack=>[...stack.slice(-19),photos]);
  setRedoStack([]);
  setPhotos(previous=>previous.map(photo=>ids.has(photo.id)?{...photo,effect}:photo));
 }
 setTransitionNotice(scope==='all'?'すべての写真・動画（'+targets.length+'ページ）に適用しました。':targets.length+'ページに適用しました。');
}
function applyAll(){if(!current||current.kind==='video')return;setUndoStack(x=>[...x.slice(-19),photos]);setRedoStack([]);setPhotos(p=>p.map(x=>x.kind==='video'?x:({...x,sticker:current.sticker,caption:current.caption,zoom:current.zoom,offsetX:current.offsetX,offsetY:current.offsetY,captionX:current.captionX,captionY:current.captionY,captionFont:current.captionFont,captionColor:current.captionColor,captionSize:current.captionSize,captionWeight:current.captionWeight,captionOutline:current.captionOutline,captionOutlineColor:current.captionOutlineColor,captionBackground:current.captionBackground,captionMotion:current.captionMotion,effect:current.effect,duration:syncRhythm?x.duration:current.duration})))}

const current=photos[selected];
 const [volumeComparison,setVolumeComparison]=useState<{key:string;loading:boolean;message:string}|null>(null);
 const volumeComparisonKey=current?JSON.stringify([current.id,current.url,current.audioVolume,current.audioOutputVolume,current.audioNormalized,current.audioGainRange,current.keepAudio,current.trimStart,current.duration]):'';
 async function compareSelectedVolume(){
  if(!current||current.kind!=='video'||playing||singlePreviewPlaying||volumeComparison?.loading)return;
  const clip=current,key=volumeComparisonKey;
  setVolumeComparison({key,loading:true,message:'音量を測定中…'});
  let context:AudioContext|undefined;
  try{
   context=new AudioContext();
   const blob=snapshotBlobs.current.get(clip.url)??await (await fetch(clip.url)).blob();
   const audio=await decodeVideoAudio(context,blob);
   const r=await measureClipVolumeChange(audio,clip.trimStart??0,clip.duration,clip.keepAudio===false?0:clipGainValue(clip.audioVolume),clip.audioNormalized===true,clip.keepAudio===false?undefined:validAudioGainRange(clip.audioGainRange),clipOutputGain(clip.audioOutputVolume));
   const fmt=(n:number)=>n.toFixed(1);
   setVolumeComparison({key,loading:false,message:'元の音量 '+fmt(r.original)+' dBFS → 調整後 '+fmt(r.adjusted)+' dBFS（'+(r.delta>=0?'+':'')+fmt(r.delta)+' dB）'+(clip.duration>30?'　冒頭30秒の平均。':'　選択範囲の平均。')});
  }catch{setVolumeComparison({key,loading:false,message:'音量を測定できませんでした。音声形式をご確認ください。'});}
  finally{if(context&&context.state!=='closed')void context.close().catch(()=>{});}
 }

 const voiceVideos=photos.filter(p=>p.kind==='video'&&p.keepAudio!==false);
 // Include direct imports within the message section, not just submission filenames.
 const isNamedMessage=(p:Photo)=>/(メッセージ動画|動画メッセージ|先生へのメッセージ)/.test([p.name,p.caption].filter(Boolean).join(' ').normalize('NFKC'));
 const namedMessageStart=photos.findIndex(p=>isNamedMessage(p));
 const firstMessageVideo=namedMessageStart<0?-1:photos.findIndex((p,i)=>i>=namedMessageStart&&p.kind==='video');
 let messageSectionStart=firstMessageVideo;
 while(messageSectionStart>0&&photos[messageSectionStart-1]?.kind==='video')messageSectionStart--;
 const defaultVoiceIds=voiceVideos.filter(p=>hasAudibleClipAudio(clipGainValue(p.audioVolume),validAudioGainRange(p.audioGainRange))&&(isNamedMessage(p)||messageSectionStart<0||photos.indexOf(p)>=messageSectionStart)).map(p=>p.id);
 const chosenVoiceIds=new Set(normalizeIds??defaultVoiceIds);
 const voiceTargets=voiceVideos.filter(p=>!p.audioVolumeLocked&&chosenVoiceIds.has(p.id));
 const appliedOutputPercents=[...new Set(voiceTargets.map(p=>Math.round(clipOutputGain(p.audioOutputVolume)*100)))];
 function applyMessageOutput(){
  if(!voiceTargets.length||normalizing||draftBusy||importing||playing||exporting||viewOnly)return;
  const ids=new Set(voiceTargets.map(p=>p.id));
  const changed=photos.filter(p=>ids.has(p.id)&&clipOutputGain(p.audioOutputVolume)!==messageOutputPercent/100);
  if(!changed.length){setNormalizeNotice('対象動画はすでにこの音量です。');return;}
  previewVideo.current?.pause();stopMusic();releaseClipContext();
  setUndoStack(stack=>[...stack.slice(-19),photos]);setRedoStack([]);
  setPhotos(photos.map(p=>ids.has(p.id)?{...p,audioOutputVolume:messageOutputPercent===100?undefined:messageOutputPercent}:p));
  setExportResult(null);
  setNormalizeNotice(changed.length+'本の仕上げ音量を'+messageOutputPercent+'%に設定しました。');
 }
 async function normalizeMessageVideos(){
  if(!voiceTargets.length||normalizing||draftBusy||importing||playing||exporting||viewOnly)return;
  const before=photos;
  const targets=[...voiceTargets];
  setNormalizing(true);setDraftBusy(true);setNormalizeNotice('動画の音量を解析しています…');
  previewVideo.current?.pause();stopMusic();
  let context:AudioContext|undefined;
  const results=new Map<string,number>();
  let skipped=0,limited=0;
  try{
   context=new AudioContext();
   for(let i=0;i<targets.length;i++){
    const p=targets[i];
    if(photosRef.current!==before){setNormalizeNotice('素材や編集内容が変更されたため中止しました。もう一度お試しください。');return;}
    setNormalizeNotice('音量を解析中… '+(i+1)+' / '+targets.length+'本');
    // Let the status repaint between files; keep only one decoded video in memory.
    await new Promise<void>(resolve=>window.setTimeout(resolve,0));
    try{
     const source=snapshotBlobs.current.get(p.url)??await (await fetch(p.url)).blob();
     const audio=await decodeVideoAudio(context,source);
     const result=normalizedClipVolume(audio,p.trimStart??0,p.duration);
     if(!result){skipped++;continue}
     results.set(p.id,result.volume);
     if(result.limited)limited++;
    }catch{skipped++}
   }
   if(photosRef.current!==before){setNormalizeNotice('素材や編集内容が変更されたため中止しました。もう一度お試しください。');return;}
   if(results.size){
    const changed=before.some(p=>results.has(p.id)&&(!p.audioNormalized||results.get(p.id)!==Math.round(clipGainValue(p.audioVolume)*100)));
    if(changed){
     setUndoStack(stack=>[...stack.slice(-19),before]);setRedoStack([]);
     setPhotos(before.map(p=>results.has(p.id)?{...p,audioVolume:results.get(p.id)!,audioNormalized:true}:p));
     setExportResult(null);
    }
    setNormalizeNotice(results.size+'本の音量を調整しました。'+(limited?' '+limited+'本は元の声が小さいため増幅上限に達しました。':'')+(skipped?' '+skipped+'本は無音または音声を読み取れず変更していません。':'')+' 個別の音量スライダーで微調整できます。');
   }else setNormalizeNotice('音声を解析できた動画がありません。無音や非対応の音声形式をご確認ください。');
  }catch{setNormalizeNotice('音声解析を開始できませんでした。もう一度お試しください。');}
  finally{if(context&&context.state!=='closed')void context.close().catch(()=>{});setNormalizing(false);setDraftBusy(false)}
 }

const submitterName=typeof current?.submitterName==='string'&&current.submitterName.trim()
 ?current.submitterName
 :current?.name.match(/^(.+)_(?:小さい頃と今|園生活の写真|メッセージ動画)_[a-f0-9]{8}(?:\s*\(\d+\))?\.(?:jpe?g|mp4|mov|webm)$/i)?.[1];
const displayedTransition=transitionScope==='one'?current?.effect??'fade':transitionChoice;
const [trimPreviewError,setTrimPreviewError]=useState('');
const trimming=editPage==='main'&&editTool==='duration'&&current?.kind==='video';
const trimStart=current?.trimStart??0;
const trimEnd=trimStart+(current?.duration??0);
const trimLimit=Math.max(trimEnd,current?.sourceDuration??0);
const minTrimLength=Math.min(0.1,trimLimit);
const trimTime=(seconds:number)=>seconds.toFixed(1)+'秒';
function adjustTrim(start:number,end:number,previewTime:number){
 if(playing)return;
 const video=previewVideo.current;
 if(video&&!scrubbing){
  video.pause();
  video.currentTime=previewTime;
 }
 setScrubbing(false);
 update(selected,{trimStart:start,duration:end-start});
}
function finishTrimPreview(video:HTMLVideoElement){
 const range=singlePreviewRange.current;
 if(playing||!range||scrubbing||video.seeking||video.src!==range.url)return;
 if(!video.ended&&(video.paused||video.currentTime<range.end))return;
 video.pause();
 singlePreviewRange.current=null;
 setSinglePreviewPlaying(false);
 try{video.currentTime=range.start}catch{}
}
async function previewTrim(){
 const video=previewVideo.current;
 if(!video||playing||scrubbing||previewMedia?.kind!=='video')return;
 if(singlePreviewRange.current){
  singlePreviewRange.current=null;setSinglePreviewPlaying(false);
  video.pause();releaseClipContext();return;
 }
 setTrimPreviewError('');
 setPlaybackSession(true);
 const start=visibleCard?0:activePhoto?.trimStart??0;
 const range={url:previewMedia.url,start,end:start+previewMedia.duration};
 const volume=visibleCard?undefined:activePhoto?.keepAudio===false?0:activePhoto?.audioVolume;
 const normalized=!visibleCard&&activePhoto?.audioNormalized===true;
 const level=clipGainValue(volume);
 const adjusted=needsAdjustedClipAudio(level,normalized,activeAudioRange,activeAudioOutput);
 video.pause();
 singlePreviewRange.current=range;
 setSinglePreviewPlaying(true);
 const valid=()=>singlePreviewRange.current===range&&previewVideo.current===video&&video.src===range.url;
 try{
  const ready=setPreviewClipVolume(volume,true,normalized,activeAudioRange,activeAudioOutput);
  if(adjusted){
   const graph=previewClipAudio.current;
   if(!graph)throw Error('音量調整を準備できませんでした。');
   const resumed=graph.context.state==='running'?Promise.resolve():graph.context.resume();
   await Promise.all([ready,resumed]);
   if(!valid())return;
   if(previewClipAudio.current!==graph||graph.clip?.url!==range.url||!graph.clip.buffer||graph.context.state!=='running')throw Error('調整後の音声を準備できませんでした。');
   video.muted=true;
  }
  if(!valid()){if(singlePreviewRange.current===range){singlePreviewRange.current=null;setSinglePreviewPlaying(false);}return;}
  video.currentTime=start;
  await video.play();
 }catch(error){
  if(singlePreviewRange.current!==range)return;
  singlePreviewRange.current=null;setSinglePreviewPlaying(false);
  releaseClipContext();
  if(!(error instanceof DOMException&&error.name==='AbortError'))setTrimPreviewError(error instanceof Error?error.message:'選んだ動画を再生できませんでした。');
 }
}
function resumeBlockedPreview(){
 const video=previewVideo.current;
 if(!video)return;
 setPlaybackSession(true);
 setPreviewClipVolume(visibleCard?undefined:activePhoto?.keepAudio===false?0:activePhoto?.audioVolume,true,!visibleCard&&activePhoto?.audioNormalized===true,activeAudioRange,activeAudioOutput);
 void video.play().catch(()=>setPreviewVideoBlocked(true));
}
const scrubScene=!playing&&scrubbing&&photos.length?previewSceneAt(Math.min(previewPosition,total)):null;
const previewIndex=playing&&phase==='photos'?playIndex:
 scrubScene?.phase==='photos'?scrubScene.index:null;
useLayoutEffect(()=>{
 if(editPage!=='main')return;
 if(previewIndex!==null&&previewIndex!==selected){
  setSelected(previewIndex);
  setTransitionScope('one');
  setTransitionNotice('');
 }
 revealThumbnail(previewIndex??selected);
},[editPage,previewIndex,selected,photos[0]?.url]);
const openingStill=!playing&&(scrubScene?scrubScene.phase==='intro':editPage==='opening');
const endingStill=!playing&&(scrubScene?scrubScene.phase==='outro':editPage==='ending');
const titleCardStill=openingStill||endingStill;
const showOpening=openingStill||(playing&&phase==='intro');
const showEnding=endingStill||(playing&&phase==='outro');
const activePhoto=photos[playing?playIndex:scrubScene?.index??selected];
const visibleCard=showOpening?openingClip:showEnding?endingClip:null;
const activeAudioOutput=!visibleCard&&activePhoto?.keepAudio!==false&&!titleCardStill&&(!playing||phase==='photos')?clipOutputGain(activePhoto?.audioOutputVolume):1;
const activeAudioRange=!visibleCard&&activePhoto?.keepAudio!==false&&!titleCardStill&&(!playing||phase==='photos')?validAudioGainRange(activePhoto?.audioGainRange):undefined;
 const rawPreviewMedia=visibleCard??(titleCardStill||playing&&phase!=='photos'?undefined:activePhoto);
 const mediaUrl=resolveWatchUrl(rawPreviewMedia?.url);
 const previewMedia=rawPreviewMedia&&mediaUrl?{...rawPreviewMedia,url:mediaUrl}:undefined;

useEffect(()=>{setPreviewClipVolume(visibleCard?undefined:activePhoto?.keepAudio===false?0:activePhoto?.audioVolume,false,!visibleCard&&activePhoto?.audioNormalized===true,activeAudioRange,activeAudioOutput)},[activePhoto?.id,activePhoto?.audioVolume,activePhoto?.audioNormalized,activePhoto?.audioGainRange,activePhoto?.audioOutputVolume,activePhoto?.keepAudio,visibleCard]);
const displayedSubtitleTime=scrubScene?.phase==='photos'?scrubScene.offset:subtitleTime;
const scrubVideoTime=scrubScene&&previewMedia?.kind==='video'?(visibleCard?0:activePhoto?.trimStart??0)+Math.max(0,scrubScene.offset-(scrubScene.phase==='photos'?videoLeads[scrubScene.index]??0:scrubScene.phase==='outro'?endingLead:0)):null;
const chosenTransition=activePhoto?.effect==='random'?['fade','wipe','circle','blur'][playIndex%4]:activePhoto?.effect;
const hasOpeningArtwork=opening==='fuji_graduation'||opening==='album'||openingClip?.kind==='image';
const transitionEffect=chosenTransition==='circle'&&playIndex===0&&intro===0?'none':chosenTransition;
const photoTransitionSettled=settledPhotoScene===sceneKey;
const showTransitionUnderlay=!photoTransitionSettled&&['fade','wipe','slideUp','circle','blinds','mosaic','heart','curtain'].includes(transitionEffect??'');
const lastMainPhoto=photos[photos.length-1];

const visibleNameplate=!titleCardStill&&!visibleCard&&(!playing||phase==='photos')?activePhoto?.nameplate:undefined;
const activeDuration=computed[playing?playIndex:selected]||duration;
const previousPhoto=phase==='outro'?lastMainPhoto:photos[playIndex-1];
const previousImage=previousPhoto?.kind==='video'?lastVideoFrame:resolveWatchUrl(previousPhoto?.url);
const activeRhythmBeats=rhythmBeats[playing?playIndex:selected];
const fadeSeconds=sceneFadeSeconds(activeDuration,activeRhythmBeats&&!playingVideo?fadeLength(activeRhythmBeats):undefined);
// Reuse the same DOM image from preload through the end of the crossfade.
const previewLayers: {photo:Photo;role:'previous'|'current'|'next'}[]=[];
if(playing&&phase==='photos'&&playIndex>0&&showTransitionUnderlay&&previousPhoto.kind!=='video'){
 previewLayers.push({photo:previousPhoto,role:'previous'});
}
if(!titleCardStill&&!visibleCard&&activePhoto&&activePhoto.kind!=='video'&&(!playing||phase==='photos'||phase==='intro'&&opening==='curtain')){
 previewLayers.push({photo:activePhoto,role:'current'});
}
const nextImage=playing&&phase!=='outro'?photos[phase==='intro'?0:playIndex+1]:undefined;
if(nextImage&&nextImage.kind!=='video'&&!previewLayers.some(layer=>layer.photo===nextImage))previewLayers.push({photo:nextImage,role:'next'});
function outgoingImage(src:string,photo:Photo,key?:string){
 const plate=photo.nameplate;
 return <div key={key} className="underlayClip" style={key?{position:'absolute',inset:0,zIndex:0,overflow:'hidden',pointerEvents:'none'}:undefined}>
  <img src={src} alt="" style={{filter:toneFilter(photo),width:"100%",height:"100%",objectFit:"contain",
   transform:'scale('+(photo.zoom??1)+') translate('+(photo.offsetX??0)+'%,'+(photo.offsetY??0)+'%)',
   scale:photo.effect==='zoom'?1.13:photo.effect==='slide'?1.06:1,
   translate:photo.effect==='slide'?'-5% 0':undefined
  }}/>
  {plate&&<div className="photoNameplate" style={{left:plate.x+'%',top:plate.y+'%',width:nameplateWidth+'%',aspectRatio:nameplateRatio}}>
   <PreviewNameplate plate={plate} image={plateImages[plate.color]}/>
  </div>}
 </div>;
}

const activeSubtitle=activePhoto?.subtitles?.find(c=>displayedSubtitleTime>=c.start&&displayedSubtitleTime<c.end);
const shownSticker=activePhoto?.sticker??sticker;
const symbols:Record<string,string>={bear:'🧸',rabbit:'🐰',camera:'📷',clapper:'🎬',bouquet:'💐',crown:'👑',graduation:'🎓',diploma:'📜',cake:'🎂',gift:'🎁',balloons:'🎈',rainbow:'🌈',star:'⭐',heart:'💗',music:'🎵',treble:'🎼',sparkles:'✨'};

useEffect(()=>{
 interruptPreview.current=()=>{
  document.querySelectorAll<HTMLMediaElement>('video,audio').forEach(media=>media.pause());
  if(playing){
   setPlaying(false);
   setScrubbing(true);
  }
  stopMusic();
  releaseClipContext();
  setPlaybackSession(false);
  if(playing||audioInterrupted)setAudioInterrupted(true);
 };
},[playing,audioInterrupted]);

useEffect(()=>{
 // Reclaim audio after tab restoration, not just when the tab becomes hidden.
 // No project state or media cache is reloaded.
 let wasHidden=document.hidden;
 const leave=()=>{wasHidden=true;interruptPreview.current()};
 const restore=()=>{
  if(document.hidden||!wasHidden)return;
  wasHidden=false;
  interruptPreview.current();
 };
 const onVisibility=()=>{if(document.hidden)leave();else restore()};
 const onPageShow=(event:PageTransitionEvent)=>{if(event.persisted)wasHidden=true;restore()};
 document.addEventListener('visibilitychange',onVisibility);
 document.addEventListener('freeze',leave);
 document.addEventListener('resume',restore);
 window.addEventListener('pagehide',leave);
 window.addEventListener('pageshow',onPageShow);
 window.addEventListener('focus',restore);
 return ()=>{
  document.removeEventListener('visibilitychange',onVisibility);
  document.removeEventListener('freeze',leave);
  document.removeEventListener('resume',restore);
  window.removeEventListener('pagehide',leave);
  window.removeEventListener('pageshow',onPageShow);
  window.removeEventListener('focus',restore);
 };
},[]);

function watchAudio(ctx:AudioContext){
 let started=ctx.state==='running';
 ctx.onstatechange=()=>{
  if(ctx!==soundCtx.current&&ctx!==previewClipAudio.current?.context)return;
  const state=String(ctx.state);
  if(state==='running')started=true;
  if(state==='interrupted'||(started&&state==='suspended'))interruptPreview.current();
 };
}

function releaseMusicContext(){
 const ctx=soundCtx.current;
 soundCtx.current=null;
 bgmMaster.current=null;
 if(ctx){ctx.onstatechange=null;if(ctx.state!=='closed')void ctx.close().catch(()=>{});}
}
useEffect(()=>()=>{stopMusic();decodedSong.current=null},[step]);

function stopMusic(reason:'stop'|'reschedule'|'switch'='stop'){
 const clearSwitches=reason!=='switch';
 setAudioInterrupted(false);
 if(clearSwitches){switchTimers.current.forEach(window.clearTimeout);switchTimers.current=[];}
 if(bgmDelay.current!==null){window.clearTimeout(bgmDelay.current);bgmDelay.current=null}
 previewBgmRequest.current++;
 if(previewBgmSource.current){
  const source=previewBgmSource.current;
  previewBgmSource.current=null;
  try{source.stop()}catch{/* A suspended audio source may already be stopped. */}
  source.disconnect();
 }
 activeSwitchGain.current?.node.disconnect();
 activeSwitchGain.current?.fadeNode?.disconnect();
 activeSwitchGain.current=null;
 if(synthTimer.current!==null){window.clearInterval(synthTimer.current);synthTimer.current=null}
 synthOutput.current?.disconnect();synthOutput.current=null;
 if(clearSwitches)previewBgmLevel.current=1;
 setMusicPlaying(false);
 if(reason==='stop'){
  preloadedSong.current=null;
  releaseMusicContext();
  clearNowPlaying();
 }
}
function previewAudioContext(){
 const existing=soundCtx.current;
 if(existing&&bgmMaster.current&&existing.state!=='closed'&&String(existing.state)!=='interrupted'){
  return {ctx:existing,master:bgmMaster.current};
 }
 releaseMusicContext();
 const ctx=new AudioContext();
 const master=ctx.createGain();
 master.gain.value=previewBgmLevel.current*bgmGainValue(volume);
 const dynamics=createBgmDynamics(ctx);
 master.connect(dynamics.compressor);dynamics.limiter.connect(ctx.destination);
 soundCtx.current=ctx;
 watchAudio(ctx);
 bgmMaster.current=master;
 return {ctx,master};
}
function musicPlaybackError(error:unknown){
 setMusicError(error instanceof DOMException&&error.name==='NotAllowedError'
  ?'ブラウザがBGMの再生を止めました。「BGMを試聴」をタップして確認してください。'
  :'この音声は再生できません。別のファイルをお試しください。');
}
function cutEditor(song:Song,track?:MusicSwitch){
 const change=(cuts:Cut[])=>{
  stopMusic();
  const length=remaining(song.seconds,cuts);
  const limit=Math.max(0,Math.floor(length)-1);
  if(track){
   setMusicSwitches(list=>list.map(m=>m.id===track.id?{...m,cuts,offset:Math.min(m.offset,limit)}:m));
  }else{
   setAudioFile({...song,cuts});
   setBgmOffset(value=>Math.min(value,limit));
   setMusicSeconds(length);
  }
 };
 const listen=(cuts:Cut[],join?:number)=>{
  resetAudioForPlayback();
  setMusicError('');
  void playPreviewAudio(song.url,0,track,{cuts,join});
 };
 return <MusicCuts key={song.url} song={song} change={change} listen={listen} stop={()=>stopMusic()} playing={musicPlaying}/>;
}
function preloadSwitch(m:MusicSwitch){
 const ctx=soundCtx.current;
 if(!ctx||ctx.state==='closed')return;
 const key=JSON.stringify([m.url,m.cuts]);
 if(decodedSong.current?.key===key||preloadedSong.current?.key===key)return;
 const buffer=loadSong(ctx,m.url,m.cuts);
 preloadedSong.current={key,buffer};
 void buffer.catch(()=>{if(preloadedSong.current?.buffer===buffer)preloadedSong.current=null});
}
async function playPreviewAudio(url:string,offset:number,track?:MusicSwitch,preview?:{cuts:Cut[];join?:number},fadeElapsed?:number){
 const request=++previewBgmRequest.current;
 try{
  const {ctx,master}=previewAudioContext();
  const started=ctx.currentTime;
  if(ctx.state!=='running')await ctx.resume();
  if(request!==previewBgmRequest.current)return;
  const cuts=preview?.cuts??(track?track.cuts:audioFile?.cuts);
  const key=JSON.stringify([url,cuts]);
  if(decodedSong.current?.key!==key){
   const buffer=preloadedSong.current?.key===key?preloadedSong.current.buffer:loadSong(ctx,url,cuts);
   if(preloadedSong.current?.key===key)preloadedSong.current=null;
   decodedSong.current={key,buffer};
   void buffer.catch(()=>{if(decodedSong.current?.buffer===buffer)decodedSong.current=null});
  }
  const buffer=await decodedSong.current.buffer;
  if(request!==previewBgmRequest.current||soundCtx.current!==ctx)return;
  const source=ctx.createBufferSource();
  source.buffer=buffer;
  source.loop=!preview;
  if(preview) source.onended=()=>{
   if(request===previewBgmRequest.current)stopMusic();
  };
  if(track){
   const gain=ctx.createGain();
   gain.gain.value=bgmTrackGainValue(track.volume,volume);
   source.connect(gain);
   if(fadeElapsed!==undefined&&!preview){
    // Fade the new source on its own audio clock, not the photo/timer clock.
    // A slow decode or a late timeout must never consume the fade-in.
    const fade=ctx.createGain();
    const duration=readSwitchFade(track,'in');
    const progress=Math.max(0,fadeElapsed);
    const now=ctx.currentTime;
    fade.gain.setValueAtTime(duration>0?Math.min(1,progress/duration):1,now);
    if(duration>progress)fade.gain.linearRampToValueAtTime(1,now+duration-progress);
    gain.connect(fade);fade.connect(master);
    activeSwitchGain.current={id:track.id,node:gain,fadeNode:fade};
    syncPreviewBgm(levelAt(Math.max(0,(performance.now()-previewEpoch.current)/1000)));
   }else{
    gain.connect(master);
    activeSwitchGain.current={id:track.id,node:gain};
   }
  }else source.connect(master);
  if(preview?.join!==undefined){
   const from=Math.max(0,preview.join-3);
   const until=Math.min(buffer.duration,preview.join+3);
   source.start(0,from,until-from);
  }else{
   // At a BGM switch, never skip the introduction because audio decoding took time.
   const delay=preview||track?0:ctx.currentTime-started;
   source.start(0,(offset+delay)%buffer.duration);
  }
  previewBgmSource.current=source;
  setMusicPlaying(true);
 }catch(error){
  if(request===previewBgmRequest.current){decodedSong.current=null;stopMusic();musicPlaybackError(error)}
 }
}
function resetAudioForPlayback(){
 // Only called directly from a user playback gesture, never at a song boundary.
 stopMusic();
 previewVideo.current?.pause();
 releaseClipContext();
 setPlaybackSession(false);
 setPlaybackSession(true);
 syncPreviewBgm(1);
}
function auditionMusic(){
 resetAudioForPlayback();
 playMusic();
}
function playMusic(elapsed=0){
 stopMusic('switch');setMusicError('');
 syncPreviewBgm(previewBgmLevel.current);
 if(bgm==='none')return;
 if(bgm==='file'&&!audioFile){setMusicError('先に音楽ファイルを選んでください');return}
 try{
  const {ctx,master}=previewAudioContext();
  if(ctx.state!=='running')void ctx.resume().catch(musicPlaybackError);
  if(bgm==='file'&&audioFile){
   void playPreviewAudio(audioFile.url,bgmOffset+elapsed);
   return;
  }
  const output=ctx.createGain();output.connect(master);synthOutput.current=output;
  const gentle=[261.63,329.63,392,523.25,392,329.63,293.66,349.23];
  const bright=[392,493.88,587.33,783.99,659.25,587.33,493.88,523.25];
  const notes=bgm==='gentle'?gentle:bright;
  let index=Math.floor(elapsed/(bgm==='gentle'?1.3:.85));
  const note=()=>{if(ctx.state==='closed')return;const osc=ctx.createOscillator(),gain=ctx.createGain();
   osc.type=bgm==='gentle'?'sine':'triangle';osc.frequency.value=notes[index++%notes.length];
   const t=ctx.currentTime;gain.gain.setValueAtTime(0.0001,t);gain.gain.exponentialRampToValueAtTime(.10,t+.12);gain.gain.exponentialRampToValueAtTime(.0001,t+1.1);
   osc.connect(gain);gain.connect(output);osc.start(t);osc.stop(t+1.12);
  };note();synthTimer.current=window.setInterval(note,bgm==='gentle'?1300:850);setMusicPlaying(true);
 }catch{setMusicError('この端末ではBGMを再生できません')}
}
function syncPreviewBgm(level:number){
 previewBgmLevel.current=level;
 const master=bgmMaster.current;
 if(master)master.gain.value=level*bgmGainValue(volume);
}
useEffect(()=>{
 const video=previewVideo.current;
 setPreviewVideoBlocked(false);
 if(!video)return;
 if(!playing||!playingVideo){
  if(!playing){
   if(previewMedia?.kind==='video'){
    if(video.src!==previewMedia.url){video.pause();singlePreviewRange.current=null;setSinglePreviewPlaying(false);video.src=previewMedia.url;}
    if(scrubVideoTime!==null){
     video.pause();
     const seek=()=>{try{video.currentTime=scrubVideoTime}catch{}};
     if(video.readyState>=1)seek();
     else video.addEventListener('loadedmetadata',seek,{once:true});
     return()=>video.removeEventListener('loadedmetadata',seek);
    }
   }else if(video.hasAttribute('src')){video.removeAttribute('src');video.load()}
  }
  return;
 }
 const clip=previewMedia;
 if(clip?.kind!=='video')return;
 if(video.src!==clip.url)video.src=clip.url;
 let active=true;
 let timer:number|undefined;
 let turnProgress:number|undefined;
 const lead=phase==='photos'?videoLeads[playIndex]??0:phase==='outro'?endingLead:0;
 const delay=Math.max(0,lead-sceneOffset);
 const start=(visibleCard?0:activePhoto?.trimStart??0)+Math.max(0,sceneOffset-lead);
 const cue=()=>{try{if(Math.abs(video.currentTime-start)>.02)video.currentTime=start}catch{}};
 const begin=()=>{
  video.defaultMuted=false;
  const normalized=!visibleCard&&activePhoto?.audioNormalized===true&&activePhoto.keepAudio!==false;
  const ready=setPreviewClipVolume(visibleCard?undefined:activePhoto?.keepAudio===false?0:activePhoto?.audioVolume,true,normalized,activeAudioRange,activeAudioOutput);
  const play=()=>{if(!active)return;cue();const graph=previewClipAudio.current;if(activeAudioOutput<1){
   video.muted=true;
   if(!graph||graph.clip?.url!==video.src||!graph.clip.buffer||graph.context.state!=='running'){
    setClipVolumeError('調整後の音声を準備できませんでした。「ここから再生」を押し直してください。');setPreviewVideoBlocked(true);return;
   }
  }else if((normalized||activeAudioRange)&&graph?.clip?.url===video.src&&graph.clip.buffer)video.muted=true;
  void video.play().catch(()=>{if(active)setPreviewVideoBlocked(true)})};
  if((normalized||activeAudioRange||activeAudioOutput!==1)&&ready){video.pause();const ctx=previewClipAudio.current?.context;const resume=ctx&&ctx.state!=='running'?ctx.resume():Promise.resolve();void Promise.all([ready,resume]).then(play).catch(()=>{if(active){setClipVolumeError('調整後の音声を再生できませんでした。');setPreviewVideoBlocked(true)}});}
  else play();
 };
 if(delay>0){
  video.pause();
  if(video.readyState>=1)cue();
  else video.addEventListener('loadedmetadata',cue,{once:true});
  const turnStarted=performance.now();
  const sceneStart=phase==='outro'?outroStart:sceneStarts[playIndex];
  turnProgress=window.setInterval(()=>setPreviewPosition(sceneStart+Math.min(lead,sceneOffset+(performance.now()-turnStarted)/1000)),100);
  timer=window.setTimeout(()=>{
   window.clearInterval(turnProgress);
   if(video.readyState>=1)begin();
   else video.addEventListener('loadedmetadata',begin,{once:true});
  },delay*1000);
 }else if(video.readyState>=1)begin();
 else video.addEventListener('loadedmetadata',begin,{once:true});
 return()=>{active=false;window.clearTimeout(timer);window.clearInterval(turnProgress);video.removeEventListener('loadedmetadata',cue);video.removeEventListener('loadedmetadata',begin);video.pause()};
},[playing,phase,playIndex,sceneKey,titleCardStill,previewMedia?.url,sceneOffset,scrubVideoTime,playingVideo,videoLeads[playIndex],endingLead]);
useEffect(()=>{setSubtitleTime(playing?Math.max(0,sceneOffset-(videoLeads[playIndex]??0)):0)},[playIndex,selected,sceneKey]);
useEffect(()=>{if(!playing||phase!=='photos'||(photos[playIndex]?.kind==='video'&&previewVideoScene!==sceneKey))return;const start=performance.now();const timer=window.setInterval(()=>setSubtitleTime(Math.min(computed[playIndex]??5,Math.max(0,sceneOffset-(videoLeads[playIndex]??0))+(performance.now()-start)/1000)),100);return()=>clearInterval(timer)},[playing,phase,playIndex,sceneKey,previewVideoScene,sceneOffset]);
function seekPreview(position:number){
 setWatchBuffering(false);
 watchAttempt.current=null;
 setScrubbing(true);
 setPlaying(false);
 stopMusic();
 setPreviewPosition(position);
}
function selectPreviewScene(index:number){
 previewVideo.current?.pause();
 stopMusic();
 setSelected(index);
 setTransitionScope('one');
 setTransitionNotice('');
 setScrubbing(false);
 setPlaying(false);
 setPreviewPosition(sceneStarts[index]);
 setPhase('photos');
 setSceneKey(key=>key+1);
}
function startPreview(){
 if(normalizing||!photos.length)return;
 if(playing){seekPreview(previewPosition);return;}
 if(viewOnly&&watchMediaPending)return;
 setWatchError('');setWatchBuffering(false);
 singlePreviewRange.current=null;setSinglePreviewPlaying(false);
 const position=previewPosition>=total?0:previewPosition;
 watchAttempt.current=viewOnly?{started:false,fromBeginning:position<=.05}:null;
 const {phase:nextPhase,index:nextIndex,offset}=previewSceneAt(position);
 const card=nextPhase==='intro'?openingClip:nextPhase==='outro'?endingClip:null;
 const clip=nextPhase==='photos'?photos[nextIndex]:card;
 const lead=nextPhase==='photos'?videoLeads[nextIndex]??0:nextPhase==='outro'?endingLead:0;
 if(nextPhase!=='outro')setLastVideoFrame('');
 resetAudioForPlayback();
 if(bgm!=='none'||orderedSwitches.length){
  try{void previewAudioContext().ctx.resume().catch(musicPlaybackError)}catch(error){musicPlaybackError(error)}
 }
 const video=previewVideo.current;
 if(video&&(clip?.kind==='video'||openingClip?.kind==='video'||endingClip?.kind==='video'||photos.some(photo=>photo.kind==='video'))){
  const adjustedVideo=photos.find(photo=>photo.kind==='video'&&photo.keepAudio!==false&&(photo.audioNormalized||photo.audioGainRange||clipGainValue(photo.audioVolume)!==1||clipOutputGain(photo.audioOutputVolume)!==1));
  if(adjustedVideo)setPreviewClipVolume(adjustedVideo.audioVolume,true,adjustedVideo.audioNormalized===true,validAudioGainRange(adjustedVideo.audioGainRange),clipOutputGain(adjustedVideo.audioOutputVolume));
  const nextPhoto=nextPhase==='photos'?photos[nextIndex]:undefined;
  setPreviewClipVolume(nextPhoto?.keepAudio===false?0:nextPhoto?.audioVolume,true,nextPhoto?.audioNormalized===true,nextPhoto?.keepAudio===false?undefined:validAudioGainRange(nextPhoto?.audioGainRange),clipOutputGain(nextPhoto?.audioOutputVolume));
  video.src=clip?.kind==='video'&&offset>=lead&&!((nextPhoto?.audioNormalized||nextPhoto?.audioGainRange||clipOutputGain(nextPhoto?.audioOutputVolume)!==1)&&nextPhoto?.keepAudio!==false)?(resolveWatchUrl(clip.url)??new URL('../preview-silence.mp4',import.meta.url).href):new URL('../preview-silence.mp4',import.meta.url).href;
  if(clip?.kind==='video'&&offset>=lead){try{video.currentTime=(nextPhase==='photos'?photos[nextIndex]?.trimStart??0:0)+offset-lead}catch{}}
  void video.play().catch(()=>{});
 }
 setPreviewPosition(position);
 setScrubbing(false);setPlayIndex(nextIndex);setPhase(nextPhase);setSceneOffset(offset);setPlaying(true);
 setSceneKey(key=>key+1);
 scheduleMusic(position);
}
function scheduleMusic(position:number){
 syncPreviewBgm(levelAt(position));
 previewEpoch.current=performance.now()-position*1000;
 setMusicError('');
 const activeSwitch=[...orderedSwitches].reverse().find(m=>switchAt(m)<=position);
 function startSwitch(m:MusicSwitch,elapsed:number){
  stopMusic('switch');
  const delay=readSwitchDelay(m);
  if(elapsed<delay){
   syncPreviewBgm(0);
   preloadSwitch(m);
   bgmDelay.current=window.setTimeout(()=>{
    bgmDelay.current=null;
    // The silent gap is not part of the next song's playback position.
    startSwitch(m,delay);
   },(delay-elapsed)*1000);
   return;
  }
  syncPreviewBgm(levelAt(switchAt(m)+elapsed));
  void playPreviewAudio(m.url,m.offset+elapsed-delay,m,undefined,elapsed-delay);
 }
 if(activeSwitch)startSwitch(activeSwitch,position-switchAt(activeSwitch));
 else if(position>=bgmStart)playMusic(position-bgmStart);
 else bgmDelay.current=window.setTimeout(()=>{bgmDelay.current=null;playMusic();syncPreviewBgm(previewBgmLevel.current)},(bgmStart-position)*1000);
 for(const m of orderedSwitches){
  const at=switchAt(m);
  if(at>position){
   const lead=Math.max(0,at-position-8);
   if(lead>0)switchTimers.current.push(window.setTimeout(()=>preloadSwitch(m),lead*1000));
   else preloadSwitch(m);
   switchTimers.current.push(window.setTimeout(()=>startSwitch(m,0),(at-position)*1000));
  }
 }
}
// Compare only assets and settings that are actually saved, not the preview state.
 const saveCards=useMemo(()=>([openingMedia,endingMedia]).filter((media):media is CardMedia=>media!==null),[openingMedia,endingMedia]);
 const projectSettings=useMemo(()=>{
  const cards=saveCards;
  return {syncRhythm,photoBeats:beatCount,musicCuts:audioFile?.cuts,cardMedia:cards.map(({url,...media})=>media),title,ending,endingStyle,endingTransition,sticker,curtainColor,opening,openingDuration,endingDuration,mode,musicSeconds,duration,aspect,bgm,volume,bgmStart,bgmOffset,musicSwitches:musicSwitches.map(({url,...m})=>m),pauseBgmDuringVideo,videoFade};
 },[syncRhythm,beatCount,audioFile,saveCards,title,ending,endingStyle,endingTransition,sticker,curtainColor,opening,openingDuration,endingDuration,mode,musicSeconds,duration,aspect,bgm,volume,bgmStart,bgmOffset,musicSwitches,pauseBgmDuringVideo,videoFade]);
 const saveSignature=useMemo(()=>JSON.stringify({photos,audio:audioFile,switches:musicSwitches,cards:saveCards,settings:projectSettings}),[photos,audioFile,musicSwitches,saveCards,projectSettings]);
 const localHasChanges=localSaveSignature!==saveSignature;
 const sharedHasChanges=sharedSaveSignature!==saveSignature;
 useLayoutEffect(()=>{
  const baseline=pendingSaveBaseline.current;
  if(!baseline)return;
  pendingSaveBaseline.current=null;
  if(baseline.source==='new'){
   setLocalSaveSignature(saveSignature);setSharedSaveSignature(saveSignature);
  }else if(baseline.source==='local'){
   setLocalSaveSignature(saveSignature);
   if(baseline.paired)setSharedSaveSignature(saveSignature);
  }else{
   setSharedSaveSignature(saveSignature);
   if(baseline.targetId===null||baseline.paired)setLocalSaveSignature(saveSignature);
  }
 });
 async function snapshotProject():Promise<StoredProject>{
 const nextBlobs=new Map<string,Blob>();
 const getBlob=async (url:string)=>{
  const existing=snapshotBlobs.current.get(url);
  if(existing){
   nextBlobs.set(url,existing);
   return existing;
  }
  const response=await fetch(url);
  if(!response.ok)throw Error('素材を読み込めませんでした。');
  const blob=await response.blob();
  if(url.startsWith('blob:'))nextBlobs.set(url,blob);
  return blob;
 };
 // The archive already supports named extra files, including when submissions are appended.
 const cards=saveCards;
 const [items,audio,switchFiles]=await Promise.all([
  Promise.all(photos.map(async p=>({meta:{...p,url:undefined},blob:await getBlob(p.url)}))),
  audioFile?getBlob(audioFile.url).then(blob=>({name:audioFile.name,seconds:audioFile.seconds,blob})):undefined,
  Promise.all([...musicSwitches.filter(m=>!m.reuseMain||m.url!==audioFile?.url),...cards].map(async m=>({id:m.id,blob:await getBlob(m.url)}))),
 ]);
 snapshotBlobs.current=nextBlobs;
 return {version:1,savedAt:new Date().toISOString(),photos:items,audio,switchFiles,settings:projectSettings};
}
async function saveProject(){
 if(musicLoading||draftBusy||importing||normalizing||!localHasChanges)return;const savedSignature=saveSignature;setDraftBusy(true);setDraftInfo('保存中…');
 try{
  const draft=await snapshotProject();
  const targetId=projectId??id();
  await persistProject(targetId,draft);
  setProjectId(targetId);setLocalSaveSignature(savedSignature);await refreshProjects();setDraftInfo('保存しました：'+new Date(draft.savedAt).toLocaleString('ja-JP'));
 }catch(e){setDraftInfo('保存できませんでした。端末の空き容量やプライベートブラウズ設定をご確認ください。'+(e instanceof Error?' '+e.message:''))}
 finally{setDraftBusy(false)}
}
function applyStoredProject(draft:StoredProject,targetId:string|null,source:'local'|'shared',paired=false,lazy?:WatchAssetLoaders){
  watchAttempt.current=null;
  pendingSaveBaseline.current={source,targetId,paired};
 setNormalizeIds(null);setNormalizeNotice('');
 stopMusic();
 snapshotBlobs.current.clear();
 clearWatchAssets();setWatchBuffering(false);setWatchError('');
 function restoreUrl(blob:Blob){
  const load=lazy?.get(blob);
  if(load){const key='watch-asset:'+(++watchSeq.current);watchLoaders.current.set(key,load);return key;}
  const url=URL.createObjectURL(blob);
  snapshotBlobs.current.set(url,blob);
  return url;
 }
  const next=draft.photos.map(p=>{
   const {frame: _frame,decoration: _decoration,...meta}=p.meta as Partial<Photo>&{frame?:string;decoration?:string};
   const isVideo=p.blob.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(meta.name ?? '');
   return {...meta, effect:meta.effect==='slideUp'||meta.effect==='flash'?'fade':meta.effect, kind:isVideo?'video':(meta.kind ?? 'image'), url:restoreUrl(p.blob)} as Photo;
  });
  photosRef.current.forEach(p=>URL.revokeObjectURL(p.url));setPhotos(next);setSelected(0);setUndoStack([]);setRedoStack([]);setPlaying(false);setPreviewPosition(0);setScrubbing(false);
  const v=draft.settings;
  setSyncRhythm(v.syncRhythm===true);
  setBeatCount(readBeatCount(v.photoBeats??(v.beatCount===1?1:8)));
  setOpeningDuration(typeof v.openingDuration==="number" && v.openingDuration>=1 && v.openingDuration<=30 ? v.openingDuration : 6);
  setEndingDuration(readEndingDuration(v.endingDuration));
  setTitle(v.title as string);setEnding(v.ending as string);setEndingTransition(readEndingTransition(v.endingTransition));setEndingStyle(v.endingStyle==='fuji_graduation'||v.endingStyle==='none'||v.endingStyle==='upload'?v.endingStyle:'message');setSticker(v.sticker as string);setCurtainColor((v.curtainColor as typeof curtainColor)||'red');setOpening((v.opening as typeof opening)||(v.theme==='theater'?'curtain':'fade'));setMode(v.mode as typeof mode);setMusicSeconds(v.musicSeconds as number);setDuration(v.duration as number);setAspect(v.aspect as typeof aspect);setBgm(v.bgm as typeof bgm);setVolume(readBgmVolume(v.volume,65));setBgmStart(Math.max(0,Number(v.bgmStart)||0));setBgmOffset(Math.max(0,Number(v.bgmOffset)||0));setPauseBgmDuringVideo(v.pauseBgmDuringVideo!==false);setVideoFade(readVideoFade(v.videoFade));
  function restoreCard(side:CardSide):CardMedia|null{
   const id=cardFileId(side);
   const meta=Array.isArray(v.cardMedia)?v.cardMedia.find(item=>item?.id===id):null;
   const file=draft.switchFiles?.find(item=>item.id===id);
   if(!file||!meta||typeof meta.name!=='string'||!Number.isFinite(meta.duration)||meta.duration<=0||
      (meta.kind!=='image'&&meta.kind!=='video'))return null;
   return {id,name:meta.name,kind:meta.kind,duration:meta.duration,url:restoreUrl(file.blob),effect:'none'};
  }
  openingRequest.current++;endingRequest.current++;
  setOpeningMedia(restoreCard('opening'));setEndingMedia(restoreCard('ending'));setCardError('');
  const restoredAudio=draft.audio?{cuts:readCuts(v.musicCuts,draft.audio.seconds),name:draft.audio.name,seconds:draft.audio.seconds,url:restoreUrl(draft.audio.blob)}:null;
  setAudioFile(restoredAudio);
  setMusicSwitches((Array.isArray(v.musicSwitches)?v.musicSwitches:[]).map((m:MusicSwitch)=>{
   const item=draft.switchFiles?.find(x=>x.id===m.id);
   return {...m,volume:readBgmVolume(m.volume),cuts:readCuts(m.cuts,m.seconds),url:m.reuseMain&&restoredAudio?restoredAudio.url:item?restoreUrl(item.blob):''};
  }).filter((m:MusicSwitch)=>m.url));
  setProjectId(targetId);setStep('edit');setImportNotice('');
}
async function restoreProject(targetId:string){
 if(draftBusy)return;setDraftBusy(true);setDraftInfo('読み込み中…');
 try{
  const draft=await loadProject(targetId);if(!draft){setDraftInfo('保存された作品がありません');return}
  applyStoredProject(draft,targetId,'local',!!shared&&targetId===projectId&&localSaveSignature!==null&&localSaveSignature===sharedSaveSignature);
  if(!shared&&!viewOnly&&!pendingShareToken.current)trackUsage('resume');
  setDraftInfo('保存した作品を開きました');
 }catch(e){setDraftInfo('読み込めませんでした。'+(e instanceof Error?' '+e.message:''))}
 finally{setDraftBusy(false)}
}
function sharedLink(token:string){
 return window.location.origin+window.location.pathname+'#share='+token;
}
function leaveSharedProject(){
 if(window.location.hash.startsWith('#share='))window.history.replaceState(null,'',window.location.pathname+window.location.search);
 setShared(null);setSharedSaveSignature(null);setShareNotice('');setShareConflict(false);setWatchLink('');setWatchPassword('');pendingShareToken.current=null;
}
async function saveOnline(){
 if(viewOnly||draftBusy||shareConflict||importing||musicLoading||normalizing||!sharedHasChanges)return;
  const savedSignature=saveSignature;
 if(!shared&&!pendingShareToken.current&&!window.confirm('作品の写真・動画・BGMをネットに保存します。共有リンクを知っている人は作品を開いて編集できます。保存しますか？'))return;
 setDraftBusy(true);setShareNotice('共有先に保存しています…');
 try{
  const draft=await snapshotProject();
  const token=shared?.token??pendingShareToken.current??newShareToken();
  pendingShareToken.current=token;
  let etag:string;
  try {
   etag=await saveSharedProject(token,shared?.etag??null,draft);
  } catch(error) {
   if(shared||!(error instanceof SharedProjectConflict))throw error;
   const current=await loadSharedProject(token);
   etag=await saveSharedProject(token,current.etag,draft);
  }
  setShared({token,etag});setSharedSaveSignature(savedSignature);
  window.history.replaceState(null,'',sharedLink(token));
  setShareNotice('共有作品を保存しました。');
 }catch(error){
  if(error instanceof PasswordRequired&&shared)setLockedToken(shared.token);
  setShareConflict(error instanceof SharedProjectConflict);
  setShareNotice(error instanceof Error?error.message:'共有作品を保存できませんでした。');
 }finally{setDraftBusy(false)}
}
async function reloadShared(){
 if(!shared||draftBusy||!window.confirm('この画面の編集内容を、共有先の最新版に置き換えますか？'))return;
 setDraftBusy(true);setShareNotice('共有作品を読み込み中…');
 try {
  const {project,etag}=await loadSharedProject(shared.token);
  applyStoredProject(project,projectId,'shared',etag===shared.etag&&localSaveSignature!==null&&localSaveSignature===sharedSaveSignature);
  setShared({...shared,etag});setShareConflict(false);
  setShareNotice('共有先の最新版を開きました。');
 }catch(error){
  if(error instanceof PasswordRequired)setLockedToken(shared.token);
  setShareNotice(error instanceof Error?error.message:'共有作品を読み込めませんでした。');
 }
 finally{setDraftBusy(false)}
}
async function copyShareLink(){
 if(!shared)return;
 try {
  await navigator.clipboard.writeText(sharedLink(shared.token));
  setShareNotice('共有リンクをコピーしました。');
 }catch{
  shareLinkField.current?.focus();shareLinkField.current?.select();
  setShareNotice('選択した共有リンクをコピーしてください。');
 }
}
async function copyWatchLink(rotate=false){
 if(!shared||viewOnly||draftBusy)return;
 if(rotate&&!window.confirm('視聴専用パスワードを変更しますか？URLは変わりませんが、以前のパスワードと認証は無効になります。'))return;
 setDraftBusy(true);
 try{
  const {token,password}=await getWatchToken(shared.token,rotate);
  const link=window.location.origin+window.location.pathname+'#watch='+token;
  setWatchLink(link);setWatchPassword(password);
  if(rotate){setShareNotice('視聴専用パスワードを変更しました。新しいパスワードを共有してください。');return;}
  try{await navigator.clipboard.writeText(link);setShareNotice('視聴専用リンクをコピーしました。パスワードは別に共有してください。')}
  catch{setShareNotice('下の視聴専用リンクをコピーしてください。')}
 }catch(error){
  if(error instanceof PasswordRequired)setLockedToken(shared.token);
  setShareNotice(error instanceof Error?error.message:'視聴リンクを発行できませんでした。');
 }finally{setDraftBusy(false)}
}
async function copyWatchPassword(){
 if(!watchPassword)return;
 try{await navigator.clipboard.writeText(watchPassword);setShareNotice('視聴専用パスワードをコピーしました。')}
 catch{watchPasswordField.current?.focus();watchPasswordField.current?.select();setShareNotice('選択したパスワードをコピーしてください。')}
}
const [openingShare,setOpeningShare]=useState(()=>/^#(?:share|watch)=/.test(window.location.hash));
const [lockedToken,setLockedToken]=useState('');
const [shareError,setShareError]=useState('');
const [transfer,setTransfer]=useState({bytes:0,total:0});
const [retryShare,setRetryShare]=useState(0);
useEffect(()=>{
 let request:AbortController|undefined;
 function openLink(){
  request?.abort();
  request=undefined;
  const watching=window.location.hash.startsWith('#watch=');
  if(watchingRef.current&&!watching){window.location.reload();return;}
  watchingRef.current=watching;
  setViewOnly(watching);
  if(!/^#(?:share|watch)=/.test(window.location.hash)){
   setOpeningShare(false);
   setDraftBusy(false);
   return;
  }
  const token=shareTokenFromHash(window.location.hash);
  setOpeningShare(true);
  setPlaying(false);stopMusic();clearWatchAssets();setWatchBuffering(false);setWatchError('');
  setShareError('');
  setLockedToken('');
  setTransfer({bytes:0,total:0});
  if(!token){
   setDraftBusy(false);
   setShareError('共有リンクが途中で切れています。リンク全体を開いてください。');
   return;
  }
  const controller=new AbortController();
  request=controller;
  const {signal}=controller;
  setDraftBusy(true);
  const loading=watching?loadWatchProject(token,signal):loadSharedProject(token,signal,(bytes,total)=>{
   if(!signal.aborted)setTransfer({bytes,total});
  }).then(result=>({...result,lazy:undefined}));
  void loading.then(({project,etag,lazy})=>{
   if(signal.aborted)return;
   applyStoredProject(project,null,'shared',false,lazy);
   setShared({token,etag});
   setWatchLink('');setWatchPassword('');setEditTool(null);
   setShareConflict(false);
   setEditPage(watching?'opening':'main');
   setDraftInfo('');
   setShareNotice('共有作品を開きました。');
   setOpeningShare(false);
   window.scrollTo(0,0);
  }).catch(error=>{
   if(!signal.aborted&&error instanceof PasswordRequired)setLockedToken(token);
   else if(!signal.aborted)setShareError(error instanceof Error?error.message:'共有作品を読み込めませんでした。');
  }).finally(()=>{if(!signal.aborted)setDraftBusy(false)});
 }
 openLink();
 window.addEventListener('hashchange',openLink);
 return ()=>{
  request?.abort();
  window.removeEventListener('hashchange',openLink);
 };
},[retryShare]);
async function eraseProject(targetId:string){
 if(!window.confirm('この作品の保存データを削除しますか？'))return;
 try{await deleteProject(targetId);if(projectId===targetId){setProjectId(null);setLocalSaveSignature(null);}await refreshProjects();setDraftInfo('作品を削除しました')}catch{setDraftInfo('削除できませんでした')}
}
async function copyProject(targetId:string){
 try{await duplicateProject(targetId,id());await refreshProjects();setDraftInfo('作品を複製しました')}catch{setDraftInfo('複製できませんでした')}
}
function newProject(){pendingSaveBaseline.current={source:'new',targetId:null};setNormalizeIds(null);setNormalizeNotice('');setVideoFade(defaultVideoFade);setPauseBgmDuringVideo(true);setSyncRhythm(false);setBeatCount(8);setOpeningDuration(6);setEndingDuration(6);setMixResult(null);setMixOpen(false);setMixVideos([]);setMixImage(null);setMixMode('together');setMixNotice('');openingRequest.current++;endingRequest.current++;setOpeningMedia(null);setEndingMedia(null);setCardError('');leaveSharedProject();trackUsage('start');setPlaying(false);setPreviewPosition(0);setScrubbing(false);stopMusic();setPhotos([]);setProjectId(null);setSelected(0);setUndoStack([]);setRedoStack([]);setAudioFile(null);setMusicSwitches([]);setTitle('');setOpening('fuji_graduation');setEndingStyle('message');setEndingTransition('none');setEnding('ありがとう、たくさんの思い出');setEditPage('opening');setStep('edit');setDraftInfo('')}

async function makeMovie(){
 if(!photos.length||exporting||normalizing)return;
 if(opening==='upload'&&!openingMedia||endingStyle==='upload'&&!endingMedia){
  setExportError('オープニングまたはエンディングの画像・動画を選ぶか、「なし」を選んでください。');
  return;
 }
 setPlaying(false);stopMusic();setExportError('');setExportProgress(0);setExporting(true);
 try{
  const {exportMovie}=await import('./exportMovie');
  const {blob,extension}=await exportMovie({rhythmFades:rhythmBeats.map(beats=>beats?fadeLength(beats):undefined),photos:photos.map(p=>({...p,sticker:p.sticker??sticker})),durations:computed,openingDuration:intro,openingMedia:openingClip?{...openingClip,duration:intro}:null,endingMedia:endingClip,endingDuration,title,ending,endingStyle,endingTransition,sticker,curtainColor,opening,aspect,bgm,audioUrl:audioFile?.url,musicCuts:audioFile?.cuts,volume,bgmStart,bgmOffset,musicSwitches:orderedSwitches.map(m=>({...m,start:switchAt(m)})),pauseBgmDuringVideo,videoFade,onProgress:setExportProgress});
  if(exportUrl.current)URL.revokeObjectURL(exportUrl.current);
  const url=URL.createObjectURL(blob);exportUrl.current=url;
  setExportResult({url,name:'omoide-theater.'+extension,blob});
  if(!shared&&!viewOnly&&!pendingShareToken.current)trackUsage('export');
 }catch(e){setExportError(e instanceof Error?e.message:'動画を書き出せませんでした')}
 finally{setExporting(false)}
}
async function shareMovie(){
 if(!exportResult)return;
 const file=new File([exportResult.blob],exportResult.name,{type:exportResult.blob.type});
 try{if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:'おもいでシアター'});return}}catch(e){if(e instanceof Error&&e.name==='AbortError')return}
 const link=document.createElement('a');link.href=exportResult.url;link.download=exportResult.name;link.click();
}
function restartMainMusicAt(index:number){
 if(!audioFile||bgm!=='file'||!photos[index]||musicLoading||draftBusy||playing||exporting)return;
 const at=sceneStarts[index];
 if(musicSwitches.some(m=>m.anchor==='photo'&&m.photoId===photos[index].id||Math.abs(switchAt(m)-at)<.01))return;
 stopMusic();
 setMusicSwitches(list=>[...list,{...audioFile,id:id(),reuseMain:true,start:at,anchor:'photo',photoId:photos[index].id,offset:0,volume:100,fade:1.5}]);
}
function nextMusicStart(){
 const last=orderedSwitches[orderedSwitches.length-1];
 const start=last?switchAt(last):bgmStart;
 const previous=last??audioFile;
 const available=total-start;
 if(available<=0)return start+1;
 const length=previous?remaining(previous.seconds,previous.cuts)-(last?.offset??bgmOffset):0;
 const gap=length>0&&length<available?length:available/2;
 return Math.round((start+gap)*1000)/1000;
}
async function importMusic(files:FileList|null,asSwitch=false){
 const file=files?.[0];
 if(!file||musicLoading||draftBusy)return;
 if(!asSwitch&&audioFile&&!window.confirm('1曲目の「'+audioFile.name+'」を「'+file.name+'」に差し替えますか？'))return;
 if(!file.type.startsWith('audio/')&&!/\.(mp3|m4a|wav|aac|ogg)$/i.test(file.name)){
  setMusicError('音声ファイルを選んでください');
  return;
 }
 setMusicLoading(true);
 setMusicError('');
 setDraftInfo('');
 let url='';
 try{
  // Keep a copy independent of the mobile file picker's temporary file.
  const blob=new Blob([await file.arrayBuffer()],{type:file.type});
  url=URL.createObjectURL(blob);
  const seconds=await new Promise<number>((resolve,reject)=>{
   const probe=new Audio();
   const timer=window.setTimeout(()=>finish(false),15000);
   function finish(ok:boolean){
    clearTimeout(timer);
    probe.onloadedmetadata=null;
    probe.onerror=null;
    if(ok)resolve(Number.isFinite(probe.duration)?Math.floor(probe.duration*10)/10:0);
    else reject(Error('音楽ファイルを読み取れませんでした'));
    probe.removeAttribute('src');
    probe.load();
   }
   probe.preload='metadata';
   probe.onloadedmetadata=()=>finish(true);
   probe.onerror=()=>finish(false);
   probe.src=url;
  });
  const track={name:file.name,url,seconds};
  if(asSwitch){
   const next:MusicSwitch={...track,id:id(),start:nextMusicStart(),anchor:'time',offset:0,volume:100,fade:1};
   setMusicSwitches(current=>[...current,next]);
   if(audioFile)setBgm('file');
  }else{
   stopMusic();
   setAudioFile(track);
   setMusicSwitches(list=>list.map(m=>m.reuseMain?{...m,...track,cuts:undefined,offset:0}:m));
   setBgm('file');
   setBgmOffset(0);
   if(seconds>12)setMusicSeconds(seconds);
  }
 }catch{
  if(url)URL.revokeObjectURL(url);
  setMusicError('音楽ファイルを読み取れませんでした。もう一度選んでください。');
 }finally{
  setMusicLoading(false);
 }
}
useEffect(()=>{
 if(playing)return;
 previewVideo.current?.pause();
 releaseClipContext();
 if(!audioInterrupted)stopMusic();
},[playing]);
const levelAt=useMemo(()=>{
 const videoLevel=videoBgmLevel([openingClip,...photos,endingClip],[intro,...sceneDurations,outro],pauseBgmDuringVideo,videoFade);
 const boundaries=musicSwitches.map(m=>({at:switchAt(m),track:m}));
 return (position:number)=>videoLevel(position)*boundaries.reduce((level,{at,track})=>{
  // The active next song already has its own fade-in gain. Keep the
  // silence, outgoing fades and video fades on the movie timeline.
  const sourceFade=activeSwitchGain.current?.id===track.id&&activeSwitchGain.current?.fadeNode;
  const boundaryLevel=sourceFade&&position>=at+readSwitchDelay(track)?1:switchFadeLevel(position,at,track);
  return Math.min(level,boundaryLevel);
 },1);
},[openingClip,photos,endingClip,intro,sceneDurations,outro,pauseBgmDuringVideo,videoFade,musicSwitches,sceneStarts]);
useEffect(()=>{
 if(!playing){syncPreviewBgm(1);return}
 // Hold silence while the video loads, even if the timeline clock runs ahead.
 const muted=(phase==='photos'&&photos[playIndex]?.pauseBgm)||(pauseBgmDuringVideo&&playingVideo);
 if(muted){syncPreviewBgm(0);return}
 let frame:number;
 function update(){
  const level=levelAt(Math.max(0,(performance.now()-previewEpoch.current)/1000));
  if(level!==previewBgmLevel.current)syncPreviewBgm(level);
  frame=requestAnimationFrame(update);
 }
 update();
 return ()=>cancelAnimationFrame(frame);
},[playing,phase,playIndex,photos,pauseBgmDuringVideo,playingVideo,levelAt,volume]);

const submissionSite='https://kiku-sotsuen-movie.th-1043.chatgpt.site/';
const graduationArtwork = new URL('./assets/graduation-crayon-opening.webp', import.meta.url).href;
const editorTitle = new URL('../graduation-editor-title.jpeg', import.meta.url).href;
const editorLandscape = import.meta.env.BASE_URL + 'artwork/graduation-editor-landscape.webp';
const editorArtwork = import.meta.env.BASE_URL + 'artwork/graduation-editor-parts.webp';
if(openingShare){
 const mb=(size:number)=>(size/1000000).toFixed(1)+' MB';
 return <main className="theaterEditor">
  <header className="graduationEditorHeader"><img src={editorTitle} alt="卒園ムービー"/></header>
  <section className="panel">
   <h2>{viewOnly?'卒園ムービー（視聴専用）':'ムービーを作成'}</h2>
   {lockedToken?<MoviePassword key={lockedToken} token={lockedToken} onUnlock={()=>setRetryShare(n=>n+1)}/>:shareError?<div role="alert">
    <p>{shareError}</p>
    <button className="primary" onClick={()=>setRetryShare(n=>n+1)}>もう一度読み込む</button>
    {!viewOnly&&<button onClick={()=>{leaveSharedProject();setOpeningShare(false);setStep('home')}}>ホームに戻る</button>}
   </div>:<>
    <p role="status">{viewOnly?(transfer.total>0||transfer.bytes>0?'ムービーの素材を読み込んでいます。':'最新版を確認しています。'):'共有作品を読み込んでいます。完了すると編集画面が開きます。'}</p>
    <progress aria-label="共有作品の読み込み" style={{width:'100%',accentColor:'#984666'}}
     max={transfer.total||1} value={transfer.total?transfer.bytes:undefined}/>
    {transfer.bytes>0&&<p>{mb(transfer.bytes)}{transfer.total>0?' / '+mb(transfer.total):''}</p>}
   </>}
  </section>
 </main>;
}
const previewContent=<>
<div className="previewHeading"><h3>{viewOnly?'卒園ムービー':scrubScene?'🎥 全体プレビュー':openingStill?'🎬 オープニングプレビュー':endingStill?'🌷 エンディングプレビュー':'🎥 全体プレビュー'}</h3>{photos.length>0?<button type="button" disabled={normalizing||(analyzing||preparingPlates||watchMediaPending)&&!playing} onClick={startPreview}>{playing?'■ 停止':watchMediaPending?'読み込み中…':preparingPlates?'準備中…':audioInterrupted?'▶ 音声を再開':(previewPosition>0&&previewPosition<total||!scrubbing&&phase==='photos'&&editPage==='main')?'▶ ここから再生':'▶ 最初から再生'}</button>:null}</div><div className={'preview '+aspect}><div className={'previewFrame'+(openingStill?' openingStill':'')} style={{'--fade-seconds':(phase==='outro' ? 0.85 : fadeSeconds)+'s','--fade-delay':-sceneOffset+'s'} as CSSProperties}>
{playing&&phase==='outro'&&endingTransition!=='none'&&photos.length>0?<div key={'ending-turn-'+sceneKey} className={endingTransition==='page'?'albumFullPageTurn':'transitionUnderlay'} style={{'--turn-offset':-sceneOffset+'s'} as CSSProperties} aria-hidden="true">
  {previousImage&&outgoingImage(previousImage,lastMainPhoto)}
</div>:null}
{playing&&phase==='photos'&&playIndex===0&&((hasOpeningArtwork||openingClip?.kind==='video'&&lastVideoFrame)&&showTransitionUnderlay||intro>0&&transitionEffect==='page')?<div key={'intro-transition-'+sceneKey} className={transitionEffect==='page'?'albumFullPageTurn':'transitionUnderlay'} style={{'--turn-offset':-sceneOffset+'s'} as CSSProperties} aria-hidden="true">
 {opening==='album'?<div className="albumTurnTitlePage"><span>{title}</span></div>:openingClip?.kind==='video'&&lastVideoFrame?<img src={lastVideoFrame} alt=""/>:hasOpeningArtwork?<img className="openingTitleArtwork" src={resolveWatchUrl(openingClip?.url)??graduationArtwork} alt=""/>:<div className="albumTurnPreviousPage"><div className="openingHeading">{title}</div></div>}
</div>:null}
{playing&&phase==='photos'&&transitionEffect==='page'&&photos.length>0&&playIndex>0&&photos[playIndex-1]?<div key={'turn-'+sceneKey} className="albumFullPageTurn" style={{'--turn-offset':-sceneOffset+'s'} as CSSProperties} aria-hidden="true"><div className="albumTurnPreviousPage"><div className="albumTurnPhotoClip">{photos[playIndex-1].kind==='video'?<div className="albumTurnVideoPlaceholder">🎞️</div>:<img src={resolveWatchUrl(photos[playIndex-1].url)} alt="" style={{filter:toneFilter(photos[playIndex-1]),transform:'scale('+(photos[playIndex-1].zoom??1)+') translate('+(photos[playIndex-1].offsetX??0)+'%,'+(photos[playIndex-1].offsetY??0)+'%)'}}/>}</div>{photos[playIndex-1].caption?<div className="albumTurnCaption" style={{left:(photos[playIndex-1].captionX??50)+'%',top:(photos[playIndex-1].captionY??83)+'%',fontFamily:photos[playIndex-1].captionFont==='cursive'?'Yomogi, cursive':photos[playIndex-1].captionFont??'sans-serif',fontSize:(photos[playIndex-1].captionSize??22)+'px',fontWeight:photos[playIndex-1].captionWeight??700,color:photos[playIndex-1].captionColor??'#fff',background:photos[playIndex-1].captionBackground?'rgba(0,0,0,.58)':'transparent'}}>{photos[playIndex-1].caption}</div>:null}</div></div>:null}
{showOpening&&opening==='album'?<div className="albumCustomTitle"><span>{title}</span></div>:null}
{playing&&phase==='photos'&&playIndex>0&&showTransitionUnderlay&&previousPhoto.kind==='video'&&previousImage?
 <div key={'under-'+sceneKey} className="transitionUnderlay">{outgoingImage(previousImage,previousPhoto)}</div>:null}
<div onPointerDown={e=>{if(!scrubbing&&!visibleCard&&editTool==='position')beginDrag(e,'photo')}} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} className={'scenePhoto '+' '+(playing&&phase==='photos'?'animate '+(transitionEffect==='page'?'albumStill':transitionEffect):playing&&phase==='outro'?'animate '+endingTransition:'')+(editTool==='position'?' draggablePhoto':'')} style={{'--scene-duration':activeDuration+'s','--circle-duration':Math.min(.85,activeDuration/2)+'s'} as CSSProperties} data-video-hidden={previewMedia?.kind!=='video'} >
<video ref={previewVideo} playsInline onPlay={()=>{if(!playing&&singlePreviewRange.current)setSinglePreviewPlaying(true);setPreviewClipVolume(visibleCard?undefined:activePhoto?.keepAudio===false?0:activePhoto?.audioVolume,true,!visibleCard&&activePhoto?.audioNormalized===true,activeAudioRange,activeAudioOutput)}} controls={false} preload="auto" onTimeUpdate={e=>finishTrimPreview(e.currentTarget)} onPause={event=>{
 if(!event.currentTarget.paused)return;
 setSinglePreviewPlaying(false);if(!event.currentTarget.ended)singlePreviewRange.current=null;
 stopAdjustedClipAudio();
 if(!playing){
  releaseClipContext();
  if(!musicPlaying)clearNowPlaying();
 }
}} onWaiting={stopAdjustedClipAudio} onSeeking={stopAdjustedClipAudio} onEmptied={stopAdjustedClipAudio} onSeeked={syncAdjustedClipAudio} onEnded={e=>{stopAdjustedClipAudio();finishTrimPreview(e.currentTarget)}} onPlaying={event=>{syncAdjustedClipAudio();if(playing&&playingVideo&&event.currentTarget.src===previewMedia?.url){setPreviewVideoScene(sceneKey);setPreviewVideoBlocked(false)}}} onError={()=>{if(playing&&playingVideo)setPreviewVideoBlocked(true)}} style={{pointerEvents:'none',filter:visibleCard?undefined:toneFilter(activePhoto),transform:'scale('+(visibleCard?1:activePhoto?.zoom??1)+') translate('+(visibleCard?0:activePhoto?.offsetX??0)+'%,'+(visibleCard?0:activePhoto?.offsetY??0)+'%)'}}/>
</div>
{previewLayers.map(({photo,role})=>{
 const imageUrl=resolveWatchUrl(photo.url);
 if(!imageUrl)return null;
 if(role==='previous')return outgoingImage(imageUrl,photo,photo.id);
 if(role==='next')return <div key={photo.id} className="scenePhoto" aria-hidden="true" style={{visibility:'hidden',pointerEvents:'none'}}>
  <img src={imageUrl} alt="" onLoad={event=>{void event.currentTarget.decode().catch(()=>{})}}/>
 </div>;
 return <div key={photo.id} onAnimationEnd={event=>{if(event.target===event.currentTarget&&['trCross','trWipe','trUp','trCircle','trFlash','trBlur'].includes(event.animationName))setSettledPhotoScene(sceneKey)}} onPointerDown={e=>{if(!scrubbing&&editTool==='position')beginDrag(e,'photo')}} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} className={'scenePhoto '+' '+(playing&&phase==='photos'&&!photoTransitionSettled?'animate '+(transitionEffect==='page'?'albumStill':transitionEffect):'')+(editTool==='position'?' draggablePhoto':'')} style={{'--scene-duration':activeDuration+'s','--circle-duration':Math.min(.85,activeDuration/2)+'s'} as CSSProperties}><img src={imageUrl} alt="選択中の写真" style={{filter:toneFilter(photo),transform:'scale('+(photo.zoom??1)+') translate('+(photo.offsetX??0)+'%,'+(photo.offsetY??0)+'%)'}} /></div>;
})}
{!titleCardStill&&!visibleCard&&!activePhoto&&<span>{viewOnly?'ムービーに素材がありません':'上のボタンから写真や動画を追加できます'}</span>}
{visibleCard?.kind==='image'&&!showEnding?<img className="openingTitleArtwork" src={resolveWatchUrl(visibleCard.url)} alt={visibleCard.name}/>:null}
{(showOpening&&(opening==='none'||opening==='upload'&&!openingMedia)||showEnding&&(endingStyle==='none'||endingStyle==='upload'&&!endingMedia))?
 <span>{(showOpening?opening:endingStyle)==='none'?'なし':'画像または動画を選んでください'}</span>:null}
{showOpening&&opening==='curtain'?<div key={'curtain-'+sceneKey} style={{'--opening-duration':intro+'s'} as React.CSSProperties} className={'curtainOverlay curtain-'+curtainColor}><div className="curtainPanel curtainLeft"/><div className="curtainPanel curtainRight"/><div className="curtainCaption">{title}</div></div>:null}
{showEnding&&(endingStyle==='message'||endingStyle==='fuji_graduation'||visibleCard?.kind==='image')?<div key={'ending-'+sceneKey} className={'scenePhoto'+(playing?' animate '+(endingTransition==='page'?'albumStill':endingTransition):'')} style={{'--circle-duration':'.85s'} as CSSProperties}>
 {visibleCard?.kind==='image'?<img className="openingTitleArtwork" src={resolveWatchUrl(visibleCard.url)} alt={visibleCard.name}/>:endingStyle==='fuji_graduation'?
  <img className="openingTitleArtwork" src={new URL('./assets/graduation-crayon-ending.webp', import.meta.url).href} alt="たくさんの思い出をありがとう 令和9年 卒園式"/>:
  <div className="endingScreen endingStill"><div>Fin.</div><small>{ending}</small></div>}
</div>:null}
{!titleCardStill&&(!playing||phase==='photos')&&shownSticker!=='none'?<div className="previewSticker" aria-hidden="true">{symbols[shownSticker]}</div>:null}
{!titleCardStill&&activeSubtitle&&(!playing||phase==='photos')?<div className="timedSubtitle" style={{color:activePhoto.subtitleColor??'#ffffff',fontSize:(activePhoto.subtitleSize??22)+'px',WebkitTextStroke:'0.5px '+(activePhoto.subtitleOutline??'#202020'),textShadow:'-1px -1px 0 '+(activePhoto.subtitleOutline??'#202020')+', 1px 1px 0 '+(activePhoto.subtitleOutline??'#202020')}}>{activeSubtitle.text}</div>:null}
{!titleCardStill&&activePhoto?.caption&&(!playing||phase==='photos')?<div key={activePhoto.id+'-'+sceneKey} className={'photoCaption '+(editTool==='text'?'draggableCaption':'')+(playing&&phase==='photos'?' captionMotion-'+(activePhoto.captionMotion??'none'):'')} style={{left:(activePhoto.captionX??50)+'%',top:(activePhoto.captionY??83)+'%',bottom:'auto',right:'auto',fontFamily:activePhoto.captionFont==='cursive'?'Yomogi, cursive':activePhoto.captionFont??'sans-serif',color:activePhoto.captionColor??'#ffffff',fontSize:(activePhoto.captionSize??22)+'px',fontWeight:activePhoto.captionWeight??700,textShadow:'none',background:activePhoto.captionBackground?'rgba(0,0,0,.58)':'transparent'}} onPointerDown={e=>{if(!scrubbing&&editTool==='text')beginDrag(e,'caption')}} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>{activePhoto.captionOutline?<span aria-hidden="true" className="captionOutlineLayer" style={{WebkitTextStroke:((activePhoto.captionWeight??700)>=900?'3.2px ':(activePhoto.captionWeight??700)>=700?'2.2px ':'1.2px ')+(activePhoto.captionOutlineColor??'#222222')}}>{activePhoto.caption}</span>:null}<span className="captionFillLayer" style={{WebkitTextStroke:(activePhoto.captionWeight??700)>=900?'1.35px '+(activePhoto.captionColor??'#ffffff'):(activePhoto.captionWeight??700)>=700?'.65px '+(activePhoto.captionColor??'#ffffff'):'0px transparent',paintOrder:'stroke fill'}}>{activePhoto.caption}</span></div>:null}
{movingNameplate&&editTool==='nameplate'&&!playing?<div className="nameplateCenterGuide" aria-hidden="true"/>:null}
{visibleNameplate?<div key={sceneKey} className={'photoNameplate'+(!playing&&!scrubbing&&editPage==='main'&&editTool==='nameplate'?' movable':'')}
 onPointerDown={e=>{if(!scrubbing&&editPage==='main'&&editTool==='nameplate')beginDrag(e,'nameplate')}}
 onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} style={{animation:playing&&transitionEffect==='fade'?'trCross var(--fade-seconds) linear var(--fade-delay) both':undefined,left:visibleNameplate.x+'%',top:visibleNameplate.y+'%',width:nameplateWidth+'%',aspectRatio:nameplateRatio}}>
 <PreviewNameplate plate={visibleNameplate} image={plateImages[visibleNameplate.color]}/>
</div>:null}
{showOpening && opening==='fuji_graduation' ? <img className="openingTitleArtwork" src={graduationArtwork} alt="令和9年 卒園式 思い出アルバム"/> : null}
{showOpening&&opening!=='curtain'&&opening!=='album'&&opening!=='fuji_graduation'&&opening!=='none'&&opening!=='upload'?<div key={'opening-'+sceneKey} className={'openingOverlay opening-'+opening}>{(['gold_light','floral_wedding','sakura_tunnel','balloon_party','starry_story','retro_cinema'].includes(opening))?<><div className="openingPhotoBackground" style={{backgroundImage:`url(${import.meta.env.BASE_URL}${opening}.png)`}}/><div className={"openingPhotoParticles"+(opening==='sakura_tunnel'?" sakuraPetalParticles":"")} aria-hidden="true">{Array.from({length:14},(_,i)=><span key={i} style={{left:(i*37%97)+'%',top:(i*23%91)+'%',animationDelay:-(i*.43)+'s'}}>{opening==='sakura_tunnel'?' ':opening==='balloon_party'?'🎈':opening==='floral_wedding'?'✿':opening==='retro_cinema'?'✦':opening==='starry_story'?'✧':'✦'}</span>)}</div></>:null}{opening==='countdown'?(!openingStill||!title.trim())&&<div className="countdownDial" aria-label="3、2、1とカウントダウン"><span className="countdownNumber countdownThree">3</span><span className="countdownNumber countdownTwo">2</span><span className="countdownNumber countdownOne">1</span><span className="countdownSweep"/></div>:<div className="openingOrnaments" aria-hidden="true">{opening==='sparkle'?'✦ ✧ ✨ ✦ ✧':opening==='sakura'?'🌸 🌸 🌸 🌸':opening==='rainbow'?'🌈 ☁️ ☁️':'✧'}</div>}<div className="openingHeading">{title}</div></div>:null}
</div></div>
{!viewOnly&&!playing&&!scrubbing&&previewMedia?.kind==='video'?<div className="actions">
 <button type="button" disabled={normalizing} onClick={previewTrim}>{singlePreviewPlaying?'■ 停止':trimming?'▶ 選んだ範囲を視聴':'▶ この動画を視聴'}</button>
 {trimPreviewError?<p role="status">{trimPreviewError}</p>:null}
</div>:null}
{audioInterrupted?<p className="note" role="status">一時停止しました。「音声を再開」で映像とBGMが続きから再生されます。</p>:null}
{clipVolumeError?<p className="note" role="status">{clipVolumeError}</p>:null}
{!viewOnly&&editPage==='main'&&current&&!playing&&!scrubbing&&
 <details className="toneControls">
  <summary>明るさ・コントラスト</summary>
  {(['brightness','contrast'] as const).map(key=>
   <label key={key}>
    {key==='brightness'?'明るさ':'コントラスト'}
    <input type="range" min="0" max="200" value={current[key]??100}
     onPointerDown={()=>{toneGesture.current='start'}}
     onPointerUp={endToneGesture} onPointerCancel={endToneGesture}
     onLostPointerCapture={endToneGesture} onBlur={endToneGesture}
     onChange={e=>{
      update(selected,{[key]:e.currentTarget.valueAsNumber},toneGesture.current!=='editing');
      if(toneGesture.current==='start')toneGesture.current='editing';
     }}/>
    <span>{current[key]??100}%</span>
   </label>)}
  <button type="button" disabled={!toneFilter(current)}
   onClick={()=>update(selected,{brightness:100,contrast:100})}>補正をリセット</button>
 </details>}
{photos.length>0?<div className="previewTimeline">
 <label>再生位置 <span>{positionLabel(Math.min(previewPosition,total))} / {positionLabel(total)}</span>
  <input type="range" min={0} max={total} step="any" value={Math.min(previewPosition,total)} onChange={e=>seekPreview(Number(e.target.value))}/>
 </label>
</div>:null}
{playing&&previewVideoBlocked?<div className="actions"><button type="button" onClick={resumeBlockedPreview}>▶ 動画の再生を続ける</button><p className="note" role="status">ボタンを押すと、音声付きでプレビューを続けられます。</p></div>:null}
</>;
if(viewOnly){
 return <main className="theaterEditor">
  <header className="graduationEditorHeader"><img src={editorTitle} alt="卒園ムービー"/></header>
  <section className="panel">
   <h2>視聴専用</h2>
   <section className="sharedPreview" style={activeRhythmBeats&&playing&&phase==='photos'&&!playingVideo?{'--beat-turn':Math.min(1.8,activeDuration*0.65)+'s','--beat-reveal':Math.min(0.85,activeDuration*0.6)+'s'} as CSSProperties:undefined}>{previewContent}</section>
   {watchBuffering&&<p className="note" role="status">次の素材を読み込んでいます。再生は準備ができ次第続きます。</p>}
   {watchError&&<div role="alert"><p className="note">{watchError}</p><button type="button" onClick={()=>{setWatchError('');setWatchRetry(n=>n+1)}}>素材の再試行</button></div>}
   <div className="actions"><button type="button" onClick={()=>{setPlaying(false);stopMusic();setRetryShare(n=>n+1)}} disabled={draftBusy}>最新版を読み込む</button></div>
   <p className="note">園児の写真・動画を含むため、リンクや映像をクラス外に共有しないでください。</p>
  </section>
 <PageTopButton/>
 </main>;
}
return <main className={step==='home'?'theaterHome':'theaterEditor'}>
{step!=='home'?<header className="graduationEditorHeader">
  <img src={editorTitle} width={1536} height={955} alt="卒園ムービー。みんなの思い出を、ひとつに。"/>
</header>:null}
{step==='home'?<section className="graduationHome">
  <div className="graduationPoster">
    <img className="graduationPosterCover" src={new URL('../graduation-home-school.webp', import.meta.url).href} width={1200} height={670} alt="令和9年 卒園式 思い出アルバム。桜と虹に囲まれたふじほいくえん。" fetchPriority="high"/>
    <div className="graduationPosterMenu">
      <div className="graduationPosterMenuArtwork">
        <img className="graduationPosterCover graduationPosterMenuCover" src={new URL('../graduation-menu-lower.webp', import.meta.url).href} width={864} height={796} alt="写真や動画を集めて、かんたんに卒園ムービーが作れます。"/>
        <img className="graduationPosterChildren" src={new URL('../graduation-striped-children.webp', import.meta.url).href} width={675} height={261} alt="淡い水色と桜色のストライプの園服を着た4人の園児"/>
        <button type="button" className="graduationPosterAction graduationCreateAction" aria-label="ムービーを作る" disabled={draftBusy} onClick={newProject}><img src={new URL('../graduation-create-button.webp', import.meta.url).href} alt="" /></button>
        <a className="graduationPosterAction graduationSubmitAction" href={submissionSite} aria-label="写真・動画の提出"><img src={new URL('../graduation-submit-button.webp', import.meta.url).href} alt="" /></a>
      </div>
    </div>
  </div>
  {projects.length>0?<div className="draftBox"><h3>📁 保存した作品（{projects.length}件）</h3><div className="projectList">{projects.map(p=><div className="projectCard" key={p.id}>{thumbUrls[p.id]?<img src={thumbUrls[p.id]} alt="作品の表紙"/>:<div className="projectFallback">🎬</div>}<div className="projectDetail"><strong>{p.title}</strong><small>{p.photoCount}枚 · {new Date(p.savedAt).toLocaleString('ja-JP')}</small><div className="projectButtons"><button onClick={()=>restoreProject(p.id)} disabled={draftBusy}>編集する</button><button onClick={()=>copyProject(p.id)} disabled={draftBusy}>複製</button><button onClick={()=>eraseProject(p.id)} disabled={draftBusy}>削除</button></div></div></div>)}</div></div>:null}{draftInfo?<p className="note" role="status">{draftInfo}</p>:null}</section>:null}
{step==='edit'?<section className="panel"><div className="sectionHeading"><h2>ムービーを作成</h2></div><nav className="editSteps illustratedEditSteps" aria-label="編集の手順">{([['opening','① オープニング'],['main','② 本編'],['ending','③ エンディング'],['finish','④ 完成・保存']] as const).map(([key,label])=><button key={key} className={editPage===key?'active':''} aria-label={label} data-step={key} aria-current={editPage===key?'step':undefined} onClick={()=>{setPlaying(false);setScrubbing(false);setEditPage(key)}}><img src={editorArtwork} alt="" width={1536} height={1024}/></button>)}</nav>{editPage!=='opening'?<div className="actions" style={{flexWrap:'nowrap',gap:6}} role="group" aria-label="写真・動画の追加">
<label className={'mediaPicker'+(photos.length===0?' primary':'')} style={compactMediaButton}>
 ＋写真
 <input aria-label="写真を追加する" type="file" accept="image/*,.jpg,.jpeg,.png,.heic,.heif,.webp" multiple disabled={importing||draftBusy} onChange={importSelectedMedia}/>
</label>
<label className="mediaPicker" style={compactMediaButton}>
 ＋動画
 <input aria-label="動画を追加する" type="file" accept="video/*,.mov,.mp4,.m4v,.webm" multiple disabled={importing||draftBusy} onChange={importSelectedMedia}/>
</label>
{editPage==='main'?<button type="button" style={compactMediaButton} aria-label="動画の音声を合成する" disabled={importing||draftBusy} aria-expanded={mixOpen} onClick={()=>{setMixOpen(!mixOpen);setMixNotice('')}}>＋音声合成</button>:null}
</div>:null}<p className="note" role="status" hidden={!importNotice}>{importNotice}</p>
{editPage==='main'&&mixOpen?<section className="designBox">
 <h3>動画の音声を合成</h3>
 <label>音声を使う動画（2本以上）<input type="file" accept="video/*,.mov,.mp4,.m4v,.webm" multiple disabled={importing} onChange={e=>{setMixResult(null);setMixNotice('');setMixVideos(Array.from(e.currentTarget.files??[],file=>({file,start:0,end:null})))}}/></label>
 {mixVideos.length>0?<ol className="voiceTrimList">{mixVideos.map((clip,index)=><li key={index}>
  <details onToggle={e=>{if(!e.currentTarget.open)e.currentTarget.querySelector('video')?.pause()}}>
   <summary>{clip.file.name} の音声をトリミング{clip.start>0||clip.end!==null?'（設定済み）':''}</summary>
   <VoiceTrimEditor key={clip.file.name+clip.file.lastModified} clip={clip} disabled={importing} onChange={updated=>{
    setMixResult(null);setMixNotice('');
    setMixVideos(previous=>previous.map((item,i)=>i===index?updated:item));
   }}/>
  </details>
 </li>)}</ol>:null}
 <label>表示する画像<input type="file" accept="image/*" disabled={importing} onChange={e=>{setMixResult(null);setMixNotice('');setMixImage(e.currentTarget.files?.[0]??null)}}/></label>
 <label>音声の流し方<select value={mixMode} disabled={importing} onChange={e=>{setMixResult(null);setMixNotice('');setMixMode(e.currentTarget.value as VoiceMixMode)}}>
  <option value="together">同時に重ねる</option>
  <option value="sequential">一覧の順に流す</option>
 </select></label>
 <button type="button" disabled={importing||draftBusy||mixVideos.length<2||!mixImage} onClick={()=>void prepareVoiceMix()}>合成してプレビューを作る</button>
 {mixResult?<div>
  <video data-screen-awake src={mixResult.url} controls playsInline preload="metadata" style={{display:'block',width:'100%',maxHeight:320,background:'#211629'}} aria-label="合成した音声と画像のプレビュー"/>
  <button type="button" disabled={importing||draftBusy} onClick={addVoiceMix}>本編に追加</button>
 </div>:null}
 {mixNotice?<p className="note" role="status">{mixNotice}</p>:null}
</section>:null}
<section className="sharedPreview" style={activeRhythmBeats&&playing&&phase==='photos'&&!playingVideo?{'--beat-turn':Math.min(1.8,activeDuration*0.65)+'s','--beat-reveal':Math.min(0.85,activeDuration*0.6)+'s'} as CSSProperties:undefined}>{previewContent}
{editPage==='main'?<>{photos.length>0?<div className="actions" role="group" aria-label="素材の種類へ移動" style={{flexWrap:'nowrap',gap:6,margin:'0 0 8px'}}>
  {sectionJumps.map(({label,index})=><button key={label} type="button" style={compactMediaButton} disabled={index<0||normalizing||draftBusy||importing||exporting} aria-label={index<0?label+'の位置が未確認':label+'へ移動（'+(index+1)+'番目）'} onClick={()=>{selectPreviewScene(index);revealThumbnail(index)}}>{label}</button>)}
 </div>:null}<div className="strip" ref={photoStrip}>{photos.map((p,i)=><button key={p.id} aria-current={selected===i?'true':undefined} className={'thumb '+(selected===i?'selected':'')} onClick={()=>selectPreviewScene(i)}>{p.kind==='video'?<VideoThumbnail url={p.url} name={p.name}/>:i===0?
 <img src={p.url} alt={p.name} loading="eager" decoding="sync"/>:
 <PhotoThumbnail key={p.url} url={p.url} name={p.name} nearby={Math.abs(i-selected)<=1}/>}<span>{i+1}</span></button>)}</div>{current?<div className="actions materialOrder" role="group" aria-label="素材の並べ替え">
 <button disabled={selected===0} onClick={()=>moveSelected(0)}>最初へ</button>
 <button disabled={selected===0} onClick={()=>moveSelected(selected-1)}>← 前へ</button>
 <button disabled={selected===photos.length-1} onClick={()=>moveSelected(selected+1)}>後ろへ →</button>
 <button disabled={selected===photos.length-1} onClick={()=>moveSelected(photos.length-1)}>最後へ</button>
 {submitterName?<span className="materialSubmitter" aria-live="polite" aria-label={"提出者："+submitterName}>{submitterName}</span>:null}</div>:null}{(photos.length>0||undoStack.length>0||redoStack.length>0)?<div className="actions"><button disabled={!undoStack.length} onClick={undo}>↶ 取り消し</button><button disabled={!redoStack.length} onClick={redo}>↷ やり直し</button></div>:null}
{current&&<div className="editor">
{current.kind!=='video'?<h3>選択中の写真：{selected+1}番目</h3>:null}

{trimming?<div className="photoToolPanel videoTrim">
 <h4>動画のトリミング</h4>
 <label>開始位置：{trimTime(trimStart)}
  <input type="range" min={0} max={Math.max(0,trimEnd-minTrimLength)} step="any" value={trimStart} disabled={playing} onChange={e=>{const start=Number(e.target.value);adjustTrim(start,trimEnd,start)}}/>
 </label>
 <label>終了位置：{trimTime(trimEnd)}
  <input type="range" min={Math.min(trimLimit,trimStart+minTrimLength)} max={trimLimit} step="any" value={trimEnd} disabled={playing} onChange={e=>{const end=Number(e.target.value);adjustTrim(trimStart,end,end)}}/>
 </label>
 <p>使う長さ：{trimTime(current.duration)}</p>
 <div className="actions">
  <button type="button" disabled={playing||(trimStart===0&&trimEnd===trimLimit)} onClick={()=>adjustTrim(0,trimLimit,0)}>全体に戻す</button>
 </div>
 <label><input type="checkbox" checked={current.keepAudio??true} onChange={e=>update(selected,{keepAudio:e.target.checked})}/> 動画の元音声を残す</label>
 <small>選んだ範囲がムービーに使われます。</small>
</div>:null}
{editTool&&!trimming?<div className="photoToolPanel">
{editTool==='nameplate'?<div className="nameplateEditor">
 <label>ネームプレート<select value={current.nameplate?.color??'none'} onChange={e=>{
  const color=e.currentTarget.value;
  update(selected,{nameplate:color==='none'?undefined:{text:'',x:50,y:88,...current.nameplate,color:color==='blue'?'blue':'pink'}});
 }}>
  <option value="none">なし</option><option value="pink">ピンク</option><option value="blue">水色</option>
 </select></label>
 {current.nameplate?<><label>名前<input type="text" value={current.nameplate.text} maxLength={24} onChange={e=>update(selected,{nameplate:{...current.nameplate!,text:e.currentTarget.value}})}/></label>
 <small>プレビューのネームプレートを指で動かすと、位置を調整できます。</small></>:null}
</div>:null}
{editTool==='subtitles'?<div className="subtitleEditor"><h4>字幕（この写真・動画）</h4><label>表示を確認する位置：{subtitleTime.toFixed(1)}秒<input type="range" min="0" max={Math.max(1,computed[selected])} step="0.1" value={Math.min(subtitleTime,current.duration)} onChange={e=>setSubtitleTime(Number(e.target.value))}/></label>{(current.subtitles??[]).map(c=><div className="subtitleCue" key={c.id}><label>字幕<input value={c.text} placeholder="字幕を入力" onChange={e=>update(selected,{subtitles:(current.subtitles??[]).map(x=>x.id===c.id?{...x,text:e.target.value}:x)})}/></label><div className="subtitleTimes"><label>開始（秒）<input type="number" min="0" max={current.duration} step="0.1" value={c.start} onChange={e=>update(selected,{subtitles:(current.subtitles??[]).map(x=>x.id===c.id?{...x,start:Math.min(current.duration,Math.max(0,Number(e.target.value)))}:x)})}/></label><label>終了（秒）<input type="number" min="0" max={current.duration} step="0.1" value={c.end} onChange={e=>update(selected,{subtitles:(current.subtitles??[]).map(x=>x.id===c.id?{...x,end:Math.min(current.duration,Math.max(0,Number(e.target.value)))}:x)})}/></label></div><button className="small" onClick={()=>update(selected,{subtitles:(current.subtitles??[]).filter(x=>x.id!==c.id)})}>この字幕を削除</button></div>)}<button onClick={()=>{const start=Math.min(Math.max(0,subtitleTime),Math.max(0,current.duration-1));update(selected,{subtitles:[...(current.subtitles??[]),{id:id(),text:'',start:Math.round(start*10)/10,end:Math.min(current.duration,Math.round((start+3)*10)/10)}]})}}>＋ 字幕を追加</button><label>字幕の色<input type="color" value={current.subtitleColor??'#ffffff'} onChange={e=>update(selected,{subtitleColor:e.target.value})}/></label><label>字幕サイズ：{current.subtitleSize??22}px<input type="range" min="12" max="42" value={current.subtitleSize??22} onChange={e=>update(selected,{subtitleSize:Number(e.target.value)})}/></label><label>縁取り色<input type="color" value={current.subtitleOutline??'#202020'} onChange={e=>update(selected,{subtitleOutline:e.target.value})}/></label></div>:null}
{editTool==='text'?<div className="captionControls"><label>写真に表示する文字（プレビューで移動できます）<input value={current.caption??''} onChange={e=>update(selected,{caption:e.target.value})} placeholder="例：みんなと過ごした毎日"/></label><label>フォント<select value={current.captionFont??'sans-serif'} onChange={e=>update(selected,{captionFont:e.target.value})}><option value="sans-serif">ゴシック</option><option value="serif">明朝</option><option value="Yomogi, cursive">手書き風（やわらか）</option><option value="Zen Kurenaido, cursive">手書き風（すっきり）</option><option value="monospace">タイプライター</option></select></label><label>文字色<input type="color" value={current.captionColor??'#ffffff'} onChange={e=>update(selected,{captionColor:e.target.value})}/></label><label>文字の太さ<select value={current.captionWeight??700} onChange={e=>update(selected,{captionWeight:Number(e.target.value)})}><option value={400}>標準</option><option value={700}>太字</option><option value={900}>極太</option></select></label><label>文字サイズ：{current.captionSize??22}px<input type="range" min="12" max="52" value={current.captionSize??22} onChange={e=>update(selected,{captionSize:Number(e.target.value)})}/></label><label className="inlineOption"><input type="checkbox" checked={current.captionOutline??false} onChange={e=>update(selected,{captionOutline:e.target.checked})}/> 文字に縁取りを付ける</label>{current.captionOutline?<label>縁取りの色<input type="color" value={current.captionOutlineColor??'#222222'} onChange={e=>update(selected,{captionOutlineColor:e.target.value})}/></label>:null}<label className="inlineOption"><input type="checkbox" checked={current.captionBackground??false} onChange={e=>update(selected,{captionBackground:e.target.checked})}/> 文字の後ろに半透明の背景</label><label>文字の登場演出<select value={current.captionMotion??'none'} onChange={e=>update(selected,{captionMotion:e.target.value as Photo['captionMotion']})}><option value="none">なし</option><option value="fade">ふわっと現れる</option><option value="rise">下から現れる</option><option value="slide">横から流れる</option></select></label></div>:null}
{editTool==='sticker'?<label>この写真のスタンプ<select value={current.sticker??sticker} onChange={e=>update(selected,{sticker:e.target.value})}><option value="none">なし</option>{Object.entries(symbols).map(([key,value])=><option key={key} value={key}>{value} {key}</option>)}</select></label>:null}
{editTool==='transition'?<div className="transitionScopePanel"><strong>切り替えを設定する範囲</strong><div className="transitionScopeButtons"><button type="button" className={transitionScope==='one'?'chosen':''} onClick={()=>{setTransitionScope('one');setTransitionNotice('')}}>このページだけ</button><button type="button" className={transitionScope==='all'?'chosen':''} onClick={()=>{setTransitionScope('all');setTransitionChoice(displayedTransition);applyTransition('all',displayedTransition)}}>すべてのページ</button><button type="button" className={transitionScope==='chosen'?'chosen':''} onClick={()=>{setTransitionScope('chosen');setTransitionChoice(displayedTransition);setTransitionNotice('');setTransitionTargets(t=>t.length?t:[current.id])}}>選んだページ</button></div>{transitionScope==='chosen'?<div className="frameTargetGrid">{photos.map((p,i)=><label key={p.id} className="frameTarget"><input type="checkbox" checked={transitionTargets.includes(p.id)} onChange={e=>{setTransitionNotice('');setTransitionTargets(t=>e.target.checked?[...t,p.id]:t.filter(id=>id!==p.id))}}/>{p.kind==='video'?<VideoThumbnail url={p.url} name={p.name}/>:<img src={p.url} alt={p.name}/>}<span>{i+1}番</span></label>)}</div>:null}<label>切り替えを選ぶ<select value={displayedTransition} onChange={e=>{const value=e.target.value as Photo['effect'];setTransitionChoice(value);setTransitionNotice('');if(transitionScope==='one')applyTransition('one',value)}}><option value="none">なし</option><option value="zoom">ゆっくりズーム</option><option value="fade">フェード</option><option value="slide">スライド</option><option value="page">ページめくり</option><option value="heart">ハート</option><option value="curtain">カーテン</option><option value="wipe">ワイプ</option><option value="circle">円形</option><option value="blinds">ブラインド</option><option value="blur">ぼかし</option><option value="mosaic">モザイク</option><option value="random">ランダム</option></select></label><button type="button" disabled={transitionScope==='chosen'&&!transitionTargets.length} onClick={()=>{applyTransition(transitionScope,displayedTransition)}}>選択範囲に適用</button><p className="note">{transitionScope==='one'?'選択中の1枚に適用します。':transitionScope==='all'?'切り替えを変更したら「選択範囲に適用」で全ページに反映できます。':transitionTargets.length+'枚を選択中です。チェックを付けた素材だけに適用します。'}</p><div role="status">{transitionNotice}</div></div>:null}
{current.kind!=='video'&&(rhythmBeats[selected]||analyzing&&anyRhythm||current.rhythmDurationOverride!==undefined)?<>
 <p>{current.rhythmDurationOverride!==undefined?'この写真の固定表示時間':'曲に合わせた表示時間'}：{analyzing?'解析中…':computed[selected]?.toFixed(2)+'秒'}</p>
 {editTool==='duration'&&<>
  <label className="inlineOption"><input type="checkbox" checked={current.rhythmDurationOverride!==undefined} disabled={playing||analyzing} onChange={e=>update(selected,{rhythmDurationOverride:e.target.checked?Math.max(.5,Math.min(30,Math.round((computed[selected]??current.duration)*10)/10)):undefined})}/> この写真だけ表示時間を固定する</label>
  {current.rhythmDurationOverride!==undefined&&<><label>表示時間：{current.rhythmDurationOverride.toFixed(1)}秒<input type="range" min=".5" max="30" step=".1" value={current.rhythmDurationOverride} disabled={playing||analyzing} onChange={e=>update(selected,{rhythmDurationOverride:Number(e.target.value)})}/><input aria-label="固定表示時間（秒）" type="number" min=".5" max="30" step=".1" value={current.rhythmDurationOverride} disabled={playing||analyzing} onChange={e=>{const value=e.target.valueAsNumber;if(Number.isFinite(value)&&value>=.5&&value<=30)update(selected,{rhythmDurationOverride:value})}}/></label><small>この1枚だけ指定時間を使用し、他の写真は曲に合わせます。</small></>}
 </>}
 </>:editTool==='duration'&&current.kind!=='video'?<label>表示時間：{current.duration}秒<input type="range" min="2" max="15" value={current.duration} onChange={e=>update(selected,{duration:Number(e.target.value)})}/>{mode==='music'?<small>音楽の長さ基準では個別の秒数は反映されません</small>:null}</label>:null}
{editTool==='position'?<><p className="note">プレビューを1本指で移動、2本指で拡大・縮小できます。</p><label>拡大：{Math.round((current.zoom??1)*100)}%<input type="range" min="1" max="3" step=".05" value={current.zoom??1} onChange={e=>update(selected,{zoom:Number(e.target.value)})}/></label><label>左右位置<input type="range" min="-60" max="60" value={current.offsetX??0} onChange={e=>update(selected,{offsetX:Number(e.target.value)})}/></label><label>上下位置<input type="range" min="-60" max="60" value={current.offsetY??0} onChange={e=>update(selected,{offsetY:Number(e.target.value)})}/></label><button type="button" onClick={()=>update(selected,{zoom:1,offsetX:0,offsetY:0})}>位置と拡大率をリセット</button></>:null}
{editTool==='apply'?current.kind==='video'?<p className="note">一括適用する写真を選んでください。</p>:<><p className="note">選択中の写真の設定を全写真にコピーします。</p><button onClick={applyAll}>全写真に適用する</button></>:null}
</div>:null}
{current.kind==='video'?<><label>{current.audioGainRange?'区間外の音量':'この動画の音量'}：{Math.round(clipGainValue(current.audioVolume)*100)}%{current.audioNormalized?'（自動調整・音量安定化ON）':''}{clipOutputGain(current.audioOutputVolume)!==1?'・仕上げ '+Math.round(clipOutputGain(current.audioOutputVolume)*100)+'%':''}
 <input type="range" min="0" max={Math.max(Math.round(clipGainValue(current.audioVolume)*100),current.audioNormalized?(current.audioVolumeLocked?MAX_LOCKED_CLIP_VOLUME:MAX_NORMALIZED_CLIP_VOLUME):MAX_CLIP_VOLUME)} step="1" value={Math.round(clipGainValue(current.audioVolume)*100)} disabled={playing} onChange={e=>{
  const audioVolume=Number(e.currentTarget.value);
  if(activePhoto?.id===current.id)setPreviewClipVolume(current.keepAudio===false?0:audioVolume,true,current.audioNormalized===true,current.keepAudio===false?undefined:validAudioGainRange(current.audioGainRange),clipOutputGain(current.audioOutputVolume));
  update(selected,{audioVolume});
 }}/>
</label><label className="inlineOption"><input type="checkbox" checked={current.audioVolumeLocked===true} disabled={normalizing||draftBusy||exporting||playing} onChange={e=>{update(selected,{audioVolumeLocked:e.currentTarget.checked});setNormalizeNotice('')}}/> この動画の音量を固定（一括調整から除外）</label><button type="button" className="small" disabled={normalizing||draftBusy||exporting||playing||singlePreviewPlaying||volumeComparison?.loading===true} onClick={()=>void compareSelectedVolume()}>調整前・調整後の音量を比較</button>{volumeComparison?.key===volumeComparisonKey?<p className="note" role="status">{volumeComparison.message}</p>:null}<AudioRangeEditor key={current.id} url={current.url} trimStart={current.trimStart??0} duration={current.duration} volume={clipGainValue(current.audioVolume)*100} range={current.audioGainRange} disabled={playing||singlePreviewPlaying||normalizing||draftBusy||exporting||importing} onChange={audioGainRange=>update(selected,{audioGainRange})} onOutsideOriginal={()=>update(selected,{audioVolume:100})}/></>:null}
<div className="photoToolGrid">{([['text','T','文字'],['subtitles','▤','字幕'],['sticker','☺','スタンプ'],['transition','⇄','切り替え'],['duration','◷','表示時間'],['position','⛶','拡大・移動'],['apply','▢','一括適用'],['nameplate','名','ネームプレート']] as const).map(([key,icon,label])=><button key={key} className={editTool===key?'chosen':''} onClick={()=>{setScrubbing(false);if(key==='transition'){setTransitionScope('one');setTransitionChoice(current.effect);setTransitionNotice('')}setEditTool(editTool===key?null:key)}}><span>{icon}</span><small>{key==='duration'&&current.kind==='video'?'トリミング':label}</small></button>)}</div>
<label className="pageBgmOption"><input type="checkbox" checked={current.pauseBgm===true} onChange={e=>update(selected,{pauseBgm:e.currentTarget.checked})}/> このページではBGMを止める</label>
 {bgm==='file'&&audioFile?<button type="button" className="small" disabled={playing||draftBusy||musicLoading||exporting||musicSwitches.some(m=>m.anchor==='photo'&&m.photoId===current.id||Math.abs(switchAt(m)-sceneStarts[selected])<.01)} onClick={()=>restartMainMusicAt(selected)}>{musicSwitches.some(m=>m.anchor==='photo'&&m.photoId===current.id||Math.abs(switchAt(m)-sceneStarts[selected])<.01)?'このページのBGM切り替え設定済み':'このページから1曲目を流し直す'}</button>:null}
<div className="actions"><button className="danger" disabled={importing||draftBusy||exporting} onClick={()=>remove(selected)}>削除</button></div>{current.rhythmDurationOverride===undefined&&!rhythmBeats[selected]&&editTool!=='duration'&&mode==='photo'&&current.kind!=='video'&&<label>表示時間：{current.duration}秒<input type="range" min="2" max="15" value={current.duration} onChange={e=>update(selected,{duration:Number(e.target.value)})}/></label>}</div>}
 {voiceVideos.length>0&&<details className="designBox">
 <summary><strong>メッセージ動画の音量を一括調整</strong></summary>
 <label>仕上げ音量：{messageOutputPercent}%<input type="range" min="10" max="100" step="5" value={messageOutputPercent} disabled={normalizing||draftBusy||playing||exporting} onChange={e=>setMessageOutputPercent(Number(e.currentTarget.value))}/></label>
 <p className="note">音量を揃えた状態のまま、選択中の動画全体を小さくします。100%で元の仕上げ音量に戻ります。</p>
 <button type="button" className="primary" disabled={normalizing||draftBusy||importing||playing||exporting||!voiceTargets.length} onClick={applyMessageOutput}>仕上げ音量を一括変更（{voiceTargets.length}本）</button>
 <p className="note" role="status">適用済みの仕上げ音量：{!voiceTargets.length?'対象なし':appliedOutputPercents.length===1?appliedOutputPercents[0]+'%（'+voiceTargets.length+'本）':'混在（'+voiceTargets.length+'本）'}　※音量固定の動画を除く</p>
 <p className="note">声の聞こえやすさを基準に音量を揃え、大きな瞬間音は圧縮します。BGMとその他の素材、音量を固定した動画は変わりません。</p>
 <button type="button" className="primary" disabled={normalizing||draftBusy||importing||playing||exporting||!voiceTargets.length} onClick={()=>void normalizeMessageVideos()}>{normalizing?'音量を解析中…':'音量を自動で揃える（'+voiceTargets.length+'本）'}</button>
 <details>
  <summary>対象動画を確認・変更（{voiceTargets.length}本）</summary>
  <div className="actions"><button type="button" disabled={normalizing} onClick={()=>{setNormalizeIds(null);setNormalizeNotice('')}}>メッセージ動画を選択</button><button type="button" disabled={normalizing} onClick={()=>{setNormalizeIds(voiceVideos.filter(p=>!p.audioVolumeLocked).map(p=>p.id));setNormalizeNotice('')}}>すべての音声付き動画を選択</button><button type="button" disabled={normalizing} onClick={()=>{setNormalizeIds([]);setNormalizeNotice('')}}>選択を解除</button></div>
  <div style={{maxHeight:240,overflowY:'auto'}}>
   {voiceVideos.map(p=><label key={p.id} style={{display:"flex",alignItems:"center",gap:8,overflowWrap:"anywhere"}}><input type="checkbox" style={{width:"auto",flexShrink:0}} disabled={normalizing||p.audioVolumeLocked===true} checked={!p.audioVolumeLocked&&chosenVoiceIds.has(p.id)} onChange={e=>{setNormalizeNotice('');setNormalizeIds([...voiceTargets.filter(x=>x.id!==p.id).map(x=>x.id),...(e.currentTarget.checked?[p.id]:[])])}}/><span>{photos.indexOf(p)+1}番　{p.submitterName??p.name}（{Math.round(clipGainValue(p.audioVolume)*100)}%）{clipOutputGain(p.audioOutputVolume)!==1?'・仕上げ '+Math.round(clipOutputGain(p.audioOutputVolume)*100)+'%':''}{p.audioVolumeLocked?' 🔒 音量固定':''}</span></label>)}
  </div>
  <p className="note">対象外の動画がある場合は、ここでチェックを変更してください。</p>
 </details>
 {normalizeNotice&&<p className="note" role="status">{normalizeNotice}</p>}
 </details>}
 </>:null}

<div className="actions" role="group" aria-label="途中保存"><button onClick={saveProject} disabled={draftBusy||importing||musicLoading||normalizing||!localHasChanges}>{draftBusy?'処理中…':'途中保存'}</button>{projectId?<button onClick={()=>restoreProject(projectId)} disabled={draftBusy||importing||musicLoading}>保存した状態に戻す</button>:null}
<button disabled={importing||draftBusy||musicLoading||normalizing||shareConflict||!sharedHasChanges} onClick={saveOnline}>{shared?'共有作品を保存':'ネットに保存して共有'}</button>
</div>
{shared?<div className="shareBox">
 <label>共有リンク<input ref={shareLinkField} type="text" value={sharedLink(shared.token)} readOnly onFocus={e=>e.currentTarget.select()}/></label>
 <div className="actions"><button onClick={copyShareLink}>共有リンクをコピー</button><button disabled={draftBusy||importing||musicLoading} onClick={reloadShared}>共有先の最新版を開く</button></div>
 {lockedToken===shared.token&&<MoviePassword token={shared.token} onUnlock={()=>{
  setLockedToken('');
  setShareNotice('認証しました。もう一度操作してください。');
 }}/>}
 <p className="note">上の共有リンクは編集者用です。クラスの皆さんには下の視聴専用リンクを共有してください。</p>
 <div className="actions"><button disabled={draftBusy||importing||musicLoading} onClick={()=>void copyWatchLink()}>視聴専用リンク・パスワードを表示</button></div>
 {watchLink&&<><label>視聴専用リンク<input type="text" readOnly value={watchLink} onFocus={e=>e.currentTarget.select()}/></label>
 <label>視聴専用パスワード<input ref={watchPasswordField} type="text" readOnly value={watchPassword} onFocus={e=>e.currentTarget.select()}/></label>
 <div className="actions"><button type="button" disabled={draftBusy} onClick={copyWatchPassword}>パスワードをコピー</button><button type="button" disabled={draftBusy||importing||musicLoading} onClick={()=>void copyWatchLink(true)}>パスワードを変更</button></div></>}
 <p className="note">視聴には専用パスワードが必要です。編集用パスワードとは別です。共有保存した最新版を再生でき、編集・保存はできません。</p>
 <div className="actions">
  <a className="downloadLink" target="_blank" rel="noreferrer" href={submissionSite+'manage#project='+shared.token}>きく組の提出データを追加</a>
 </div>
</div>:null}
{shareNotice?<p className="note" role="status">{shareNotice}</p>:null}
{shareConflict?<p className="note">手元の編集を残すには「途中保存」を押してから、共有先の最新版を開いてください。</p>:null}
{draftInfo?<p className="note" role="status">{draftInfo}</p>:null}
</section>{editPage==='main'?<><p className="note">カーテン・写真のフェード／ズーム／スライドを画面で確認できます。BGMは試聴用です。動画の書き出しは下の試験機能で確認できます。</p><div className="editPageActions"><button onClick={()=>setEditPage('opening')}>← オープニング</button><button className="primary" onClick={()=>setEditPage('ending')}>次へ：エンディング →</button></div></>:null}{editPage==='opening'?<><section className="designBox"><h3>🎬 オープニング作成</h3>
<label>オープニング演出<select value={opening} onChange={e=>{setPlaying(false);setScrubbing(false);setPreviewPosition(0);setCardError('');setOpening(e.target.value as typeof opening)}}>
  {opening!=='fuji_graduation'&&opening!=='curtain'&&opening!=='album'&&opening!=='none'&&opening!=='upload'?<option value={opening} disabled>保存済みの演出</option>:null}
  <option value="fuji_graduation">🌸 令和9年 卒園式（ふじほいくえん）</option>
  <option value="curtain">🎭 カーテン</option>
  <option value="album">📖 アルバムが開く</option>
  <option value="none">なし</option>
  <option value="upload">画像・動画をアップロード</option>
</select></label>
{opening==='curtain'?<label>カーテンの色<select value={curtainColor} onChange={e=>setCurtainColor(e.target.value as typeof curtainColor)}><option value="red">クラシック（赤）</option><option value="pink">パステル（ピンク）</option><option value="navy">ナイト（紺）</option><option value="gold">ゴールド</option></select></label>:null}
{opening==='album'?<p className="note">📖 本編の切り替えは素材ごとに選択できます。</p>:null}
{opening==='upload'?cardPicker('opening',openingMedia):opening==='none'?null:opening==='fuji_graduation'?<p className="note">画像に入っているタイトルを表示します。</p>:<label>オープニングタイトル<input value={title} onChange={e=>setTitle(e.target.value)}/></label>}<label>動画の向き<select value={aspect} onChange={e=>setAspect(e.target.value as typeof aspect)}><option value="wide">横型（16:9）</option><option value="vertical">縦型（9:16）</option><option value="square">正方形（1:1）</option></select></label><p className="note">オープニング演出とタイトルを選びます。タイトルは本編中には表示しません。</p></section>
{intro>0 && openingClip?.kind!=='video' && (
 syncRhythm?<p>オープニングの表示時間：{analyzing?'解析中…':intro.toFixed(2)+'秒'}</p>:
 <label>オープニングの表示時間：{baseIntro}秒
  <input type="range" min="1" max="30" step="1" value={baseIntro} onChange={event=>{
   const seconds=event.target.valueAsNumber;
   setPlaying(false);
   stopMusic();
   setScrubbing(false);
   setPreviewPosition(0);
   if(openingClip) setOpeningMedia({...openingClip,duration:seconds});
   else setOpeningDuration(seconds);
  }}/>
 </label>
)}
<section className="musicBox"><h3>🎵 BGMを選ぶ</h3>
<label className="inlineOption">
 <input type="checkbox" checked={syncRhythm} onChange={event=>changeRhythm(event.target.checked,beatCount)}/> 1曲目から曲のリズムに合わせる（共通設定）
</label>
{anyRhythm&&<>
 <label>共通の写真切り替え間隔
  <select value={beatCount} onChange={event=>changeRhythm(syncRhythm,readBeatCount(Number(event.target.value)))}>
   <option value="16">16拍ごと（ゆっくり）</option>
   <option value="8">8拍ごと（標準）</option>
   <option value="4">4拍ごと</option>
   <option value="1">1拍ごと</option>
  </select>
 </label>
 <p className="note" role="status">
  {analyzing?'曲のリズムを解析中…':analysis?.failed?'拍を検出できない区間は写真を3秒ずつ表示します。':
   bgm==='none'&&!musicSwitches.length?'BGMを選んでください。':
   '曲ごとの設定を優先します。動画は設定した範囲をそのまま再生します。'}
 </p>
</>}
<label>音楽の種類<select value={bgm} onChange={e=>{stopMusic();setBgm(e.target.value as typeof bgm)}}>
<option value="gentle">やさしい音色（試作用オリジナル音）</option>
<option value="bright">明るい音色（試作用オリジナル音）</option>
<option value="file">自分の音楽ファイル</option>
<option value="none">音楽なし</option></select></label>
<div className="actions"><button disabled={musicLoading||draftBusy} onClick={()=>(audioFile?switchInput:musicInput).current?.click()}>{audioFile?'＋ 曲を追加':'＋ 音楽ファイルを選ぶ'}</button><button disabled={playing||bgm==='none'||(bgm==='file'&&!audioFile)} onClick={()=>musicPlaying?stopMusic():auditionMusic()}>{musicPlaying?'■ BGM停止':'♪ BGMを試聴'}</button></div>
{musicLoading?<p role="status">音楽を読み込み中…</p>:null}
{audioFile?<div>
 <p className="note">1曲目：{audioFile.name}（{audioFile.seconds||'不明'}秒）</p>
 {orderedSwitches.map((song,index)=><p className="note" key={song.id}>
  {index+2}曲目：{song.name}（{positionLabel(switchAt(song))}から）
 </p>)}
 <button disabled={musicLoading||draftBusy} onClick={()=>musicInput.current?.click()}>1曲目を差し替える</button>
</div>:null}
{bgm==='file'&&audioFile?cutEditor(audioFile):null}
<label>BGMを動画の何秒目から流す？：{bgmStart}秒<input type="range" min="0" max={Math.max(0,Math.ceil(total))} step="1" value={Math.min(bgmStart,Math.ceil(total))} onChange={e=>setBgmStart(Number(e.target.value))}/><input type="number" min="0" max={Math.ceil(total)} value={bgmStart} onChange={e=>setBgmStart(Math.max(0,Math.min(Math.ceil(total),Number(e.target.value)||0)))}/></label>
{bgm==='file'&&audioFile?<label>曲のどの位置から使う？：{bgmOffset}秒<input type="range" min="0" max={Math.max(0,Math.floor(remaining(audioFile.seconds,audioFile.cuts))-1)} step="1" value={Math.min(bgmOffset,Math.max(0,Math.floor(remaining(audioFile.seconds,audioFile.cuts))-1))} onChange={e=>setBgmOffset(Number(e.target.value))}/><input type="number" min="0" max={Math.max(0,Math.floor(remaining(audioFile.seconds,audioFile.cuts))-1)} value={bgmOffset} onChange={e=>setBgmOffset(Math.max(0,Math.min(Math.max(0,Math.floor(remaining(audioFile.seconds,audioFile.cuts))-1),Number(e.target.value)||0)))}/></label>:null}
<div className="musicSwitchEditor"><h3>🎶 曲を途中で切り替える</h3><p className="note">追加した曲の開始位置は、写真・動画または秒数で変更できます。</p><button disabled={musicLoading||draftBusy} onClick={()=>switchInput.current?.click()}>＋ 切り替えるBGMを追加</button>{orderedSwitches.map((m,i)=><div className="musicSwitchCard" key={m.id}><strong>曲{i+2}：{m.name}</strong>{cutEditor(m,m)}<label className="inlineOption"><input type="checkbox" checked={trackRhythm(m)} onChange={e=>{const enabled=e.target.checked;stopMusic();setPlaying(false);setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,syncRhythm:enabled}:x))}}/> この曲のリズムに合わせる</label>{trackRhythm(m)&&<><label>この曲の写真切り替え間隔<select value={m.photoBeats??beatCount} onChange={e=>{const count=readBeatCount(Number(e.target.value));stopMusic();setPlaying(false);setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,photoBeats:count}:x))}}><option value="16">16拍ごと（ゆっくり）</option><option value="8">8拍ごと（標準）</option><option value="4">4拍ごと</option><option value="1">1拍ごと</option></select></label><label>写真が切り替わる拍の位置<select value={m.rhythmShift??0} onChange={e=>{const shift=Number(e.target.value);stopMusic();setPlaying(false);setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,rhythmShift:shift}:x))}}>{[0,-.25,.25,-.5,.5,-1,1,-1.5,1.5,-2,2].map(shift=><option key={shift} value={shift}>{shift===0?'自動（補正なし）':Math.abs(shift)+'拍'+(shift<0?'早める':'遅らせる')}</option>)}</select></label><small>裏拍にずれるときは半拍ずらして確認してください。BGMの開始位置は変わりません。</small></>}<label>切り替え位置<select value={m.anchor} onChange={e=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,anchor:e.target.value as 'time'|'photo'}:x))}><option value="time">秒数で指定</option><option value="photo">写真・動画から指定</option></select></label>{m.anchor==='time'?<label>動画の何秒目？<input type="number" min="0" max={Math.ceil(total)} step="0.1" value={m.start} onChange={e=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,start:Math.max(0,Number(e.target.value)||0)}:x))}/></label>:<label>切り替える写真・動画<select value={m.photoId||photos[0]?.id||''} onChange={e=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,photoId:e.target.value}:x))}>{photos.map((p,j)=><option key={p.id} value={p.id}>{j+1}. {p.name}</option>)}</select></label>}<ShortTimingControl label="BGM開始までの無音時間" value={readSwitchDelay(m)} disabled={playing} onChange={startDelay=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,startDelay}:x))}/><label>曲の再生開始（秒）<DecimalTimingInput value={m.offset} min={0} max={remaining(m.seconds,m.cuts)||3600} onCommit={offset=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,offset}:x))}/></label><label>音量 {m.volume}%<input type="range" min="0" max={MAX_BGM_VOLUME} value={m.volume} onChange={e=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,volume:Number(e.target.value)}:x))}/></label><ShortTimingControl label="前の曲のフェードアウト" value={readSwitchFade(m,'out')} disabled={playing} onChange={fadeOut=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,fadeOut}:x))}/><ShortTimingControl label="次の曲のフェードイン" value={readSwitchFade(m,'in')} disabled={playing} onChange={fadeIn=>setMusicSwitches(v=>v.map(x=>x.id===m.id?{...x,fadeIn}:x))}/><button onClick={()=>setMusicSwitches(v=>v.filter(x=>x.id!==m.id))}>この曲を削除</button></div>)}</div>
<label className="inlineOption"><input type="checkbox" checked={pauseBgmDuringVideo} onChange={e=>setPauseBgmDuringVideo(e.target.checked)}/> 動画の再生中はBGMを止める</label>
{pauseBgmDuringVideo&&<div className="musicSwitchEditor">
 <label>動画前のフェードアウト：{videoFade.out}秒
  <input type="range" min="0" max="5" step="0.5" value={videoFade.out} onChange={e=>setVideoFade({...videoFade,out:Number(e.target.value)})}/>
 </label>
 <label>動画後のフェードイン：{videoFade.in}秒
  <input type="range" min="0" max="5" step="0.5" value={videoFade.in} onChange={e=>setVideoFade({...videoFade,in:Number(e.target.value)})}/>
 </label>
 <p className="note">動画が続く間はBGMを止めます。0秒で瞬時に切り替わります。</p>
</div>}
<label>BGM音量：{volume}%<input type="range" min="0" max={MAX_BGM_VOLUME} step="5" value={volume} onChange={e=>setVolume(Number(e.target.value))}/></label>
<p className="note">100%を超えると増幅します。曲ごとの音量と全体音量を合わせた増幅は最大300%です。音割れを抑える処理を自動で行います。</p>
{musicError?<p className="musicError" role="alert">{musicError}</p>:null}
<p className="note">アプリ内の音は動作確認用の簡易音源です。正式なBGM曲は後から追加します。Apple Musicなど保護された配信曲は取り込めません。</p>
</section>
<div className="editPageActions"><button className="primary" onClick={()=>setEditPage('main')}>次へ：本編 →</button></div></>:null}{editPage==='ending'?<><section className="designBox"><h3>🌷 エンディング作成</h3>
<label>エンディングの種類
 <select value={endingStyle} onChange={e=>{setPlaying(false);setScrubbing(false);setPreviewPosition(0);setCardError('');setEndingStyle(e.target.value as typeof endingStyle)}}>
  <option value="none">なし</option>
  <option value="upload">画像・動画をアップロード</option>
  <option value="message">メッセージ</option>
  <option value="fuji_graduation">🌸 卒園式・たくさんの思い出をありがとう</option>
 </select>
</label>
{endingStyle!=='none'?<label>本編からエンディングへの切り替え
 <select value={endingTransition} onChange={e=>setEndingTransition(readEndingTransition(e.currentTarget.value))}>
  {Object.entries(endingTransitions).map(([value,label])=><option key={value} value={value}>{label}</option>)}
 </select>
</label>:null}
{endingStyle==='upload'?cardPicker('ending',endingMedia):null}
{endingStyle!=='none'&&(endingStyle!=='upload'||endingMedia?.kind==='image')&&
 <>
 <label>エンディングの表示時間：{(endingStyle==='upload'?endingMedia!.duration:endingDuration).toFixed(1)}秒
  <input type="range" min="1" max="30" step="0.1" value={endingStyle==='upload'?endingMedia!.duration:endingDuration} disabled={playing||exporting} onChange={event=>changeEndingDuration(event.currentTarget.valueAsNumber)}/>
 </label>
 <label>秒数を直接入力
  <input type="number" inputMode="decimal" min="1" max="30" step="0.1" key={endingStyle+':'+(endingStyle==='upload'?endingMedia!.duration:endingDuration)} defaultValue={(endingStyle==='upload'?endingMedia!.duration:endingDuration).toFixed(1)} disabled={playing||exporting} onBlur={event=>{
   const input=event.currentTarget;
   const previous=endingStyle==='upload'?endingMedia!.duration:endingDuration;
   const value=input.valueAsNumber;
   if(Number.isFinite(value)){const seconds=Math.round(Math.min(30,Math.max(1,value))*10)/10;input.value=seconds.toFixed(1);if(seconds!==previous)changeEndingDuration(seconds);}
   else input.value=previous.toFixed(1);
  }} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur()}}}/>
 </label>
 </>}
{endingStyle==='message' ? <label>最後に表示するメッセージ<textarea rows={2} maxLength={70} value={ending} onChange={e=>setEnding(e.target.value)} placeholder="ありがとう、たくさんの思い出"/></label> : null}
</section><div className="editPageActions"><button onClick={()=>setEditPage('main')}>← 本編</button><button className="primary" onClick={()=>setEditPage('finish')}>次へ：完成・保存 →</button></div></>:null}{editPage==='finish'?<><h3>ムービーの長さ</h3><div className="mode"><label><input type="radio" checked={mode==='photo'} onChange={()=>setMode('photo')}/> 写真の表示時間を基準</label><label><input type="radio" checked={mode==='music'} onChange={()=>setMode('music')}/> 音楽の長さを基準</label></div>{mode==='photo'?<label>新しく追加する写真の初期表示時間：{duration}秒<input type="range" min="2" max="15" value={duration} onChange={e=>setDuration(Number(e.target.value))}/><button className="small" onClick={()=>setPhotos(p=>p.map(x=>({...x,duration})))}>全写真に適用</button></label>:<label>音楽の使用時間（秒）<input type="number" min="15" max="3600" value={musicSeconds} onChange={e=>setMusicSeconds(Math.max(15,Number(e.target.value)||15))}/></label>}<div className="summary">完成予定時間：約 {Math.floor(total/60)}分{Math.round(total%60)}秒（オープニング・エンディングを含む）</div><label>タイトル<input value={title} onChange={e=>setTitle(e.target.value)}/></label><section className="exportBox"><h3>🎬 動画を書き出す（試験機能）</h3>
<p className="note">動画の元音声を残すか選べます。BGMと同時に流れる場合は音量にご注意ください。作成には動画の長さと同じ程度の時間がかかります。</p>
<button className="primary" disabled={exporting||musicLoading||analyzing||!photos.length} onClick={makeMovie}>{exporting?'動画を作成中… '+exportProgress+'%':'動画を作成する'}</button>
{exporting?<progress max="100" value={exportProgress} style={{width:'100%'}}/>:null}
{exportError?<p className="musicError" role="alert">{exportError}</p>:null}
{exportResult&&!exporting&&!exportError?<div><p>動画ができました（{exportResult.name}）</p><video data-screen-awake src={exportResult.url} controls playsInline style={{width:'100%',maxHeight:320,background:'#211629'}}/><div className="actions">
<a className="downloadLink" href={exportResult.url} download={exportResult.name}>動画をダウンロード（{exportResult.name.split('.').pop()?.toUpperCase()}）</a>
<button onClick={shareMovie}>共有・保存する</button>
</div><p className="note">{/Android/i.test(navigator.userAgent)
 ? 'ダウンロードした動画は、ブラウザの「ダウンロード」から開けます。'
 : '共有メニューに「ビデオを保存」が表示される場合は、写真アプリにも保存できます。'}</p></div>:null}
</section><div className="editPageActions"><button onClick={()=>setEditPage('ending')}>← エンディング</button></div></>:null}<button className="secondary" disabled={importing||draftBusy} onClick={()=>{leaveSharedProject();setImportNotice('');setStep('home')}}>ホームに戻る</button></section>:null}
<input ref={switchInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.aac" hidden onChange={e=>{void importMusic(e.target.files,true);e.target.value=''}}/><input ref={musicInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.aac" hidden onChange={e=>{void importMusic(e.target.files);e.target.value=''}}/>
<PageTopButton key={step==='edit'?editPage:'home'}/>
{step!=='home'?<footer className="graduationEditorFooter"><img src={editorLandscape} width={551} height={1536} alt=""/><span className="graduationEditorVersion">おもいでシアター · 試作版 v0.0</span></footer>:null}</main>
}
