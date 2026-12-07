// 화면 효과: 눈과 금빛 반짝이(파티클), 꼬마전구 줄(조명), 가장자리 어둡게(명암)·따뜻한 색감(색감 보정),
// 캐릭터 둥실·화면 등장(움직임), 누를 때 별 터짐(파티클), 선택형 오르골(WebAudio 합성, 외부 음원 없음)
// 모두 가벼운 CSS·canvas 효과이고, [반짝 효과 끄기]나 기기의 '동작 줄이기' 설정을 따르면 멈춰요.
import { h } from './ui.js';

const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
let snowOn = !prefersReduced.matches;
let canvas, ctx, flakes = [], sparks = [], raf = 0;
const lowPower = (navigator.hardwareConcurrency || 4) <= 2;

function initSnow() {
  canvas = h('canvas', { id: 'snow-canvas', 'aria-hidden': 'true' });
  document.body.prepend(canvas);
  ctx = canvas.getContext('2d');
  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(70, innerWidth / 18));
    flakes = Array.from({ length: lowPower ? Math.round(n / 2) : n }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 2.6, s: .3 + Math.random() * .8, d: Math.random() * 6.28 }));
    // 금빛 반짝이: 제자리에서 천천히 반짝였다 사라졌다 하는 작은 별
    sparks = Array.from({ length: lowPower ? 6 : 14 }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight * .9, p: Math.random() * 6.28, v: .012 + Math.random() * .02, r: 2 + Math.random() * 3 }));
  };
  addEventListener('resize', resize);
  resize();
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else if (snowOn) loop(); });
  if (snowOn) loop();
}
function loop() {
  cancelAnimationFrame(raf);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  for (const f of flakes) {
    f.y += f.s; f.d += .01; f.x += Math.sin(f.d) * .35;
    if (f.y > innerHeight + 4) { f.y = -4; f.x = Math.random() * innerWidth; }
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
  }
  for (const k of sparks) {
    k.p += k.v;
    const a = Math.max(0, Math.sin(k.p));
    if (k.p > 6.283) { k.p = 0; k.x = Math.random() * innerWidth; k.y = Math.random() * innerHeight * .9; }
    if (a < .02) continue;
    const r = k.r * (0.6 + a * .6);
    ctx.save(); ctx.globalAlpha = a * .9; ctx.translate(k.x, k.y);
    ctx.fillStyle = '#FFE38A'; ctx.shadowColor = 'rgba(255, 210, 90, .9)'; ctx.shadowBlur = 8;
    ctx.beginPath(); // 네 갈래 반짝이
    ctx.moveTo(0, -r * 2); ctx.quadraticCurveTo(r * .25, -r * .25, r * 2, 0); ctx.quadraticCurveTo(r * .25, r * .25, 0, r * 2);
    ctx.quadraticCurveTo(-r * .25, r * .25, -r * 2, 0); ctx.quadraticCurveTo(-r * .25, -r * .25, 0, -r * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  raf = requestAnimationFrame(loop);
}
function setSnow(on) {
  snowOn = on;
  if (on) loop(); else { cancelAnimationFrame(raf); ctx.clearRect(0, 0, innerWidth, innerHeight); }
  document.body.classList.toggle('fx-calm', !on);
  try { localStorage.setItem('santa-fx', on ? 'on' : 'off'); } catch { /* */ }
}

// ---- 조명: 화면 위쪽에 늘어진 꼬마전구 줄 (빨강·금색·초록·파랑이 차례로 반짝)
function initLights() {
  const n = Math.max(10, Math.min(28, Math.round(innerWidth / 64)));
  const COLORS = ['#FF5A4F', '#FFD45E', '#53C77A', '#6FB6FF'];
  const bulbs = Array.from({ length: n }, (_, i) => {
    const x = (i + .5) / n;
    const y = Math.sin(x * Math.PI * 3) ** 2 * 14 + 4; // 세 번 늘어진 줄
    return h('span', { class: 'fx-bulb', style: { left: `${x * 100}%`, top: `${y}px`, '--c': COLORS[i % 4], animationDelay: `${(i % 4) * .45 + (i % 3) * .2}s` } });
  });
  const wire = h('div', { class: 'fx-wire' });
  const pts = Array.from({ length: 61 }, (_, i) => { const x = i / 60; return `${(x * 100).toFixed(2)},${(Math.sin(x * Math.PI * 3) ** 2 * 14 + 4).toFixed(2)}`; }).join(' ');
  // 코드에서 계산한 숫자만 들어가는 고정 SVG 선 (사용자 입력 없음)
  wire.innerHTML = `<svg viewBox="0 0 100 24" preserveAspectRatio="none" width="100%" height="24"><polyline points="${pts}" fill="none" stroke="#3B2A1A" stroke-width="1.2" vector-effect="non-scaling-stroke" opacity=".75"/></svg>`;
  document.body.append(h('div', { class: 'fx-lights no-print', 'aria-hidden': 'true' }, wire, ...bulbs));
}

// ---- 명암 + 색감 보정: 가장자리를 살짝 어둡게(가운데로 눈길이 가게), 전체를 따뜻한 겨울밤 색으로
function initGrade() {
  document.body.append(h('div', { class: 'fx-grade no-print', 'aria-hidden': 'true' }), h('div', { class: 'fx-vignette no-print', 'aria-hidden': 'true' }));
}

// ---- 파티클: 버튼·카드를 누르면 작은 별과 눈송이가 톡 터져요
function initBursts() {
  const GLYPHS = ['★', '✦', '❄', '♥'];
  document.addEventListener('pointerdown', (e) => {
    if (!snowOn || prefersReduced.matches) return;
    const t = e.target.closest && e.target.closest('button, a, [role="radio"], .sh-card, .pn-item');
    if (!t || t.disabled) return;
    const box = h('span', { class: 'fx-burst', 'aria-hidden': 'true', style: { left: `${e.clientX}px`, top: `${e.clientY}px` } });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.random() * .4, d = 26 + Math.random() * 22;
      box.append(h('i', { style: { '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d}px`, '--r': `${Math.round(Math.random() * 180)}deg`, color: i % 2 ? '#FFD45E' : '#FFFFFF' } }, GLYPHS[i % GLYPHS.length]));
    }
    document.body.append(box);
    setTimeout(() => box.remove(), 800);
  }, { passive: true });
}

/** 움직임: 새 화면이 열릴 때 주요 덩어리가 차례로 살짝 떠오르며 나타나요 */
const CHAR_RE = /(characters_|\/girl|girl_|santa|reindeer|snowman|boy_|parents|squirrel)/;
export function markChars(root) {
  // 캐릭터 그림에 둥실 효과 표시 (우표·스티커·편지지 장식은 제외)
  root.querySelectorAll('img').forEach((im) => {
    const src = im.getAttribute('src') || '';
    if (CHAR_RE.test(src) && !/stamp|sticker|paper_|logo|card_|nav_|title/.test(src)) im.classList.add('fx-char');
  });
}
export function enterFx(root) {
  if (!snowOn || prefersReduced.matches) return;
  const main = root.querySelector('main');
  if (!main) return;
  const targets = [...main.querySelectorAll(':scope > *, .dc-main > *, .sh-cards > *, .mb-work > *, .sd-grid > *, .wr-main > *')].slice(0, 18);
  targets.forEach((el, i) => { el.style.setProperty('--fx-d', `${Math.min(i, 10) * 60}ms`); el.classList.add('fx-rise'); });
  setTimeout(() => targets.forEach((el) => el.classList.remove('fx-rise')), 1600);
}

// ---- 오르골: 전래 캐럴 "We Wish You a Merry Christmas" (저작권 만료된 전통 선율)
const N = { D4: 293.66, E4: 329.63, Fs4: 369.99, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33 };
const TUNE = [
  ['D4', 1], ['G4', 1], ['G4', .5], ['A4', .5], ['G4', .5], ['Fs4', .5], ['E4', 1], ['E4', 1], ['E4', 1],
  ['A4', 1], ['A4', .5], ['B4', .5], ['A4', .5], ['G4', .5], ['Fs4', 1], ['D4', 1], ['D4', 1],
  ['B4', 1], ['B4', .5], ['C5', .5], ['B4', .5], ['A4', .5], ['G4', 1], ['E4', 1], ['D4', .5], ['D4', .5],
  ['E4', 1], ['A4', 1], ['Fs4', 1], ['G4', 2], [null, 1],
];
let audioCtx = null, musicOn = false, musicTimer = 0;
function playTune() {
  if (!musicOn) return;
  const beat = 0.42;
  let t = audioCtx.currentTime + 0.05;
  const master = audioCtx.createGain(); master.gain.value = 0.12; master.connect(audioCtx.destination);
  for (const [note, len] of TUNE) {
    if (note) {
      for (const [mult, amp] of [[1, 1], [2, .35], [4, .12]]) {
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = N[note] * 2 * mult;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
        o.connect(g); g.connect(master); o.start(t); o.stop(t + 1.3);
      }
    }
    t += len * beat;
  }
  musicTimer = setTimeout(playTune, (t - audioCtx.currentTime) * 1000);
}
function setMusic(on) {
  musicOn = on;
  clearTimeout(musicTimer);
  if (on) {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume();
    playTune();
  } else if (audioCtx) {
    audioCtx.suspend();
  }
}

export function initEffects() {
  try { if (localStorage.getItem('santa-fx') === 'off') snowOn = false; } catch { /* */ }
  document.body.classList.toggle('fx-calm', !snowOn);
  initSnow(); initLights(); initGrade(); initBursts();
  const snowBtn = h('button', { type: 'button', 'aria-pressed': String(snowOn) }, snowOn ? '반짝 효과 끄기' : '반짝 효과 켜기');
  const musicBtn = h('button', { type: 'button', 'aria-pressed': 'false' }, '오르골 켜기');
  snowBtn.addEventListener('click', () => {
    setSnow(!snowOn);
    snowBtn.setAttribute('aria-pressed', String(snowOn));
    snowBtn.textContent = snowOn ? '반짝 효과 끄기' : '반짝 효과 켜기';
  });
  musicBtn.addEventListener('click', () => {
    setMusic(!musicOn);
    musicBtn.setAttribute('aria-pressed', String(musicOn));
    musicBtn.textContent = musicOn ? '오르골 끄기' : '오르골 켜기';
  });
  document.body.append(h('div', { class: 'env-controls no-print', role: 'group', 'aria-label': '화면 효과' }, snowBtn, musicBtn));
}
