export const MAX_CLIP_VOLUME=200;

export function clipGainValue(volume:unknown):number {
 return typeof volume==='number'&&Number.isFinite(volume)?Math.max(0,Math.min(MAX_CLIP_VOLUME,volume))/100:1;
}
