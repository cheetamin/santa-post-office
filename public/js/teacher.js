// 교사 관리실
import { h, img, deco, btn, toast, errMsg, confirmDialog, renderLetter, statusChip, formatKST, toKSTInput, fromKSTInput, surveyDialog } from './ui.js';
import { api, apiUpload, serverNow } from './api.js';
import { go, link } from './router.js';
import { sceneInterior } from './layout.js';
import { LETTER_FIELDS, REFLECTION_QUESTIONS, DEFAULT_OPENS_AT, SURVEYS, REGIONS } from './shared.js';
import qrcode from '../vendor/qrcode.mjs';

const state = { me: null, classId: null, detail: null, view: 'home', reviewId: null, filter: 'all' };

export async function page() {
  try {
    state.me = await api('GET', '/api/teacher/me');
  } catch (e) {
    if (e.status === 401) return loginView();
    throw e;
  }
  if (!state.me.classes.some((c) => c.id === state.classId)) state.classId = state.me.classes[0] ? state.me.classes[0].id : null;
  const root = h('div');
  await renderDashboard(root);
  return sceneInterior(h('a', { class: 'skip-link', href: '#main' }, '본문으로 바로가기'), h('main', { id: 'main', class: 'page', style: { width: 'min(1320px, 100%)', paddingTop: '46px' } }, root));
}

// ------------------------------------------------------------ 로그인 / 가입
/** 학교 고르기: 시·도 + 학교 이름 검색(나이스) → 목록에서 선택. 검색이 안 되면 직접 입력 */
export function schoolPicker(initial = null, idp = 'sc') {
  let picked = initial && initial.name ? { ...initial } : null;
  const region = h('select', { class: 'select sp-region', id: `${idp}-region`, 'aria-label': '시·도' }, REGIONS.map(([v, l]) => h('option', { value: v }, l)));
  if (initial && initial.region) region.value = initial.region;
  const q = h('input', { class: 'input', id: `${idp}-q`, maxlength: '30', placeholder: '학교 이름 (예: 행복초)', autocomplete: 'off' });
  const searchBtn = h('button', { type: 'button', class: 'sp-search' }, '검색');
  const results = h('div', { class: 'sp-results', role: 'listbox', 'aria-label': '학교 검색 결과', hidden: true });
  const chosen = h('div', { class: 'sp-chosen', hidden: !picked });
  const msg = h('p', { class: 'help sp-msg' }, '시·도를 고르면 더 정확하게 찾을 수 있어요.');
  const manualWrap = h('div', { class: 'sp-manual', hidden: true });
  const manual = h('input', { class: 'input', id: `${idp}-manual`, maxlength: '40', placeholder: '예) 행복초등학교' });
  manualWrap.append(h('label', { for: `${idp}-manual`, class: 'help' }, '학교 이름 직접 입력'), manual);
  const showChosen = () => {
    chosen.hidden = !picked;
    if (picked) chosen.replaceChildren(h('span', null, '✔ ', h('b', null, picked.name), picked.region_name ? ` · ${picked.region_name}` : '', picked.address ? ` · ${picked.address}` : ''),
      h('button', { type: 'button', class: 'mini-btn', onclick: () => { picked = null; showChosen(); q.focus(); } }, '바꾸기'));
  };
  const doSearch = async () => {
    const term = q.value.trim();
    if (term.length < 2) { msg.textContent = '학교 이름을 두 글자 이상 넣어 주세요.'; return; }
    searchBtn.disabled = true; msg.textContent = '찾는 중…';
    try {
      const r = await api('GET', `/api/schools?q=${encodeURIComponent(term)}&region=${encodeURIComponent(region.value)}`);
      results.hidden = false;
      if (!r.schools.length) {
        results.replaceChildren(h('p', { class: 'help', style: { padding: '8px' } }, '검색 결과가 없어요. 이름을 줄여서(예: “행복초”) 다시 찾거나, 아래에 직접 입력해 주세요.'));
        manualWrap.hidden = false; msg.textContent = '';
      } else {
        msg.textContent = `${r.schools.length}곳을 찾았어요. 우리 학교를 눌러 주세요.`;
        results.replaceChildren(...r.schools.map((sc) => h('button', { type: 'button', class: 'sp-item', role: 'option', onclick: () => {
          picked = sc; results.hidden = true; manualWrap.hidden = true; manual.value = ''; msg.textContent = ''; showChosen();
        } }, h('b', null, sc.name), h('span', null, [sc.region_name, sc.address].filter(Boolean).join(' · ')))));
      }
    } catch (e) {
      msg.textContent = errMsg(e); manualWrap.hidden = false; results.hidden = true;
    } finally { searchBtn.disabled = false; }
  };
  searchBtn.addEventListener('click', doSearch);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
  const manualToggle = h('button', { type: 'button', class: 'link-btn sp-manual-toggle', onclick: () => { manualWrap.hidden = false; manual.focus(); } }, '검색이 안 되나요? 직접 입력하기');
  showChosen();
  const el = h('div', { class: 'sp' }, h('div', { class: 'sp-row' }, region, q, searchBtn), msg, results, chosen, manualWrap, manualToggle);
  return {
    el,
    get: () => picked ? { name: picked.name, code: picked.code || '', region: picked.region || '' }
      : manual.value.trim() ? { name: manual.value.trim(), code: '', region: region.value } : null,
  };
}

function loginView() {
  let tab = 'login';
  const tabBtn = (id, label) => h('button', { type: 'button', class: 'tl-tab', role: 'tab', 'aria-selected': String(tab === id), id: `tl-tab-${id}`, onclick: () => switchTo(id) }, label);
  const tabs = h('div', { class: 'tl-tabs', role: 'tablist', 'aria-label': '관리실 들어가기' }, tabBtn('login', '내 학급 관리'), tabBtn('create', '새 학급 만들기'));

  // ---- 내 학급 관리: 학급 코드 + 선생님 비밀번호
  const lCode = h('input', { class: 'input tl-code', id: 'tl-code', maxlength: '12', autocapitalize: 'characters', autocomplete: 'username', placeholder: '예) SUN123' });
  const lPass = h('input', { class: 'input', id: 'tl-pass', type: 'password', autocomplete: 'current-password' });
  const lErr = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const loginForm = h('form', { class: 'tl-form', role: 'tabpanel', 'aria-labelledby': 'tl-tab-login' },
    h('div', { class: 'field' }, h('label', { for: 'tl-code' }, '학급 코드'), lCode),
    h('div', { class: 'field' }, h('label', { for: 'tl-pass' }, '선생님 비밀번호'), lPass),
    lErr, btn('관리실 들어가기', { size: 'btn-lg', width: 'btn-block', icon: '/assets/icons/key.png', type: 'submit' }),
    h('details', { class: 'forgot-pw' }, h('summary', null, '선생님 비밀번호를 잊으셨나요?'),
      h('p', { class: 'help' }, '제작자(치타민)에게 인디스쿨 쪽지나 인스타그램 DM으로 ', h('strong', null, '학급 코드와 학교 이름'), '을 알려 주시면 임시 비밀번호를 보내 드려요. 학급과 학생 편지 기록은 그대로 남아 있어요. 받은 임시 비밀번호로 들어온 뒤 [설정·백업 → 비밀번호 바꾸기]에서 바꿔 주세요.')));
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault(); lErr.hidden = true;
    try { const r = await api('POST', '/api/teacher/class-login', { code: lCode.value, password: lPass.value }); lPass.value = ''; state.classId = r.class_id; go('/teacher', { replace: true }); }
    catch (e2) { lErr.textContent = errMsg(e2); lErr.hidden = false; }
  });

  // ---- 새 학급 만들기: 학교 검색 + 학급 이름 + 원하는 학급 코드 + 비밀번호
  const picker = schoolPicker(null, 'nc');
  const cName = h('input', { class: 'input', id: 'nc-name', maxlength: '40', placeholder: '예) 4학년 1반 햇살반' });
  const cCode = h('input', { class: 'input tl-code', id: 'nc-code', maxlength: '12', autocapitalize: 'characters', autocomplete: 'off', placeholder: '예) SUN123' });
  cCode.addEventListener('input', () => { cCode.value = cCode.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  const cPass = h('input', { class: 'input', id: 'nc-pass', type: 'password', autocomplete: 'new-password' });
  const cPass2 = h('input', { class: 'input', id: 'nc-pass2', type: 'password', autocomplete: 'new-password' });
  const cErr = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const createBtn = btn('학급 만들기', { size: 'btn-lg', width: 'btn-block', icon: '/assets/icons/gift.png', type: 'submit' });
  const createForm = h('form', { class: 'tl-form', role: 'tabpanel', 'aria-labelledby': 'tl-tab-create', hidden: true },
    h('div', { class: 'field' }, h('span', { class: 'tl-label', id: 'nc-school-l' }, '학교 ', h('small', null, '(전국 학교 검색)')), picker.el),
    h('div', { class: 'field' }, h('label', { for: 'nc-name' }, '학급 이름'), cName),
    h('div', { class: 'field' }, h('label', { for: 'nc-code' }, '원하는 학급 코드 ', h('small', null, '(비우면 자동으로 만들어요 · 영어·숫자 4~12자)')), cCode),
    h('div', { class: 'field' }, h('label', { for: 'nc-pass' }, '선생님 비밀번호 ', h('small', null, '(4자리 이상 · 관리실에 들어올 때 써요)')), cPass),
    h('div', { class: 'field' }, h('label', { for: 'nc-pass2' }, '비밀번호 한 번 더'), cPass2),
    cErr, createBtn);
  createForm.addEventListener('submit', async (e) => {
    e.preventDefault(); cErr.hidden = true;
    const school = picker.get();
    const fail = (m) => { cErr.textContent = m; cErr.hidden = false; };
    if (!school) return fail('학교를 검색해서 고르거나, [직접 입력하기]로 학교 이름을 넣어 주세요.');
    if (!cName.value.trim()) return fail('학급 이름을 적어 주세요.');
    if (cCode.value && cCode.value.length < 4) return fail('학급 코드는 영어·숫자 4~12자로 정해 주세요. (비워 두면 자동으로 만들어요)');
    if (cPass.value.length < 4) return fail('선생님 비밀번호는 4자리 이상으로 정해 주세요.');
    if (cPass.value !== cPass2.value) return fail('비밀번호가 서로 달라요. 다시 확인해 주세요.');
    createBtn.disabled = true;
    try {
      const r = await api('POST', '/api/teacher/register-class', { school, class_name: cName.value, code: cCode.value || undefined, password: cPass.value, password2: cPass2.value });
      cPass.value = ''; cPass2.value = '';
      await confirmDialog({ title: '학급을 만들었어요!', okLabel: '관리실로 가기', cancelLabel: '닫기',
        body: h('div', { style: { display: 'grid', gap: '10px', justifyItems: 'center', textAlign: 'center' } },
          h('p', null, '우리 반 학급 코드예요. 꼭 적어 두세요!'),
          h('p', { class: 'tl-bigcode' }, r.code),
          h('p', { class: 'help' }, '학생은 이 학급 코드로 들어오고, 선생님은 [내 학급 관리]에서 학급 코드 + 선생님 비밀번호로 들어와요.')) });
      state.classId = r.class_id; state.view = 'students';
      go('/teacher', { replace: true });
    } catch (e2) { fail(errMsg(e2)); createBtn.disabled = false; }
  });

  // ---- 예전 방식(아이디) 로그인: 이미 아이디로 만든 계정용
  const oUser = h('input', { class: 'input', id: 't-user', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
  const oPass = h('input', { class: 'input', id: 't-pass', type: 'password', autocomplete: 'current-password' });
  const oErr = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const oldForm = h('form', { style: { display: 'grid', gap: '10px', marginTop: '10px' } },
    h('div', { class: 'field' }, h('label', { for: 't-user' }, '아이디'), oUser),
    h('div', { class: 'field' }, h('label', { for: 't-pass' }, '비밀번호'), oPass), oErr,
    btn('아이디로 들어가기', { variant: 'btn-cream', size: 'btn-sm', width: 'btn-block', type: 'submit' }));
  oldForm.addEventListener('submit', async (e) => {
    e.preventDefault(); oErr.hidden = true;
    try { await api('POST', '/api/teacher/login', { username: oUser.value, password: oPass.value }); oPass.value = ''; go('/teacher', { replace: true }); }
    catch (e2) { oErr.textContent = errMsg(e2); oErr.hidden = false; }
  });
  const old = h('details', { class: 'fam-more' }, h('summary', null, '예전에 아이디로 가입하셨나요?'), oldForm);

  function switchTo(id) {
    tab = id;
    tabs.querySelectorAll('.tl-tab').forEach((b) => b.setAttribute('aria-selected', String(b.id === `tl-tab-${id}`)));
    loginForm.hidden = id !== 'login'; createForm.hidden = id !== 'create'; old.hidden = id !== 'login';
    (id === 'login' ? lCode : picker.el.querySelector('input')).focus();
  }
  const panel = h('div', { class: 'inner tl' },
    h('h1', { class: 'title-md', style: { textAlign: 'center' } }, '선생님 관리실'),
    tabs, loginForm, createForm, old);
  return sceneInterior(h('main', { id: 'main', class: 'page page-narrow tl-page', style: { paddingTop: '50px' } },
    h('div', { class: 'topbar' }, link('/', { class: 'link-btn' }, '‹ 처음으로')),
    h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: '-10px' } }, deco('/assets/characters/santa.png', 'peek')),
    h('div', { class: 'wood-frame' }, panel)));
}

