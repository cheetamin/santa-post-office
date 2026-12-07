// 무대(스테이지) 화면: 장면 그림을 화면에 꽉 채워 깔고, 그림 속 빈 간판·카드·버튼 자리에
// 실제 HTML 글자·버튼·입력칸을 그림 좌표(px) 그대로 얹습니다.
// 그림 비율을 지키며 화면에 맞추고(contain), 남는 가장자리는 같은 그림을 흐리게 깔아 빈틈이 없게 합니다.
import { h } from './ui.js';


const WIDE = '(min-aspect-ratio: 1/1) and (min-width: 640px) and (min-height: 300px)';
const mq = window.matchMedia(WIDE);
/** 가로로 넓은 화면(PC·태블릿 가로·전자칠판)이면 무대 화면을 씁니다. 세로 휴대폰은 기존 세로형 화면. */
export const isWide = () => mq.matches;
// (예전 그림 무대 화면 전환용) 화면 비율이 바뀌어도 다시 그리지 않습니다 — 입력 중인 내용이 지워지지 않게.

/**
 * src: 원본 그림(W0×H)의 양옆을 pad 만큼 흐리게 늘린 16:9 그림.
 * 크기 규칙: 원본 영역은 항상 전부 보이게(contain) 하면서, 가능한 한 화면을 꽉 채우도록(cover) 키웁니다.
 */
export function makeStage(src, W0, H, pad, { label = '', bg = '#1c2550' } = {}) {
  const W = W0 + pad * 2;
  const stage = h('div', { class: 'stage', role: 'presentation' },
    h('img', { class: 'stage-bg', src, alt: '', 'aria-hidden': 'true', decoding: 'async' }));
  const wrap = h('main', { id: 'main', class: 'stage-wrap', style: { background: bg }, 'aria-label': label || null }, stage);
  const fit = () => {
    const vw = wrap.clientWidth || innerWidth, vh = wrap.clientHeight || innerHeight;
    const cover = Math.max(vw / W, vh / H);
    const containOriginal = Math.min(vw / W0, vh / H);
    const k = Math.min(cover, containOriginal);
    Object.assign(stage.style, { width: `${W * k}px`, height: `${H * k}px` });
  };
  new ResizeObserver(fit).observe(wrap);
  requestAnimationFrame(fit);
  /** 원본 그림 좌표 [x, y, w, h] 에 요소를 배치 */
  const at = (el, [x, y, w, hh]) => {
    el.classList.add('box');
    Object.assign(el.style, { left: `${((x + pad) / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${(w / W) * 100}%`, height: `${(hh / H) * 100}%` });
    stage.append(el);
    return el;
  };
  /** 그림 픽셀 크기 → 무대 너비 비례 글자 크기 */
  const fz = (px) => `${((px / W) * 100).toFixed(3)}cqw`;  // cqw = 무대 너비의 1%
  return { node: wrap, stage, at, fz };
}
