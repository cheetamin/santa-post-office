// 학부모 편지 열기 화면의 우리 반 캐롤 (배경음악)
// - 보호자가 [편지 열어 보기]를 누르는 순간(사용자 동작) 재생을 시작해야 브라우저가 막지 않아요.
// - 화면이 바뀌어도 끊기지 않도록 audio 요소를 화면 밖(body)에 하나만 둡니다.
import { h } from './ui.js';

const MUTE_KEY = 'santa-bgm-muted';
let audio = null; let info = null; let btnEl = null; let fadeTimer = null;

function muted() { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } }
function setMuted(v) { try { localStorage.setItem(MUTE_KEY, v ? '1' : '0'); } catch { /* */ } }
function target() { return Math.max(0.05, Math.min(1, ((info && info.volume) || 60) / 100)); }

function ensureAudio() {
  if (audio) return audio;
  audio = new Audio();
  audio.loop = true; audio.preload = 'auto';
  audio.addEventListener('play', paintBtn); audio.addEventListener('pause', paintBtn);
  return audio;
}
function fadeTo(vol, ms = 1600, done) {
  clearInterval(fadeTimer);
  const a = ensureAudio(); const from = a.volume; const steps = Math.max(1, Math.round(ms / 50)); let i = 0;
  fadeTimer = setInterval(() => {
    i++; a.volume = Math.max(0, Math.min(1, from + (vol - from) * (i / steps)));
    if (i >= steps) { clearInterval(fadeTimer); if (done) done(); }
  }, 50);
}
function paintBtn() {
  if (!btnEl) return;
  const playing = audio && !audio.paused;
  btnEl.classList.toggle('on', playing);
  btnEl.setAttribute('aria-pressed', playing ? 'true' : 'false');
  btnEl.querySelector('.bgm-txt').textContent = playing ? '우리 반 캐롤 끄기' : '우리 반 캐롤 듣기';
}
function ensureBtn() {
  if (btnEl || !info) return;
  btnEl = h('button', { type: 'button', class: 'bgm-btn no-print', 'aria-pressed': 'false', onclick: () => toggle() },
    h('span', { class: 'bgm-ico', 'aria-hidden': 'true' }, '🎵'), h('span', { class: 'bgm-txt' }, '우리 반 캐롤 듣기'));
  document.body.append(btnEl);
  paintBtn();
}

/** 서버가 알려 준 배경음악 정보를 기억해 두고 버튼을 보여 줍니다. (재생은 하지 않음) */
export function prepareBgm(bgm) {
  if (!bgm) return;
  const changed = !info || info.v !== bgm.v;
  info = bgm;
  const a = ensureAudio();
  if (changed) { a.src = `/api/parent/bgm?v=${bgm.v}`; }
  if (!a.paused) a.volume = target();
  ensureBtn();
}

/** 사용자 동작(클릭) 안에서 불러 주세요: 음소거가 아니면 부드럽게 재생을 시작합니다. */
export function startBgm(bgm) {
  if (bgm) prepareBgm(bgm);
  if (!info || muted()) return;
  const a = ensureAudio();
  if (!a.paused) return;
  a.volume = 0;
  const p = a.play();
  if (p && p.then) p.then(() => fadeTo(target(), 2200)).catch(() => paintBtn());
  else fadeTo(target(), 2200);
}

export function toggle() {
  const a = ensureAudio();
  if (a.paused) { setMuted(false); a.volume = 0; a.play().then(() => fadeTo(target(), 1200)).catch(() => paintBtn()); }
  else { setMuted(true); fadeTo(0, 500, () => a.pause()); }
}

/** 학부모 화면을 벗어나면 음악과 버튼을 정리합니다. */
export function stopBgm() {
  clearInterval(fadeTimer);
  if (audio) { audio.pause(); }
  if (btnEl) { btnEl.remove(); btnEl = null; }
}
