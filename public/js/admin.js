// 전체 관리자 화면 (/admin) — 서비스 운영자만 (ADMIN_PASSWORD)
// 학교·학급 정보와 학생·학부모·교사 만족도 조사 결과를 한눈에 봅니다. 학생 이름·편지 본문은 보여 주지 않아요.
import { h, img, toast, errMsg, formatKST, confirmDialog } from './ui.js';
import { api } from './api.js';
import { go, link } from './router.js';
import { sceneInterior } from './layout.js';
import { SURVEY_SCALE } from './shared.js';

const ROLE_LABEL = { student: '학생', parent: '학부모', teacher: '교사' };
let tab = 'summary';

function loginView(errText) {
  const pw = h('input', { class: 'input', id: 'a-pw', type: 'password', autocomplete: 'current-password' });
  const err = h('div', { class: 'error-box', role: 'alert', hidden: !errText }, errText || '');
  const form = h('form', { class: 'inner', style: { display: 'grid', gap: '14px' } },
    h('h1', { class: 'title-md', style: { textAlign: 'center' } }, '전체 관리자'),
    h('p', { class: 'help', style: { textAlign: 'center' } }, '서비스 운영자만 들어올 수 있어요. 학교·학급 현황과 만족도 조사 결과를 볼 수 있어요.'),
    h('div', { class: 'field' }, h('label', { for: 'a-pw' }, '관리자 비밀번호'), pw),
    err,
    h('button', { type: 'submit', class: 'btn btn-lg btn-block' }, img('/assets/icons/key.png', '', { 'aria-hidden': 'true' }), h('span', null, '관리자 화면 열기')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true;
    try { await api('POST', '/api/admin/login', { password: pw.value }); pw.value = ''; go('/admin', { replace: true }); }
    catch (e2) { err.textContent = errMsg(e2); err.hidden = false; }
  });
  return sceneInterior(h('main', { id: 'main', class: 'page page-narrow', style: { paddingTop: '80px' } },
    h('div', { class: 'topbar' }, link('/', { class: 'link-btn' }, '‹ 처음으로')),
    h('div', { class: 'wood-frame' }, form)));
}

const stat = (label, n) => h('div', { class: 'stat' }, h('b', null, String(n)), h('span', null, label));
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');

function csvDownload(name, rows) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function summaryView(d) {
  const s = d.summary;
  const fb = d.feedback;
  return h('div', { style: { display: 'grid', gap: '16px' } },
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, '전체 현황'),
      h('div', { class: 'stat-grid', style: { marginTop: '10px' } },
        stat('학교', s.schools), stat('선생님', s.teachers), stat('학급', s.classes), stat('학생', s.students),
        stat(`편지 제출 (${pct(s.submitted, s.students)})`, s.submitted), stat(`부모님 열람 (${pct(s.opened, s.students)})`, s.opened), stat(`답장 (${pct(s.replies, s.students)})`, s.replies))),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, '만족도 조사 요약 (5점 만점)'),
      h('div', { class: 'adm-fb-sum' }, ['student', 'parent', 'teacher'].map((r) => {
        const f = fb[r];
        const overall = f.count ? (f.avg.reduce((a, b) => a + b, 0) / f.avg.length).toFixed(2) : '-';
        return h('button', { type: 'button', class: 'adm-fb-card', onclick: () => { tab = r; go('/admin', { replace: true }); } },
          h('b', null, ROLE_LABEL[r]), h('span', { class: 'big' }, overall), h('span', null, `응답 ${f.count}건`));
      }))));
}

// 선생님이 비밀번호를 잊었을 때: 임시 비밀번호를 만들어 한 번만 보여 줍니다.
async function resetTeacherPw(c) {
  const ok = await confirmDialog({ title: '임시 비밀번호 발급',
    message: `${c.school || '(학교 미입력)'} · ${c.name} (학급 코드 ${c.code})\n\n이 선생님의 비밀번호를 새 임시 비밀번호로 바꿀까요?\n예전 비밀번호는 더 이상 쓸 수 없고, 열려 있던 관리실도 로그아웃돼요.\n(학급·학생·편지 기록은 그대로예요)`,
    okLabel: '임시 비밀번호 만들기' });
  if (!ok) return;
  let r;
  try { r = await api('POST', `/api/admin/teachers/${c.teacher_id}/reset-password`); } catch (e) { toast(errMsg(e), { error: true }); return; }
  const msg = `안녕하세요, 치타민입니다! 산타 우체국 관리실 임시 비밀번호를 보내 드려요.\n\n· 학급 코드: ${c.code}\n· 임시 비밀번호: ${r.temp_password}\n\n[선생님 관리실 → 내 학급 관리]에서 위 두 가지로 들어오신 뒤, [설정·백업 → 비밀번호 바꾸기]에서 원하시는 비밀번호로 바꿔 주세요. 🎄`;
  const box = h('textarea', { class: 'textarea', rows: '8', readonly: true, style: { fontSize: '15px' } }); box.value = msg;
  confirmDialog({ title: '임시 비밀번호를 만들었어요', okLabel: '닫기', cancelLabel: '',
    body: h('div', { style: { display: 'grid', gap: '10px' } },
      h('p', null, '임시 비밀번호: ', h('strong', { style: { fontSize: '26px', letterSpacing: '.08em', fontFamily: 'ui-monospace, Consolas, monospace' } }, r.temp_password)),
      h('p', { class: 'notice' }, '이 창을 닫으면 다시 볼 수 없어요. 아래 안내 문구를 복사해서 선생님께 쪽지·DM으로 보내 주세요.'),
      box,
      h('button', { type: 'button', class: 'mini-btn green', onclick: () => navigator.clipboard.writeText(msg).then(() => toast('안내 문구를 복사했어요.'), () => { box.select(); toast('복사하지 못했어요. 직접 선택해서 복사해 주세요.', { error: true }); }) }, '안내 문구 복사')) });
}

