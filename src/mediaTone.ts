export type MediaTone = { brightness?: number; contrast?: number };

export function toneFilter({brightness = 100, contrast = 100}: MediaTone = {}) {
 if (brightness === 100 && contrast === 100) return undefined;
 return 'brightness(' + brightness + '%) contrast(' + contrast + '%)';
}

// Canvas filters are unavailable on some mobile browsers.
export function adjustPixels(pixels: Uint8ClampedArray, {brightness = 100, contrast = 100}: MediaTone) {
 const values = new Uint8ClampedArray(256);
 for (let i = 0; i < values.length; i++) {
  values[i] = (i * brightness / 100 - 127.5) * contrast / 100 + 127.5;
 }
 for (let i = 0; i < pixels.length; i += 4) {
  pixels[i] = values[pixels[i]];
  pixels[i+1] = values[pixels[i+1]];
  pixels[i+2] = values[pixels[i+2]];
 }
}
