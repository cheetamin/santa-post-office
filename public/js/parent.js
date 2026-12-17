// 학부모 화면: 크리스마스 선물함(대기) / 편지함 / 답장
import { h, img, deco, btn, toast, errMsg, confirmDialog, countdown, renderLetter, renderEnvelope, formatKST, surveyDialog } from './ui.js';
import { api, sleep } from './api.js';
import { go, link, render } from './router.js';
import { sceneParent } from './layout.js';
import { REPLY_MAX, STAMPS, STICKERS, LETTER_FIELDS, normalizeStyle } from './shared.js';
import { isWide as isWideScreen, makeStage } from './stage.js';
import { prepareBgm, startBgm } from './bgm.js';
// 그림 무대 화면은 화면 비율에 따라 배율이 어색해 쓰지 않습니다(배경 한 장 + 반응형 배치 사용).
const isWide = () => false && isWideScreen();

let cachedLetter = null;
let currentLetter = null;

// ------------------------------------------------------------ 학부모 만족도 조사: 편지를 읽은 뒤 답장·저장 등 다음 행동을 하려 할 때 한 번
let fbChecked = null;
// 상태를 받아 올 때 만족도 응답 여부도 기억해 두어, 같은 요청을 두 번 보내지 않아요 (접속량 절약)
async function fetchStatus() {
  const st = await api('GET', '/api/parent/status');
  fbChecked = !!st.feedback_done;
  return st;
}
async function parentSurveyGate() {
  try { if (sessionStorage.getItem('santa-psurvey')) return; } catch { /* 저장소 없음 */ }
  if (fbChecked === null) { try { await fetchStatus(); } catch { return; } }
  if (fbChecked) return;
  const ok = await surveyDialog('parent', { save: (answers, comment) => api('POST', '/api/parent/feedback', { answers, comment }) });
  fbChecked = ok ? true : fbChecked;
  try { sessionStorage.setItem('santa-psurvey', ok ? 'done' : 'later'); } catch { /* */ }
}
const gated = (fn) => async () => { await parentSurveyGate(); fn(); };

function readTokenFromUrl() {
  // 비밀 링크: /parent#ABCD-... (해시는 서버·로그·Referer 로 전송되지 않습니다)
  if (window.SANTA_DEMO) {
    const m = /[?&]t=([^&]+)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : '';
  }
  return location.hash.length > 1 ? decodeURIComponent(location.hash.slice(1)) : '';
}
function clearTokenFromUrl() {
  history.replaceState(null, '', window.SANTA_DEMO ? '#/parent' : '/parent');
}

function miniLogo() {
  return h('div', { class: 'sign sign-small mini-logo' },
    h('span', { class: 'a' }, '우리 반 비밀'),
    h('span', { class: 'b' }, '산타 ', h('span', null, '우체국')),
    h('span', { class: 'c' }, '학부모님 전용'));
}

function parentShell(title, icon, ...children) {
  const kind = title.includes('선물함') ? 'giftbox' : title.includes('답장') ? 'interior' : 'tree';
  return sceneParent(kind,
    h('a', { class: 'skip-link', href: '#main' }, '본문으로 바로가기'),
    h('main', { id: 'main', class: 'parent-wrap' },
      h('div', { class: 'parent-head' }, miniLogo(), link('/', { class: 'link-btn' }, '‹ 처음 화면')),
      h('div', { class: 'parent-title-row' },
        h('div', { class: 'sign' }, deco('/assets/decorations/holly.png', 'holly'), h('h1', null, img(icon, '', { 'aria-hidden': 'true' }), title))),
      ...children));
}