function classesView(d) {
  const rows = d.classes;
  const exportBtn = h('button', { type: 'button', class: 'mini-btn green', onclick: () => csvDownload(`산타우체국_학교학급_${new Date().toISOString().slice(0, 10)}.csv`, [
    ['지역', '학교', '선생님', '아이디', '학급', '학급 코드', '학생 수', '작성 시작', '제출', '수정 요청 중', '부모님 열람', '답장', '학생 설문', '학부모 설문', '공개 시각', '학급 만든 날'],
    ...rows.map((c) => [c.region_name, c.school || '(미입력)', c.teacher_name, c.teacher_username, c.name, c.code, c.students, c.started, c.submitted, c.revision, c.opened, c.replies, c.fb_student, c.fb_parent, formatKST(c.opens_at), formatKST(c.created_at)]),
  ]) }, 'CSV 내려받기');
  return h('div', { style: { display: 'grid', gap: '16px' } },
    h('section', { class: 'card' },
      h('div', { class: 'adm-head' }, h('h2', { class: 'section-title' }, `학교·학급 정보 (${rows.length}개 학급)`), exportBtn),
      h('p', { class: 'help', style: { margin: '6px 0 10px' } }, '학생 이름과 편지 내용은 이 화면에 나오지 않아요. 학교 이름은 선생님이 가입·설정에서 입력한 값이에요. 선생님이 비밀번호를 잊으셨다면 학급 코드로 찾아 [임시 비밀번호]를 눌러 주세요.'),
      rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
        h('caption', { class: 'sr-only' }, '학교·학급 정보'),
        h('thead', null, h('tr', null, ['지역', '학교', '선생님', '학급', '코드', '학생', '제출', '수정 요청', '열람', '답장', '학생 설문', '학부모 설문', '만든 날', '비밀번호'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, rows.map((c) => h('tr', null,
          h('td', null, c.region_name || '-'), h('td', null, c.school || h('span', { class: 'help' }, '(미입력)')), h('td', null, c.teacher_username.startsWith('c_') ? '학급 코드 로그인' : `${c.teacher_name} (${c.teacher_username})`), h('td', null, c.name), h('td', null, h('code', null, c.code)),
          h('td', { class: 'num' }, c.students), h('td', { class: 'num' }, `${c.submitted} (${pct(c.submitted, c.students)})`), h('td', { class: 'num' }, c.revision),
          h('td', { class: 'num' }, c.opened), h('td', { class: 'num' }, c.replies), h('td', { class: 'num' }, c.fb_student), h('td', { class: 'num' }, c.fb_parent),
          h('td', null, formatKST(c.created_at, { withTime: false })),
          h('td', null, h('button', { type: 'button', class: 'mini-btn', onclick: () => resetTeacherPw(c), 'aria-label': `${c.name}(${c.code}) 선생님 임시 비밀번호 발급` }, '임시 비밀번호')))))))
        : h('p', { class: 'notice' }, '아직 만들어진 학급이 없어요.')),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, `선생님 (${d.teachers.length}명)`),
      h('div', { class: 'table-wrap', style: { marginTop: '8px' } }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ['지역', '학교', '선생님', '아이디', '학급 수', '가입일'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, d.teachers.map((t) => h('tr', null, h('td', null, t.region_name || '-'), h('td', null, t.school || '(미입력)'), h('td', null, t.display_name), h('td', null, t.username), h('td', { class: 'num' }, t.classes), h('td', null, formatKST(t.created_at, { withTime: false })))))))));
}

