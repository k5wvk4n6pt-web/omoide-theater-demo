export function clipGainValue(volume:unknown):number {
 return typeof volume==='number'&&Number.isFinite(volume)?Math.max(0,Math.min(100,volume))/100:1;
}
