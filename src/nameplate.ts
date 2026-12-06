export type Nameplate = {color: 'pink' | 'blue'; text: string; x: number; y: number};

export const nameplateArtwork = {
 pink: new URL('./assets/nameplate-pink.webp', import.meta.url).href,
 blue: new URL('./assets/nameplate-blue.webp', import.meta.url).href,
};
export const nameplateWidth = 36;
export const nameplateCanvasWidth = 870;
export const nameplateCanvasHeight = 156;
export const nameplateRatio = nameplateCanvasWidth / nameplateCanvasHeight;
const nameplateTextCenter = {pink: .53, blue: .48};
const nameplateInk = '#684533';

function nameplateTextSize(text: string) {
 return Math.min(9, 62 / Math.max(1, Array.from(text).length));
}

// Follow the pink ribbon's lower edge to hide the white strip from the source.
const pinkOutline = [[0,0],[870,0],[870,156],[845,156],[835,155],[815,145],
 [785,140],[765,144],[745,152],[725,153],[705,144],[670,146],[440,147],
 [180,146],[145,141],[125,151],[115,151],[75,141],[55,144],[35,156],[0,156]];
export const pinkNameplateClip = 'polygon('+pinkOutline.map(([x,y])=>
 (x/nameplateCanvasWidth*100)+'% '+(y/nameplateCanvasHeight*100)+'%').join(',')+')';

export function drawNameplateArtwork(ctx: CanvasRenderingContext2D, image: HTMLImageElement,
 color: Nameplate['color'], left: number, top: number, width: number, height: number) {
 ctx.save();
 if (color === 'pink') {
  const outline = new Path2D();
  pinkOutline.forEach(([x,y], index) => {
   const px = left + x / nameplateCanvasWidth * width;
   const py = top + y / nameplateCanvasHeight * height;
   if (index === 0) outline.moveTo(px,py);
   else outline.lineTo(px,py);
  });
  outline.closePath();
  ctx.clip(outline);
 }
 ctx.drawImage(image,left,top,width,height);
 ctx.restore();
}

export function drawNameplateText(ctx: CanvasRenderingContext2D, plate: Pick<Nameplate,'text' | 'color'>,
 left: number, top: number, width: number, height: number) {
 const text = plate.text.trim();
 if (!text) return;
 ctx.save();
 let fontSize = width * nameplateTextSize(text) / 100;
 ctx.font = '700 '+fontSize+'px sans-serif';
 ctx.fillStyle = nameplateInk;
 ctx.textAlign = 'center';
 ctx.textBaseline = 'alphabetic';
 let metrics = ctx.measureText(text);
 const maxWidth = width * .64;
 if (metrics.width > maxWidth) {
  fontSize *= maxWidth / metrics.width;
  ctx.font = '700 '+fontSize+'px sans-serif';
  metrics = ctx.measureText(text);
 }
 const x = left + width/2 + ((metrics.actualBoundingBoxLeft || 0) - (metrics.actualBoundingBoxRight || 0))/2;
 const ascent = metrics.actualBoundingBoxAscent ?? fontSize*.8;
 const descent = metrics.actualBoundingBoxDescent ?? fontSize*.2;
 const y = top + height * nameplateTextCenter[plate.color] + (ascent - descent)/2;
 ctx.fillText(text,x,y,maxWidth);
 ctx.restore();
}
