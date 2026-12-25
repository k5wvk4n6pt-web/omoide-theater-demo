import {ALL_FORMATS, BlobSource, CanvasSink, Input} from 'mediabunny';
import {decodeVideoAudio} from './mixVideoAudio';
import {clipGainValue,clipOutputGain,createVoiceDynamics,validAudioGainRange,hasAudibleClipAudio,scheduleClipGain} from './audioVolume';
import type {ExportPhoto} from './exportMovie';

export type ClipFrame = HTMLCanvasElement | OffscreenCanvas | HTMLVideoElement;

type Reader = {
 read: (time:number)=>Promise<{image:ClipFrame;timestamp:number}>;
 close: ()=>void;
};

// Older browsers can seek native video even when WebCodecs lacks its codec.
async function nativeReader(url:string):Promise<Reader>{
 const video=document.createElement('video');
 video.muted=true;
 video.playsInline=true;
 video.preload='auto';
 const close=()=>{video.removeAttribute('src');video.load()};
 function wait(event:'loadeddata'|'seeked',start:()=>void){
  return new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(fail,10000);
   function clear(){
    clearTimeout(timer);
    video.removeEventListener(event,done);
    video.removeEventListener('error',fail);
   }
   function done(){clear();resolve()}
   function fail(){clear();reject(Error('動画を読み取れません。'))}
   video.addEventListener(event,done);
   video.addEventListener('error',fail);
   start();
  });
 }
 try{await wait('loadeddata',()=>{video.src=url})}
 catch(error){close();throw error}
 return {
  async read(time){
   const target=Math.min(time,Math.max(0,video.duration-.01));
   if(Math.abs(target-video.currentTime)>.001)await wait('seeked',()=>{video.currentTime=target});
   if(video.readyState<2)throw Error('動画の映像を取得できません。');
   return {image:video,timestamp:video.currentTime};
  },close
 };
}

async function frameReader(input:Input,photo:ExportPhoto,width:number):Promise<Reader>{
 const track=await input.getPrimaryVideoTrack();
 if(track&&await track.canDecode()){
  const sink=new CanvasSink(track,{width:Math.min(width,track.displayWidth),poolSize:2});
  const frames=sink.canvases(photo.trimStart??0);
  try{
   const first=await frames.next();
   if(!first.done){
    let current=first.value;
    let next=await frames.next();
    return {
     async read(time){
      while(!next.done&&next.value.timestamp<=time){
       current=next.value;
       next=await frames.next();
      }
      return {image:current.canvas,timestamp:current.timestamp};
     },
     close(){void frames.return().catch(()=>{})}
    };
   }
  }catch{await frames.return().catch(()=>{})}
 }
 return nativeReader(photo.url);
}

export async function prepareClip(photo:ExportPhoto,width:number,duration:number,dest?:MediaStreamAudioDestinationNode){
 const blob=await (await fetch(photo.url)).blob();
 const input=new Input({source:new BlobSource(blob),formats:ALL_FORMATS});
 const start=photo.trimStart??0;
 const base=clipGainValue(photo.audioVolume);
 const range=validAudioGainRange(photo.audioGainRange);
 let reader:Reader|undefined;
 let sound:AudioBufferSourceNode|undefined;
 let gain:GainNode|undefined;
 let output:GainNode|undefined;
 let dynamics:ReturnType<typeof createVoiceDynamics>|undefined;
 let started=false;
 let firstTime:number|undefined;
 let lastTime=0;
 function close(){
  if(sound&&started)sound.stop();
  sound?.disconnect();
  gain?.disconnect();
  output?.disconnect();
  dynamics?.compressor.disconnect();
  dynamics?.limiter.disconnect();
  reader?.close();
  input.dispose();
 }
 try{
  if(dest&&photo.keepAudio!==false&&hasAudibleClipAudio(base,range)&&await input.getPrimaryAudioTrack()){
   const ctx=dest.context as AudioContext;
   const buffer=await decodeVideoAudio(ctx,blob);
   gain=ctx.createGain();
   gain.gain.value=base;
   output=ctx.createGain();output.gain.value=clipOutputGain(photo.audioOutputVolume);output.connect(dest);
   sound=ctx.createBufferSource();
   sound.buffer=buffer;
   sound.connect(gain);
   if(photo.audioNormalized||range){
    dynamics=createVoiceDynamics(ctx);
    gain.connect(dynamics.compressor);dynamics.limiter.connect(output);
   }else gain.connect(output);
  }
  const frames=reader=await frameReader(input,photo,width);
  const initial=await frames.read(start);
  return {
   async frame(time:number){
    const current=time<=0?initial:await frames.read(start+time);
    if(time>=0&&!started){
     started=true;
     if(sound&&gain){const now=gain.context.currentTime;scheduleClipGain(gain.gain,base,range,start+time,now);sound.start(now,start+time,Math.max(0,duration-time));}
    }
    firstTime??=current.timestamp;
    lastTime=current.timestamp;
    return current.image;
   },
   complete(){return started&&firstTime!==undefined&&(duration<.2||lastTime-firstTime>=duration*.7)},
   close
  };
 }catch(error){close();throw error}
}