// ------------------------------------------------------------ 대시보드
const NAV = [
  ['home', '관리실 홈', '/assets/icons/mailbox.png'],
  ['students', '학생 관리', '/assets/icons/book.png'],
  ['review', '편지 검토', '/assets/icons/letter.png'],
  ['delivery', '배달 관리', '/assets/icons/gift.png'],
  ['progress', '진행 상황', '/assets/icons/star.png'],
  ['settings', '설정·백업', '/assets/icons/settings.png'],
];

async function loadDetail() {
  state.detail = state.classId ? await api('GET', `/api/teacher/classes/${state.classId}`) : null;
}

async function renderDashboard(root) {
  await loadDetail();
  const rerender = async () => { try { await renderDashboard(root); } catch (e) { toast(errMsg(e), { error: true }); } };
  const navEl = h('nav', { 'aria-label': '관리실 메뉴' }, NAV.map(([id, label, icon]) => {
    const b = h('button', { type: 'button', 'aria-current': String(state.view === id) }, img(icon, '', { 'aria-hidden': 'true' }), label);
    b.addEventListener('click', () => { state.view = id; rerender(); });
    return b;
  }));
  const side = h('aside', { class: 'teacher-side no-print' },
    h('div', { class: 'brand' }, '산타 우체국', h('br'), '관리실'),
    state.classId ? navEl : null,
    h('div', { class: 'card', style: { textAlign: 'center', padding: '12px' } },
      h('p', { style: { fontFamily: 'var(--font-title)', color: 'var(--wood)' } }, `${state.me.teacher.display_name} 선생님`),
      h('button', { type: 'button', class: 'mini-btn', style: { marginTop: '6px' }, onclick: async () => { await api('POST', '/api/logout', { role: 'teacher' }).catch(() => {}); go('/', { replace: true }); } }, '로그아웃')));

  const classSel = h('select', { class: 'select', id: 'class-sel', style: { minWidth: '220px' } },
    state.me.classes.map((c) => h('option', { value: c.id, selected: c.id === state.classId }, `${c.name} (${c.student_count}명)`)));
  classSel.addEventListener('change', () => { state.classId = classSel.value; state.reviewId = null; rerender(); });
  const top = h('div', { class: 'teacher-top no-print' },
    h('div', { class: 'topbar-left' },
      link('/', { class: 'link-btn' }, '‹ 처음 화면'),
      state.me.classes.length ? h('label', { for: 'class-sel', class: 'sr-only' }, '학급 선택') : null,
      state.me.classes.length ? classSel : null,
      h('button', { type: 'button', class: 'link-btn', onclick: () => newClassDialog(rerender) }, '+ 새 학급')),
    state.detail ? dday(state.detail.class.opens_at) : null);

  let main;
  if (!state.classId) main = emptyView(rerender);
  else {
    const views = { home: homeView, students: studentsView, review: reviewView, delivery: deliveryView, progress: progressView, settings: settingsView };
    main = await views[state.view](rerender);
  }
  root.replaceChildren(h('div', { class: 'teacher-layout' }, side, h('div', { class: 'teacher-main' }, top, main)));
  maybeTeacherSurvey();
}

/** 학생 편지가 3통 이상 제출되면 한 번 만족도 조사를 띄웁니다. ([나중에]를 누르면 다음 로그인 때 다시) */
let surveyAsked = false;
function maybeTeacherSurvey() {
  if (surveyAsked || state.me.feedback_done || (state.me.submitted_total || 0) < 3) return;
  try { if (sessionStorage.getItem('santa-tsurvey-later')) return; } catch { /* 저장소 없음 */ }
  surveyAsked = true;
  setTimeout(async () => {
    const ok = await surveyDialog('teacher', { save: (answers, comment) => api('POST', '/api/teacher/feedback', { answers, comment }) });
    if (ok) state.me.feedback_done = true;
    else { try { sessionStorage.setItem('santa-tsurvey-later', '1'); } catch { /* */ } }
  }, 600);
}

function dday(opensAt) {
  const days = Math.ceil((opensAt - serverNow()) / 86400e3);
  return h('div', { class: 'sign sign-small', style: { padding: '8px 18px' } },
    h('span', { style: { fontFamily: 'var(--font-title)', fontSize: '22px', color: 'var(--red)' } }, days > 0 ? `편지 공개 D-${days}` : '편지 공개됨'),
    h('span', { class: 'help', style: { fontSize: '14px' } }, formatKST(opensAt)));
}

function emptyView(rerender) {
  return h('div', { class: 'wood-frame' }, h('div', { class: 'inner', style: { display: 'grid', gap: '14px', justifyItems: 'center', textAlign: 'center' } },
    img('/assets/characters/girl_letter.png', '', { width: 140, 'aria-hidden': 'true' }),
    h('h1', { class: 'title-md' }, `환영합니다! ${state.me.teacher.display_name} 선생님`),
    h('p', null, '먼저 우리 반 우체국(학급)을 만들어 주세요.'),
    btn('학급 만들기', { onclick: () => newClassDialog(rerender) })));
}

async function newClassDialog(rerender) {
  const name = h('input', { class: 'input', id: 'nc-name', maxlength: '40', placeholder: '예) 4학년 4반 사랑가득반' });
  const code = h('input', { class: 'input', id: 'nc-code', maxlength: '12', placeholder: '비워 두면 자동으로 만들어요', autocapitalize: 'characters' });
  const body = h('div', { style: { display: 'grid', gap: '12px' } },
    h('div', { class: 'field' }, h('label', { for: 'nc-name' }, '학급 이름'), name),
    h('div', { class: 'field' }, h('label', { for: 'nc-code' }, '학급 코드 (영어·숫자 4~12자)'), code, h('p', { class: 'help' }, '학생이 입장할 때 입력하는 코드예요. 새 학급도 지금과 같은 선생님 비밀번호로 [내 학급 관리]에서 들어올 수 있어요.')),
    h('p', { class: 'help' }, `편지 공개 시각 기본값: ${formatKST(DEFAULT_OPENS_AT)} (배달 관리에서 바꿀 수 있어요)`));
  const ok = await confirmDialog({ title: '새 학급 만들기', okLabel: '만들기', body });
  if (!ok) return;
  try {
    const r = await api('POST', '/api/teacher/classes', { name: name.value, ...(code.value.trim() ? { code: code.value } : {}) });
    state.classId = r.id; state.view = 'students';
    toast(`학급을 만들었어요. 학급 코드: ${r.code}`);
    go('/teacher', { replace: true });
  } catch (e) { toast(errMsg(e), { error: true }); }
}

