// Older saved movies use a single fade duration for both sides of a switch.
export type MusicSwitchFade = {fade:number;fadeOut?:number;fadeIn?:number};

export function readSwitchFade(track:MusicSwitchFade, side:'out'|'in'):number {
 const value=side==='out'?track.fadeOut:track.fadeIn;
 const seconds=typeof value==='number'&&Number.isFinite(value)?value:track.fade;
 return Math.max(0,Math.min(5,Number(seconds)||0));
}

export function switchFadeLevel(position:number,at:number,track:MusicSwitchFade):number {
 const duration=readSwitchFade(track,position<at?'out':'in');
 return duration>0?Math.min(1,Math.abs(position-at)/duration):1;
}