// ------------------------------------------------------------ 접근 코드 입력
function codeEntry(errorText) {
  const fCode = h('input', { class: 'input', id: 'fam-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '12', placeholder: '예) ABC123' });
  const fNum = h('input', { class: 'input', id: 'fam-num', type: 'number', inputmode: 'numeric', min: '1', max: '99', placeholder: '예) 7' });
  const fPin = h('input', { class: 'input fam-pin', id: 'fam-pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '4', pattern: '[0-9]{4}', placeholder: '••••' });
  fPin.addEventListener('input', () => { fPin.value = fPin.value.replace(/\D/g, '').slice(0, 4); });
  const err = h('div', { class: 'error-box', role: 'alert', hidden: !errorText }, errorText || '');
  const submit = btn('선물함 열기', { size: 'btn-lg', width: 'btn-block', icon: '/assets/icons/key.png', type: 'submit' });
  const form = h('form', { class: 'inner fam-form', style: { display: 'grid', gap: '12px' } },
    h('p', null, '선생님께 받은 안내장의 ', h('strong', null, '학급 코드 · 학생 번호 · 가족 비밀번호(4자리)'), '를 넣어 주세요. QR 코드가 있다면 휴대폰 카메라로 비추기만 해도 바로 열려요.'),
    h('div', { class: 'fam-row' },
      h('div', { class: 'field' }, h('label', { for: 'fam-code' }, '학급 코드'), fCode),
      h('div', { class: 'field' }, h('label', { for: 'fam-num' }, '학생 번호'), fNum),
      h('div', { class: 'field' }, h('label', { for: 'fam-pin' }, '가족 비밀번호'), fPin)),
    err, submit);
  // 가족 안내 카드의 QR로 들어오면 (?c=학급코드&n=번호) 두 칸을 미리 채워요. 비밀번호만 넣으면 돼요.
  const qs = window.SANTA_DEMO ? (location.hash.split('?')[1] || '') : location.search.slice(1);
  const qp = new URLSearchParams(qs);
  const preCode = String(qp.get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const preNum = String(qp.get('n') || '').replace(/\D/g, '').slice(0, 2);
  if (preCode) fCode.value = preCode;
  if (preNum) fNum.value = preNum;
  if (preCode && preNum) {
    form.insertBefore(h('p', { class: 'notice', role: 'status' }, '✅ QR로 들어오셨어요! 학급 코드와 학생 번호가 채워져 있어요. 안내장의 ', h('strong', null, '가족 비밀번호 4자리'), '만 넣어 주세요.'), form.children[1]);
    setTimeout(() => fPin.focus(), 300);
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!fCode.value.trim() || !fNum.value || fPin.value.length !== 4) { err.textContent = '학급 코드, 학생 번호, 가족 비밀번호 4자리를 모두 넣어 주세요.'; err.hidden = false; return; }
    submit.disabled = true;
    try {
      await api('POST', '/api/parent/pin-login', { code: fCode.value, number: fNum.value, pin: fPin.value });
      go('/parent', { replace: true });
    } catch (e2) { err.textContent = errMsg(e2); err.hidden = false; submit.disabled = false; fPin.value = ''; fPin.focus(); }
  });
  // 예전 방식: 긴 접근 코드(QR 아래 적힌 코드)
  const input = h('input', { class: 'input', id: 'access-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '40', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX' });
  const err2 = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const tokenForm = h('form', { style: { display: 'grid', gap: '10px', marginTop: '10px' } },
    h('div', { class: 'field' }, h('label', { for: 'access-code' }, '보호자 접근 코드 (28자리)'), input,
      h('p', { class: 'help' }, '하이픈(-)과 띄어쓰기는 넣지 않아도 괜찮아요.')),
    err2, btn('접근 코드로 열기', { variant: 'btn-cream', size: 'btn-sm', width: 'btn-block', type: 'submit' }));
  tokenForm.addEventListener('submit', async (e) => {
    e.preventDefault(); err2.hidden = true;
    try { await api('POST', '/api/parent/session', { token: input.value }); go('/parent', { replace: true }); }
    catch (e2) { err2.textContent = errMsg(e2); err2.hidden = false; }
  });
  const more = h('details', { class: 'fam-more' }, h('summary', null, '긴 접근 코드가 적힌 안내장을 받으셨나요?'), tokenForm);
  return parentShell('크리스마스 선물함', '/assets/icons/gift.png',
    h('div', { class: 'greet-row' },
      deco('/assets/characters/reindeer.png', 'peek peek-left'),
      h('div', { class: 'card' }, h('h2', null, '학부모님, 안녕하세요!'), h('p', null, '우리 아이가 정성껏 준비한 편지를 받으러 오셨군요.')),
      deco('/assets/characters/santa.png', 'peek peek-right')),
    h('div', { class: 'wood-frame', style: { maxWidth: '640px', margin: '0 auto' } }, form, more),
    h('p', { class: 'footer-note' }, '이 서비스는 학급 편지 쓰기 수업을 위해 운영되며, 학년도가 끝나면 선생님이 자료를 삭제합니다.'));
}


// ============================================================ 넓은 화면: 그림 무대 버전
const GW = 1448, GH = 1086;
function homeLink(at, fz, box = [1296, 14, 140, 44]) {
  return at(link('/', { class: 'st-btn dark st-pill', style: { textDecoration: 'none' } }, h('span', { class: 'st-inner', style: { fontSize: fz(20) } }, '‹ 처음 화면')), box);
}
function stageLogo(at, fz, logoBox, barBox) {
  at(h('div', { class: 'st-col st-red' },
    h('span', { class: 'st-wood', style: { fontSize: fz(24), fontFamily: 'var(--font-title)', textShadow: 'none' } }, '우리 반 비밀'),
    h('span', { style: { fontSize: fz(42), fontFamily: 'var(--font-title)' } }, '산타 ', h('span', { class: 'green' }, '우체국'))), logoBox);
  at(h('span', { class: 'st-wood', style: { fontSize: fz(21), fontFamily: 'var(--font-title)' } }, '학부모님 전용'), barBox);
}

function codeEntryStage(errorText) {
  const { node, at, fz } = makeStage('/assets/stage/giftbox.jpg', GW, GH, 579, { bg: 'linear-gradient(#60321b, #96552f 50%, #6a361e)', label: '크리스마스 선물함' });
  stageLogo(at, fz, [58, 38, 244, 98], [78, 140, 214, 34]);
  homeLink(at, fz);
  at(h('h1', { class: 'st-ink', style: { fontSize: fz(54) } }, '크리스마스 선물함'), [562, 78, 440, 100]);
  at(h('div', { class: 'st-col' }, h('h2', { class: 'st-ink', style: { fontSize: fz(36) } }, '학부모님, 안녕하세요!'),
    h('p', { class: 'st-sub', style: { fontSize: fz(21) } }, '우리 아이가 정성껏 준비한 편지를 받으러 오셨군요.')), [445, 212, 570, 110]);
  at(h('p', { class: 'st-white', style: { fontSize: fz(33) } }, '크리스마스에 도착하는 마음'), [500, 388, 430, 56]);
  const input = h('input', { class: 'input', id: 'access-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '40', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', style: { fontSize: 'max(16px, 1.7cqw)', minHeight: 'max(44px, 4.4cqw)', textAlign: 'center' } });
  const err = h('div', { class: 'error-box', role: 'alert', hidden: !errorText }, errorText || '');
  const form = h('form', { class: 'st-col st-panel', style: { width: '100%', gap: '1.2cqw' } },
    h('label', { for: 'access-code', class: 'st-ink', style: { fontSize: fz(28), fontFamily: 'var(--font-title)' } }, '선생님께 받은 QR을 휴대폰 카메라로 비추거나,', h('br'), '안내장의 접근 코드(28자리)를 입력해 주세요.'),
    input, err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true;
    try { await api('POST', '/api/parent/session', { token: input.value }); go('/parent', { replace: true }); }
    catch (e2) { err.textContent = errMsg(e2); err.hidden = false; }
  });
  at(form, [255, 478, 940, 340]);
  at(h('button', { type: 'button', class: 'st-btn go', onclick: () => form.requestSubmit() }, h('span', { class: 'st-inner', style: { fontSize: fz(34) } }, '선물함 열기')), [430, 852, 575, 84]);
  at(h('p', { class: 'st-shadow-text', style: { fontSize: fz(18) } }, '이 서비스는 학급 편지 쓰기 수업을 위해 운영되며, 학년도가 끝나면 선생님이 자료를 삭제합니다.'), [260, 1040, 930, 34]);
  return node;
}

function giftStage(initial) {
  let st = initial;
  const { node, at, fz } = makeStage('/assets/stage/giftbox.jpg', GW, GH, 579, { bg: 'linear-gradient(#60321b, #96552f 50%, #6a361e)', label: '크리스마스 선물함' });
  stageLogo(at, fz, [58, 38, 244, 98], [78, 140, 214, 34]);
  homeLink(at, fz);
  at(h('h1', { class: 'st-ink', style: { fontSize: fz(54) } }, '크리스마스 선물함'), [562, 78, 440, 100]);
  at(h('div', { class: 'st-col' }, h('h2', { class: 'st-ink', style: { fontSize: fz(36) } }, '학부모님, 안녕하세요!'),
    h('p', { class: 'st-sub', style: { fontSize: fz(21) } }, `${st.class_name} 어린이 산타가 정성껏 준비한 특별한 편지가 기다리고 있어요.`)), [445, 212, 570, 110]);
  at(h('p', { class: 'st-white', style: { fontSize: fz(33) } }, '크리스마스에 도착하는 마음'), [500, 388, 430, 56]);
  const msg = at(h('p', { class: 'st-ink', 'aria-live': 'polite', style: { fontSize: fz(26), lineHeight: '1.5' } }), [250, 476, 950, 76]);
  const env = at(h('div', { class: 'st-env', 'aria-hidden': 'true' }), [290, 560, 410, 240]);
  const label = at(h('span', { class: 'st-ink', style: { fontSize: fz(25), fontFamily: 'var(--font-title)' } }), [880, 574, 275, 50]);
  const countBox = at(h('div', { class: 'st-col', style: { gap: '.6cqw' } }), [778, 632, 425, 146]);
  const action = at(h('div', { style: { width: '100%', height: '100%' } }), [430, 852, 575, 84]);
  at(h('p', { class: 'st-shadow-text', style: { fontSize: fz(18) } }, '비밀 링크는 가족만 사용해 주세요. 다른 사람에게 전달되었다면 선생님께 새 링크를 요청해 주세요.'), [230, 1040, 990, 34]);

  const button = (text, cls, onclick, disabled = false) => h('button', { type: 'button', class: `st-btn ${cls}`, style: { width: '100%', height: '100%' }, disabled, 'aria-disabled': disabled ? 'true' : null, onclick },
    h('span', { class: 'st-inner', style: { fontSize: fz(34), paddingLeft: cls === 'locked' ? '9%' : '0' } }, text));
  function paint() {
    if (st.state === 'ready') prepareBgm(st.bgm);
    env.classList.toggle('glow', st.state === 'ready');
    if (st.state === 'ready') {
      msg.textContent = st.opened ? '이미 열어 본 편지예요. 언제든 다시 읽으실 수 있어요.' : '메리 크리스마스! 이제 편지를 열어 보실 수 있어요.';
      label.textContent = '편지가 도착했어요';
      countBox.replaceChildren(h('p', { class: 'st-red', style: { fontSize: fz(34), fontFamily: 'var(--font-title)' } }, formatKST(st.opens_at)),
        h('p', { class: 'st-sub', style: { fontSize: fz(22) } }, st.has_reply ? '답장을 이미 보내셨어요.' : '편지를 읽고 답장도 보내 보세요.'));
      action.replaceChildren(button('편지 열어 보기', 'go', openLetter));
    } else if (st.state === 'not_ready') {
      msg.replaceChildren('크리스마스가 되었어요! 아이가 편지를 조금 더 다듬고 있어요.', h('br'), '아이가 다시 보내면 바로 열어 보실 수 있어요.');
      label.textContent = '편지 준비 중';
      countBox.replaceChildren(h('button', { type: 'button', class: 'mini-btn', style: { fontSize: fz(22) }, onclick: () => recheck() }, '다시 확인하기'));
      action.replaceChildren(button('아직 열 수 없는 편지예요!', 'locked', null, true));
    } else {
      msg.replaceChildren('지금은 아직 편지를 열 수 없어요.', h('br'), '크리스마스가 되면, 우리 아이가 보낸 편지를 열어 보실 수 있습니다.');
      label.textContent = '편지 열기까지 남은 시간';
      countBox.replaceChildren(h('p', { class: 'st-red', style: { fontSize: fz(30), fontFamily: 'var(--font-title)' } }, formatKST(st.opens_at)),
        countdown(st.opens_at, { onZero: () => recheck(true) }),
        h('p', { class: 'st-sub busy-note', style: { fontSize: fz(18) } }, '💡 0시에는 접속이 몰릴 수 있어요. 편지는 25일 오전 9시 이후에도 계속 열 수 있어요.'));
      action.replaceChildren(button('아직 열 수 없는 편지예요!', 'locked', null, true));
    }
  }
  async function recheck(atZero = false) {
    action.replaceChildren(button(atZero ? '🎅 산타가 선물함을 여는 중이에요…' : '서버에서 확인하는 중…', 'busy', null, true));
    // 0시 정각에 모든 가정이 한꺼번에 확인하지 않도록 0~15초 사이로 나눠요.
    if (atZero) await sleep(Math.random() * 15000);
    for (let i = 0; i < 4; i++) {
      try {
        st = await fetchStatus();
        if (st.state === 'waiting' && st.opens_at - st.server_now < 5000) { await sleep(2000); continue; }
        return paint();
      } catch (e) {
        if (e.status === 401) { go('/parent', { replace: true }); return; }
        await sleep(1500);
      }
    }
    paint();
    msg.textContent = '서버와 연결하지 못했어요. 잠시 뒤 다시 확인해 주세요.';
    countBox.append(h('button', { type: 'button', class: 'mini-btn', onclick: () => recheck() }, '다시 확인하기'));
  }
  async function openLetter(e) {
    e.currentTarget.disabled = true;
    startBgm(st.bgm);
    try { cachedLetter = (await api('GET', '/api/parent/letter')).letter; }
    catch (err) { toast(errMsg(err), { error: true }); return recheck(); }
    env.classList.remove('glow'); env.classList.add('opening');
    await sleep(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1000);
    go('/parent/letter');
  }
  paint();
  return node;
}

function letterText(l) {
  const p = (t, cls) => (t && t.trim() ? h('p', { class: cls || '' }, t) : null);
  return [p(l.recipient, 'b'), h('div', { class: 'gap' }), p(l.greeting), p(l.body), p(l.closing), h('div', { class: 'gap' }), p(l.written_date, 'r'), p(l.sender, 'r b'),
    l.ps && l.ps.trim() ? h('div', { class: 'gap' }) : null, p(l.ps)];
}
// ------------------------------------------------------------ 편지 저장·인쇄
// 인쇄 창은 일부 환경(앱 안 미리보기, 학교 보안 브라우저 등)에서 막혀 있어요.
// 그래서 [인쇄·PDF로 저장]과 함께 어디서나 되는 [이미지로 저장(PNG)]을 함께 제공합니다.
function tryPrint(l) {
  let root = document.getElementById('print-root');
  if (!root) { root = h('div', { id: 'print-root' }); document.body.append(root); }
  root.replaceChildren(renderLetter(l, { ariaLabel: '우리 아이의 편지' }));
  document.body.classList.add('printing-cards');
  let opened = false;
  const before = () => { opened = true; };
  const done = () => { document.body.classList.remove('printing-cards'); removeEventListener('afterprint', done); removeEventListener('beforeprint', before); };
  addEventListener('beforeprint', before);
  addEventListener('afterprint', done);
  try { window.print(); } catch { /* 막힌 환경 */ }
  setTimeout(() => { if (!opened) { done(); toast('이 화면에서는 인쇄 창을 열 수 없어요. [이미지로 저장]을 눌러 주세요.', { error: true, ms: 5000 }); } }, 400);
  setTimeout(done, 1500);
}

const PAPER_FRAME = { classic: ['#D7322B', '#FFFFFF'], forest: ['#2E6B3F', '#E6F2E8'], ribbon: ['#C82925', '#F7D774'], snowman: ['#E88FA6', '#FFFFFF'], village: ['#2B3A78', '#F4D27A'], gold: ['#C9A227', '#FFF6D8'] };
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

/** 편지를 PNG 이미지로 만들어 내려받습니다. (편지지 색·테두리·글·스티커 위치를 그대로) */
export async function letterToPng(l) {
  const style = normalizeStyle(l.style);
  const W = 1200, pad = 90, inner = W - pad * 2;
  const fontTitle = "'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
  const fontBody = "'Gowun Dodum', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
  try { await Promise.all([document.fonts.load(`36px ${fontBody}`), document.fonts.load(`40px ${fontTitle}`)]); } catch { /* 기본 글꼴 사용 */ }
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const size = 38, line = Math.round(size * 2.05);
  g.font = `${size}px ${fontBody}`;
  const wrap = (text) => {
    const out = [];
    for (const para of String(text).split('\n')) {
      let cur = '';
      for (const ch of para) { if (g.measureText(cur + ch).width > inner - 40 && cur) { out.push(cur); cur = ch; } else cur += ch; }
      out.push(cur);
    }
    return out;
  };
  const rows = [];
  const add = (key, opt = {}) => { const v = (l[key] || '').trim(); if (v) wrap(v).forEach((t) => rows.push({ t, ...opt })); };
  add('recipient', { bold: true }); rows.push({ t: '' });
  add('greeting'); add('body'); add('closing'); rows.push({ t: '' });
  add('written_date', { right: true }); add('sender', { right: true, bold: true });
  if ((l.ps || '').trim()) { rows.push({ t: '' }); add('ps'); }
  const H = Math.max(Math.round(W * 4 / 3), pad * 2 + 60 + rows.length * line);
  c.width = W; c.height = H;
  const [frame, frame2] = PAPER_FRAME[style.paper] || PAPER_FRAME.classic;
  // 테두리(사선 줄무늬) + 편지지
  g.fillStyle = frame; g.fillRect(0, 0, W, H);
  g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
  g.strokeStyle = frame2; g.lineWidth = 16;
  for (let x = -H; x < W + H; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H, H); g.stroke(); }
  g.restore();
  g.fillStyle = '#FFFDF7'; g.beginPath(); g.roundRect(34, 34, W - 68, H - 68, 26); g.fill();
  // 줄
  g.strokeStyle = 'rgba(180, 140, 100, .28)'; g.lineWidth = 2;
  const top = pad + 40;
  for (let y = top + line; y < H - 60; y += line) { g.beginPath(); g.moveTo(pad - 10, y + 10); g.lineTo(W - pad + 10, y + 10); g.stroke(); }
  // 글
  g.fillStyle = '#3B2414'; g.textBaseline = 'alphabetic';
  rows.forEach((r, i) => {
    g.font = `${r.bold ? 'bold ' : ''}${size}px ${fontBody}`;
    const y = top + line * (i + 1);
    if (r.right) { g.textAlign = 'right'; g.fillText(r.t, W - pad - 20, y); } else { g.textAlign = 'left'; g.fillText(r.t, pad + 20, y); }
  });
  // 스티커 (학생이 붙인 위치·크기 그대로, 가로 기준 %)
  const boxH = Math.round(W * 4 / 3);
  for (const st of style.stickers) {
    const def = STICKERS.find((x) => x.id === st.id); if (!def) continue;
    const im = await loadImg(def.src); if (!im) continue;
    const w = W * 0.09 * st.s, hh = w * (im.naturalHeight / im.naturalWidth);
    g.drawImage(im, W * st.x / 100 - w / 2, boxH * st.y / 100 * (H / boxH) - hh / 2, w, hh);
  }
  g.textAlign = 'center'; g.fillStyle = 'rgba(90, 58, 36, .55)'; g.font = `22px ${fontTitle}`;
  g.fillText('우리 반 비밀 산타 우체국 · 크리스마스에 도착하는 마음', W / 2, H - 50);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('png');
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: '우리 아이의 크리스마스 편지.png' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return url;
}