function counts(students) {
  const c = { total: students.length, empty: 0, draft: 0, submitted: 0, revision: 0, approved: 0, opened: 0, replied: 0 };
  for (const s of students) {
    if (s.status === 'draft') { if (s.chars > 0) c.draft++; else c.empty++; } else c[s.status]++;
    if (s.parent_opened_at) c.opened++;
    if (s.has_reply) c.replied++;
  }
  return c;
}
const fmtDate = (ms) => (ms ? formatKST(ms, { withDay: false, withTime: false }).replace(/^\d+년 /, '') : '-');

const PENCIL_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="#F6C453" stroke="#7A4A1E" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 6l4 4" stroke="#7A4A1E" stroke-width="1.8"/><path d="M4 20l1-4 3 3z" fill="#7A4A1E"/></svg>';
/** 가족 비밀번호 칸: 숫자 + 연필(누르면 바꾸기) */
function famPinCell(s, cls, rerender) {
  const pen = h('button', { type: 'button', class: 'pen-btn', title: '가족 비밀번호 바꾸기', 'aria-label': `${s.number}번 ${s.name} 가족 비밀번호 바꾸기`, onclick: () => editFamilyPin(s, cls, rerender) });
  pen.innerHTML = PENCIL_SVG; // 고정된 아이콘 SVG
  return h('div', { class: 'fam-pin-wrap' },
    h('code', { class: 'fam-pin-cell', 'aria-label': `가족 비밀번호 ${(s.family_pin || '').split('').join(' ')}` }, s.family_pin || '----'), pen);
}

function statusTable(students, { onView, cls, rerender } = {}) {
  return h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
    h('caption', { class: 'sr-only' }, '학생별 편지 현황'),
    h('thead', null, h('tr', null, ['번호', '이름', '가족 비밀번호', '진행 상태', '제출일', '부모님 열람', '답장', '검토'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', null, students.map((s) => h('tr', null,
      h('td', { class: 'num' }, s.number),
      h('td', null, s.name),
      h('td', null, famPinCell(s, cls, rerender)),
      h('td', null, statusChip(s.status, { hasContent: s.chars > 0 })),
      h('td', null, fmtDate(s.submitted_at)),
      h('td', null, s.parent_opened_at ? '열람함' : '-'),
      h('td', null, s.has_reply ? '도착' : '-'),
      h('td', null, h('button', { type: 'button', class: 'mini-btn', onclick: () => onView(s) }, '편지 보기')))))));
}

// ------------------------------------------------------------ 홈
async function homeView(rerender) {
  const d = state.detail;
  const c = counts(d.students);
  const rate = c.total ? Math.round(((c.submitted + c.approved) / c.total) * 100) : 0;
  const goReview = (s) => { state.view = 'review'; state.reviewId = s.letter_id; rerender(); };
  const card = (view, title, desc, icon) => h('button', { type: 'button', class: 'menu-card', style: { minHeight: '180px' }, onclick: () => { state.view = view; rerender(); } },
    img(icon, '', { 'aria-hidden': 'true' }), h('h2', null, title), h('p', null, desc));
  return h('div', { style: { display: 'grid', gap: '18px' } },
    h('div', { class: 'card', style: { display: 'flex', gap: '14px', alignItems: 'center' } },
      img('/assets/characters/girl_letter.png', '', { width: 90, 'aria-hidden': 'true' }),
      h('div', null, h('h1', { class: 'title-md' }, `환영합니다! 산타 우체국장 ${state.me.teacher.display_name} 선생님`),
        h('p', null, `${d.class.name} · 학급 코드 `, h('strong', { style: { fontSize: '20px', letterSpacing: '.08em' } }, d.class.code)),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
          h('button', { type: 'button', class: 'mini-btn green', onclick: () => showJoinQr(d.class) }, '학생 입장 QR 보기'),
          h('button', { type: 'button', class: 'mini-btn', onclick: () => copyJoinLink(d.class) }, '학생 입장 링크 복사')))),
    exampleCard(),
    h('div', { class: 'menu-grid' },
      card('students', '학생 관리', '명단과 가족 비밀번호를 관리해요', '/assets/icons/book.png'),
      card('review', '편지 검토', '읽고 고치거나 수정을 요청해요', '/assets/icons/letter.png'),
      card('delivery', '배달 관리', '공개 시각 · 가족 비밀번호 · QR 링크', '/assets/icons/gift.png'),
      card('progress', '진행 상황', '우리 반 전체 현황', '/assets/icons/star.png')),
    h('section', { class: 'card', 'aria-labelledby': 'pg-t' },
      h('h2', { id: 'pg-t', class: 'section-title' }, '우리 반 진행 현황'),
      h('div', { class: 'stat-grid', style: { margin: '12px 0' } },
        stat('전체 학생', c.total), stat('작성 중', c.draft + c.empty), stat('제출(배달 예정)', c.submitted + c.approved), stat('수정 요청 중', c.revision), stat('부모님 열람', c.opened)),
      h('p', { class: 'help' }, '학생이 제출한 편지는 선생님 승인 없이 공개 시각에 보호자에게 배달돼요. 오타가 보이면 [편지 검토]에서 직접 고치거나 학생에게 수정을 요청할 수 있어요.'),
      h('p', null, `편지 제출률 ${rate}%`),
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(rate), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': '편지 제출률' }, h('span', { style: { width: `${rate}%` } }))),
    h('section', { 'aria-labelledby': 'sl-t' },
      h('h2', { id: 'sl-t', class: 'section-title', style: { color: '#FFEFD0', marginBottom: '8px' } }, '학생별 편지 현황'),
      d.students.length ? statusTable(d.students, { onView: goReview, cls: d.class, rerender }) : h('p', { class: 'notice' }, '아직 학생이 없어요. [학생 관리]에서 명단을 붙여 넣어 주세요.')),
    h('div', { class: 'sign sign-small', style: { justifySelf: 'center' } }, h('span', null, `편지 공개 일시: ${formatKST(d.class.opens_at)}`)));
}
// 화면 예시: 가상의 예시 반으로 학생·학부모 화면을 미리 눌러 봐요 (우리 반 기록과 완전히 분리)
function exampleCard() {
  const open = (as) => { if (window.SANTA_DEMO) { toast('지금 이미 예시 화면이에요.'); return; } window.open(`/demo/?as=${as}`, '_blank', 'noopener'); };
  const btn = (as, emoji, label, sub) => h('button', { type: 'button', class: 'ex-btn', onclick: () => open(as) },
    h('span', { class: 'ex-emoji', 'aria-hidden': 'true' }, emoji), h('b', null, label), h('small', null, sub));
  return h('section', { class: 'card ex-card', 'aria-labelledby': 'ex-t' },
    h('h2', { id: 'ex-t', class: 'section-title' }, h('span', { 'aria-hidden': 'true', style: { fontSize: '24px' } }, '👀'), '화면 예시 보기'),
    h('p', { class: 'help', style: { margin: '4px 0 10px' } }, '가상의 예시 반으로 아이들과 부모님이 보는 화면을 직접 눌러 볼 수 있어요. 새 창에서 열리고, 예시에서 쓴 내용은 우리 반 기록에 전혀 반영되지 않아요. 수업 전 시연할 때도 좋아요.'),
    h('div', { class: 'ex-grid' },
      btn('student', '✏️', '학생 화면', '마음 떠올리기 → 쓰기 → 꾸미기 → 보내기'),
      btn('parent-wait', '🎁', '학부모(가족) 화면 · 도착 전', '크리스마스까지 남은 시간'),
      btn('parent-open', '💌', '학부모(가족) 화면 · 편지 열기', '크리스마스 아침에 보는 편지와 답장')));
}

const stat = (label, n) => h('div', { class: 'stat' }, h('b', null, n), h('span', null, label));

// ------------------------------------------------------------ 학생 관리
export function parseRoster(text) {
  const rows = [];
  const errors = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    let num, name;
    const cols = raw.split('\t').map((x) => x.trim()).filter(Boolean);
    if (cols.length >= 2) { num = cols[0]; name = cols[1]; }
    else {
      const m = /^(\d+)\s*(?:번|\.|,|\))?\s*(.+)$/.exec(line);
      if (m) { num = m[1]; name = m[2]; }
    }
    if (num && /^(번호|no\.?|number)$/i.test(num)) return; // 머리글 줄
    num = num ? num.replace(/[^\d]/g, '') : '';
    if (!num || !name) { if (!/^(번호|이름)/.test(line)) errors.push(`${i + 1}번째 줄을 읽지 못했어요: "${line.slice(0, 20)}"`); return; }
    rows.push({ number: Number(num), name: name.slice(0, 20), line: i + 1 });
  });
  const seen = new Map();
  for (const r of rows) { r.dup = seen.has(r.number); if (!r.dup) seen.set(r.number, r); else seen.get(r.number).dup = true; }
  return { rows, errors };
}

