export const PAGE_TURN_SECONDS=1.8;

export function pageTurnVideoLead(clip:{kind?:string;effect:string},hasPrevious:boolean){
 return hasPrevious&&clip.kind==='video'&&clip.effect==='page'?PAGE_TURN_SECONDS:0;
}