function saveDialog(l) {
  const pngBtn = h('button', { type: 'button', class: 'btn btn-block' }, img('/assets/icons/gift.png', '', { 'aria-hidden': 'true' }), h('span', null, '이미지로 저장 (PNG)'));
  const prtBtn = h('button', { type: 'button', class: 'btn btn-cream btn-block' }, img('/assets/icons/book.png', '', { 'aria-hidden': 'true' }), h('span', null, '인쇄 · PDF로 저장'));
  pngBtn.addEventListener('click', async () => {
    pngBtn.disabled = true;
    try { await letterToPng(l); toast('편지 이미지를 내려받았어요. 사진첩이나 다운로드 폴더를 확인해 주세요.'); }
    catch { toast('이미지를 만들지 못했어요. 화면을 캡처해 간직해 주세요.', { error: true }); }
    pngBtn.disabled = false;
  });
  prtBtn.addEventListener('click', () => tryPrint(l));
  confirmDialog({ title: '편지 저장·인쇄', okLabel: '닫기', cancelLabel: '돌아가기',
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p', null, '아이가 꾸민 편지지 그대로 간직할 수 있어요.'),
      pngBtn, h('p', { class: 'help' }, '휴대폰에서는 이미지로 저장하면 사진첩에 남길 수 있어요.'),
      prtBtn, h('p', { class: 'help' }, '컴퓨터에서는 인쇄 창에서 "PDF로 저장"을 고르면 파일로 간직할 수 있어요.')) });
}
const printLetter = saveDialog;