function bgmCard(cls, rerender) {
  const b = cls.bgm;
  const fmtSize = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
  const file = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav,.ogg', id: 'bgm-file', class: 'sr-only' });
  const status = h('p', { class: 'help', 'aria-live': 'polite' });
  const pick = h('label', { for: 'bgm-file', class: 'mini-btn green', style: { cursor: 'pointer' } }, b ? '다른 캐롤로 바꾸기' : '캐롤 파일 올리기');
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast('20MB 이하 파일만 올릴 수 있어요.', { error: true }); file.value = ''; return; }
    status.textContent = `「${f.name}」 올리는 중… 잠시만 기다려 주세요.`;
    try { await apiUpload('PUT', `/api/teacher/classes/${cls.id}/bgm`, f); toast('우리 반 캐롤을 올렸어요.'); rerender(); }
    catch (e) { status.textContent = ''; toast(errMsg(e), { error: true }); }
    file.value = '';
  });
  const kids = [
    h('h2', { id: 'bgm-t', class: 'section-title' }, h('span', { 'aria-hidden': 'true', style: { fontSize: '26px' } }, '🎵'), '배경음악 (학부모 편지 열기 화면)'),
    h('p', { class: 'help', style: { margin: '6px 0' } }, '우리 반이 녹음한 캐롤을 올리면, 보호자가 [편지 열어 보기]를 누르는 순간 잔잔하게 흘러나와요. 오른쪽 아래 🎵 버튼으로 언제든 끄고 켤 수 있어요. (mp3·m4a·wav, 20MB 이하)'),
  ];
  if (b) {
    const preview = h('audio', { controls: true, preload: 'none', src: `/api/teacher/classes/${cls.id}/bgm?v=${b.v}` });
    const vol = h('input', { type: 'range', min: 5, max: 100, step: 5, value: b.volume, id: 'bgm-vol', style: { width: '160px' } });
    const volTxt = h('span', null, `${b.volume}%`);
    vol.addEventListener('input', () => { volTxt.textContent = `${vol.value}%`; preview.volume = vol.value / 100; });
    vol.addEventListener('change', async () => {
      try { await api('PATCH', `/api/teacher/classes/${cls.id}/bgm`, { volume: Number(vol.value) }); toast('음량을 저장했어요.'); }
      catch (e) { toast(errMsg(e), { error: true }); }
    });
    const del = h('button', { type: 'button', class: 'mini-btn red', onclick: async () => {
      const ok = await confirmDialog({ title: '배경음악 삭제', body: h('p', null, '올린 캐롤을 지울까요? 학부모 화면에서도 더 이상 나오지 않아요.'), okLabel: '삭제', cancelLabel: '취소' });
      if (!ok) return;
      try { await api('DELETE', `/api/teacher/classes/${cls.id}/bgm`); toast('배경음악을 지웠어요.'); rerender(); }
      catch (e) { toast(errMsg(e), { error: true }); }
    } }, '삭제');
    kids.push(
      h('p', { class: 'bgm-file' }, `🎶 ${b.name} · ${fmtSize(b.size)}`),
      preview,
      h('div', { class: 'bgm-row' }, h('label', { for: 'bgm-vol' }, '학부모 화면 음량'), vol, volTxt, pick, file, del));
  } else {
    kids.push(h('div', { class: 'bgm-row' }, pick, file));
  }
  kids.push(status, h('p', { class: 'help', style: { marginTop: '8px' } }, '※ 학생 목소리가 담긴 녹음이므로, 올리기 전에 보호자 동의를 받아 주세요. 이 반 보호자(가족 비밀번호·비밀 링크)만 편지가 열린 뒤에 들을 수 있어요.'));
  return h('section', { class: 'card bgm-card', 'aria-labelledby': 'bgm-t' }, ...kids);
}

async function studentsView(rerender) {
  const d = state.detail;
  const cName = h('input', { class: 'input', id: 'c-name', maxlength: '40' }); cName.value = d.class.name;
  const cCode = h('input', { class: 'input', id: 'c-code', maxlength: '12', autocapitalize: 'characters' }); cCode.value = d.class.code;
  const saveClass = h('button', { type: 'button', class: 'mini-btn green', onclick: async () => {
    try { await api('PATCH', `/api/teacher/classes/${d.class.id}`, { name: cName.value, code: cCode.value }); toast('학급 정보를 저장했어요.'); state.me = await api('GET', '/api/teacher/me'); rerender(); }
    catch (e) { toast(errMsg(e), { error: true }); }
  } }, '학급 정보 저장');

  const paste = h('textarea', { class: 'textarea', id: 'roster', rows: '8', placeholder: '엑셀에서 [번호, 이름] 두 열을 복사해 붙여 넣으세요.\n1\t김하윤\n2\t박지호' });
  const preview = h('div');
  const addBtn = h('button', { type: 'button', class: 'mini-btn green', disabled: true }, '명단 등록');
  let parsed = { rows: [] };
  const existingNums = new Map(d.students.map((s) => [s.number, s.name]));
  paste.addEventListener('input', () => {
    parsed = parseRoster(paste.value);
    const dups = parsed.rows.filter((r) => r.dup).length;
    addBtn.disabled = !parsed.rows.length || dups > 0;
    preview.replaceChildren(
      parsed.errors.length ? h('div', { class: 'error-box' }, parsed.errors.map((e) => h('div', null, e))) : null,
      parsed.rows.length ? h('p', { class: 'help' }, `${parsed.rows.length}명 인식 · 번호 중복 ${dups}건${dups ? ' (빨간 줄을 고쳐 주세요)' : ''}`) : null,
      parsed.rows.length ? h('div', { class: 'table-wrap', style: { maxHeight: '260px' } }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, '번호'), h('th', null, '이름'), h('th', null, '처리'))),
        h('tbody', null, parsed.rows.map((r) => h('tr', { class: r.dup ? 'dup' : '' }, h('td', { class: 'num' }, r.number), h('td', null, r.name),
          h('td', null, r.dup ? '번호 중복' : existingNums.has(r.number) ? (existingNums.get(r.number) === r.name ? '이미 있음' : `이름 변경 (${existingNums.get(r.number)} → ${r.name})`) : '새로 추가')))))) : null);
  });
  addBtn.addEventListener('click', async () => {
    addBtn.disabled = true;
    try {
      const r = await api('POST', `/api/teacher/classes/${d.class.id}/students`, { students: parsed.rows.map(({ number, name }) => ({ number, name })) });
      toast(`${r.added}명 추가, ${r.updated}명 이름 변경했어요.`);
      state.me = await api('GET', '/api/teacher/me');
      rerender();
    } catch (e) { toast(errMsg(e), { error: true }); addBtn.disabled = false; }
  });

  const issue = async (body, title) => {
    try {
      const r = await api('POST', `/api/teacher/classes/${d.class.id}/pins`, body);
      if (!r.pins.length) { toast('새로 발급할 학생이 없어요.'); return; }
      showPinCards(r.pins, d.class);
      rerender();
    } catch (e) { toast(errMsg(e), { error: true }); }
  };

  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
    h('caption', { class: 'sr-only' }, '학생 명단'),
    h('thead', null, h('tr', null, ['번호', '이름', '가족 비밀번호 (보호자용)', '관리'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', null, d.students.map((s) => h('tr', null,
      h('td', { class: 'num' }, s.number), h('td', null, s.name),
      h('td', null, famPinCell(s, d.class, rerender)),
      h('td', null, h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'mini-btn', onclick: () => editStudent(s, rerender) }, '수정'),
        h('button', { type: 'button', class: 'mini-btn red', onclick: () => deleteStudent(s, rerender) }, '삭제'))))))));

  return h('div', { style: { display: 'grid', gap: '18px' } },
    h('section', { class: 'card', 'aria-labelledby': 'ci-t' },
      h('h1', { id: 'ci-t', class: 'section-title' }, img('/assets/icons/settings.png', '', { 'aria-hidden': 'true' }), '학급 정보'),
      h('div', { class: 'form-row', style: { marginTop: '10px' } },
        h('div', { class: 'field' }, h('label', { for: 'c-name' }, '학급 이름'), cName),
        h('div', { class: 'field' }, h('label', { for: 'c-code' }, '학급 코드'), cCode),
        saveClass,
        h('button', { type: 'button', class: 'mini-btn', onclick: () => showJoinQr(d.class) }, '학생 입장 QR')),
      h('p', { class: 'help', style: { marginTop: '6px' } }, '[학생 입장 QR]을 전자칠판에 띄우거나 인쇄하면, 학생이 카메라로 찍어 학급 코드 입력 없이 바로 들어와요.')),
    bgmCard(d.class, rerender),
    h('section', { class: 'card', 'aria-labelledby': 'rs-t' },
      h('h2', { id: 'rs-t', class: 'section-title' }, img('/assets/icons/book.png', '', { 'aria-hidden': 'true' }), '명단 붙여 넣기 (번호 / 이름 2열)'),
      h('p', { class: 'help', style: { margin: '6px 0' } }, '엑셀·한글 표에서 두 열을 복사해 붙여 넣으면 탭과 줄바꿈을 자동으로 나눠요. 같은 번호가 이미 있으면 이름만 바뀌고 편지는 그대로 남아요. 최대 40명.'),
      h('label', { for: 'roster', class: 'sr-only' }, '명단 붙여 넣기'), paste, preview, h('div', { style: { marginTop: '10px' } }, addBtn)),
    h('section', { class: 'card', 'aria-labelledby': 'sl2-t' },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '10px' } },
        h('h2', { id: 'sl2-t', class: 'section-title' }, `학생 명단 (${d.students.length}명)`),
        h('div', { class: 'actions', style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          d.students.length ? h('button', { type: 'button', class: 'mini-btn green', onclick: () => printFamilyCards(d.class, d.students) }, '가족 안내 카드 인쇄') : null)),
      h('p', { class: 'help', style: { marginBottom: '8px' } }, '학생은 학급 코드(또는 입장 QR)와 번호·이름만으로 들어와요. 가족 비밀번호 4자리는 보호자가 편지를 열 때만 써요. 자동으로 만들어지고, 숫자 옆 연필(✏️)을 누르면 원하는 숫자로 바꿀 수 있어요.'),
      d.students.length ? table : h('p', { class: 'notice' }, '아직 학생이 없어요.')));
}

