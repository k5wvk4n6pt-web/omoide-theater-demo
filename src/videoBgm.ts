type Scene = {kind?: string; pauseBgm?: boolean};
export type VideoFade = {out: number; in: number};

export const defaultVideoFade: VideoFade = {out: 2, in: 1};

export function readVideoFade(value: unknown): VideoFade {
 const saved = value as Partial<VideoFade> | undefined;
 function seconds(n: unknown, fallback: number) {
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(5, n)) : fallback;
 }
 return {out: seconds(saved?.out, defaultVideoFade.out), in: seconds(saved?.in, defaultVideoFade.in)};
}

// Use movie time so a seek lands at the same volume as continuous playback.
export function videoBgmLevel(
 scenes: (Scene | null)[], durations: number[], muteVideos: boolean, fade: VideoFade
) {
 const spans: {start: number; end: number; video: boolean}[] = [];
 let end = 0;
 scenes.forEach((scene, index) => {
  const start = end;
  end += durations[index];
  if (end <= start || !(scene?.pauseBgm || (muteVideos && scene?.kind === 'video'))) return;
  const last = spans[spans.length - 1];
  const video = scene.kind === 'video';
  if (last && last.end === start) {
   last.end = end;
   last.video ||= video;
  } else spans.push({start, end, video});
 });
 return (time: number) => {
  let level = 1;
  for (const span of spans) {
   if (time < span.start) {
    return span.video && fade.out ? Math.min(level, (span.start - time) / fade.out) : level;
   }
   if (time < span.end) return 0;
   if (span.video && fade.in) level = Math.min(1, (time - span.end) / fade.in);
  }
  return level;
 };
}
