import {readSwitchDelay,switchFadeLevel} from './musicSwitchFade';
import {toneFilter, adjustPixels, type MediaTone} from './mediaTone';
import {videoBgmLevel,defaultVideoFade,type VideoFade} from './videoBgm';
import {sceneFadeSeconds} from './rhythm';
import {loadSong,type Cut} from './musicCuts';

type Player=Pick<HTMLAudioElement,'play'|'pause'>;

async function musicPlayer(ctx:AudioContext,gain:GainNode,url:string,offset:number,cuts?:Cut[]):Promise<Player>{
 // Render directly to the recording stream. A looping HTML audio element
 // can register the entire song with the phone's lock-screen player.
 const buffer=await loadSong(ctx,url,cuts);
 const source=ctx.createBufferSource();
 source.buffer=buffer;
 source.loop=true;
 source.connect(gain);
 let playing=false;
 return {
  async play(){source.start(0,offset%buffer.duration);playing=true},
  pause(){
   if(playing)source.stop();
   source.disconnect();
   playing=false;
  }
 };
}
import type {EndingTransition} from './endingTransition';
import {PAGE_TURN_SECONDS,pageTurnVideoLead} from './pageTurn';
import {nameplateArtwork,nameplateWidth,nameplateRatio,drawNameplateArtwork,drawNameplateText} from './nameplate';
import type {Nameplate} from './nameplate';
import {bgmGainValue,bgmTrackGainValue,createBgmDynamics,type AudioGainRange} from './audioVolume';
import {prepareClip,type ClipFrame} from './exportClip';