async function editStudent(s, rerender) {
  const num = h('input', { class: 'input', id: 'es-num', type: 'number', min: '1', max: '99' }); num.value = s.number;
  const name = h('input', { class: 'input', id: 'es-name', maxlength: '20' }); name.value = s.name;
  const ok = await confirmDialog({ title: '학생 정보 수정', okLabel: '저장', body: h('div', { style: { display: 'grid', gap: '10px' } },
    h('div', { class: 'field' }, h('label', { for: 'es-num' }, '번호'), num), h('div', { class: 'field' }, h('label', { for: 'es-name' }, '이름'), name)) });
  if (!ok) return;
  try { await api('PATCH', `/api/teacher/students/${s.id}`, { number: Number(num.value), name: name.value }); toast('저장했어요.'); rerender(); }
  catch (e) { toast(errMsg(e), { error: true }); }
}
async function deleteStudent(s, rerender) {
  const ok = await confirmDialog({ title: `${s.number}번 ${s.name} 삭제`, message: '학생과 편지, 보호자 링크, 답장이 모두 지워지고 되돌릴 수 없어요.', okLabel: '삭제' });
  if (!ok) return;
  try { await api('DELETE', `/api/teacher/students/${s.id}`); toast('삭제했어요.'); state.me = await api('GET', '/api/teacher/me'); rerender(); }
  catch (e) { toast(errMsg(e), { error: true }); }
}

// ------------------------------------------------------------ 인쇄용 카드
function printNodes(title, nodes) {
  let root = document.getElementById('print-root');
  if (!root) { root = h('div', { id: 'print-root' }); document.body.append(root); }
  root.replaceChildren(h('h1', { class: 'title-md', style: { marginBottom: '10px' } }, title), h('div', { class: 'print-cards' }, nodes));
  document.body.classList.add('printing-cards');
  // 인쇄 창이 닫힌 뒤에만 원래 화면으로 돌려요. (웨일·사파리처럼 인쇄 창이 늦게 뜨는 브라우저에서
  // 1초 만에 되돌리면 빈 종이가 나오던 문제)
  const mq = window.matchMedia ? window.matchMedia('print') : null;
  const done = () => {
    document.body.classList.remove('printing-cards');
    removeEventListener('afterprint', done); removeEventListener('focus', later);
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq);
  };
  const onMq = (e) => { if (!e.matches) setTimeout(done, 300); };
  const later = () => setTimeout(done, 1500);
  addEventListener('afterprint', done);
  if (mq && mq.addEventListener) mq.addEventListener('change', onMq);
  // QR 그림이 다 그려진 다음 인쇄 창을 엽니다.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    window.print();
    setTimeout(() => addEventListener('focus', later, { once: true }), 500);
  }));
}

function showPinCards(pins, cls) {
  const cards = () => pins.map((p) => h('div', { class: 'print-card pin-card' },
    h('h3', null, `${p.number}번 ${p.name}`),
    h('p', { class: 'small' }, `${cls.name} · 학급 코드 ${cls.code}`),
    h('div', { class: 'pin', 'aria-label': `PIN ${p.pin.split('').join(' ')}` }, p.pin),
    h('p', { class: 'small' }, '나만 아는 비밀 PIN이에요. 친구에게 보여 주지 마세요.')));
  const body = h('div', { style: { display: 'grid', gap: '10px' } },
    h('p', { class: 'notice' }, '이 창을 닫으면 PIN을 다시 볼 수 없어요. 지금 인쇄하거나 적어 두세요.'),
    h('div', { class: 'print-cards', style: { maxHeight: '50vh', overflowY: 'auto' } }, cards()));
  const printBtn = h('button', { type: 'button', class: 'mini-btn green', onclick: () => printNodes(`${cls.name} 학생 PIN 카드`, cards()) }, 'PIN 카드 인쇄');
  body.prepend(printBtn);
  confirmDialog({ title: `PIN ${pins.length}개를 발급했어요`, okLabel: '확인했어요', cancelLabel: '닫기', body });
}

export function parentUrl(token) {
  if (window.SANTA_DEMO) return `${location.href.split('#')[0]}#/parent?t=${token}`;
  return `${location.origin}/parent#${token}`;
}

function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const wrap = h('div', { class: 'qr', role: 'img', 'aria-label': 'QR 코드' });
  wrap.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); // 라이브러리가 만든 사각형 SVG만 삽입
  return wrap;
}

/** 학생 입장 주소: 학급 코드가 미리 들어간 로그인 화면 */
export function studentJoinUrl(code) {
  const c = encodeURIComponent(code);
  if (window.SANTA_DEMO) return `${location.href.split('#')[0]}#/student/login?c=${c}`;
  return `${location.origin}/student/login?c=${c}`;
}

async function copyJoinLink(cls) {
  const url = studentJoinUrl(cls.code);
  try { await navigator.clipboard.writeText(url); toast('학생 입장 링크를 복사했어요.'); }
  catch { window.prompt('아래 링크를 복사해 주세요.', url); }
}

function joinCard(cls) {
  return h('div', { class: 'print-card join-card' },
    h('h3', null, '어린이 산타 입장 QR'),
    qrSvg(studentJoinUrl(cls.code)),
    h('p', null, `${cls.name} · 학급 코드 `, h('b', null, cls.code)),
    h('p', { class: 'small' }, '휴대폰·태블릿 카메라로 비추면 우리 반 입장 화면이 열려요. 내 번호와 이름을 고르고 [입장하기]를 누르면 돼요.'));
}

/** 전자칠판에 크게 띄우는 학생 입장 QR */
function showJoinBig(cls) {
  const close = () => { back.remove(); removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'join-big', role: 'dialog', 'aria-modal': 'true', 'aria-label': '학생 입장 QR 크게 보기', onclick: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'join-big-inner' },
      h('h2', null, '🎅 어린이 산타, 카메라로 비춰 보세요!'),
      qrSvg(studentJoinUrl(cls.code)),
      h('p', { class: 'join-big-code' }, '학급 코드 ', h('b', null, cls.code)),
      h('button', { type: 'button', class: 'mini-btn', onclick: close }, '닫기')));
  addEventListener('keydown', onKey);
  document.body.append(back);
  back.querySelector('button').focus();
}

function showJoinQr(cls) {
  const url = studentJoinUrl(cls.code);
  const body = h('div', { style: { display: 'grid', gap: '12px', justifyItems: 'center', textAlign: 'center' } },
    h('div', { class: 'join-qr-box' }, qrSvg(url)),
    h('p', null, `${cls.name} · 학급 코드 `, h('strong', { style: { fontSize: '20px', letterSpacing: '.08em' } }, cls.code)),
    h('p', { class: 'help' }, 'QR을 찍으면 학급 코드가 이미 들어간 입장 화면이 열려요. 학생은 번호·이름만 고르면 바로 들어와요. 우리 반 안에서만 보여 주세요.'),
    h('code', { class: 'join-url' }, url),
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' } },
      h('button', { type: 'button', class: 'mini-btn green', onclick: () => showJoinBig(cls) }, '전자칠판에 크게 띄우기'),
      h('button', { type: 'button', class: 'mini-btn', onclick: () => copyJoinLink(cls) }, '링크 복사'),
      h('button', { type: 'button', class: 'mini-btn', onclick: () => printNodes(`${cls.name} 학생 입장 QR`, Array.from({ length: 6 }, () => joinCard(cls))) }, '입장 QR 카드 인쇄 (6장)')));
  confirmDialog({ title: '학생 입장 QR', okLabel: '닫기', cancelLabel: '', body });
}

function siteHome() { return window.SANTA_DEMO ? location.href.split('#')[0] + '#/parent' : `${location.origin}/parent`; }

/** 가족 안내 카드: 학급 코드 + 학생 번호 + 가족 비밀번호 (QR이 있으면 함께) */
/** 가족 안내 카드 QR: 학급 코드·번호만 미리 채워 주는 주소 (비밀번호는 보호자가 직접 입력) */
export function parentEntryUrl(code, number) {
  const q = `c=${encodeURIComponent(code)}&n=${encodeURIComponent(number)}`;
  if (window.SANTA_DEMO) return `${location.href.split('#')[0].split('?')[0]}#/parent?${q}`;
  return `${location.origin}/parent?${q}`;
}

function familyCard(cls, s, token) {
  return h('div', { class: 'print-card fam-card' },
    qrSvg(token ? parentUrl(token) : parentEntryUrl(cls.code, s.number)),
    h('div', { style: { display: 'grid', gap: '4px' } },
      h('h3', null, '크리스마스 선물함 초대장'),
      h('p', null, `${cls.name} ${s.number}번 보호자님께`),
      h('p', { class: 'small' }, token
        ? `휴대폰 카메라로 QR을 비추면 바로 열려요. (또는 ${siteHome()} 에서 아래 세 가지 입력)`
        : `휴대폰 카메라로 QR을 비추고 가족 비밀번호만 넣어 주세요. (또는 ${siteHome()} 에서 아래 세 가지 입력)`),
      h('div', { class: 'fam-grid' },
        h('span', null, '학급 코드'), h('b', null, cls.code),
        h('span', null, '학생 번호'), h('b', null, `${s.number}번`),
        h('span', null, '가족 비밀번호'), h('b', { class: 'fam-big' }, s.family_pin || '----')),
      h('p', { class: 'small' }, `편지는 ${formatKST(cls.opens_at)}부터 열 수 있어요. 0시에는 접속이 몰릴 수 있으니, 25일 오전 9시 이후에 천천히 여셔도 편지는 계속 기다리고 있어요. 가족만 사용해 주세요.`)));
}

function printFamilyCards(cls, students) {
  printNodes(`${cls.name} 가족 안내 카드`, students.map((s) => familyCard(cls, s)));
}