function letterStage(l) {
  const { node, at, fz } = makeStage('/assets/stage/letterbox.jpg', GW, GH, 579, { bg: 'linear-gradient(#1e2e8c, #4a5cba 60%, #f2f3fb 88%)', label: '크리스마스 편지함' });
  at(h('h1', { class: 'st-ink', style: { fontSize: fz(56) } }, '크리스마스 편지함'), [532, 60, 492, 104]);
  at(h('p', { class: 'st-ink', style: { fontSize: fz(25), fontFamily: 'var(--font-title)' } }, l.recipient || '사랑하는 부모님께'), [1102, 82, 300, 64]);
  homeLink(at, fz, [1296, 14, 140, 44]);
  at(h('button', { type: 'button', class: 'st-btn dark st-pill', onclick: () => {
    confirmDialog({ title: '아이가 꾸민 편지지', okLabel: '닫기', cancelLabel: '인쇄하기', body: h('div', { style: { maxHeight: '60vh', overflowY: 'auto' } }, renderLetter(l, { ariaLabel: '아이가 꾸민 편지' })) })
      .then((ok) => { if (!ok) printLetter(l); });
  } }, h('span', { class: 'st-inner', style: { fontSize: fz(20) } }, '아이가 꾸민 편지지로 보기')), [1118, 166, 270, 44]);
  const menu = (box, label, el) => at(el, box);
  menu([18, 296, 318, 104], '', link('/parent/letter', { class: 'st-btn dark', 'aria-current': 'page', style: { textDecoration: 'none', borderRadius: '3cqw' } }, h('span', { class: 'st-inner', style: { fontSize: fz(29), paddingLeft: '44%', textAlign: 'left', width: '100%' } }, '우리 아이의', h('br'), '편지')));
  menu([18, 428, 318, 104], '', link('/parent/reply', { class: 'st-btn dark', style: { textDecoration: 'none', borderRadius: '3cqw' } }, h('span', { class: 'st-inner', style: { fontSize: fz(29), paddingLeft: '44%', textAlign: 'left', width: '100%' } }, '답장 쓰기')));
  menu([18, 556, 318, 108], '', h('button', { type: 'button', class: 'st-btn dark', style: { borderRadius: '3cqw' }, onclick: () => printLetter(l) }, h('span', { class: 'st-inner', style: { fontSize: fz(29), paddingLeft: '44%', textAlign: 'left', width: '100%' } }, '편지', h('br'), '저장하기')));
  const stamp = STAMPS.find((x) => x.id === normalizeStyle(l.style).stamp);
  at(h('img', { src: stamp.src, alt: `아이가 고른 ${stamp.label}`, style: { objectFit: 'contain', transform: 'rotate(-6deg)' } }), [400, 222, 72, 72]);
  at(h('article', { class: 'st-letter', tabindex: '0', 'aria-label': '우리 아이의 편지', style: { fontSize: fz(24) } }, letterText(l)), [402, 300, 588, 452]);
  return node;
}

