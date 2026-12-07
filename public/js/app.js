import { h, img, deco, btn, toast, errMsg } from './ui.js';
import { api, syncTime } from './api.js';
import { setRoutes, render, go, link, currentPath } from './router.js';
import { initEffects, enterFx, markChars } from './effects.js';
import { initCurtain, closeCurtain, openCurtain, waitForImages } from './transition.js';
import * as student from './student.js';
import * as parent from './parent.js';
import * as teacher from './teacher.js';
import * as admin from './admin.js';

import { sceneNight } from './layout.js';
import { isWide, makeStage } from './stage.js';

const app = document.getElementById('app');

function titleSign({ small = false } = {}) {
  return h('div', { class: `sign entry-title ${small ? 'sign-small' : ''}` },
    deco('/assets/decorations/holly.png', 'holly'),
    h('span', { class: 'title-sm' }, '우리 반 비밀'),
    h('h1', { class: 'title-xl' }, '산타 ', h('span', { class: 'green' }, '우체국')),
    h('span', { class: 'ribbon' }, img('/assets/icons/heart.png', '', { class: 'heart', 'aria-hidden': 'true' }), '크리스마스에 도착하는 마음', img('/assets/icons/heart.png', '', { class: 'heart', 'aria-hidden': 'true' })));
}

// ------------------------------------------------------------ 첫 화면 (/) — 넓은 화면: 그림 무대
function entryStage(modalContent) {
  const { node, at, fz } = makeStage('/assets/stage/entry.jpg', 1269, 952, 508, { bg: 'linear-gradient(#1c245c, #3e4088 30%, #ebe9f6 66%, #fafaff)', label: '우리 반 비밀 산타 우체국' });
  at(h('div', { class: 'st-col st-red' },
    h('span', { class: 'st-wood', style: { fontSize: fz(34), fontFamily: 'var(--font-title)', textShadow: 'none' } }, '우리 반 비밀'),
    h('h1', { style: { fontSize: fz(86) } }, '산타 ', h('span', { class: 'green' }, '우체국'))), [520, 50, 455, 168]);
  at(h('p', { class: 'st-white', style: { fontSize: fz(27) } }, '크리스마스에 도착하는 마음'), [592, 234, 318, 52]);
  at(h('p', { class: 'st-pill', style: { fontSize: fz(21), whiteSpace: 'nowrap' } }, '올해는 내가 산타가 되어 소중한 사람에게 마음을 선물해요!'), [412, 322, 640, 46]);
  if (modalContent) {
    at(h('div', { class: 'st-modal', role: 'dialog', 'aria-modal': 'false', 'aria-label': '어린이 산타 입장' }, modalContent), [285, 250, 700, 695]);
    return node;
  }
  at(h('div', { class: 'st-col' }, h('h2', { class: 'st-ink', style: { fontSize: fz(38) } }, '어린이', h('br'), '산타'), h('p', { class: 'st-sub', style: { fontSize: fz(20) } }, '(학생 입장)')), [496, 446, 160, 118]);
  at(h('button', { type: 'button', class: 'st-btn', onclick: () => go('/student/login') },
    h('span', { class: 'st-inner', style: { fontSize: fz(33), paddingRight: '8%' } }, '학생 입장')), [292, 570, 348, 66]);
  at(h('div', { class: 'st-col' }, h('h2', { class: 'st-ink', style: { fontSize: fz(33) } }, '크리스마스', h('br'), '선물함'), h('p', { class: 'st-sub', style: { fontSize: fz(20) } }, '(학부모 입장)')), [694, 446, 170, 118]);
  at(h('button', { type: 'button', class: 'st-btn', onclick: () => go('/parent') },
    h('span', { class: 'st-inner', style: { fontSize: fz(33), paddingRight: '8%' } }, '학부모 입장')), [714, 570, 338, 66]);
  at(link('/teacher', { class: 'st-btn dark', style: { borderRadius: '999px', textDecoration: 'none' } },
    h('span', { class: 'st-inner', style: { fontSize: fz(23), padding: '0 11% 0 20%', lineHeight: '1.2' } }, '산타 우체국 관리실', h('br'), h('small', { style: { fontSize: '.8em' } }, '(교사 전용)'))), [472, 688, 388, 88]);
  at(h('p', { class: 'st-pill', style: { fontSize: fz(18) } }, '국어 4-2 「오가는 마음」 · 읽는 이를 생각하며 편지 쓰기'), [395, 888, 480, 38]);
  return node;
}

