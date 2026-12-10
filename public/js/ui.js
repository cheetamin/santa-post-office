// 화면 공용 부품. 사용자 입력은 언제나 textContent 로 넣어 HTML 로 해석되지 않게 합니다.
import { serverNow, api, ApiError, sleep } from './api.js';
import { LETTER_FIELDS, STICKERS, STAMPS, ENVELOPES, PAPERS, normalizeStyle } from './shared.js';

/** 안전한 DOM 생성기: h('div', {class:'x'}, '텍스트', child) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv === null || sv === undefined) continue;
          if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const img = (src, alt = '', attrs = {}) => h('img', { src, alt, loading: 'lazy', decoding: 'async', ...attrs });
export const deco = (src, cls) => h('img', { src, alt: '', class: `deco ${cls || ''}`, 'aria-hidden': 'true', decoding: 'async' });

export function btn(label, { variant = '', size = '', width = '', icon = null, chev = false, ...attrs } = {}) {
  return h('button', { type: 'button', class: `btn ${variant} ${size} ${width}`.trim(), ...attrs },
    icon ? img(icon, '', { 'aria-hidden': 'true' }) : null, h('span', null, label), chev ? h('span', { class: 'chev', 'aria-hidden': 'true' }, '›') : null);
}

// ------------------------------------------------------------ 알림
let toastWrap;
export function toast(msg, { error = false, ms = 3600 } = {}) {
  if (!toastWrap) {
    toastWrap = h('div', { class: 'toast-wrap', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastWrap);
  }
  const t = h('div', { class: `toast ${error ? 'err' : ''}` }, msg);
  toastWrap.append(t);
  setTimeout(() => t.remove(), ms);
}
export function errMsg(e) {
  return e instanceof ApiError ? e.message : '문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
}

/** 확인 대화상자 (키보드·스크린리더 지원) */
export function confirmDialog({ title, message, okLabel = '확인', cancelLabel = '취소', danger = false, body = null, beforeOk = null, wide = false }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const titleId = 'dlg-' + Math.random().toString(36).slice(2);
    const ok = btn(okLabel, { variant: danger ? '' : '', size: 'btn-sm', width: 'btn-w-sub' });
    const cancel = btn(cancelLabel, { variant: 'btn-cream', size: 'btn-sm', width: 'btn-w-sub' });
    const dlg = h('div', { class: 'modal-back', role: 'presentation' },
      h('div', { class: `modal wood-frame ${wide ? 'modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
        h('div', { class: 'inner' },
          h('h2', { id: titleId, class: 'title-md', style: { textAlign: 'center' } }, title),
          message ? h('p', { style: { textAlign: 'center', whiteSpace: 'pre-line' } }, message) : null,
          body,
          h('div', { class: 'modal-actions' }, cancelLabel ? cancel : null, ok))));
    const close = (v) => { dlg.remove(); document.removeEventListener('keydown', onKey, true); prev && prev.focus && prev.focus(); resolve(v); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      if (e.key === 'Tab') { // 포커스 가두기
        const f = [...dlg.querySelectorAll('button, input, textarea, select, a[href]')].filter((x) => !x.disabled);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    ok.addEventListener('click', async () => {
      if (beforeOk) { ok.disabled = true; let go = false; try { go = await beforeOk(); } finally { ok.disabled = false; } if (!go) return; }
      close(true);
    });
    cancel.addEventListener('click', () => close(false));
    document.addEventListener('keydown', onKey, true);
    document.body.append(dlg);
    (dlg.querySelector('input, textarea') || ok).focus();
  });
}

// ------------------------------------------------------------ 시각
const KST = 'Asia/Seoul';
export function formatKST(ms, { withDay = true, withTime = true } = {}) {
  const d = new Date(ms);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('ko-KR', {
    timeZone: KST, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((p) => [p.type, p.value]));
  let s = `${parts.year}년 ${parts.month}월 ${parts.day}일`;
  if (withDay) s += `(${parts.weekday})`;
  if (withTime) s += ` ${parts.hour}:${parts.minute}`;
  return s;
}
export function todayKST() {
  const d = new Date(serverNow() + 9 * 3600e3);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}
/** datetime-local 값 <-> UTC ms (한국 시각 기준, 서머타임 없음) */
export const toKSTInput = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16);
export function fromKSTInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '');
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - 9 * 3600e3;
}

/** 일/시간/분/초 카운트다운. 0이 되면 onZero 를 한 번 부릅니다. */
export function countdown(target, { small = false, onZero, label = '편지 공개까지 남은 시간' } = {}) {
  const units = [['days', '일'], ['hours', '시간'], ['mins', '분'], ['secs', '초']];
  const nums = {};
  const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  const el = h('div', { class: `countdown ${small ? 'countdown-sm' : ''}`, role: 'timer', 'aria-label': label },
    units.map(([k, l]) => h('div', { class: 'unit' }, (nums[k] = h('span', { class: 'num', 'aria-hidden': 'true' }, '0')), h('span', { class: 'lbl', 'aria-hidden': 'true' }, l))),
    live);
  let fired = false;
  let lastMinute = -1;
  const tick = () => {
    if (!el.isConnected && fired !== null) { /* 아직 붙지 않았을 수 있음 */ }
    const left = Math.max(0, target - serverNow());
    const s = Math.floor(left / 1000);
    const v = { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), mins: Math.floor((s % 3600) / 60), secs: s % 60 };
    for (const [k] of units) nums[k].textContent = k === 'days' ? String(v[k]) : String(v[k]).padStart(2, '0');
    if (v.mins !== lastMinute) { lastMinute = v.mins; live.textContent = `${v.days}일 ${v.hours}시간 ${v.mins}분 남았어요`; }
    if (left <= 0 && !fired) { fired = true; onZero && onZero(); }
  };
  tick();
  const id = setInterval(() => { if (!document.body.contains(el)) { clearInterval(id); return; } tick(); }, 1000);
  return el;
}

// ------------------------------------------------------------ 편지 렌더링
const stickerById = Object.fromEntries(STICKERS.map((s) => [s.id, s]));
export const paperById = Object.fromEntries(PAPERS.map((s) => [s.id, s]));
const stampById = Object.fromEntries(STAMPS.map((s) => [s.id, s]));
const envById = Object.fromEntries(ENVELOPES.map((s) => [s.id, s]));

/** 편지지별 장식(글자 없는 개별 에셋, 본문 바깥 여백에만 배치) */
const D = '/assets/deco/';
const PAPER_DECO = {
  classic: [['decor_bells.png', 'pd-top'], ['decor_tree.png', 'pd-bl'], ['decor_gifts.png', 'pd-br']],
  forest: [['decor_tree.png', 'pd-bl'], ['decor_tree.png', 'pd-bl2'], ['decor_tree.png', 'pd-br']],
  ribbon: [['decor_bow.png', 'pd-top'], ['decor_holly.png', 'pd-tl'], ['decor_holly.png', 'pd-tr'], ['decor_holly.png', 'pd-bl'], ['decor_holly.png', 'pd-br']],
  snowman: [['characters_snowman.png', 'pd-br pd-big'], ['stickers_snowflake.png', 'pd-tl pd-sm'], ['stickers_snowflake.png', 'pd-tr pd-sm']],
  village: [['decor_snow.png', 'pd-bottom'], ['decor_tree.png', 'pd-br']],
  gold: [['/assets/write/decor_snowflake_gold.png', 'pd-tl'], ['/assets/write/decor_snowflake_gold.png', 'pd-tr'], ['/assets/write/decor_snowflake_gold.png', 'pd-bl'], ['/assets/write/decor_snowflake_gold.png', 'pd-br']],
};

/**
 * 편지를 실제 편지 형식으로 그립니다. 학생·교사·학부모 화면이 모두 이 함수를 써서 같은 모습으로 보입니다.
 * opts.placeholders: 비어 있는 칸을 흐린 안내문으로 표시
 * opts.stickerLayer: 스티커 층을 바깥에서 받아 씀 (꾸미기 화면에서 끌어 옮기기용)
 */
export function renderLetter(letter, opts = {}) {
  const style = normalizeStyle(letter.style);
  const byKey = Object.fromEntries(LETTER_FIELDS.map((f) => [f.key, f]));
  const val = (k) => (letter[k] || '').trim();
  const line = (k, cls) => {
    const v = val(k);
    if (!v) return opts.placeholders ? h('p', { class: `${cls} placeholder` }, `(${byKey[k].label})`) : null;
    return h(k === 'body' ? 'div' : 'p', { class: cls }, letter[k]);
  };
  const ps = val('ps');
  const decoLayer = h('div', { class: 'paper-deco deco', 'aria-hidden': 'true' },
    (PAPER_DECO[style.paper] || []).map(([src, cls]) => h('img', { src: src.startsWith('/') ? src : D + src, alt: '', class: `pd ${cls}`, draggable: 'false' })));
  const stickers = opts.stickerLayer || h('div', { class: 'sticker-layer', 'aria-hidden': 'true' }, style.stickers.map((st) => stickerEl(st)));
  return h('article', { class: `letter paper-${style.paper}`, 'aria-label': opts.ariaLabel || '편지' },
    decoLayer,
    h('div', { class: 'letter-inner ruled' },
      line('recipient', 'l-recipient'),
      h('div', { class: 'l-gap' }),
      line('greeting', 'l-greeting'),
      line('body', 'l-body'),
      line('closing', 'l-closing'),
      h('div', { class: 'l-gap' }),
      line('written_date', 'l-date'),
      line('sender', 'l-sender'),
      ps ? h('p', { class: 'l-ps' }, letter.ps) : null),
    stickers);
}
export function stickerEl(st, attrs = {}) {
  const def = stickerById[st.id];
  return h('img', { class: 'sticker', src: def.src, alt: attrs.alt ?? '', draggable: 'false', ...attrs,
    style: { left: `${st.x}%`, top: `${st.y}%`, width: `${(9 * st.s).toFixed(2)}%` } });
}

export function renderEnvelope(style, { sealed = true, open = false } = {}) {
  const s = normalizeStyle(style);
  const env = envById[s.envelope];
  return h('div', { class: `envelope env-${s.envelope} ${open ? 'open' : ''}`, style: { '--env': env.color }, role: 'img', 'aria-label': `${env.label}, ${stampById[s.stamp].label}` },
    h('div', { class: 'stitch' }),
    h('div', { class: 'flap' }),
    img(stampById[s.stamp].src, '', { class: 'stamp deco', 'aria-hidden': 'true' }),
    sealed ? img('/assets/mail/wax_gold.png', '', { class: 'seal deco', 'aria-hidden': 'true' }) : null);
}

// ------------------------------------------------------------ 자동 저장
/**
 * 입력이 멈추고 0.9초 뒤 저장합니다. 한글 조합(IME) 중에는 저장을 미룹니다.
 * 서버 버전이 다르면 덮어쓰지 않고 conflict 상태로 멈춥니다.
 */
export class AutoSaver {
  constructor({ version, statusEl, onConflict, onLocked, delay = 2500 }) {
    this.version = version;
    this.statusEl = statusEl;
    this.onConflict = onConflict;
    this.onLocked = onLocked;
    this.delay = delay;
    this.pending = {};
    this.timer = null;
    this.composing = false;
    this.inflight = null;
    this.stopped = false;
    this.setState('saved');
    this._unload = (e) => { if (this.hasPending()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', this._unload);
  }
  hasPending() { return Object.keys(this.pending).length > 0 || !!this.inflight; }
  setState(state, text) {
    if (!this.statusEl) return;
    const labels = { saved: '자동 저장됨', pending: '저장 대기 중…', saving: '저장 중…', error: '저장 실패 · 다시 시도 중', conflict: '다른 화면에서 고친 내용이 있어요', offline: '연결 끊김 · 다시 시도 중' };
    this.statusEl.dataset.state = state;
    this.statusEl.textContent = text || labels[state];
  }
  bindInput(el) {
    el.addEventListener('compositionstart', () => { this.composing = true; });
    el.addEventListener('compositionend', () => { this.composing = false; this.schedule(); });
  }
  set(key, value) {
    if (this.stopped) return;
    this.pending[key] = value;
    this.setState('pending');
    this.schedule();
  }
  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delay);
  }
  async flush() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    if (this.composing) { this.schedule(); return; }
    if (this.inflight) { await this.inflight.catch(() => {}); }
    const keys = Object.keys(this.pending);
    if (!keys.length) { this.setState('saved'); return; }
    const patch = { ...this.pending };
    this.pending = {};
    this.setState('saving');
    this.inflight = this._send(patch);
    try { await this.inflight; } finally { this.inflight = null; }
    if (Object.keys(this.pending).length) this.schedule();
  }
  async _send(patch) {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const r = await api('PUT', '/api/student/letter', { version: this.version, patch });
        this.version = r.version;
        this.setState(Object.keys(this.pending).length ? 'pending' : 'saved');
        return;
      } catch (e) {
        if (e.status === 409 && e.code === 'version_conflict') {
          this.stopped = true;
          this.setState('conflict');
          this.onConflict && this.onConflict(e.data.letter, patch);
          return;
        }
        if (e.status === 409 && e.code === 'locked') {
          this.stopped = true;
          this.setState('error', '이미 보낸 편지라 저장되지 않았어요');
          this.onLocked && this.onLocked();
          return;
        }
        if (e.status === 401) { this.stopped = true; this.setState('error', '로그인이 끝났어요. 다시 로그인해 주세요'); return; }
        if (e.status === 400) { this.setState('error', e.message); return; }
        // 네트워크/서버 오류: 내용을 되돌려 놓고 다시 시도
        this.setState(e.status === 0 ? 'offline' : 'error');
        await sleep(Math.min(15000, 1000 * 2 ** attempt));
      }
    }
    // 끝내 실패하면 다음 입력 때 다시 보내도록 보관
    this.pending = { ...patch, ...this.pending };
    this.setState('error', '저장하지 못했어요 · 인터넷 연결 확인');
  }
  destroy() {
    clearTimeout(this.timer);
    window.removeEventListener('beforeunload', this._unload);
  }
}

export function statusChip(status, { hasContent = true } = {}) {
  const map = {
    draft: hasContent ? ['chip-draft', '작성 중'] : ['chip-empty', '시작 전'],
    submitted: ['chip-submitted', '제출 완료'],
    revision: ['chip-revision', '수정 요청'],
    approved: ['chip-approved', '확인 완료'],
  };
  const [cls, label] = map[status] || ['chip-gray', status];
  return h('span', { class: `chip ${cls}` }, label);
}

// ------------------------------------------------------------ 만족도 조사 창 (학생·학부모·교사 공통)
import { SURVEYS, SURVEY_SCALE } from './shared.js';
/** 만족도 조사를 띄웁니다. save(answers, comment)가 성공하면 true, [나중에 할게요]면 false */
export function surveyDialog(role, { save, existing = null, intro = null } = {}) {
  const S = SURVEYS[role];
  const answers = existing && Array.isArray(existing.answers) ? existing.answers.slice() : S.questions.map(() => 0);
  const err = h('p', { class: 'error-box', role: 'alert', hidden: true });
  const qs = S.questions.map((q, qi) => {
    const btns = SURVEY_SCALE.map((o) => {
      const b = h('button', { type: 'button', class: 'sv-opt', role: 'radio', 'aria-checked': String(answers[qi] === o.v), 'aria-label': `${o.label} (${o.v}점)` },
        h('span', { class: 'sv-face', 'aria-hidden': 'true' }, o.face), h('span', { class: 'sv-lab' }, o.label));
      b.addEventListener('click', () => { answers[qi] = o.v; btns.forEach((x, i) => x.setAttribute('aria-checked', String(SURVEY_SCALE[i].v === o.v))); err.hidden = true; });
      return b;
    });
    return h('fieldset', { class: 'sv-q' }, h('legend', null, `${qi + 1}. ${q}`), h('div', { class: 'sv-row', role: 'radiogroup', 'aria-label': q }, btns));
  });
  const comment = h('textarea', { class: 'textarea', id: 'sv-comment', rows: '2', maxlength: '500', placeholder: '자유롭게 적어 주세요.' });
  comment.value = existing ? existing.comment || '' : '';
  return confirmDialog({ title: S.title, okLabel: '보내기', cancelLabel: '나중에 할게요', wide: true,
    body: h('div', { class: 'sv' }, h('p', { class: 'sv-intro' }, intro || S.intro), ...qs,
      h('label', { for: 'sv-comment', class: 'sv-cl' }, S.commentLabel), comment, err),
    beforeOk: async () => {
      if (answers.some((a) => !a)) { err.textContent = '모든 문항에 답해 주세요.'; err.hidden = false; return false; }
      try { await save(answers, comment.value.trim()); toast('소중한 의견 고마워요!'); return true; }
      catch (e) { err.textContent = errMsg(e); err.hidden = false; return false; }
    } });
}

// ------------------------------------------------------------ 크게 보기 (입력 칸 확대)
const ZOOM_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="6.2" fill="#FFF6D8" stroke="#7A4A1E" stroke-width="2.2"/><path d="M14.6 14.6L20 20" stroke="#7A4A1E" stroke-width="2.8" stroke-linecap="round"/><path d="M7.4 10h5.2M10 7.4v5.2" stroke="#C0392B" stroke-width="2" stroke-linecap="round"/></svg>';

/** 입력 칸 옆 [크게] 버튼: 누르면 화면 가득 큰 글씨로 보고 고칠 수 있어요. 원래 칸과 실시간으로 이어져요. */
export function zoomButton(field, { title = '', hint = '', cls = '' } = {}) {
  const b = h('button', { type: 'button', class: `zoom-btn ${cls}`, title: '크게 보기', 'aria-label': `${title} 크게 보기` },
    h('span', { class: 'zoom-ico', 'aria-hidden': 'true' }), h('span', { class: 'zoom-txt' }, '크게'));
  b.querySelector('.zoom-ico').innerHTML = ZOOM_SVG; // 고정된 아이콘 SVG
  b.addEventListener('click', (e) => { e.preventDefault(); openZoom(field, { title, hint }); });
  return b;
}

export function openZoom(field, { title = '', hint = '' } = {}) {
  const single = field.tagName === 'INPUT';
  const readOnly = field.readOnly || field.disabled;
  const max = Number(field.getAttribute('maxlength')) || 0;
  const prev = document.activeElement;
  const ta = h('textarea', { class: `zoom-input ${single ? 'single' : ''}`, id: 'zoom-input', placeholder: field.placeholder || '', readonly: readOnly, maxlength: max ? String(max) : null, spellcheck: 'false' });
  ta.value = field.value;
  const cnt = h('span', { class: 'zoom-cnt', 'aria-live': 'off' });
  const showCnt = () => { cnt.textContent = max ? `${ta.value.length} / ${max}자` : `${ta.value.length}자`; };
  showCnt();
  const sizes = ['s', 'm', 'l'];
  let size = 1;
  try { size = Math.max(0, Math.min(2, Number(localStorage.getItem('santa-zoom-size') ?? 1))); } catch { /* */ }
  const back = h('div', { class: 'zoom-back', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'zoom-title' });
  const applySize = () => { back.dataset.size = sizes[size]; try { localStorage.setItem('santa-zoom-size', String(size)); } catch { /* */ } };
  const sizeBtn = (lbl, d, aria) => h('button', { type: 'button', class: 'zoom-size', 'aria-label': aria, onclick: () => { size = Math.max(0, Math.min(2, size + d)); applySize(); ta.focus(); } }, lbl);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); document.body.classList.remove('zoom-open'); (prev && prev.focus) ? prev.focus({ preventScroll: true }) : null; };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (single && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); close(); }
  };
  ta.addEventListener('input', () => {
    if (single && /\n/.test(ta.value)) ta.value = ta.value.replace(/\n+/g, ' ');
    showCnt();
    if (readOnly) return;
    field.value = ta.value;
    field.dispatchEvent(new Event('input', { bubbles: true })); // 원래 칸의 자동 저장·미리보기가 그대로 움직여요
  });
  back.append(h('div', { class: 'zoom-panel' },
    h('div', { class: 'zoom-head' },
      h('h2', { id: 'zoom-title' }, title || '크게 보기'),
      h('div', { class: 'zoom-tools' }, sizeBtn('가-', -1, '글씨 작게'), sizeBtn('가+', 1, '글씨 크게'))),
    hint ? h('p', { class: 'zoom-hint' }, hint) : null,
    h('label', { for: 'zoom-input', class: 'sr-only' }, title),
    ta,
    h('div', { class: 'zoom-foot' }, cnt,
      btn(readOnly ? '닫기' : '다 썼어요', { size: 'btn-sm', width: 'zoom-done', onclick: close }))));
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  applySize();
  document.addEventListener('keydown', onKey, true);
  document.body.classList.add('zoom-open');
  document.body.append(back);
  ta.focus({ preventScroll: true });
  const end = ta.value.length; try { ta.setSelectionRange(end, end); } catch { /* */ }
}