async function editFamilyPin(s, cls, rerender) {
  const input = h('input', { class: 'input', id: 'fpin-in', inputmode: 'numeric', maxlength: '4', pattern: '[0-9]{4}', style: { fontSize: '28px', textAlign: 'center', letterSpacing: '.3em', maxWidth: '200px' } });
  input.value = s.family_pin || '';
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 4); });
  const err = h('div', { class: 'error-box', role: 'alert', hidden: true });
  let auto = false;
  const autoBtn = h('button', { type: 'button', class: 'mini-btn', onclick: () => { auto = true; input.value = ''; input.placeholder = '자동'; } }, '무작위로 새로 만들기');
  const ok = await confirmDialog({ title: `${s.number}번 ${s.name} · 가족 비밀번호`, okLabel: '저장', cancelLabel: '취소',
    body: h('div', { style: { display: 'grid', gap: '10px', justifyItems: 'start' } },
      h('label', { for: 'fpin-in' }, '숫자 4자리로 정해 주세요.'),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, input, autoBtn),
      h('p', { class: 'help' }, '바꾸면 예전 비밀번호로 열어 둔 보호자 화면은 로그아웃돼요. QR 비밀 링크는 그대로 쓸 수 있어요.'), err) });
  if (!ok) return;
  const body = auto || !input.value ? {} : { pin: input.value };
  if (!auto && input.value && input.value.length !== 4) { toast('가족 비밀번호는 숫자 4자리예요.', { error: true }); return; }
  try {
    const r = await api('POST', `/api/teacher/students/${s.id}/family-pin`, body);
    toast(`${s.number}번 가족 비밀번호를 ${r.family_pin}(으)로 바꿨어요.`);
    rerender();
  } catch (e) { toast(errMsg(e), { error: true }); }
}

function showLinkCards(links, cls) {
  const byNum = new Map(((state.detail && state.detail.students) || []).map((s) => [s.number, s]));
  const cards = () => links.map((l) => familyCard(cls, { ...(byNum.get(l.number) || {}), number: l.number }, l.token));
  const list = h('div', { style: { display: 'grid', gap: '6px', maxHeight: '40vh', overflowY: 'auto' } }, links.map((l) => {
    const url = parentUrl(l.token);
    return h('div', { class: 'edit-item' }, h('strong', null, `${l.number}번 ${l.name}`),
      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
        h('code', { style: { fontSize: '13px', wordBreak: 'break-all' } }, url),
        h('button', { type: 'button', class: 'mini-btn', onclick: () => navigator.clipboard.writeText(url).then(() => toast('링크를 복사했어요.'), () => toast('복사하지 못했어요.', { error: true })) }, '복사')));
  }));
  const body = h('div', { style: { display: 'grid', gap: '10px' } },
    h('p', { class: 'notice' }, '비밀 링크는 보안을 위해 지금 한 번만 보여요. 창을 닫기 전에 안내장을 인쇄하거나 링크를 복사해 가정에 전달해 주세요. 잃어버리면 [재발급]하면 돼요(이전 링크는 자동 폐기).'),
    h('button', { type: 'button', class: 'mini-btn green', onclick: () => printNodes(`${cls.name} 보호자 안내 카드`, cards()) }, 'QR + 가족 비밀번호 안내 카드 인쇄'),
    list);
  confirmDialog({ title: `보호자 링크 ${links.length}개 발급`, okLabel: '확인했어요', cancelLabel: '닫기', body });
}