// ------------------------------------------------------------ 첫 화면: 하나로 이어진 배경 + 오려 낸 간판·카드 그림
function villageScene(...children) {
  return h('main', { id: 'main', class: 'v2' },
    h('img', { class: 'v2-deco v2-mailbox', src: '/assets/ui2/mailbox.webp', alt: '', 'aria-hidden': 'true' }),
    h('img', { class: 'v2-deco v2-snowman', src: '/assets/ui2/snowman.webp', alt: '', 'aria-hidden': 'true' }),
    ...children);
}
function titleSignImg() {
  return h('h1', { class: 'v2-sign' }, h('img', { src: '/assets/ui2/title_sign.webp', alt: '우리 반 비밀 산타 우체국 — 크리스마스에 도착하는 마음' }));
}
function entryPage() {
  return villageScene(
    titleSignImg(),
    h('p', { class: 'v2-lead' }, '올해는 내가 산타가 되어 소중한 사람에게 마음을 선물해요!'),
    h('div', { class: 'v2-cards' },
      h('button', { type: 'button', class: 'v2-card', 'aria-label': '어린이 산타 — 학생 입장', onclick: () => go('/student/login') },
        h('img', { src: '/assets/ui2/student_card.webp', alt: '' })),
      h('button', { type: 'button', class: 'v2-card', 'aria-label': '크리스마스 선물함 — 학부모 입장', onclick: () => go('/parent') },
        h('img', { src: '/assets/ui2/parent_card.webp', alt: '' }))),
    link('/teacher', { class: 'v2-teacher', 'aria-label': '산타 우체국 관리실 (교사 전용)' }, h('img', { src: '/assets/ui2/teacher_btn.webp', alt: '' })),
    h('p', { class: 'v2-foot' }, '국어 4-2 「오가는 마음」 · 읽는 이를 생각하며 편지 쓰기 · ', link('/admin', { class: 'v2-admin' }, '관리자')));
}

function entryPageOld() {
  const studentCard = h('section', { class: 'entry-card', 'aria-labelledby': 'ec-student' },
    h('div', { class: 'entry-card-top' },
      img('/assets/characters/girl_letter.png', '편지를 든 어린이 산타'),
      h('div', null, h('h2', { id: 'ec-student' }, '어린이 산타'), h('p', { class: 'sub' }, '편지를 쓰러 왔어요'))),
    btn('학생 입장', { width: 'btn-block', chev: true, onclick: () => go('/student/login') }));
  const parentCard = h('section', { class: 'entry-card', 'aria-labelledby': 'ec-parent' },
    h('div', { class: 'entry-card-top' },
      img('/assets/characters/parents.png', '편지를 받은 가족'),
      h('div', null, h('h2', { id: 'ec-parent' }, '크리스마스 선물함'), h('p', { class: 'sub' }, '편지를 받으러 왔어요'))),
    btn('학부모 입장', { width: 'btn-block', chev: true, onclick: () => go('/parent') }));
  return sceneNight(
    deco('/assets/decorations/post_office.png', 'scene-decor decor-postoffice'),
    deco('/assets/decorations/mailbox.png', 'scene-decor decor-mailbox'),
    h('div', { class: 'scene-decor decor-gifts deco', 'aria-hidden': 'true' }, deco('/assets/decorations/gift_red.png'), deco('/assets/decorations/gift_green.png')),
    deco('/assets/decorations/tree.png', 'scene-decor decor-tree-r'),
    deco('/assets/decorations/tree.png', 'scene-decor decor-tree-r2'),
    deco('/assets/decorations/street_lamp.png', 'scene-decor decor-lamp'),
    deco('/assets/characters/snowman.png', 'scene-decor decor-snowman'),
    h('div', { class: 'snow-foreground deco', 'aria-hidden': 'true' }),
    h('main', { id: 'main', class: 'entry-grid' },
      h('div', { class: 'entry-center' },
        titleSign(),
        h('p', { class: 'entry-lead' }, '올해는 내가 산타가 되어 소중한 사람에게 마음을 선물해요!'),
        h('div', { class: 'entry-cards' }, studentCard, parentCard),
        h('div', { class: 'entry-teacher' },
          link('/teacher', { class: 'link-btn' },
            img('/assets/characters/santa.png', '', { class: 'santa-face', 'aria-hidden': 'true' }),
            h('span', null, '산타 우체국 관리실 (교사 전용)'),
            img('/assets/icons/lock.png', '', { 'aria-hidden': 'true' }))),
        h('p', { class: 'footer-note' }, '국어 4-2 「오가는 마음」 · 읽는 이를 생각하며 편지 쓰기'))));
}

