import { h, deco } from './ui.js';

export function sceneNight(...children) {
  return h('div', { class: 'scene scene-night' }, ...children);
}

/** 목조 우체국 내부 장면 (창문 + 가랜드 + 랜턴·선물 장식) */
export function sceneInterior(...children) {
  return h('div', { class: 'scene scene-interior' },
    h('div', { class: 'window-sky deco', 'aria-hidden': 'true' }),
    h('div', { class: 'garland deco', 'aria-hidden': 'true' }),
    deco('/assets/decorations/lantern.png', 'scene-decor interior-lantern-l'),
    deco('/assets/decorations/lantern.png', 'scene-decor interior-lantern-r'),
    ...children);
}

/** 학부모 화면 장면: 'giftbox'(아치 창문 선물함) 또는 'tree'(눈 오는 밤 나무 아래) */
export function sceneParent(kind, ...children) {
  return h('div', { class: `scene scene-${kind}` }, ...children);
}