function replyStage(existing) {
  const { node, at, fz } = makeStage('/assets/stage/reply.jpg', GW, GH, 579, { label: '답장 쓰기', bg: 'linear-gradient(#64341c, #9a5730 50%, #6a361e)' });
  stageLogo(at, fz, [52, 90, 252, 86], [66, 186, 234, 36]);
  at(h('h1', { class: 'st-ink', style: { fontSize: fz(46) } }, '어린이 산타에게 답장을 써요!'), [446, 122, 634, 88]);
  const side = (box, label, el) => at(el, box);
  const sp = (t, extra = {}) => h('span', { class: 'st-inner', style: { fontSize: fz(27), paddingLeft: '40%', textAlign: 'left', width: '100%', ...extra } }, t);
  side([30, 298, 246, 82], '', h('div', { class: 'st-ink', style: { fontFamily: 'var(--font-title)' } }, sp('학부모님 전용')));
  side([30, 390, 246, 78], '', link('/parent/letter', { class: 'st-btn dark', style: { textDecoration: 'none', borderRadius: '2cqw' } }, sp('도착한 편지')));
  side([38, 480, 230, 62], '', h('span', { class: 'st-btn', 'aria-current': 'page', style: { fontFamily: 'var(--font-title)' } }, sp('답장 쓰기', { paddingLeft: '36%' })));
  side([30, 562, 246, 78], '', link('/parent', { class: 'st-btn dark', style: { textDecoration: 'none', borderRadius: '2cqw' } }, sp('나의 선물함')));
  homeLink(at, fz, [1296, 14, 140, 44]);
  const lab = (t, box, forId) => at(h('label', { for: forId, class: 'st-ink', style: { fontSize: fz(27), fontFamily: 'var(--font-title)', justifyContent: 'flex-start' } }, t), box);
  lab('받는 사람', [458, 366, 128, 48], 'r-to');
  lab('전하고 싶은 마음', [462, 440, 300, 46], 'r-body');
  lab('쓴 사람', [462, 714, 128, 48], 'r-from');
  const back = at(link('/parent/letter', { class: 'st-btn dark', style: { textDecoration: 'none' } }, h('span', { class: 'st-inner', style: { fontSize: fz(26), paddingLeft: '22%' } }, '이전으로')), [360, 849, 183, 62]);
  back.setAttribute('aria-label', '이전으로 (편지 다시 보기)');
  const sendBox = at(h('div', { style: { width: '100%', height: '100%' } }), [680, 838, 420, 80]);
  const bigBtn = (text, onclick, disabled) => h('button', { type: 'button', class: 'st-btn', style: { width: '100%', height: '100%' }, disabled, onclick }, h('span', { class: 'st-inner', style: { fontSize: fz(36) } }, text));

  const showSent = (r) => {
    at(h('div', { class: 'st-letter', tabindex: '0', 'aria-label': '보낸 답장', style: { fontSize: fz(23), background: 'rgba(255,252,244,.96)', borderRadius: '1.2cqw', padding: '1cqw 1.4cqw' } },
      h('p', { class: 'b', style: { color: 'var(--red-dark)' } }, `답장을 보냈어요! · ${formatKST(r.created_at)}`), h('div', { class: 'gap' }),
      h('p', { class: 'b' }, r.recipient), h('p', null, r.body), h('div', { class: 'gap' }), h('p', { class: 'r b' }, r.sender)), [392, 364, 776, 400]);
    sendBox.replaceChildren(bigBtn('답장 보내기 완료', null, true));
  };
  if (existing) { showSent(existing); return { node }; }

  const rcpt = at(h('input', { class: 'st-input', id: 'r-to', maxlength: '60' }), [592, 371, 571, 40]); rcpt.value = replyDraft.recipient;
  const body = at(h('textarea', { class: 'st-input', id: 'r-body', maxlength: String(REPLY_MAX), placeholder: '너의 편지를 읽고 엄마(아빠)는…\n올 한 해 동안 정말 수고 많았어.' }), [394, 495, 771, 168]); body.value = replyDraft.body;
  const counter = at(h('p', { class: 'st-counter', 'aria-live': 'off' }), [900, 664, 255, 22]);
  const from = at(h('input', { class: 'st-input', id: 'r-from', maxlength: '60' }), [594, 720, 504, 38]); from.value = replyDraft.sender;
  const sync = () => { replyDraft = { recipient: rcpt.value, body: body.value, sender: from.value }; counter.textContent = `${body.value.length} / ${REPLY_MAX}자`; };
  [rcpt, body, from].forEach((el) => el.addEventListener('input', sync)); sync();
  const guard = (e) => { if (body.value.trim()) { e.preventDefault(); e.returnValue = ''; } };
  addEventListener('beforeunload', guard);
  const send = async () => {
    const data = { recipient: rcpt.value.trim(), body: body.value, sender: from.value.trim() };
    if (!data.recipient || !data.body.trim() || !data.sender) { toast('받는 사람, 전하고 싶은 마음, 쓴 사람을 모두 채워 주세요.', { error: true }); return; }
    const preview = h('div', { class: 'reply-paper', style: { maxHeight: '46vh', overflowY: 'auto', borderWidth: '8px', marginTop: '0', paddingTop: '20px' } },
      h('p', { style: { fontWeight: '700' } }, data.recipient), h('p', { style: { whiteSpace: 'pre-wrap', margin: '8px 0' } }, data.body), h('p', { style: { textAlign: 'right', fontWeight: '700' } }, data.sender));
    if (!(await confirmDialog({ title: '이 답장을 보낼까요?', message: '보낸 뒤에는 고칠 수 없어요. 답장은 우리 아이만 읽을 수 있어요.', okLabel: '보내기', cancelLabel: '더 고치기', body: preview }))) return;
    sendBox.replaceChildren(bigBtn('보내는 중…', null, true));
    try {
      const r = await api('POST', '/api/parent/reply', data, { retries: 2 });
      removeEventListener('beforeunload', guard);
      replyDraft = { ...EMPTY_DRAFT };
      [rcpt, body, from, counter].forEach((el) => el.remove());
      showSent({ ...data, created_at: r.created_at });
      toast('답장이 우체국에 도착했어요!');
    } catch (e) {
      if (e.code === 'already_replied') { removeEventListener('beforeunload', guard); render(); return; }
      toast(errMsg(e), { error: true });
      sendBox.replaceChildren(bigBtn('답장 보내기', send));
    }
  };
  sendBox.replaceChildren(bigBtn('답장 보내기', send));
  return { node, cleanup: () => removeEventListener('beforeunload', guard) };
}
const EMPTY_DRAFT = { recipient: '사랑하는 우리 어린이 산타에게', body: '', sender: '사랑하는 엄마, 아빠가' };
let replyDraft = { ...EMPTY_DRAFT };