export type ExportPhoto=MediaTone&{pauseBgm?:boolean;nameplate?:Nameplate;subtitles?:{id:string;text:string;start:number;end:number}[];subtitleColor?:string;subtitleSize?:number;subtitleOutline?:string;trimStart?:number;sourceDuration?:number;keepAudio?:boolean;audioVolume?:number;audioOutputVolume?:number;audioNormalized?:boolean;audioGainRange?:AudioGainRange;kind?:'image'|'video';url:string;duration:number;effect:'fade'|'zoom'|'slide'|'page'|'heart'|'curtain'|'none'|'wipe'|'slideUp'|'circle'|'blinds'|'flash'|'blur'|'mosaic'|'random';sticker?:string;caption?:string;zoom?:number;offsetX?:number;offsetY?:number;captionX?:number;captionY?:number;captionFont?:string;captionColor?:string;captionSize?:number;captionWeight?:number;captionOutline?:boolean;captionOutlineColor?:string;captionBackground?:boolean;captionMotion?:'none'|'fade'|'rise'|'slide'};
export type ExportOptions={rhythmFade?:number;rhythmFades?:(number|undefined)[];photos:ExportPhoto[];durations:number[];title:string;ending:string;endingTransition?:EndingTransition;endingStyle?:'message'|'fuji_graduation'|'none'|'upload';openingDuration?:number;endingDuration?:number;openingMedia?:ExportPhoto|null;endingMedia?:ExportPhoto|null;sticker:string;curtainColor:string;opening:'curtain'|'sparkle'|'sakura'|'album'|'countdown'|'rainbow'|'fade'|'gold_light'|'floral_wedding'|'sakura_tunnel'|'balloon_party'|'starry_story'|'retro_cinema'|'fuji_graduation'|'none'|'upload';aspect:'wide'|'vertical'|'square';bgm:'none'|'gentle'|'bright'|'file';audioUrl?:string;musicCuts?:Cut[];voiceMix?:{context:AudioContext;buffer:AudioBuffer};volume:number;bgmStart?:number;bgmOffset?:number;musicSwitches?:{cuts?:Cut[];id:string;url:string;start:number;offset:number;volume:number;fade:number;fadeOut?:number;fadeIn?:number;startDelay?:number}[];pauseBgmDuringVideo?:boolean;videoFade?:VideoFade;onProgress:(p:number)=>void};
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
function loadImage(url:string){return new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('写真を読み込めませんでした'));img.src=url})}
function drawImage(ctx:CanvasRenderingContext2D,img:HTMLImageElement|ClipFrame|ImageBitmap,w:number,h:number,scale:number,shift:number,offsetY=0,cover=false){const iw=img instanceof HTMLVideoElement?img.videoWidth:img instanceof HTMLImageElement?img.naturalWidth:img.width,ih=img instanceof HTMLVideoElement?img.videoHeight:img instanceof HTMLImageElement?img.naturalHeight:img.height;if(!iw||!ih)return false;const ratio=(cover?Math.max:Math.min)(w/iw,h/ih);const dw=iw*ratio*scale,dh=ih*ratio*scale;ctx.drawImage(img,(w-dw)/2+shift,(h-dh)/2+offsetY,dw,dh);return true}
function drawSticker(ctx:CanvasRenderingContext2D,w:number,h:number,sticker:string){
 ctx.save();
 const stamps:Record<string,string>={bear:'🧸',rabbit:'🐰',camera:'📷',clapper:'🎬',bouquet:'💐',crown:'👑',graduation:'🎓',diploma:'📜',cake:'🎂',gift:'🎁',balloons:'🎈',rainbow:'🌈',star:'⭐',heart:'💗',music:'🎵',treble:'🎼',sparkles:'✨'};
 if(stamps[sticker]){ctx.globalAlpha=1;ctx.font=Math.round(w*.09)+'px sans-serif';ctx.fillText(stamps[sticker],w*.83,h*.85)}
 ctx.restore()
}
function text(ctx:CanvasRenderingContext2D,label:string,w:number,h:number,size:number){ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold '+size+'px sans-serif';ctx.shadowColor='#000';ctx.shadowBlur=12;ctx.fillStyle='#fff6e8';ctx.fillText(label,w/2,h/2,w*.86);ctx.restore()}
function drawOpening(ctx:CanvasRenderingContext2D,o:ExportOptions,w:number,h:number,t:number,openingImg:HTMLImageElement|null=null){
 const kind=o.opening;
 ctx.save();
 if(openingImg){ctx.fillStyle='#251d2a';ctx.fillRect(0,0,w,h);drawImage(ctx,openingImg,w,h,1,0);ctx.save();ctx.fillStyle='rgba(20,12,30,.35)';ctx.fillRect(0,0,w,h);ctx.restore();for(let i=0;i<18;i++){const x=(i*137+29)%w,y=((i*83+Math.sin(t+i)*24+h)%h);ctx.globalAlpha=.25+.45*Math.abs(Math.sin(t+i));ctx.fillStyle='#fff6d9';ctx.font=Math.round(w*.026)+'px sans-serif';if(kind==='sakura_tunnel'){const fall=((t*42+i*61)%(h+100))-50;const drift=Math.sin(t*1.1+i*2.3)*w*.035;ctx.save();ctx.translate(x+drift,fall);ctx.rotate(t*.9+i);ctx.beginPath();ctx.ellipse(0,0,Math.max(2,w*.004),Math.max(4,w*.009),-.45,0,Math.PI*2);ctx.fillStyle=i%3===0?'#ffeaf2':'#f6a7c9';ctx.fill();ctx.restore()}else ctx.fillText(kind==='balloon_party'?'●':'✦',x,y)}ctx.globalAlpha=1}
 else if(kind==='curtain'){
  const progress=Math.max(0,Math.min(1,(t-1.4)/4.2)),panel=w*.51*(1-progress);
  const shades:Record<string,[string,string,string]>={red:['#510e27','#a3294c','#570c28'],pink:['#a94e77','#f4a2c6','#a94e77'],navy:['#101b4e','#3559a1','#142050'],gold:['#8e5715','#e6b44e','#8e5715']};
  for(let side=0;side<2;side++){const x=side===0?0:w-panel,grad=ctx.createLinearGradient(x,0,x+Math.max(1,panel),0),colors=shades[o.curtainColor]||shades.red;grad.addColorStop(0,colors[0]);grad.addColorStop(.5,colors[1]);grad.addColorStop(1,colors[2]);ctx.fillStyle=grad;ctx.fillRect(x,0,panel,h)}
 }else if(kind==='sparkle'){
  for(let i=0;i<36;i++){const x=(i*173+29)%w,y=(i*127+53)%h,alpha=.2+.8*Math.abs(Math.sin(t*2+i));ctx.globalAlpha=alpha;ctx.fillStyle=i%3?'#ffe3a0':'#ffffff';ctx.font=Math.round(w*(.023+(i%4)*.009))+'px sans-serif';ctx.fillText(i%2?'✦':'✧',x,y)}
 }else if(kind==='sakura'){
  ctx.fillStyle='#fff1f5';ctx.globalAlpha=.9;ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;
  for(let i=0;i<24;i++){ctx.font=Math.round(w*(.03+(i%3)*.014))+'px sans-serif';ctx.fillText('🌸',((i*137+t*25)% (w+80))-40,((i*89+t*(22+i%5*8))%(h+80))-40)}
 }else if(kind==='album'){
  const open=Math.max(0,Math.min(1,(t-.35)/1.95));ctx.fillStyle='#f7e9cf';ctx.fillRect(w*.08,h*.12,w*.84,h*.76);ctx.strokeStyle='#a77c58';ctx.lineWidth=5;ctx.strokeRect(w*.08,h*.12,w*.84,h*.76);ctx.fillStyle='#b17b5e';ctx.fillRect(w*.08,h*.12,w*.84*Math.max(0,Math.cos(open*Math.PI*.53)),h*.76);ctx.beginPath();ctx.moveTo(w*.08,h*.12);ctx.lineTo(w*.08,h*.88);ctx.stroke()
 }else if(kind==='countdown'){
  ctx.fillStyle='#27242c';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#e7d9c4';ctx.lineWidth=3;ctx.beginPath();ctx.arc(w/2,h/2,Math.min(w,h)*.29,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#f4e6d1';ctx.font='bold '+Math.round(h*.27)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(Math.max(1,3-Math.floor(t/1.5))),w/2,h/2);ctx.textAlign='left';ctx.textBaseline='alphabetic'
 }else if(kind==='rainbow'){
  ctx.fillStyle='#c8edff';ctx.fillRect(0,0,w,h);const colors=['#ff819a','#ffbd7a','#ffe589','#91dba7','#8cc4f5','#c5a1ed'];ctx.lineWidth=Math.max(8,w*.026);colors.forEach((color,i)=>{ctx.strokeStyle=color;ctx.beginPath();ctx.arc(w/2,h*.88,w*(.36-i*.027),Math.PI,Math.PI*2);ctx.stroke()});ctx.font=Math.round(w*.13)+'px sans-serif';ctx.fillText('☁️',w*.05,h*.65);ctx.fillText('☁️',w*.79,h*.7)
 }else{ctx.fillStyle='#2a2435';ctx.globalAlpha=Math.max(0,1-t/5);ctx.fillRect(0,0,w,h)}
 ctx.restore();
 if(kind!=='countdown'||t>=4.5){ctx.save();ctx.globalAlpha=kind==='fade'?Math.min(1,t/2):kind==='album'?Math.min(1,t/2):kind==='countdown'?Math.min(1,(t-4.5)*2):1;text(ctx,o.title,w,h,w>h?44:40);ctx.restore()}
 if(kind==='album'&&t<2.3){const open=Math.max(0,Math.min(1,(t-.35)/1.95));const widthFactor=Math.max(0,Math.cos(open*Math.PI*.53));ctx.save();ctx.fillStyle='#986b50';ctx.fillRect(w*.08,h*.12,w*.84*widthFactor,h*.76);ctx.restore()}
}
function startMovieRecorder(stream: MediaStream): MediaRecorder {
 const mp4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
 const webm = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
 const formats = /Android/i.test(navigator.userAgent) ? [...webm, ...mp4] : [...mp4, ...webm];
 for (const mimeType of formats) {
  if (!MediaRecorder.isTypeSupported(mimeType)) continue;
  try {
   const recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond: 2500000});
   recorder.start(1000);
   return recorder;
  } catch {
   // A browser can advertise a codec that cannot start on this device.
  }
 }
 throw Error('このブラウザでは動画の記録を開始できませんでした。別のブラウザでお試しください。');
}
export async function exportMovie(o:ExportOptions):Promise<{blob:Blob;extension:string}>{
 let toneBuffer: CanvasRenderingContext2D | null = null;
 function drawPageMedia(ctx: CanvasRenderingContext2D, media: HTMLImageElement | ClipFrame | ImageBitmap, w: number, h: number, photo: ExportPhoto, animationScale = 1, animationShift = 0) {
  const draw = (target: CanvasRenderingContext2D) => drawImage(target, media, w, h,
   animationScale * (photo.zoom ?? 1), animationShift + (photo.offsetX ?? 0) / 100 * w,
   (photo.offsetY ?? 0) / 100 * h);
  const filter = toneFilter(photo);
  if (!filter) return draw(ctx);
  if ('filter' in CanvasRenderingContext2D.prototype) {
   ctx.save();
   ctx.filter = ctx.filter === 'none' ? filter : filter + ' ' + ctx.filter;
   try { return draw(ctx) } finally { ctx.restore() }
  }
  if (!toneBuffer) {
   const buffer = document.createElement('canvas');
   buffer.width = w;
   buffer.height = h;
   toneBuffer = buffer.getContext('2d', {willReadFrequently:true});
   if (!toneBuffer) throw new Error('明るさ・コントラストの補正ができませんでした。');
  }
  toneBuffer.clearRect(0,0,w,h);
  if (!draw(toneBuffer)) return false;
  const frame = toneBuffer.getImageData(0,0,w,h);
  adjustPixels(frame.data,photo);
  toneBuffer.putImageData(frame,0,0);
  ctx.drawImage(toneBuffer.canvas,0,0);
  return true;
 }
 const intro=o.opening==='none'||o.opening==='upload'?0:(o.openingDuration??6);
 const outro=o.endingStyle==='none'||o.endingStyle==='upload'?0:(o.endingDuration??6);
 const openingMedia=o.opening==='upload'&&o.openingMedia?[{...o.openingMedia,sticker:'none'}]:[];
 const endingMedia=o.endingStyle==='upload'&&o.endingMedia?[{...o.endingMedia,effect:o.endingTransition??'none',sticker:'none'}]:[];
 o={...o,photos:[...openingMedia,...o.photos,...endingMedia],durations:[...openingMedia.map(media=>media.duration),...o.durations,...endingMedia.map(media=>media.duration)]};
 const videoLeads=o.photos.map((photo,index)=>pageTurnVideoLead(photo,index>0||intro>0));
 const sceneDurations=o.durations.map((duration,index)=>duration+videoLeads[index]);
 const levelAt=videoBgmLevel(o.photos,sceneDurations,!!o.pauseBgmDuringVideo,o.videoFade??defaultVideoFade);
 const canvas=document.createElement('canvas');const wide=o.aspect==='wide';canvas.width=wide?960:540;canvas.height=wide?540:o.aspect==='square'?540:960;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('描画機能を利用できません');
 if(typeof canvas.captureStream!=='function'||typeof MediaRecorder==='undefined')throw Error('このブラウザは動画の書き出しに対応していません。AndroidではChromeでお試しください。');
 const openingImg=o.opening&&['gold_light','floral_wedding','sakura_tunnel','balloon_party','starry_story','retro_cinema'].includes(o.opening)?await loadImage(import.meta.env.BASE_URL+o.opening+'.png').catch(()=>{throw Error('オープニングの背景画像を読み込めませんでした。通信状態を確認してもう一度お試しください。')}):null;
 const titleArtwork = o.opening === 'fuji_graduation'
  ? await loadImage(new URL('./assets/graduation-crayon-opening.webp', import.meta.url).href)
  : null;
 const endingArtwork = o.endingStyle === 'fuji_graduation'
  ? await loadImage(new URL('./assets/graduation-crayon-ending.webp', import.meta.url).href)
  : null;
 const albumTitle=o.opening==='album'?await loadImage(new URL('../album-title-artwork.webp', import.meta.url).href).catch(()=>null):null;
 const imgs: (HTMLImageElement | ImageBitmap | null)[] = [];
 for (const [index, photo] of o.photos.entries()) {
  if (photo.kind === 'video') {
   imgs.push(null);
   continue;
  }
  try {
   imgs.push(await loadImage(photo.url));
  } catch {
   try {
    const response = await fetch(photo.url);
    if (!response.ok) throw Error();
    imgs.push(await createImageBitmap(await response.blob()));
   } catch {
    throw Error((index + 1) + '番目の写真を読み込めませんでした。本編でその写真を確認してください。');
   }
  }
 }
 const plateImages = new Map<Nameplate['color'], HTMLImageElement>();
 if(o.photos.some(photo=>photo.nameplate)){
  const colors=new Set(o.photos.flatMap(photo=>photo.nameplate?[photo.nameplate.color]:[]));
  await Promise.all(Array.from(colors,async color=>{plateImages.set(color,await loadImage(nameplateArtwork[color]));}));
 }
 function drawNameplate(ctx:CanvasRenderingContext2D,w:number,h:number,plate?:Nameplate){
  if(!plate)return;
  const img=plateImages.get(plate.color);
  if(!img)return;
  const width=w*nameplateWidth/100,height=width/nameplateRatio;
  const x=w*plate.x/100,y=h*plate.y/100;
  const left=x-width/2,top=y-height/2;
  drawNameplateArtwork(ctx,img,plate.color,left,top,width,height);
  drawNameplateText(ctx,plate,left,top,width,height);
 }
 type Clip=Awaited<ReturnType<typeof prepareClip>>;
 const pending=new Map<number,Promise<Clip|null>>();
 const completed=new Set<number>();
 let destination:MediaStreamAudioDestinationNode|undefined;
 function prepareScene(index:number){
  const photo=o.photos[index];
  if(photo?.kind==='video'&&!pending.has(index)){
   pending.set(index,prepareClip(photo,canvas.width,o.durations[index],destination).catch(()=>null));
  }
  const image=imgs[index];
  if(image instanceof HTMLImageElement)void image.decode().catch(()=>{});
 }
 function clipError(index:number){
  const page=index-openingMedia.length+1;
  const label=page===0?'オープニング':page>o.photos.length-openingMedia.length-endingMedia.length?'エンディング':page+'枚目';
  return Error(label+'の動画を最後まで読み取れませんでした。画面を開いたまま再度お試しください。繰り返す場合は、この動画の形式をご確認ください。');
 }
 let activeClip:Clip|undefined;
 const fontNames=[...new Set(o.photos.map(p=>p.captionFont==='cursive'?'Yomogi':p.captionFont?.split(',')[0]?.trim()).filter((name):name is string=>name==='Yomogi'||name==='Zen Kurenaido'))];
 if(fontNames.length&&document.fonts){await Promise.all(fontNames.map(async name=>{try{await document.fonts.load('24px "'+name+'"','あいうえお思い出');}catch{throw new Error('手書きフォントを読み込めませんでした。通信状態を確認してもう一度お試しください')}}))}

 // The draw loop controls the frame rate. A second capture timer can
 // drop intermediate fade frames when the two timers drift apart.
 const fps=30;
 const stream=canvas.captureStream();
 let ac:AudioContext|null=null,interval:number|undefined,audio:Player|undefined,bgmGain:GainNode|null=null;
 let voiceSource:AudioBufferSourceNode|undefined;
 const extraTracks:{audio:Player;gain:GainNode;start:number;end:number;volume:number;started:boolean}[]=[];
 try{
  const hasSourceAudio=o.photos.some(p=>p.kind==='video'&&p.keepAudio!==false);
  if(o.voiceMix||(o.bgm!=='none'&&o.volume>0)||hasSourceAudio||(o.musicSwitches?.length??0)>0){
   ac=o.voiceMix?.context??new AudioContext();const dest=ac.createMediaStreamDestination();
   if(o.voiceMix){
    voiceSource=ac.createBufferSource();
    voiceSource.buffer=o.voiceMix.buffer;
    voiceSource.connect(dest);
   }
   destination=dest;
   const dynamics=createBgmDynamics(ac);dynamics.limiter.connect(dest);
   if(o.bgm!=='none'&&o.volume>0){const gain=ac.createGain();bgmGain=gain;gain.gain.value=0;gain.connect(dynamics.compressor);
   if(o.bgm==='file'&&o.audioUrl){audio=await musicPlayer(ac,gain,o.audioUrl,o.bgmOffset??0,o.musicCuts);await ac.resume()}
   else if(o.bgm!=='file'){await ac.resume();const notes=o.bgm==='gentle'?[261.63,329.63,392,523.25,392,329.63,293.66,349.23]:[392,493.88,587.33,783.99,659.25,587.33,493.88,523.25];let i=0;const play=()=>{if(!ac||ac.state==='closed')return;const oscillator=ac.createOscillator(),envelope=ac.createGain(),now=ac.currentTime;oscillator.type=o.bgm==='gentle'?'sine':'triangle';oscillator.frequency.value=notes[i++%notes.length];envelope.gain.setValueAtTime(.0001,now);envelope.gain.exponentialRampToValueAtTime(.10,now+.12);envelope.gain.exponentialRampToValueAtTime(.0001,now+1.1);oscillator.connect(envelope);envelope.connect(gain);oscillator.start(now);oscillator.stop(now+1.12)};play();interval=window.setInterval(play,o.bgm==='gentle'?1300:850)}
   }
   for(const [i,m] of (o.musicSwitches??[]).entries()){const next=o.musicSwitches?.[i+1];
    const gain=ac.createGain();
    gain.gain.value=0;
    gain.connect(dynamics.compressor);
    const a=await musicPlayer(ac,gain,m.url,m.offset,m.cuts);
    extraTracks.push({audio:a,gain,start:Math.max(0,m.start)+readSwitchDelay(m),end:next?Math.max(0,next.start):Infinity,volume:bgmTrackGainValue(m.volume,o.volume),started:false})}
   await ac.resume();
   dest.stream.getAudioTracks().forEach(track=>stream.addTrack(track));
  }
  prepareScene(0);
  if(o.photos[0]?.kind==='video'&&!await pending.get(0))throw clipError(0);
  let musicStarted=false;
  if(audio && !o.bgmStart){
   await audio.play();
   musicStarted=true;
  }
  const chunks:BlobPart[]=[];const recorder=startMovieRecorder(stream);
  const mime=recorder.mimeType;
  const result=new Promise<Blob>((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onerror=()=>reject(Error('動画の記録中にエラーが発生しました'));recorder.onstop=()=>resolve(new Blob(chunks,{type:mime.split(';')[0]}))});

  voiceSource?.start();
  const total=intro+outro+sceneDurations.reduce((a,b)=>a+b,0);const start=performance.now();
  function paintOpening(ctx:CanvasRenderingContext2D,w:number,h:number,time:number){
    if (titleArtwork) {
     ctx.fillStyle = '#1c1425';
     ctx.fillRect(0, 0, w, h);
     drawImage(ctx, titleArtwork, w, h, 1, 0);
    } else if(albumTitle){ctx.drawImage(albumTitle,0,0,w,h);ctx.fillStyle='#865b63';ctx.font='bold '+Math.round(w*.055)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(o.title,w*.51,h*.50,w*.65)}else drawOpening(ctx,o,w,h,time,openingImg);
  }
  // Blend the fully composed frames once, including margins and overlays.
  const previousFrame=document.createElement('canvas');
  previousFrame.width=canvas.width;
  previousFrame.height=canvas.height;
  const previousCtx=previousFrame.getContext('2d')!;
  let previousScene=-1;
  let frameNumber=0;
  while(true){
   const elapsed=Math.min((performance.now()-start)/1000,total);const w=canvas.width,h=canvas.height;
   let pos=elapsed-intro,clipIndex=0;while(clipIndex<o.durations.length-1&&pos>=sceneDurations[clipIndex]){pos-=sceneDurations[clipIndex];clipIndex++}
   const clip=o.photos[clipIndex];
   const switchFade=(o.musicSwitches??[]).reduce((level,m)=>Math.min(level,switchFadeLevel(elapsed,m.start,m)),1);
   const musicLevel=levelAt(elapsed-intro)*bgmGainValue(o.volume)*switchFade;
   if(extraTracks.length){for(const track of extraTracks){if(elapsed>=track.start&&elapsed<track.end&&!track.started){track.started=true;void track.audio.play().catch(()=>{})}if(elapsed>=track.end&&track.started){track.audio.pause()}const inRange=elapsed>=track.start&&elapsed<track.end;const target=inRange?track.volume*musicLevel:0;track.gain.gain.setTargetAtTime(target,ac!.currentTime,.025)}}
   if(audio && !musicStarted && elapsed>=(o.bgmStart??0)){
    musicStarted=true;
    void audio.play().catch(()=>{});
   }
   if(bgmGain){const firstSwitch=o.musicSwitches?.[0]?.start??Infinity;const target=elapsed<(o.bgmStart??0)||elapsed>=firstSwitch?0:musicLevel;if(Math.abs(bgmGain.gain.value-target)>.001)bgmGain.gain.setTargetAtTime(target,ac!.currentTime,.035)}
   const inEnding=outro>0&&elapsed>=total-outro;
   const scene=elapsed<intro?-1:inEnding?o.photos.length:clipIndex;
   const wasVideo=o.photos[previousScene]?.kind==='video';
   if(scene!==previousScene&&scene>=0){
    if(activeClip){
     if(!activeClip.complete())throw clipError(previousScene);
     completed.add(previousScene);
     activeClip.close();
     pending.delete(previousScene);
     activeClip=undefined;
    }
    if(clip?.kind==='video'&&!inEnding)prepareScene(scene);
    prepareScene(scene+1);
   }
   let videoFrame:ClipFrame|undefined;
   if(scene>=0&&!inEnding&&clip.kind==='video'){
    activeClip??=await pending.get(scene)??undefined;
    if(!activeClip)throw clipError(scene);
    try{videoFrame=await activeClip.frame(pos-videoLeads[scene])}
    catch{throw clipError(scene)}
   }
   const effect=inEnding?o.endingTransition:clip?.effect==='random'
    ?['fade','wipe','circle','blur'][(clipIndex-openingMedia.length)%4]
    :clip?.effect;
   const fade=scene>=0&&effect==='fade';
   if(scene!==previousScene&&(fade||wasVideo)){
    previousCtx.fillStyle='#1c1425';
    previousCtx.fillRect(0,0,w,h);
    previousCtx.drawImage(canvas,0,0);
   }
   previousScene=scene;
   ctx.fillStyle='#1c1425';ctx.fillRect(0,0,w,h);
   if(elapsed<intro){
    paintOpening(ctx,w,h,elapsed*6/intro);
   }else if(outro>0&&elapsed>=total-outro){
    const t=elapsed-(total-outro);
    const effect=o.endingTransition??'none';
    const previousIndex=o.photos.length-1;
    const previous=o.photos[previousIndex];
    const previousMedia=imgs[previousIndex];
    const drawPrevious=()=>{if(previous&&previousMedia)drawPageMedia(ctx,previousMedia,w,h,previous);else if(previous)ctx.drawImage(previousFrame,0,0)};
    const progress=Math.min(1,t/.85);
    if((effect==='wipe'||effect==='circle')&&progress<1)drawPrevious();
    ctx.save();
    if(progress<1){
     if(effect==='wipe'||effect==='circle'){
      ctx.beginPath();
      if(effect==='wipe')ctx.rect(0,0,w*progress,h);
      else ctx.arc(w/2,h/2,Math.hypot(w,h)/2*progress,0,Math.PI*2);
      ctx.clip();
     }
    }
    ctx.fillStyle='#1c1425';ctx.fillRect(0,0,w,h);
    if(endingArtwork)drawImage(ctx,endingArtwork,w,h,1,0);
    else{text(ctx,'Fin.',w,h,wide?66:60);ctx.font='26px sans-serif';ctx.fillStyle='#f7e7d6';ctx.textAlign='center';ctx.fillText(o.ending||o.title,w/2,h*.64,w*.85);}
    ctx.restore();
    if(effect==='page'&&t<PAGE_TURN_SECONDS){
     const progress=t/PAGE_TURN_SECONDS;
     const turn=progress*progress*(3-2*progress);
     ctx.save();
     ctx.scale(Math.max(.001,Math.cos(turn*Math.PI*.53)),1);
     ctx.fillStyle='#1c1425';ctx.fillRect(0,0,w,h);
     drawPrevious();
     ctx.restore();
    }
   }
   else{const t=pos,index=clipIndex;const lead=videoLeads[index];const mediaTime=Math.max(0,t-lead);const d=o.durations[index]||5;const fraction=Math.min(1,t/d);const photo=o.photos[index];const scale=effect==='zoom'?1+.13*fraction:effect==='slide'?1.06:1;const shift=effect==='slide'?(0.05-0.1*fraction)*w:0;if(t<.85&&['wipe','slideUp','circle','blinds','mosaic','heart','curtain'].includes(effect??'')){if(index===0&&intro>0)paintOpening(ctx,w,h,intro);else if(index>0){const previousMedia=imgs[index-1];if(previousMedia)drawPageMedia(ctx,previousMedia,w,h,o.photos[index-1]);else ctx.drawImage(previousFrame,0,0);}}ctx.save();
 if(effect==='page'&&index===0&&intro===0){ctx.translate(w,0);ctx.scale(Math.max(.01,Math.min(1,t/.65)),1);ctx.translate(-w,0)}
 const synced=(o.rhythmFades?o.rhythmFades[index]:o.rhythmFade)&&photo.kind!=='video';
 const turnSeconds=synced?Math.min(PAGE_TURN_SECONDS,d*0.65):PAGE_TURN_SECONDS;
 const tr=Math.min(1,t/(synced?Math.min(.85,d*.6):.85));
 const circleProgress=Math.min(1,t/Math.min(.85,d/2));
 const revealCircle=effect==='circle'&&(index>0||intro>0)&&circleProgress<1;
 if(effect==='wipe'||effect==='slideUp'||revealCircle||effect==='blinds'||effect==='mosaic'){ctx.beginPath();if(effect==='wipe')ctx.rect(0,0,w*tr,h);if(effect==='slideUp')ctx.rect(0,h*(1-tr),w,h*tr);if(revealCircle)ctx.arc(w/2,h/2,Math.hypot(w,h)/2*Math.max(.014,circleProgress),0,Math.PI*2);if(effect==='blinds')for(let j=0;j<8;j++)ctx.rect(j*w/8,0,w/8*tr,h);if(effect==='mosaic')for(let j=0;j<48;j++)if(tr>=((j*17)%48)/48)ctx.rect(j%8*w/8,Math.floor(j/8)*h/6,w/8+1,h/6+1);ctx.clip()}if(effect==='blur')ctx.filter='blur('+((1-tr)*16)+'px)';if(effect==='flash')ctx.globalAlpha=.25+.75*tr;
 if(effect==='heart'){const r=Math.max(.01,tr);ctx.beginPath();const cx=w/2,cy=h/2;ctx.moveTo(cx,cy+h*.42*r);ctx.bezierCurveTo(cx-w*.9*r,cy-h*.12*r,cx-w*.45*r,cy-h*.62*r,cx,cy-h*.23*r);ctx.bezierCurveTo(cx+w*.45*r,cy-h*.62*r,cx+w*.9*r,cy-h*.12*r,cx,cy+h*.42*r);ctx.clip()}
 if(effect==='curtain'){const progress=Math.max(0,Math.min(1,t/.8));ctx.beginPath();ctx.rect(w/2-w/2*progress,0,w*progress,h);ctx.clip()}
 // Clear the incoming scene's margins inside the transition mask before drawing media.
 ctx.save();
 ctx.filter='none';
 ctx.fillStyle='#1c1425';
 ctx.fillRect(0,0,w,h);
 ctx.restore();
 if(photo.kind==='video'){
  if(!videoFrame||!drawPageMedia(ctx,videoFrame,w,h,photo,scale,shift))throw clipError(index);
 }else if(imgs[index])drawPageMedia(ctx,imgs[index]!,w,h,photo,scale,shift);ctx.restore();drawSticker(ctx,w,h,photo.sticker??o.sticker);if(photo.caption){ctx.save();const font=photo.captionFont==='cursive'?'Yomogi, cursive':photo.captionFont??'sans-serif';const px=(photo.captionSize??22)*(w/350);const x=w*(photo.captionX??50)/100,y=h*(photo.captionY??83)/100;const motion=photo.captionMotion??'none';const progress=Math.max(0,Math.min(1,t/.85));if(motion==='fade')ctx.globalAlpha=progress;if(motion==='rise')ctx.translate(0,(1-progress)*h*.10);if(motion==='slide')ctx.translate(-(1-progress)*w*.35,0);ctx.font=(photo.captionWeight??700)+' '+Math.round(px)+'px '+font;ctx.textAlign='center';ctx.textBaseline='middle';const maxWidth=w*.88;const measured=Math.min(ctx.measureText(photo.caption).width,maxWidth);if(photo.captionBackground){ctx.fillStyle='rgba(0,0,0,.58)';ctx.fillRect(x-measured/2-14,y-px*.75,measured+28,px*1.5)}ctx.fillStyle=photo.captionColor??'#ffffff';if(photo.captionOutline){ctx.lineWidth=Math.max(1.5,px*.045)+((photo.captionWeight??700)>=900?3.2:(photo.captionWeight??700)>=700?1.6:0)*w/350;ctx.lineJoin='round';ctx.strokeStyle=photo.captionOutlineColor??'#222222';ctx.strokeText(photo.caption,x,y,maxWidth)}ctx.shadowBlur=0;const extra=(photo.captionWeight??700)>=900?1.35:(photo.captionWeight??700)>=700?.65:0;if(extra){ctx.lineWidth=Math.max(.5,extra*w/350);ctx.strokeStyle=photo.captionColor??'#ffffff';ctx.lineJoin='round';ctx.strokeText(photo.caption,x,y,maxWidth)}ctx.fillText(photo.caption,x,y,maxWidth);ctx.restore()}
   const cue=photo.subtitles?.find(c=>t>=lead&&mediaTime>=c.start&&mediaTime<c.end);
   if(cue?.text){ctx.save();const fontSize=(photo.subtitleSize??22)*w/350;ctx.font='bold '+Math.round(fontSize)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';const maxWidth=w*.9;const lines=cue.text.split('\\n');const lineHeight=fontSize*1.35;const y=h*.88-(lines.length-1)*lineHeight/2;ctx.lineJoin='round';ctx.lineWidth=Math.max(2,fontSize*.22);ctx.strokeStyle=photo.subtitleOutline??'#202020';ctx.fillStyle=photo.subtitleColor??'#ffffff';lines.forEach((line,i)=>{ctx.strokeText(line,w/2,y+i*lineHeight,maxWidth);ctx.fillText(line,w/2,y+i*lineHeight,maxWidth)});ctx.restore()}
   drawNameplate(ctx,w,h,photo.nameplate);
   if(effect==='page'&&t<turnSeconds&&(index>0||intro>0)){const progress=Math.min(1,t/turnSeconds),turn=progress*progress*(3-2*progress),widthFactor=Math.max(.001,Math.cos(turn*Math.PI*.53));ctx.save();ctx.scale(widthFactor,1);ctx.globalAlpha=turn>.9?Math.max(0,(1-turn)/.1):1;if(index===0){paintOpening(ctx,w,h,intro)}else{const previous=o.photos[index-1];
    ctx.fillStyle='#251b2d';
    ctx.fillRect(0,0,w,h);
    const previousMedia=imgs[index-1];if(!previousMedia)ctx.drawImage(previousFrame,0,0);else{drawPageMedia(ctx,previousMedia,w,h,previous);drawNameplate(ctx,w,h,previous.nameplate);if(previous.caption){ctx.fillStyle=previous.captionColor??'#fff';ctx.font=(previous.captionWeight??700)+' '+Math.round((previous.captionSize??22)*w/350)+'px sans-serif';ctx.textAlign='center';ctx.fillText(previous.caption,w*(previous.captionX??50)/100,h*(previous.captionY??83)/100,w*.85)}}}ctx.restore()}
   }
   if(fade){
    const time=inEnding?elapsed-(total-outro):pos;
    const duration=inEnding||endingMedia.length>0&&scene===o.photos.length-1?0.85:sceneFadeSeconds(o.durations[clipIndex],clip.kind==='video'?undefined:o.rhythmFades?o.rhythmFades[clipIndex]:o.rhythmFade);
    if(time<duration){
     ctx.save();
     ctx.globalAlpha=1-time/duration;
     ctx.drawImage(previousFrame,0,0);
     ctx.restore();
    }
   }
   o.onProgress(Math.min(99,Math.round(elapsed/total*100)));
   if(elapsed>=total)break;
   // Anchor deadlines to the original clock instead of adding render
   // time to every interval. Skip missed deadlines on slow devices.
   const now=performance.now();
   frameNumber=Math.max(frameNumber+1,Math.floor((now-start)*fps/1000)+1);
   await sleep(Math.max(0,start+frameNumber*1000/fps-now));
  }
  await sleep(250);
  recorder.stop();
  const blob=await result;
  if(activeClip?.complete())completed.add(previousScene);
  o.photos.forEach((photo,index)=>{
   if(photo.kind==='video'&&!completed.has(index))throw clipError(index);
  });
  if(!blob.size)throw Error('動画ファイルが空でした');o.onProgress(100);return {blob,extension:mime.includes('mp4')?'mp4':'webm'};
 }finally{
  for(const task of pending.values())void task.then(clip=>clip?.close());
  if(interval!==undefined)clearInterval(interval);if(audio)audio.pause();extraTracks.forEach(track=>track.audio.pause());if(ac&&ac!==o.voiceMix?.context)void ac.close();stream.getTracks().forEach(track=>track.stop())}
}
