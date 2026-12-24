// Older saved movies use a single fade duration for both sides of a switch.
export type MusicSwitchFade = {fade:number;fadeOut?:number;fadeIn?:number;startDelay?:number};

export function readSwitchFade(track:MusicSwitchFade, side:'out'|'in'):number {
 const value=side==='out'?track.fadeOut:track.fadeIn;
 const seconds=typeof value==='number'&&Number.isFinite(value)?value:track.fade;
 return Math.max(0,Math.min(5,Number(seconds)||0));
}

export function readSwitchDelay(track:{startDelay?:number}):number{
 return typeof track.startDelay==='number'&&Number.isFinite(track.startDelay)?Math.max(0,Math.min(5,track.startDelay)):0;
}

export function switchFadeLevel(position:number,at:number,track:MusicSwitchFade):number {
 if(position<at){
  const duration=readSwitchFade(track,'out');
  return duration>0?Math.min(1,(at-position)/duration):1;
 }
 const start=at+readSwitchDelay(track);
 if(position<start)return 0;
 const duration=readSwitchFade(track,'in');
 return duration>0?Math.min(1,(position-start)/duration):1;
}