// ------------------------------------------------------------ 크리스마스 선물함 (/parent)
export async function gift() {
  const token = readTokenFromUrl();
  if (token) {
    clearTokenFromUrl();
    try { await api('POST', '/api/parent/session', { token }); }
    catch (e) { return isWide() ? codeEntryStage(errMsg(e)) : codeEntry(errMsg(e)); }
  }
  let st;
  try { st = await fetchStatus(); }
  catch (e) {
    if (e.status === 401) { const m = e.code === 'link_revoked' ? errMsg(e) : ''; return isWide() ? codeEntryStage(m) : codeEntry(m); }
    throw e;
  }
  if (isWide()) return giftStage(st);

  const envelopeEl = renderEnvelope(st.envelope || { envelope: 'red', stamp: 'santa' });
  const actionBox = h('div', { style: { display: 'grid', gap: '10px', justifyItems: 'center', width: '100%' } });
  const msg = h('p', { 'aria-live': 'polite' });
  const countBox = h('div', { class: 'wait-count' });

  const lockedBtn = () => btn('아직 열 수 없는 편지예요!', { size: 'btn-lg', width: 'btn-w-main', icon: '/assets/icons/lock.png', disabled: true });

  function showWaiting() {
    msg.replaceChildren('지금은 아직 편지를 열 수 없어요.', h('br'), '크리스마스가 되면, 우리 아이가 보낸 편지를 열어 보실 수 있습니다.');
    countBox.replaceChildren(
      h('span', { class: 'label-pill' }, img('/assets/icons/calendar.png', '', { width: 26, 'aria-hidden': 'true' }), '편지 열기까지 남은 시간'),
      h('p', { class: 'when' }, formatKST(st.opens_at)),
      countdown(st.opens_at, { onZero: () => recheck(true) }),
      h('p', { class: 'help busy-note' }, '💡 0시에는 접속이 몰릴 수 있어요. 편지는 25일 오전 9시 이후에도 계속 열 수 있어요.'));
    actionBox.replaceChildren(lockedBtn());
  }
  function showNotReady() {
    msg.replaceChildren('크리스마스가 되었어요! 아이가 편지를 조금 더 다듬고 있어요.', h('br'), '아이가 다시 보내면 바로 열어 보실 수 있어요.');
    countBox.replaceChildren(h('span', { class: 'label-pill' }, img('/assets/icons/snowflake.png', '', { width: 26, 'aria-hidden': 'true' }), '편지 준비 중'));
    actionBox.replaceChildren(lockedBtn(), h('button', { type: 'button', class: 'link-btn', onclick: () => recheck() }, '다시 확인하기'));
  }
  function showReady() {
    msg.replaceChildren(st.opened ? '이미 열어 본 편지예요. 언제든 다시 읽으실 수 있어요.' : '메리 크리스마스! 이제 편지를 열어 보실 수 있어요.');
    countBox.replaceChildren(h('span', { class: 'label-pill' }, img('/assets/icons/gift.png', '', { width: 26, 'aria-hidden': 'true' }), '편지가 도착했어요'), h('p', { class: 'when' }, formatKST(st.opens_at)));
    const openBtn = btn('편지 열어 보기', { size: 'btn-lg', width: 'btn-w-main', icon: '/assets/icons/letter.png', onclick: () => openLetter(openBtn) });
    actionBox.replaceChildren(openBtn);
    if (st.has_reply) actionBox.append(h('p', { class: 'help' }, '답장을 이미 보내셨어요.'));
  }
  async function recheck(atZero = false) {
    actionBox.replaceChildren(btn(atZero ? '🎅 산타가 선물함을 여는 중이에요…' : '서버에서 확인하는 중…', { size: 'btn-lg', width: 'btn-w-main', disabled: true }));
    // 0시 정각에 모든 가정이 한꺼번에 확인하지 않도록 0~15초 사이로 나눠요.
    if (atZero) await sleep(Math.random() * 15000);
    // 기기 시각이 아니라 서버가 공개 여부를 판단합니다.
    for (let i = 0; i < 4; i++) {
      try {
        st = await fetchStatus();
        if (st.state === 'waiting' && st.opens_at - st.server_now < 5000) { await sleep(2000); continue; }
        return paint();
      } catch (e) {
        if (e.status === 401) { go('/parent', { replace: true }); return; }
        await sleep(1500);
      }
    }
    showWaiting();
    actionBox.replaceChildren(lockedBtn(), h('p', { class: 'error-box', role: 'alert' }, '서버와 연결하지 못했어요. 잠시 뒤 다시 확인해 주세요.'),
      h('button', { type: 'button', class: 'link-btn', onclick: () => recheck() }, '다시 확인하기'));
  }
  async function openLetter(b) {
    b.disabled = true;
    startBgm(st.bgm);
    try {
      const r = await api('GET', '/api/parent/letter');
      cachedLetter = r.letter;
    } catch (e) {
      toast(errMsg(e), { error: true });
      return recheck();
    }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    envelopeEl.classList.add('open');
    await sleep(reduce ? 0 : 1000);
    go('/parent/letter');
  }
  function paint() {
    if (st.state === 'ready') { prepareBgm(st.bgm); showReady(); }
    else if (st.state === 'not_ready') showNotReady();
    else showWaiting();
  }
  paint();

  return parentShell('크리스마스 선물함', '/assets/icons/gift.png',
    h('div', { class: 'greet-row' },
      deco('/assets/characters/reindeer.png', 'peek peek-left'),
      h('div', { class: 'card' }, h('h2', null, '학부모님, 안녕하세요!'), h('p', null, `${st.class_name} 어린이 산타가 정성껏 준비한 특별한 편지가 기다리고 있어요.`)),
      deco('/assets/characters/santa.png', 'peek peek-right')),
    h('div', { class: 'wood-frame wait-main' },
      h('div', { class: 'inner' },
        h('span', { class: 'ribbon' }, '크리스마스에 도착하는 마음'),
        msg,
        h('div', { class: 'wait-row' }, envelopeEl, countBox),
        actionBox)),
    h('p', { class: 'footer-note' }, '가족 비밀번호와 비밀 링크는 가족만 사용해 주세요. 다른 사람이 알게 되었다면 선생님께 바꿔 달라고 요청해 주세요.'));
}