// ------------------------------------------------------------ 편지 검토
async function reviewView(rerender) {
  const d = state.detail;
  const filters = [['all', '전체'], ['submitted', '제출(새로 옴)'], ['approved', '확인 완료'], ['revision', '수정 요청 중'], ['draft', '작성 중']];
  const list = d.students.filter((s) => state.filter === 'all' || s.status === state.filter);
  if (!state.reviewId || !d.students.some((s) => s.letter_id === state.reviewId)) {
    const first = d.students.find((s) => s.status === 'submitted') || list[0];
    state.reviewId = first ? first.letter_id : null;
  }
  const waiting = d.students.filter((s) => s.status === 'submitted').length;
  const filterRow = h('div', { class: 'option-row', role: 'group', 'aria-label': '상태별 보기' }, filters.map(([id, label]) =>
    h('button', { type: 'button', class: 'mini-btn', 'aria-pressed': String(state.filter === id), style: state.filter === id ? { background: '#FFE7A3', borderColor: 'var(--gold-dark)' } : null, onclick: () => { state.filter = id; rerender(); } }, label)));
  // 다른 학생을 골라도 목록이 1번으로 돌아가지 않도록, 목록 스크롤 위치를 기억해 둡니다.
  let listEl;
  const pick = (id) => {
    state.reviewScroll = listEl ? listEl.scrollTop : 0;
    state.reviewJump = true;
    state.reviewId = id; rerender();
  };
  listEl = h('div', { class: 'review-list', role: 'list' }, list.map((s) => h('div', { role: 'listitem' },
    h('button', { type: 'button', 'aria-current': String(s.letter_id === state.reviewId), 'data-id': s.letter_id, onclick: () => pick(s.letter_id) },
      h('span', null, `${s.number}. ${s.name}`), statusChip(s.status, { hasContent: s.chars > 0 })))));
  const idx = list.findIndex((s) => s.letter_id === state.reviewId);
  const nav = { prev: idx > 0 ? list[idx - 1] : null, next: idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null, pick };

  const detail = state.reviewId ? await letterReview(state.reviewId, rerender, nav) : h('p', { class: 'notice' }, '검토할 편지가 없어요.');
  requestAnimationFrame(() => {
    if (!listEl.isConnected) return;
    listEl.scrollTop = state.reviewScroll || 0;
    const cur = listEl.querySelector('[aria-current="true"]');
    if (cur) { // 고른 학생이 목록 안에서 보이게 (페이지 전체는 움직이지 않음)
      const top = cur.offsetTop - listEl.offsetTop; const bottom = top + cur.offsetHeight;
      if (top < listEl.scrollTop) listEl.scrollTop = top - 6;
      else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight + 6;
    }
    if (state.reviewJump) { // 편지를 읽다 다음 학생으로 넘어가면 그 학생 편지 맨 위부터 보이게
      state.reviewJump = false;
      const card = document.querySelector('.review-detail');
      if (card) { const y = card.getBoundingClientRect().top; if (y < 0 || y > innerHeight * 0.6) card.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    }
  });
  return h('div', { style: { display: 'grid', gap: '14px' } },
    h('div', { class: 'card', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' } },
      h('h1', { class: 'section-title' }, img('/assets/icons/letter.png', '', { 'aria-hidden': 'true' }), '편지 검토'),
      h('p', { class: 'help', style: { flex: '1 1 320px' } }, '제출된 편지는 승인 없이 공개 시각에 배달돼요. 읽어 본 편지는 [확인 완료]로 표시해 두면 구분하기 쉬워요.'),
      h('button', { type: 'button', class: 'mini-btn green', disabled: !waiting, onclick: async () => {
        if (!(await confirmDialog({ title: `새로 온 편지 ${waiting}통 확인 완료`, message: '제출된 편지를 모두 [확인 완료]로 표시할까요?\n(표시하지 않아도 배달에는 영향이 없어요)', okLabel: '모두 확인 완료' }))) return;
        try { const r = await api('POST', `/api/teacher/classes/${d.class.id}/approve-all`); toast(`${r.approved}통을 확인 완료로 표시했어요.`); rerender(); } catch (e) { toast(errMsg(e), { error: true }); }
      } }, `모두 확인 완료 (${waiting}통)`)),
    h('div', { class: 'review-layout' }, h('div', { class: 'card', style: { display: 'grid', gap: '10px' } }, filterRow, listEl), detail));
}

function reviewNav(nav, where) {
  if (!nav) return null;
  const b = (st, label, cls) => h('button', { type: 'button', class: `mini-btn ${cls}`, disabled: !st, onclick: () => st && nav.pick(st.letter_id), 'aria-label': st ? `${label}: ${st.number}번 ${st.name}` : label },
    cls === 'prev' ? `◀ ${st ? `${st.number}번 ${st.name}` : '처음이에요'}` : `${st ? `${st.number}번 ${st.name}` : '마지막이에요'} ▶`);
  return h('div', { class: `review-nav ${where}` }, b(nav.prev, '이전 학생', 'prev'), b(nav.next, '다음 학생', 'next'));
}

async function letterReview(letterId, rerender, nav) {
  let r;
  try { r = await api('GET', `/api/teacher/letters/${letterId}`); } catch (e) { return h('p', { class: 'error-box' }, errMsg(e)); }
  const l = r.letter;
  const fb = h('textarea', { class: 'textarea', id: 'fb', rows: '3', maxlength: '1000', placeholder: '학생에게 보여 줄 칭찬이나, 고쳐 줬으면 하는 부분을 적어 주세요. 예) 셋째 줄 "감사합니다"의 맞춤법을 확인해 보세요.' });
  fb.value = l.teacher_feedback || '';
  const act = async (action) => {
    try {
      await api('POST', `/api/teacher/letters/${l.id}/review`, { action, feedback: fb.value });
      toast({ approve: '확인 완료로 표시했어요.', request_revision: '학생에게 수정을 요청했어요. 학생이 고쳐서 다시 보내면 배달돼요.', comment: '의견을 저장했어요.' }[action]);
      // 확인 완료를 누르면 다음 학생 편지로 넘어가요.
      if (action === 'approve' && nav && nav.next) nav.pick(nav.next.letter_id);
      else { state.reviewScroll = document.querySelector('.review-list')?.scrollTop || 0; rerender(); }
    }
    catch (e) { toast(errMsg(e), { error: true }); }
  };
  const memos = REFLECTION_QUESTIONS.filter((q) => (l.reflection[q.key] || '').trim());
  const editBtn = h('button', { type: 'button', class: 'mini-btn green', onclick: () => teacherEdit(r, rerender) }, '✎ 오타 직접 고치기 (이력 남김)');
  return h('div', { class: 'review-detail', style: { display: 'grid', gap: '14px', scrollMarginTop: '12px' } },
    reviewNav(nav, 'top'),
    h('div', { class: 'card', style: { display: 'grid', gap: '10px' } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('h2', { class: 'section-title' }, `${r.student.number}번 ${r.student.name}`), statusChip(l.status, { hasContent: true })),
      h('p', { class: 'help' }, `제출: ${l.submitted_at ? formatKST(l.submitted_at) : '-'} · 확인 완료: ${l.approved_at ? formatKST(l.approved_at) : '-'} · 부모님 열람: ${l.parent_opened_at ? formatKST(l.parent_opened_at) : '아직'} · 답장: ${r.reply_arrived_at ? '도착 (내용은 학생·보호자만 열람)' : '없음'}`),
      h('label', { for: 'fb', class: 'label' }, '선생님 의견'), fb,
      l.status === 'revision' ? h('p', { class: 'notice' }, '학생에게 수정을 요청한 상태예요. 학생이 고쳐서 다시 보내면 배달 예정으로 바뀌어요. (그 전까지는 배달되지 않아요)') : null,
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        editBtn,
        h('button', { type: 'button', class: 'mini-btn red', disabled: !['submitted', 'approved'].includes(l.status), onclick: async () => {
          if (!fb.value.trim()) { toast('어떤 부분을 고치면 좋을지 위 칸에 적어 주세요.', { error: true }); fb.focus(); return; }
          if (await confirmDialog({ title: '학생에게 수정 요청', message: '학생 화면에 선생님 의견이 보이고, 편지가 다시 고칠 수 있는 상태가 돼요.\n학생이 고쳐서 다시 보내야 배달돼요.', okLabel: '수정 요청 보내기' })) act('request_revision');
        } }, '학생에게 수정 요청'),
        h('button', { type: 'button', class: 'mini-btn green', disabled: l.status !== 'submitted', onclick: () => act('approve') }, '확인 완료 표시' + (nav && nav.next ? ' → 다음 학생' : '')),
        h('button', { type: 'button', class: 'mini-btn', onclick: () => act('comment') }, '의견만 저장'))),
    renderLetter(l, { placeholders: true, ariaLabel: `${r.student.name} 학생의 편지` }),
    reviewNav(nav, 'bottom'),
    memos.length ? h('details', { class: 'card memo-drawer' }, h('summary', null, `마음 떠올리기 메모 (${memos.length}개)`),
      h('div', { class: 'memo-list' }, memos.map((q) => h('div', null, h('b', null, q.title), l.reflection[q.key])))) : null,
    r.edits.length ? h('details', { class: 'card memo-drawer' }, h('summary', null, `선생님 수정 이력 (${r.edits.length}건)`),
      h('div', { style: { display: 'grid', gap: '8px', marginTop: '8px' } }, r.edits.map((e) => h('div', { class: 'edit-item' },
        h('strong', null, `${e.field} · ${formatKST(e.created_at)} · ${e.seen_at ? '학생 확인함' : '학생 미확인'}`),
        h('div', null, '전: ', h('del', null, e.before_text || '(빈칸)')), h('div', null, '후: ', h('ins', null, e.after_text || '(빈칸)')),
        e.note ? h('div', { class: 'help' }, `메모: ${e.note}`) : null)))) : null);
}

async function teacherEdit(r, rerender) {
  const l = r.letter;
  const inputs = {};
  const body = h('div', { style: { display: 'grid', gap: '10px', maxHeight: '55vh', overflowY: 'auto', paddingRight: '4px' } },
    h('p', { class: 'notice' }, '고친 내용은 학생 화면의 [선생님이 고친 부분]에 그대로 보여요. 꼭 필요한 부분만 고쳐 주세요.'),
    LETTER_FIELDS.map((f) => {
      const el = f.multiline ? h('textarea', { class: 'textarea', id: `te-${f.key}`, rows: '6', maxlength: String(f.max) }) : h('input', { class: 'input', id: `te-${f.key}`, maxlength: String(f.max) });
      el.value = l[f.key] || '';
      inputs[f.key] = el;
      return h('div', { class: 'field' }, h('label', { for: `te-${f.key}` }, f.label), el);
    }),
    h('div', { class: 'field' }, h('label', { for: 'te-note' }, '고친 이유 (학생에게 보여요)'), (inputs.__note = h('input', { class: 'input', id: 'te-note', maxlength: '300', placeholder: '예) 맞춤법을 고쳤어요.' }))));
  const ok = await confirmDialog({ title: `${r.student.name} 학생 편지 고치기`, okLabel: '저장', body });
  if (!ok) return;
  const patch = {};
  for (const f of LETTER_FIELDS) patch[f.key] = inputs[f.key].value;
  try {
    const res = await api('PATCH', `/api/teacher/letters/${l.id}`, { version: l.version, patch, note: inputs.__note.value });
    toast(res.changed ? `${res.changed}곳을 고쳤어요. 학생에게 이력이 보여요.` : '바뀐 내용이 없어요.');
    rerender();
  } catch (e) { toast(errMsg(e), { error: true }); }
}

// ------------------------------------------------------------ 배달 관리
async function deliveryView(rerender) {
  const d = state.detail;
  const when = h('input', { class: 'input', id: 'opens', type: 'datetime-local', step: '60' });
  when.value = toKSTInput(d.class.opens_at);
  const saveWhen = h('button', { type: 'button', class: 'mini-btn green', onclick: async () => {
    const ms = fromKSTInput(when.value);
    if (!ms) { toast('날짜와 시각을 확인해 주세요.', { error: true }); return; }
    if (!(await confirmDialog({ title: '공개 시각 바꾸기', message: `편지 공개 시각을\n${formatKST(ms)} (한국 시각)\n으로 바꿀까요? 학생과 보호자 화면의 카운트다운도 함께 바뀌어요.`, okLabel: '바꾸기' }))) return;
    try { await api('PATCH', `/api/teacher/classes/${d.class.id}`, { opens_at: ms }); toast('공개 시각을 바꿨어요.'); rerender(); } catch (e) { toast(errMsg(e), { error: true }); }
  } }, '공개 시각 저장');
  const resetWhen = h('button', { type: 'button', class: 'mini-btn', onclick: () => { when.value = toKSTInput(DEFAULT_OPENS_AT); } }, '기본값(12월 25일 0시)');

  const issue = async (body) => {
    try {
      const r = await api('POST', `/api/teacher/classes/${d.class.id}/parent-links`, body);
      if (!r.links.length) { toast('새로 발급할 학생이 없어요.'); return; }
      showLinkCards(r.links, d.class);
      rerender();
    } catch (e) { toast(errMsg(e), { error: true }); }
  };
  const revoke = async (s) => {
    if (!(await confirmDialog({ title: '링크 폐기', message: `${s.number}번 보호자 링크를 폐기할까요?\n지금 열려 있는 보호자 화면도 바로 막혀요.`, okLabel: '폐기' }))) return;
    try { await api('DELETE', `/api/teacher/letters/${s.letter_id}/parent-link`); toast('링크를 폐기했어요.'); rerender(); } catch (e) { toast(errMsg(e), { error: true }); }
  };

  return h('div', { style: { display: 'grid', gap: '18px' } },
    h('section', { class: 'card', 'aria-labelledby': 'op-t' },
      h('h1', { id: 'op-t', class: 'section-title' }, img('/assets/icons/calendar.png', '', { 'aria-hidden': 'true' }), '편지 공개 시각'),
      h('p', { class: 'help', style: { margin: '6px 0 10px' } }, '한국 시각 기준이에요. 공개 여부는 서버 시각으로 판단하므로 기기 시계를 바꿔도 미리 열 수 없어요. 제출된 편지가 열려요(수정 요청 중인 편지는 다시 제출해야 열려요).'),
      h('div', { class: 'form-row' }, h('div', { class: 'field' }, h('label', { for: 'opens' }, `현재: ${formatKST(d.class.opens_at)}`), when), saveWhen, resetWhen)),
    h('section', { class: 'card', 'aria-labelledby': 'pl-t' },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '8px' } },
        h('h2', { id: 'pl-t', class: 'section-title' }, img('/assets/icons/key.png', '', { 'aria-hidden': 'true' }), '보호자 입장 (가족 비밀번호 · QR 링크)'),
        h('div', { class: 'actions', style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h('button', { type: 'button', class: 'mini-btn green', onclick: () => printFamilyCards(d.class, d.students) }, '가족 안내 카드 인쇄'),
          h('button', { type: 'button', class: 'mini-btn', onclick: () => issue({ only_missing: true }) }, 'QR 링크 없는 학생 모두 발급'))),
      h('p', { class: 'help', style: { marginBottom: '6px' } }, `보호자는 [학급 코드 ${d.class.code} + 학생 번호 + 가족 비밀번호 4자리]로 들어올 수 있어요. 가족 비밀번호는 학생마다 자동으로 만들어지고, 연필(✏️)을 눌러 원하는 숫자로 정할 수 있어요. 5번 틀리면 15분 동안 잠겨요.`),
      h('p', { class: 'help', style: { marginBottom: '10px' } }, 'QR 링크는 찍기만 하면 바로 열리는 방법이에요(140비트 난수, 발급할 때 한 번만 보여요). QR 안내 카드에는 가족 비밀번호도 함께 적혀요.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
        h('caption', { class: 'sr-only' }, '보호자 링크 현황'),
        h('thead', null, h('tr', null, ['번호', '이름', '편지 상태', '가족 비밀번호', 'QR 링크', '열람', '답장', '관리'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, d.students.map((s) => h('tr', null,
          h('td', { class: 'num' }, s.number), h('td', null, s.name),
          h('td', null, statusChip(s.status, { hasContent: s.chars > 0 })),
          h('td', null, famPinCell(s, d.class, rerender)),
          h('td', null, s.active_links ? h('span', { class: 'chip chip-approved' }, `발급 ${fmtDate(s.link_created_at)}`) : h('span', { class: 'chip chip-empty' }, '없음')),
          h('td', null, s.parent_opened_at ? fmtDate(s.parent_opened_at) : '-'),
          h('td', null, s.has_reply ? '도착' : '-'),
          h('td', null, h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'mini-btn', onclick: () => issue({ letter_id: s.letter_id }) }, s.active_links ? 'QR 재발급' : 'QR 발급'),
            s.active_links ? h('button', { type: 'button', class: 'mini-btn red', onclick: () => revoke(s) }, '폐기') : null)))))))));
}

