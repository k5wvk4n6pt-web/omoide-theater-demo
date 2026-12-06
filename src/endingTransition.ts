export const endingTransitions = {
 none: 'なし',
 fade: 'フェード',
 wipe: 'ワイプ',
 circle: '円形',
 page: 'ページめくり',
};
export type EndingTransition = keyof typeof endingTransitions;

export function readEndingTransition(value:unknown):EndingTransition {
 return typeof value==='string'&&Object.prototype.hasOwnProperty.call(endingTransitions,value)?value as EndingTransition:'none';
}