function sideMenu(current) {
  const item = (path, icon, label) => link(path, { class: 'link-btn', 'aria-current': current === path ? 'page' : null }, img(icon, '', { 'aria-hidden': 'true' }), label);
  return h('nav', { class: 'side-menu no-print', 'aria-label': '편지함 메뉴' },
    item('/parent/letter', '/assets/icons/letter.png', '우리 아이의 편지'),
    current === '/parent/reply' ? item('/parent/reply', '/assets/icons/heart.png', '답장 쓰기')
      : h('button', { type: 'button', class: 'link-btn', onclick: gated(() => go('/parent/reply')) }, img('/assets/icons/heart.png', '', { 'aria-hidden': 'true' }), '답장 쓰기'),
    h('button', { type: 'button', class: 'link-btn', onclick: async () => {
      await parentSurveyGate();
      try { saveDialog(currentLetter || (await api('GET', '/api/parent/letter')).letter); } catch (e) { toast(errMsg(e), { error: true }); }
    } }, img('/assets/icons/book.png', '', { 'aria-hidden': 'true' }), '편지 저장·인쇄'));
}

// ------------------------------------------------------------ 편지함 (/parent/letter)
export async function letter() {
  let l = cachedLetter;
  cachedLetter = null;
  if (!l) {
    try { const r = await api('GET', '/api/parent/letter'); l = r.letter; prepareBgm(r.bgm); }
    catch (e) {
      if (e.status === 403 || e.status === 401) { toast(errMsg(e), { error: true }); go('/parent', { replace: true }); return h('div'); }
      throw e;
    }
  }
  currentLetter = l;
  if (isWide()) return letterStage(l);
  return parentShell('크리스마스 편지함', '/assets/icons/gift.png',
    h('div', { class: 'letter-stage' },
      sideMenu('/parent/letter'),
      h('div', { class: 'letter-in-env reveal' },
        h('div', { class: 'env-back deco', 'aria-hidden': 'true' }),
        renderLetter(l, { ariaLabel: '우리 아이의 편지' }),
        deco('/assets/mail/wax_gold.png', 'seal')),
      h('div', { class: 'side-deco', 'aria-hidden': 'true' })),
    h('p', { class: 'footer-note no-print' }, '[편지 저장·인쇄]를 누르면 이미지(PNG)로 내려받거나, 인쇄 창에서 "PDF로 저장"을 골라 간직할 수 있어요.'));
}