// ------------------------------------------------------------ 진행 상황
async function progressView() {
  const d = state.detail;
  const c = counts(d.students);
  const surveys = d.students.filter((s) => s.survey && s.survey.answers && s.survey.answers.length);
  const Q = SURVEYS.student.questions;
  const avg = Q.map((_, i) => surveys.length ? (surveys.reduce((a, s) => a + (s.survey.answers[i] || 0), 0) / surveys.length).toFixed(1) : '-');
  const comments = surveys.filter((s) => (s.survey.comment || '').trim());
  return h('div', { style: { display: 'grid', gap: '18px' } },
    h('section', { class: 'card' },
      h('h1', { class: 'section-title' }, img('/assets/icons/star.png', '', { 'aria-hidden': 'true' }), '학급 진행 상황'),
      h('div', { class: 'stat-grid', style: { marginTop: '12px' } },
        stat('시작 전', c.empty), stat('작성 중', c.draft), stat('제출(배달 예정)', c.submitted + c.approved), stat('수정 요청 중', c.revision),
        stat('부모님 열람', c.opened), stat('답장 도착', c.replied))),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, `학생 만족도 조사 (${surveys.length}명 응답)`),
      h('p', { class: 'help', style: { margin: '6px 0' } }, '편지 쓰기를 마치고 꾸미기로 넘어갈 때 학생에게 물어봐요. 5점 만점 평균이에요.'),
      h('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(3, 1fr)', margin: '10px 0' } }, Q.map((q, i) => h('div', { class: 'stat' }, h('b', null, avg[i]), h('span', null, q)))),
      comments.length ? h('ul', null, comments.map((s) => h('li', null, `${s.number}번: ${s.survey.comment}`))) : h('p', { class: 'help' }, '아직 남긴 말이 없어요.')),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, '선생님 만족도 조사'),
      h('p', { class: 'help', style: { margin: '6px 0' } }, state.me.feedback_done ? '응답해 주셔서 고맙습니다! 다시 고칠 수도 있어요.' : '학생 편지가 3통 이상 도착하면 자동으로 물어봐요. 지금 바로 응답할 수도 있어요.'),
      h('button', { type: 'button', class: 'mini-btn green', onclick: async () => {
        const ok = await surveyDialog('teacher', { existing: state.me.feedback, save: (answers, comment) => api('POST', '/api/teacher/feedback', { answers, comment }) });
        if (ok) { state.me = await api('GET', '/api/teacher/me'); }
      } }, state.me.feedback_done ? '내 응답 고치기' : '만족도 조사 응답하기')));
}

// ------------------------------------------------------------ 설정·백업
function passwordCard() {
  const cur = h('input', { class: 'input', id: 'pw-cur', type: 'password', autocomplete: 'current-password' });
  const n1 = h('input', { class: 'input', id: 'pw-new', type: 'password', autocomplete: 'new-password' });
  const n2 = h('input', { class: 'input', id: 'pw-new2', type: 'password', autocomplete: 'new-password' });
  const err = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const save = h('button', { type: 'submit', class: 'mini-btn green' }, '비밀번호 바꾸기');
  const form = h('form', { class: 'card', 'aria-labelledby': 'pw-t' },
    h('h2', { id: 'pw-t', class: 'section-title' }, h('span', { 'aria-hidden': 'true', style: { fontSize: '24px' } }, '🔑'), '선생님 비밀번호 바꾸기'),
    h('p', { class: 'help', style: { margin: '4px 0 8px' } }, '임시 비밀번호를 받으셨다면 여기서 원하시는 비밀번호로 바꿔 주세요. 한 선생님 계정의 모든 학급에 함께 적용돼요.'),
    h('div', { class: 'form-row' },
      h('div', { class: 'field' }, h('label', { for: 'pw-cur' }, '지금 비밀번호 (임시 비밀번호)'), cur),
      h('div', { class: 'field' }, h('label', { for: 'pw-new' }, '새 비밀번호 ', h('small', null, '(4자리 이상)')), n1),
      h('div', { class: 'field' }, h('label', { for: 'pw-new2' }, '새 비밀번호 한 번 더'), n2)),
    err, save);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true;
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!cur.value) return fail('지금 비밀번호를 넣어 주세요.');
    if (n1.value.length < 4) return fail('새 비밀번호는 4자리 이상으로 정해 주세요.');
    if (n1.value !== n2.value) return fail('새 비밀번호가 서로 달라요. 다시 확인해 주세요.');
    save.disabled = true;
    try { await api('POST', '/api/teacher/password', { current: cur.value, password: n1.value, password2: n2.value }); cur.value = n1.value = n2.value = ''; toast('비밀번호를 바꿨어요. 다음부터 새 비밀번호로 들어와 주세요.'); }
    catch (e2) { fail(errMsg(e2)); }
    finally { save.disabled = false; }
  });
  return form;
}

async function settingsView(rerender) {
  const d = state.detail;
  const confirmCode = h('input', { class: 'input', id: 'del-code', maxlength: '12', autocapitalize: 'characters', placeholder: d.class.code });
  const pName = h('input', { class: 'input', id: 'p-name', maxlength: '30' }); pName.value = state.me.teacher.display_name;
  const pSchool = schoolPicker(state.me.teacher.school ? { name: state.me.teacher.school, region: state.me.teacher.region, region_name: state.me.teacher.region_name } : null, 'ps');
  return h('div', { style: { display: 'grid', gap: '18px' } },
    h('section', { class: 'card' },
      h('h1', { class: 'section-title' }, img('/assets/icons/settings.png', '', { 'aria-hidden': 'true' }), '선생님 정보'),
      h('div', { class: 'form-row', style: { marginTop: '8px' } },
        h('div', { class: 'field' }, h('label', { for: 'p-name' }, '선생님 이름'), pName),
        h('div', { class: 'field', style: { flex: '1 1 100%' } }, h('span', { class: 'tl-label' }, '학교 ', h('small', null, '(운영 통계용, 학생·보호자에게 안 보여요)')), pSchool.el),
        h('button', { type: 'button', class: 'mini-btn green', onclick: async () => {
          try { const sc = pSchool.get(); await api('PATCH', '/api/teacher/me', { display_name: pName.value, ...(sc ? { school: sc } : {}) }); state.me = await api('GET', '/api/teacher/me'); toast('선생님 정보를 저장했어요.'); rerender(); }
          catch (e) { toast(errMsg(e), { error: true }); }
        } }, '저장'))),
    passwordCard(),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, img('/assets/icons/settings.png', '', { 'aria-hidden': 'true' }), '데이터 백업'),
      h('p', { style: { margin: '8px 0' } }, '학급 명단, 편지, 마음 메모, 선생님 수정 이력, 소감을 JSON 파일로 내려받아요. PIN·보호자 링크·답장 본문은 보안을 위해 포함되지 않아요.'),
      h('button', { type: 'button', class: 'mini-btn green', onclick: async () => {
        try {
          const data = await api('GET', `/api/teacher/classes/${d.class.id}/export`);
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: `santa-post-office-${d.class.code}-${new Date().toISOString().slice(0, 10)}.json` });
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          toast('백업 파일을 내려받았어요.');
        } catch (e) { toast(errMsg(e), { error: true }); }
      } }, '백업 파일 내려받기 (JSON)')),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, '보관 기간 안내'),
      h('ul', null,
        h('li', null, '편지와 답장은 수업 목적(크리스마스 편지 배달)을 위해서만 보관해요.'),
        h('li', null, '권장: 2027년 1월 말까지 보호자가 편지를 저장할 수 있게 둔 뒤, 백업하고 학급을 삭제하세요.'),
        h('li', null, '학급을 삭제하면 학생·편지·링크·답장·기록이 서버에서 바로 지워지고 되돌릴 수 없어요.'),
        h('li', null, '학생 한 명만 지우려면 [학생 관리]에서 삭제하세요.'))),
    h('section', { class: 'card', style: { borderColor: '#F1A79C' } },
      h('h2', { class: 'section-title' }, '학급 전체 삭제'),
      h('div', { class: 'form-row', style: { marginTop: '8px' } },
        h('div', { class: 'field' }, h('label', { for: 'del-code' }, `확인을 위해 학급 코드(${d.class.code})를 입력하세요`), confirmCode),
        h('button', { type: 'button', class: 'mini-btn red', onclick: async () => {
          if (!(await confirmDialog({ title: '정말 삭제할까요?', message: `${d.class.name}의 모든 자료가 지워져요.`, okLabel: '삭제' }))) return;
          try {
            await api('POST', `/api/teacher/classes/${d.class.id}/delete`, { confirm_code: confirmCode.value });
            toast('학급을 삭제했어요.');
            state.classId = null; state.view = 'home';
            go('/teacher', { replace: true });
          } catch (e) { toast(errMsg(e), { error: true }); }
        } }, '학급 삭제'))));
}
