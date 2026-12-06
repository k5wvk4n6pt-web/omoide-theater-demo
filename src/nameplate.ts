export type Nameplate = {color: 'pink' | 'blue'; text: string; x: number; y: number};

export const nameplateArtwork = {
 pink: new URL('./assets/nameplate-pink.webp', import.meta.url).href,
 blue: new URL('./assets/nameplate-blue.webp', import.meta.url).href,
};
export const nameplateWidth = 36;
export const nameplateRatio = 870 / 156;
export const nameplateTextCenter = {pink: .53, blue: .48};
export const nameplateInk = '#684533';

export function nameplateTextSize(text: string) {
 return Math.min(9, 62 / Math.max(1, Array.from(text).length));
}