// ------------------------------------------------------------ 답장 (/parent/reply)
export async function reply() {
  let existing;
  try { existing = (await api('GET', '/api/parent/reply')).reply; }
  catch (e) {
    if (e.status === 403 || e.status === 401) { toast(errMsg(e), { error: true }); go('/parent', { replace: true }); return h('div'); }
    throw e;
  }
  if (isWide()) return replyStage(existing);
  setTimeout(() => parentSurveyGate(), 500);
  const content = h('div');
  let guardRef = null;
  const showSent = (r) => {
    content.replaceChildren(h('div', { class: 'reply-paper' },
      deco('/assets/decorations/bells.png', 'bells'),
      h('h2', { class: 'title-md', style: { textAlign: 'center', marginBottom: '6px' } }, '답장을 보냈어요!'),
      h('p', { class: 'help', style: { textAlign: 'center', marginBottom: '16px' } }, `보낸 시각: ${formatKST(r.created_at)} · 답장은 우리 아이만 읽을 수 있어요.`),
      h('p', { style: { fontWeight: '700' } }, r.recipient),
      h('p', { style: { whiteSpace: 'pre-wrap', margin: '10px 0', lineHeight: '2' } }, r.body),
      h('p', { style: { textAlign: 'right', fontWeight: '700' } }, r.sender)));
  };
  if (existing) showSent(existing);
  else {
    const rcpt = h('input', { class: 'input', id: 'r-to', maxlength: '60' }); rcpt.value = '사랑하는 우리 어린이 산타에게';
    const body = h('textarea', { class: 'textarea', id: 'r-body', rows: '9', maxlength: String(REPLY_MAX), placeholder: '너의 편지를 읽고 엄마(아빠)는…\n올 한 해 동안 정말 수고 많았어.' });
    const from = h('input', { class: 'input', id: 'r-from', maxlength: '60' }); from.value = '사랑하는 엄마, 아빠가';
    const counter = h('p', { class: 'counter', id: 'r-count' }, `0 / ${REPLY_MAX}자`);
    body.addEventListener('input', () => { counter.textContent = `${body.value.length} / ${REPLY_MAX}자`; counter.classList.toggle('over', body.value.length >= REPLY_MAX); });
    const err = h('div', { class: 'error-box', role: 'alert', hidden: true });
    const guard = (e) => { if (body.value.trim()) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', guard);
    guardRef = guard;
    const sendBtn = btn('답장 보내기', { size: 'btn-lg', width: 'btn-w-main', icon: '/assets/icons/letter.png' });
    sendBtn.addEventListener('click', async () => {
      err.hidden = true;
      const data = { recipient: rcpt.value.trim(), body: body.value, sender: from.value.trim() };
      if (!data.recipient || !data.body.trim() || !data.sender) { err.textContent = '받는 사람, 전하고 싶은 마음, 쓴 사람을 모두 채워 주세요.'; err.hidden = false; return; }
      const preview = h('div', { class: 'reply-paper', style: { maxHeight: '46vh', overflowY: 'auto', borderWidth: '8px' } },
        h('p', { style: { fontWeight: '700' } }, data.recipient), h('p', { style: { whiteSpace: 'pre-wrap', margin: '8px 0' } }, data.body), h('p', { style: { textAlign: 'right', fontWeight: '700' } }, data.sender));
      const ok = await confirmDialog({ title: '이 답장을 보낼까요?', message: '보낸 뒤에는 고칠 수 없어요. 답장은 우리 아이만 읽을 수 있어요.', okLabel: '보내기', cancelLabel: '더 고치기', body: preview });
      if (!ok) return;
      sendBtn.disabled = true;
      try {
        const r = await api('POST', '/api/parent/reply', data, { retries: 2 });
        removeEventListener('beforeunload', guard);
        showSent({ ...data, created_at: r.created_at });
        toast('답장이 우체국에 도착했어요!');
      } catch (e) {
        if (e.code === 'already_replied') { removeEventListener('beforeunload', guard); const r2 = await api('GET', '/api/parent/reply'); showSent(r2.reply); return; }
        err.textContent = errMsg(e); err.hidden = false; sendBtn.disabled = false;
      }
    });
    content.replaceChildren(h('div', { class: 'reply-paper' },
      deco('/assets/decorations/bells.png', 'bells'),
      h('div', { class: 'row' }, h('label', { for: 'r-to', class: 'label' }, img('/assets/icons/heart.png', '', { 'aria-hidden': 'true' }), '받는 사람'), rcpt),
      h('div', { class: 'row top' }, h('label', { for: 'r-body', class: 'label' }, img('/assets/icons/letter.png', '', { 'aria-hidden': 'true' }), '전하고 싶은 마음'), h('div', null, body, counter)),
      h('div', { class: 'row' }, h('label', { for: 'r-from', class: 'label' }, img('/assets/icons/star.png', '', { 'aria-hidden': 'true' }), '쓴 사람'), from),
      h('p', { class: 'help' }, '호칭과 이름은 자유롭게 바꿔 쓰셔도 돼요. 답장은 다른 가정이나 선생님께 보이지 않고 우리 아이만 읽어요.'),
      err),
    h('div', { class: 'bottom-actions no-print' },
      btn('이전으로', { variant: 'btn-cream', width: 'btn-w-sub', onclick: () => go('/parent/letter') }),
      sendBtn));
  }
  const node = parentShell('어린이 산타에게 답장을 써요', '/assets/icons/letter.png',
    h('p', { style: { textAlign: 'center', color: '#FFEFD0', marginTop: '10px' } }, '우리 아이가 전해 준 따뜻한 편지에 답장을 보내 주세요.'),
    h('div', { class: 'letter-stage two' }, sideMenu('/parent/reply'), content));
  return { node, cleanup: () => { if (guardRef) removeEventListener('beforeunload', guardRef); } };
}
