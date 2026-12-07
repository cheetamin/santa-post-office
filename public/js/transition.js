// 화면 전환 커튼: 다음 화면으로 넘어갈 때 빨간 벨벳 커튼이 닫히고,
// 새 화면의 그림이 다 불러와지면(최대 3초) 커튼이 열립니다. 그림이 하나씩 늦게 뜨는 모습을 가려 줘요.
// 그림 파일 없이 CSS로만 그려서 커튼 자체는 바로 보입니다.
import { h } from './ui.js';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let el = null, status = null;
const CLOSE_MS = 520, OPEN_MS = 760;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function build() {
  const panel = (side) => h('div', { class: `ct-panel ct-${side}` }, h('span', { class: 'ct-fringe' }));
  status = h('p', { class: 'ct-status', role: 'status', 'aria-live': 'polite' }, '우체국 문을 여는 중…');
  el = h('div', { class: 'ct closed', 'aria-hidden': 'false' },
    panel('l'), panel('r'),
    h('div', { class: 'ct-valance', 'aria-hidden': 'true' }, h('span', { class: 'ct-tassel l' }), h('span', { class: 'ct-tassel r' })),
    h('div', { class: 'ct-badge' },
      h('span', { class: 'ct-snow', 'aria-hidden': 'true' }, '❄'),
      h('b', null, '우리 반 비밀'), h('strong', null, '산타 우체국'),
      status));
  document.body.append(el);
}

/** 처음 열 때: 커튼이 닫힌 상태로 시작 */
export function initCurtain() { if (!el) build(); }

export async function closeCurtain(text = '다음 화면을 준비하고 있어요…') {
  if (!el) build();
  status.textContent = text;
  if (el.classList.contains('closed')) return;
  el.classList.remove('open'); el.classList.add('closed');
  el.setAttribute('aria-hidden', 'false');
  await sleep(reduced() ? 120 : CLOSE_MS);
}

/** 화면 안의 그림(img + 주요 배경 그림)이 준비될 때까지 기다립니다. */
export function waitForImages(root, maxMs = 3000) {
  const urls = new Set();
  const imgs = [...root.querySelectorAll('img')].filter((i) => !i.complete && i.loading !== 'lazy');
  const bgOf = (node) => {
    const m = /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(node).backgroundImage || '');
    if (m) urls.add(m[1]);
  };
  const main = root.querySelector('main') || root;
  bgOf(main); [...main.children].slice(0, 12).forEach(bgOf);
  const scene = root.querySelector('.scene'); if (scene) bgOf(scene);
  const jobs = [
    ...imgs.map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); })),
    ...[...urls].map((u) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = r; im.src = u; })),
  ];
  return Promise.race([Promise.all(jobs), sleep(maxMs)]);
}

export async function openCurtain() {
  if (!el) return;
  el.classList.remove('closed'); el.classList.add('open');
  el.setAttribute('aria-hidden', 'true');
  await sleep(reduced() ? 120 : OPEN_MS);
}