function feedbackView(d, role) {
  const f = d.feedback[role];
  const bars = f.questions.map((q, i) => {
    const total = f.dist[i].reduce((a, b) => a + b, 0) || 1;
    return h('div', { class: 'adm-q' },
      h('div', { class: 'adm-q-head' }, h('b', null, `${i + 1}. ${q}`), h('span', { class: 'adm-avg' }, f.avg[i] === null ? '-' : `평균 ${f.avg[i]}점`)),
      h('div', { class: 'adm-bars' }, SURVEY_SCALE.map((o) => {
        const n = f.dist[i][o.v - 1];
        return h('div', { class: 'adm-bar' }, h('span', { class: 'lab' }, `${o.face} ${o.label}`),
          h('span', { class: 'track' }, h('span', { class: 'fill', style: { width: `${(n / total) * 100}%` } })), h('span', { class: 'n' }, `${n}`));
      })));
  });
  const comments = f.responses.filter((r) => (r.comment || '').trim());
  const exportBtn = h('button', { type: 'button', class: 'mini-btn green', onclick: () => csvDownload(`산타우체국_${ROLE_LABEL[role]}만족도_${new Date().toISOString().slice(0, 10)}.csv`, [
    ['학교', '학급', ...(role === 'teacher' ? ['선생님'] : []), ...f.questions, '의견', '응답 시각'],
    ...f.responses.map((r) => [r.school || '(미입력)', r.class_name, ...(role === 'teacher' ? [r.teacher_name] : []), ...r.answers, r.comment, formatKST(r.at)]),
  ]) }, 'CSV 내려받기');
  return h('div', { style: { display: 'grid', gap: '16px' } },
    h('section', { class: 'card' },
      h('div', { class: 'adm-head' }, h('h2', { class: 'section-title' }, `${ROLE_LABEL[role]} 만족도 조사 (${f.count}건)`), exportBtn),
      h('p', { class: 'help', style: { margin: '6px 0 10px' } }, {
        student: '편지 쓰기를 마치고 꾸미기로 넘어갈 때 묻는 조사예요. 학생 이름은 모아 보여 주지 않아요.',
        parent: '편지를 읽은 뒤 답장·저장 등 다음 행동을 하려 할 때 묻는 조사예요. 가정마다 1건이에요.',
        teacher: '학급에 학생 편지가 3통 이상 제출되면 묻는 조사예요.' }[role]),
      f.count ? h('div', { class: 'adm-qs' }, bars) : h('p', { class: 'notice' }, '아직 응답이 없어요.')),
    h('section', { class: 'card' },
      h('h2', { class: 'section-title' }, `남긴 의견 (${comments.length}건)`),
      comments.length ? h('ul', { class: 'adm-comments' }, comments.map((r) => h('li', null,
        h('p', null, r.comment),
        h('span', { class: 'help' }, [r.school || '(학교 미입력)', r.class_name, role === 'teacher' ? `${r.teacher_name} 선생님` : '', formatKST(r.at)].filter(Boolean).join(' · ')))))
        : h('p', { class: 'help' }, '아직 남긴 의견이 없어요.')));
}

export async function page() {
  let d;
  try { d = await api('GET', '/api/admin/overview'); }
  catch (e) {
    if (e.status === 401) return loginView();
    if (e.status === 503) return loginView(errMsg(e));
    throw e;
  }
  const TABS = [['summary', '전체 현황'], ['classes', '학교·학급 정보'], ['student', '학생 만족도'], ['parent', '학부모 만족도'], ['teacher', '교사 만족도']];
  const nav = h('nav', { class: 'adm-tabs', 'aria-label': '관리자 메뉴' }, TABS.map(([id, label]) =>
    h('button', { type: 'button', 'aria-current': String(tab === id), onclick: () => { tab = id; go('/admin', { replace: true }); } }, label)));
  const body = tab === 'summary' ? summaryView(d) : tab === 'classes' ? classesView(d) : feedbackView(d, tab);
  return sceneInterior(h('main', { id: 'main', class: 'page adm', style: { paddingTop: '28px' } },
    h('div', { class: 'adm-top' },
      h('h1', { class: 'title-md', style: { color: '#FFF3D6' } }, '산타 우체국 · 전체 관리자'),
      h('div', { style: { display: 'flex', gap: '8px' } },
        h('button', { type: 'button', class: 'mini-btn', onclick: () => go('/admin', { replace: true }) }, '새로고침'),
        h('button', { type: 'button', class: 'mini-btn', onclick: async () => { await api('POST', '/api/admin/logout').catch(() => {}); toast('로그아웃했어요.'); go('/', { replace: true }); } }, '로그아웃'))),
    h('p', { class: 'help', style: { color: '#FFE9C4', margin: '0 0 10px' } }, `기준 시각: ${formatKST(d.server_now)}`),
    nav, body));
}