// ------------------------------------------------------------ 학생 로그인 (/student/login)
function studentLoginPage() {
  const state = { code: '', roster: null, className: '' };
  const err = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const showErr = (m) => { err.textContent = m; err.hidden = !m; };
  const codeInput = h('input', { class: 'input', id: 'class-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '12', placeholder: '예) AB12CD', inputmode: 'text' });
  const nameSelect = h('select', { class: 'select', id: 'student-select', disabled: true }, h('option', { value: '' }, '먼저 학급 코드를 확인해요'));
  const pinInput = h('input', { class: 'input pin-input', id: 'pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '4', pattern: '[0-9]*', placeholder: '••••', disabled: true });
  const classLabel = h('p', { class: 'help', 'aria-live': 'polite' });
  const checkBtn = btn('확인', { variant: 'btn-brown', size: 'btn-sm', type: 'button' });
  const enterBtn = btn('입장하기', { size: 'btn-lg', width: 'btn-block', icon: '/assets/icons/gift.png', type: 'submit', disabled: true });

  async function lookup() {
    showErr('');
    const code = codeInput.value.trim().toUpperCase();
    if (!code) { showErr('학급 코드를 입력해 주세요.'); codeInput.focus(); return; }
    checkBtn.disabled = true;
    try {
      const r = await api('GET', `/api/class/lookup?code=${encodeURIComponent(code)}`);
      state.code = code; state.roster = r.roster; state.className = r.class.name;
      classLabel.textContent = `${r.class.name} 우체국이에요. 내 번호와 이름을 골라 주세요.`;
      nameSelect.replaceChildren(h('option', { value: '' }, '번호와 이름을 골라요'), ...r.roster.map((s) => h('option', { value: s.id }, `${s.number}번 ${s.label}`)));
      nameSelect.disabled = false; pinInput.disabled = false; enterBtn.disabled = false;
      nameSelect.focus();
    } catch (e) { showErr(errMsg(e)); }
    finally { checkBtn.disabled = false; }
  }
  checkBtn.addEventListener('click', lookup);
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } });
  pinInput.addEventListener('input', () => { pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 4); });

  const form = h('form', { class: 'inner', style: { display: 'grid', gap: '16px' }, novalidate: true },
    h('h1', { class: 'title-md', style: { textAlign: 'center' } }, '어린이 산타 입장'),
    h('div', { class: 'field' }, h('label', { for: 'class-code' }, img('/assets/icons/star.png', '', { width: 26, 'aria-hidden': 'true' }), '① 학급 코드'),
      h('div', { style: { display: 'flex', gap: '8px' } }, codeInput, checkBtn), classLabel),
    h('div', { class: 'field' }, h('label', { for: 'student-select' }, img('/assets/icons/book.png', '', { width: 26, 'aria-hidden': 'true' }), '② 번호와 이름'), nameSelect),
    h('div', { class: 'field' }, h('label', { for: 'pin' }, img('/assets/icons/key.png', '', { width: 26, 'aria-hidden': 'true' }), '③ 나의 비밀 PIN (숫자 4자리)'), pinInput,
      h('p', { class: 'help' }, 'PIN은 선생님께 받은 나만의 비밀번호예요. 친구에게 알려 주지 마세요.')),
    err, enterBtn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); showErr('');
    if (!state.roster) { await lookup(); return; }
    if (!nameSelect.value) { showErr('번호와 이름을 골라 주세요.'); nameSelect.focus(); return; }
    if (pinInput.value.length !== 4) { showErr('PIN 숫자 4자리를 입력해 주세요.'); pinInput.focus(); return; }
    enterBtn.disabled = true;
    try {
      await api('POST', '/api/student/login', { code: state.code, student_id: nameSelect.value, pin: pinInput.value });
      pinInput.value = '';
      go('/student', { replace: true });
    } catch (e2) { showErr(errMsg(e2)); enterBtn.disabled = false; pinInput.select(); }
  });

  if (true) {
    form.style.padding = '0';
    return villageScene(
      titleSignImg(),
      h('div', { class: 'v2-login' },
        h('img', { class: 'v2-girl', src: '/assets/ui2/girl.webp', alt: '', 'aria-hidden': 'true' }),
        h('div', { class: 'v2-panel' },
          h('div', { style: { marginBottom: '6px' } }, link('/', { class: 'mini-btn' }, '‹ 처음으로')),
          form)));
  }
  return sceneNight(
    deco('/assets/decorations/mailbox.png', 'scene-decor decor-mailbox'),
    deco('/assets/characters/snowman.png', 'scene-decor decor-snowman'),
    h('div', { class: 'snow-foreground deco', 'aria-hidden': 'true' }),
    h('main', { id: 'main', class: 'page page-narrow' },
      h('div', { class: 'topbar' }, link('/', { class: 'link-btn' }, '‹ 처음으로')),
      h('div', { style: { display: 'flex', justifyContent: 'center', margin: '18px 0 26px' } }, titleSign({ small: true })),
      h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: '8px', justifyContent: 'center', marginBottom: '-8px' } },
        img('/assets/characters/girl_letter.png', '', { width: 120, 'aria-hidden': 'true', class: 'deco' }),
        h('div', { class: 'card', style: { padding: '10px 18px', borderRadius: '24px', maxWidth: '360px' } }, '올해는 내가 산타가 되어 마음을 선물해요!')),
      h('div', { class: 'wood-frame' }, form)));
}

function notFound() {
  return sceneNight(h('main', { id: 'main', class: 'page page-narrow', style: { paddingTop: '120px' } },
    h('div', { class: 'wood-frame' }, h('div', { class: 'inner', style: { textAlign: 'center', display: 'grid', gap: '16px', justifyItems: 'center' } },
      img('/assets/characters/reindeer.png', '', { width: 110, 'aria-hidden': 'true' }),
      h('h1', { class: 'title-md' }, '길을 잃었나 봐요'),
      h('p', null, '찾는 화면이 없어요. 처음 화면으로 돌아가 볼까요?'),
      btn('처음으로', { onclick: () => go('/') })))));
}

// ------------------------------------------------------------ 화면 전환
let cleanup = null;
let lastPath = null;
let mountSeq = 0;
async function mount(handler, path) {
  const seq = ++mountSeq;
  // 다른 화면으로 넘어갈 때만 커튼을 닫아요 (같은 화면을 새로 그릴 때는 커튼 없이)
  const moving = path !== lastPath;
  if (moving) await closeCurtain(lastPath === null ? '우체국 문을 여는 중…' : '다음 화면을 준비하고 있어요…');
  if (seq !== mountSeq) return;
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  document.querySelectorAll('.modal-back').forEach((m) => m.remove());
  try {
    const out = await handler(path);
    if (currentPath() !== path || seq !== mountSeq) return; // 그사이 다른 화면으로 이동
    const node = out && out.node ? out.node : out;
    cleanup = out && out.cleanup ? out.cleanup : null;
    app.replaceChildren(node);
    markChars(app);
    lastPath = path;
    if (moving) { await waitForImages(app); if (seq !== mountSeq) return; enterFx(app); openCurtain(); }
    window.scrollTo(0, 0);
    const h1 = app.querySelector('h1');
    const ht = h1 ? (h1.textContent.trim() || (h1.querySelector('img[alt]') || {}).alt || '') : '';
    document.title = (ht && ht !== '우리 반 비밀 산타 우체국' ? ht + ' · ' : '') + '우리 반 비밀 산타 우체국';
    const main = app.querySelector('main');
    if (main) { main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); }
  } catch (e) {
    if (e && e.status === 401) {
      const role = path.startsWith('/admin') ? '/admin' : path.startsWith('/teacher') ? '/teacher' : path.startsWith('/parent') ? '/parent' : '/student/login';
      toast(errMsg(e), { error: true });
      if (path !== role) { go(role, { replace: true }); return; }
      openCurtain(); return;
    }
    console.error(e);
    lastPath = path; openCurtain();
    app.replaceChildren(sceneNight(h('main', { id: 'main', class: 'page page-narrow', style: { paddingTop: '120px' } },
      h('div', { class: 'wood-frame' }, h('div', { class: 'inner', style: { textAlign: 'center', display: 'grid', gap: '14px', justifyItems: 'center' } },
        h('h1', { class: 'title-md' }, '잠시 문제가 생겼어요'), h('p', { role: 'alert' }, errMsg(e)),
        btn('다시 시도', { onclick: () => render() }))))));
  }
}

setRoutes({
  '/': entryPage,
  '/student/login': studentLoginPage,
  '/student': student.home,
  '/student/reflection': student.reflection,
  '/student/write': student.write,
  '/student/decorate': student.decorate,
  '/student/send': student.send,
  '/student/mailbox': student.mailbox,
  '/parent': parent.gift,
  '/parent/letter': parent.letter,
  '/parent/reply': parent.reply,
  '/teacher': teacher.page,
  '/admin': admin.page,
  '*': notFound,
}, mount);

initCurtain();
initEffects();
syncTime().finally(render);
