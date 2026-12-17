// 학생 화면: 홈 / 마음 떠올리기 / 편지 쓰기 / 꾸미기 / 보내기 / 나의 산타 우체통
import { h, img, deco, btn, toast, errMsg, confirmDialog, countdown, renderLetter, renderEnvelope, stickerEl, AutoSaver, statusChip, todayKST, formatKST, surveyDialog, zoomButton } from './ui.js';
import { api, serverNow, sleep } from './api.js';
import { go, link, render } from './router.js';
import { sceneInterior } from './layout.js';
import { LETTER_FIELDS, REFLECTION_QUESTIONS, REFLECTION_MAX, PAPERS, ENVELOPES, STAMPS, STICKERS, MAX_STICKERS, STICKER_MIN, STICKER_MAX, TEXT_AREA, DEFAULT_STYLE, normalizeStyle } from './shared.js';

const loadMe = () => api('GET', '/api/student/me');
const editable = (l) => l.status === 'draft' || l.status === 'revision';
const filledCount = (l) => LETTER_FIELDS.filter((f) => f.required && (l[f.key] || '').trim()).length;
const requiredCount = LETTER_FIELDS.filter((f) => f.required).length;

const STEPS = [
  { path: '/student/reflection', label: '마음 떠올리기', icon: '/assets/icons/heart.png' },
  { path: '/student/write', label: '편지 쓰기', icon: '/assets/icons/letter.png' },
  { path: '/student/decorate', label: '편지 꾸미기', icon: '/assets/icons/palette.png' },
  { path: '/student/send', label: '편지 보내기', icon: '/assets/icons/mailbox.png' },
];

async function logout() {
  try { await api('POST', '/api/logout', { role: 'student' }); } catch { /* */ }
  go('/', { replace: true });
}

function shell({ me, title, icon, current, saveEl, children }) {
  return sceneInterior(
    h('a', { class: 'skip-link', href: '#main' }, '본문으로 바로가기'),
    h('main', { id: 'main', class: 'page' },
      h('div', { class: 'work-header' },
        h('div', { class: 'topbar-left' },
          link('/student', { class: 'link-btn' }, img('/assets/icons/mailbox.png', '', { 'aria-hidden': 'true' }), '우체국 홈'),
          saveEl || null),
        h('div', { class: 'topbar-right' },
          h('span', { class: 'link-btn', style: { cursor: 'default' } }, `${me.student.number}번 ${me.student.name}`),
          h('button', { type: 'button', class: 'link-btn', onclick: logout }, '나가기'))),
      current ? h('nav', { 'aria-label': '편지 쓰기 단계' }, h('ol', { class: 'steps-nav' },
        STEPS.map((s, i) => h('li', null, link(s.path, { 'aria-current': s.path === current ? 'page' : null }, h('span', { class: 'n', 'aria-hidden': 'true' }, i + 1), s.label))))) : null,
      h('div', { class: 'wood-frame', style: { marginTop: '16px' } },
        h('div', { class: 'inner' },
          h('div', { class: 'work-title', style: { marginBottom: '14px' } }, icon ? img(icon, '', { 'aria-hidden': 'true' }) : null, h('h1', null, title)),
          children))));
}

function lockedBanner(me, onChange) {
  const l = me.letter;
  const msg = '우체통에 넣은 편지예요. 크리스마스에 부모님께 배달돼요. 고치고 싶으면 [다시 고치기]를 눌러요.';
  return h('div', { class: 'banner banner-green', role: 'status' },
    h('span', null, msg),
    h('button', { type: 'button', class: 'mini-btn', onclick: () => unsubmit(me, onChange) }, '다시 고치기'));
}

async function unsubmit(me, onChange) {
  const ok = await confirmDialog({
    title: '편지를 다시 고칠까요?',
    message: '우체통에서 편지를 꺼내 고칠 수 있어요.\n다 고친 뒤에는 꼭 [편지 보내기]를 다시 눌러야 크리스마스에 배달돼요.',
    okLabel: '다시 고치기',
  });
  if (!ok) return;
  try {
    await api('POST', '/api/student/letter/unsubmit');
    toast('편지를 꺼냈어요. 마음껏 고쳐 보세요!');
    onChange ? onChange() : go('/student/write');
  } catch (e) { toast(errMsg(e), { error: true }); }
}

function feedbackBanner(me) {
  const l = me.letter;
  const nodes = [];
  if (l.status === 'revision' && l.teacher_feedback) {
    nodes.push(h('div', { class: 'banner banner-red', role: 'status' },
      h('div', null, h('strong', null, '선생님의 다시 쓰기 도움말: '), h('span', { style: { whiteSpace: 'pre-wrap' } }, l.teacher_feedback))));
  } else if (l.teacher_feedback) {
    nodes.push(h('div', { class: 'banner', role: 'status' }, h('div', null, h('strong', null, '선생님의 한마디: '), h('span', { style: { whiteSpace: 'pre-wrap' } }, l.teacher_feedback))));
  }
  const unseen = me.edits.filter((e) => !e.seen_at);
  if (unseen.length) {
    nodes.push(h('div', { class: 'banner', role: 'status' },
      h('span', null, `선생님이 편지의 ${unseen.length}곳을 고쳐 주었어요.`),
      link('/student/mailbox', { class: 'mini-btn' }, '고친 곳 보기')));
  }
  return nodes;
}

// ------------------------------------------------------------ 홈 (어린이 산타의 우체국)
function kstParts(ms) {
  const d = new Date(ms + 9 * 3600e3);
  return { m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: String(d.getUTCHours()).padStart(2, '0'), mi: String(d.getUTCMinutes()).padStart(2, '0') };
}
function showHelp() {
  confirmDialog({ title: '어린이 산타 도움말', okLabel: '알겠어요', cancelLabel: '닫기', body: h('ol', { style: { lineHeight: '1.9', paddingLeft: '1.4em', margin: 0 } },
    h('li', null, '마음 떠올리기: 고마웠던 일, 행복했던 순간을 메모해요.'),
    h('li', null, '편지 쓰기: 받는 사람부터 추신까지 7칸을 채워요. 쓰는 대로 저장돼요.'),
    h('li', null, '편지 꾸미기: 편지지, 봉투, 우표, 스티커를 골라요.'),
    h('li', null, '편지 보내기: 점검표를 확인하고 산타 우체통에 넣어요.'),
    h('li', null, '나의 산타 우체통: 배달 상태와 답장을 확인해요.')) });
}
function toggleMusic(btn) {
  const env = [...document.querySelectorAll('.env-controls button')].find((b) => b.textContent.includes('오르골'));
  if (!env) return;
  env.click();
  const on = env.getAttribute('aria-pressed') === 'true';
  btn.setAttribute('aria-pressed', String(on));
  btn.querySelector('span').textContent = on ? '음악 끄기' : '음악';
}

export async function home() {
  const me = await loadMe();
  const l = me.letter;
  const refl = Object.values(l.reflection).filter((v) => v.trim()).length;
  const filled = filledCount(l);
  const decorated = l.style.stickers.length > 0 || l.style.paper !== 'christmas' || l.style.envelope !== 'red' || l.style.stamp !== 'tree';
  const sent = l.status === 'submitted' || l.status === 'approved';
  const opened = serverNow() >= me.class.opens_at;
  const t = kstParts(me.class.opens_at);

  const chip = (cls, text) => h('span', { class: `chip sh-chip ${cls}` }, text);
  const card = (path, src, label, chipEl) => link(path, { class: 'sh-card', 'aria-label': label }, img(src, '', { draggable: 'false' }), chipEl);
  const cards = h('nav', { class: 'sh-cards', 'aria-label': '편지 쓰기 단계' },
    card('/student/reflection', '/assets/ui2/card_reflect.webp', '1단계 마음 떠올리기', refl ? chip('chip-approved', `메모 ${refl}개`) : chip('chip-empty', '시작 전')),
    card('/student/write', '/assets/ui2/card_write.webp', '2단계 편지 쓰기', filled === requiredCount ? chip('chip-approved', '다 썼어요') : filled ? chip('chip-draft', `${filled} / ${requiredCount} 칸`) : chip('chip-empty', '시작 전')),
    card('/student/decorate', '/assets/ui2/card_decorate.webp', '3단계 편지 꾸미기', decorated ? chip('chip-approved', '꾸미는 중') : chip('chip-empty', '시작 전')),
    card('/student/send', '/assets/ui2/card_send.webp', '4단계 편지 보내기', sent ? chip('chip-approved', '보냈어요') : l.status === 'revision' ? chip('chip-revision', '고쳐서 다시') : chip('chip-empty', '보내기 전')),
    link('/student/mailbox', { class: 'sh-card sh-card-made', 'aria-label': '나의 산타 우체통' },
      h('span', { class: 'sh-made' },
        h('span', { class: 'sh-made-snow', 'aria-hidden': 'true' }),
        img('/assets/ui2/mailbox2.webp', '', { class: 'sh-made-icon' }),
        h('strong', null, '나의 산타 우체통'),
        h('span', { class: 'sh-made-sub' }, '배달 상태와 답장을', h('br'), '확인해요!')),
      me.reply_arrived ? chip('chip-approved', '답장 도착!') : sent ? chip('chip-submitted', '보관 중') : chip('chip-empty', '기다리기')));

  const steps = [
    { label: '편지 작성하기', icon: '/assets/icons/letter.png', done: filled === requiredCount, text: filled === requiredCount ? '완료' : `${filled}/${requiredCount}칸` },
    { label: '편지 보내기', icon: '/assets/icons/mailbox.png', done: sent, text: sent ? '완료' : l.status === 'revision' ? '다시 고쳐요' : '아직' },
    { label: '산타 우체국 보관 중', icon: '/assets/icons/snowflake.png', done: sent, text: sent ? '안전하게 보관!' : l.status === 'revision' ? '고쳐서 다시 보내요' : '보내면 시작' },
    { label: '부모님 편지 열람', icon: '/assets/icons/lock.png', done: l.parent_opened, text: l.parent_opened ? '열어 보셨어요!' : `${t.m}월 ${t.d}일 ${t.h}시부터!` },
    { label: '부모님 답장', icon: '/assets/icons/gift.png', done: me.reply_arrived, text: me.reply_arrived ? '도착했어요!' : opened ? '아직 도착하지 않았어요.' : '크리스마스에 확인해요' },
  ];
  const nowIdx = steps.findIndex((x) => !x.done);
  const status = h('section', { class: 'sh-panel sh-status', 'aria-labelledby': 'sh-st' },
    h('h2', { id: 'sh-st', class: 'sh-panel-title' }, '나의 편지 상태'),
    h('ul', null, steps.map((x, i) => h('li', { class: x.done ? 'done' : '' },
      img(x.done ? '/assets/icons/check.png' : x.icon, '', { 'aria-hidden': 'true' }),
      h('span', { class: 'lab' }, x.label),
      i === nowIdx ? h('span', { class: 'now' }, '지금 여기!') : h('span', { class: x.done ? 'ok' : 'wait' }, x.text)))));

  const musicBtn = h('button', { type: 'button', class: 'sh-top-btn', 'aria-pressed': 'false' }, img('/assets/decorations/bells.png', '', { 'aria-hidden': 'true' }), h('span', null, '음악'));
  musicBtn.addEventListener('click', () => toggleMusic(musicBtn));

  return h('main', { id: 'main', class: 'sh' },
    h('header', { class: 'sh-head' },
      link('/student', { class: 'sh-logo', 'aria-label': '우리 반 비밀 산타 우체국 홈' }, img('/assets/ui2/title_sign.webp', '')),
      h('h1', { class: 'sh-sign' }, img('/assets/ui2/sign_kid.webp', '어린이 산타의 우체국')),
      h('div', { class: 'sh-top' },
        musicBtn,
        h('button', { type: 'button', class: 'sh-top-btn', onclick: showHelp }, h('span', null, '? 도움말')),
        h('button', { type: 'button', class: 'sh-top-btn', onclick: logout }, h('span', null, '로그아웃')))),
    h('div', { class: 'sh-greet' },
      img('/assets/ui2/reindeer_peek.webp', '', { class: 'sh-peek sh-peek-l', 'aria-hidden': 'true' }),
      h('div', { class: 'sh-greet-panel' },
        h('p', { class: 'sh-hello' }, `안녕! ${me.class.name.replace(/\s*\(예시\)/, '')} ${me.student.name} 어린이 산타!`, img('/assets/icons/heart.png', '', { 'aria-hidden': 'true' })),
        h('p', { class: 'sh-sub' }, '올해도 소중한 사람에게 마음을 전하는 특별한 편지를 함께 써 볼까요?')),
      img('/assets/ui2/santa_peek.webp', '', { class: 'sh-peek sh-peek-r', 'aria-hidden': 'true' })),
    h('div', { class: 'sh-banners' }, feedbackBanner(me)),
    cards,
    h('div', { class: 'sh-bottom' },
      img('/assets/ui2/girl2.webp', '', { class: 'sh-girl', 'aria-hidden': 'true' }),
      h('section', { class: 'sh-panel sh-count', 'aria-labelledby': 'sh-cd' },
        h('h2', { id: 'sh-cd', class: 'sh-ribbon' }, img('/assets/icons/gift.png', '', { 'aria-hidden': 'true' }), opened ? '메리 크리스마스!' : '크리스마스까지 남은 시간'),
        opened ? h('p', { class: 'sh-merry' }, '편지가 배달되었어요. 나의 산타 우체통을 확인해 보세요!') : countdown(me.class.opens_at, { label: '크리스마스까지 남은 시간' })),
      status),
    h('p', { class: 'sh-foot' }, img('/assets/icons/star.png', '', { 'aria-hidden': 'true' }),
      `${t.m}월 ${t.d}일 ${t.h}시 ${t.mi}분에 소중한 분께 편지가 도착해요!`, img('/assets/icons/star.png', '', { 'aria-hidden': 'true' })));
}

// ------------------------------------------------------------ 공용: 그림 버튼 왼쪽 메뉴
const NAV_IMG = [
  ['/student', '/assets/ui2/nav_home.webp', '산타 우체국 홈'],
  ['/student/reflection', '/assets/write/nav_reflection.png', '마음 떠올리기'],
  ['/student/write', '/assets/ui2/nav_write.webp', '편지 쓰기'],
  ['/student/decorate', '/assets/ui2/nav_decorate.webp', '편지 꾸미기'],
  ['/student/send', '/assets/ui2/nav_send.webp', '편지 보내기'],
  ['/student/mailbox', '/assets/ui2/nav_mailbox.webp', '나의 우체통'],
];
export function pictureNav(current) {
  return h('nav', { class: 'pn', 'aria-label': '어린이 산타 메뉴' },
    NAV_IMG.map(([path, src, label]) => link(path, { class: `pn-item ${path === current ? 'on' : ''}`, 'aria-current': path === current ? 'page' : null, 'aria-label': label },
      img(src, '', { draggable: 'false' }))));
}

// ------------------------------------------------------------ 마음 떠올리기
const Q_IMG = { thanks: 'q_thanks', happy: 'q_happy', sorry: 'q_sorry', together: 'q_together', message: 'q_message' };

export async function reflection() {
  const me = await loadMe();
  const saveEl = h('span', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
  const values = { ...me.letter.reflection };
  const saver = new AutoSaver({ version: me.letter.version, statusEl: saveEl, onConflict: conflictHandler });

  const cards = REFLECTION_QUESTIONS.map((q) => {
    const id = `refl-${q.key}`;
    const ta = h('textarea', { class: 'rf-input', id, maxlength: String(REFLECTION_MAX), placeholder: `${q.hint}\n여기에 써 보세요.` });
    ta.value = values[q.key] || '';
    const counter = h('span', { class: 'rf-count', 'aria-hidden': 'true' }, `${ta.value.length}/${REFLECTION_MAX}`);
    saver.bindInput(ta);
    ta.addEventListener('input', () => {
      values[q.key] = ta.value;
      counter.textContent = `${ta.value.length}/${REFLECTION_MAX}`;
      saver.set('reflection', { ...values });
    });
    return h('section', { class: `rf-card ${ta.value.trim() ? 'filled' : ''}` },
      img(`/assets/ui2/${Q_IMG[q.key]}.webp`, '', { class: 'rf-card-bg', draggable: 'false' }),
      h('label', { for: id, class: 'sr-only' }, `${q.title} — ${q.hint}`),
      ta, counter, zoomButton(ta, { title: q.title, hint: q.hint, cls: 'rf-zoom' }));
  });

  const go2 = async (path) => { await saver.flush(); go(path); };
  const node = h('main', { id: 'main', class: 'rf' },
    h('header', { class: 'rf-head' },
      link('/student', { class: 'rf-logo', 'aria-label': '산타 우체국 홈' }, img('/assets/ui2/logo_post.webp', '')),
      h('h1', { class: 'rf-title' }, img('/assets/ui2/title_reflect.webp', '마음 떠올리기')),
      h('div', { class: 'rf-guide' },
        h('p', { class: 'rf-bubble' }, '올 한 해를 떠올리며', h('br'), '쓰고 싶은 칸만 골라', h('br'), '내 말로 적어 보세요!'),
        img('/assets/ui2/girl_cheeks.webp', '', { class: 'rf-girl', 'aria-hidden': 'true' }))),
    h('div', { class: 'rf-body' },
      pictureNav('/student/reflection'),
      h('div', { class: 'rf-cards' }, h('div', { class: 'rf-row' }, cards.slice(0, 3)), h('div', { class: 'rf-row' }, cards.slice(3))),
      h('aside', { class: 'rf-side' },
        h('div', { class: 'rf-tip' },
          h('strong', null, '이렇게 떠올려요'),
          h('ul', null, h('li', null, '언제, 어디서 있었던 일인가요?'), h('li', null, '누가 무엇을 해 주셨나요?'), h('li', null, '그때 내 마음은 어땠나요?')),
          h('p', null, '적은 메모는 편지 쓰기에서 다시 볼 수 있어요.')),
        img('/assets/ui2/snowman_gifts.webp', '', { class: 'rf-snowman', 'aria-hidden': 'true' }))),
    h('footer', { class: 'rf-foot' },
      h('button', { type: 'button', class: 'pic-btn', 'aria-label': '이전으로 (홈)', onclick: () => go2('/student') }, img('/assets/ui2/btn_back.webp', '')),
      h('div', { class: 'rf-save' },
        h('button', { type: 'button', class: 'pic-btn', 'aria-label': '임시 저장', onclick: async () => { await saver.flush(); toast('저장했어요!'); } }, img('/assets/ui2/btn_save.webp', '')),
        saveEl),
      h('button', { type: 'button', class: 'pic-btn pic-next', 'aria-label': '다음 (편지 쓰기)', onclick: () => go2('/student/write') }, img('/assets/ui2/btn_next.webp', ''))));
  return { node, cleanup: () => { saver.flush(); saver.destroy(); } };
}

function conflictHandler() {
  confirmDialog({ title: '최신 내용 불러오기', message: '다른 화면(또는 선생님)이 먼저 고친 내용이 있어요.\n최신 내용을 불러올게요.', okLabel: '불러오기', cancelLabel: '닫기' })
    .then((ok) => { if (ok) render(); });
}

// ------------------------------------------------------------ 편지 쓰기
const W_ICON = { recipient: 'icons_envelope', greeting: 'decor_bow', body: 'icons_star', closing: 'decor_holly_small', written_date: 'icons_calendar', sender: 'icons_person', ps: 'icons_gift' };
const W_HELP = {
  recipient: ['편지를 받을 사람을 적어요.', '예) 사랑하는 엄마, 아빠께'],
  greeting: ['안부를 묻거나 인사를 적어요.', '예) 엄마, 아빠 안녕하세요?'],
  body: ['가장 하고 싶은 이야기를 자세히 써요.', '고마운 일, 미안한 일, 행복했던 일, 앞으로의 다짐'],
  closing: ['편지를 마무리하는 인사를 적어요.', '예) 항상 건강하세요! 사랑해요!'],
  written_date: ['편지를 쓴 날짜를 적어요.', ''],
  sender: ['편지를 쓴 사람(나의 이름)을 적어요.', '예) 사랑하는 딸 ○○ 올림'],
  ps: ['덧붙이고 싶은 말이 있으면 써요.', '(생략해도 괜찮아요!)'],
};
const W_TIPS = [
  ['받는 사람', '누구에게 쓰는 편지인지 분명히 써요.'],
  ['첫인사', '안부를 묻고, 반가운 인사를 해요.'],
  ['전하고 싶은 말', '고마움, 미안함, 바라는 마음 등을 구체적인 경험과 함께 써요.'],
  ['끝인사', '앞으로의 바람을 담아 인사해요.'],
  ['쓴 날짜와 쓴 사람', '편지를 쓴 날과 내 이름을 적어요.'],
  ['추신', '덧붙이고 싶은 말을 자유롭게 써요.'],
];
function koDateToISO(v) {
  const m = /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(v || '');
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}
function isoToKo(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
  return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : '';
}

export async function write() {
  const me = await loadMe();
  const l = me.letter;
  const canEdit = editable(l);
  const saveEl = h('span', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
  const saver = canEdit ? new AutoSaver({ version: l.version, statusEl: saveEl, onConflict: conflictHandler, onLocked: () => go('/student/send') }) : null;
  if (!canEdit) { saveEl.dataset.state = 'saved'; saveEl.textContent = '보낸 편지 (읽기 전용)'; }
  const data = { ...l };
  if (canEdit && !data.written_date) { data.written_date = todayKST(); saver.set('written_date', data.written_date); }

  // ---- 미리보기
  const preview = h('div', { class: 'wr-paper-text', 'aria-live': 'off' });
  const progress = h('span', { class: 'wr-progress' });
  const paint = () => {
    const p = (k, cls) => {
      const v = (data[k] || '').trim();
      if (!v) return k === 'ps' ? null : h('p', { class: `${cls || ''} ph` }, `(${LETTER_FIELDS.find((f) => f.key === k).label})`);
      return h('p', { class: cls || '' }, data[k]);
    };
    preview.replaceChildren(...[p('recipient', 'b'), p('greeting', 'ind'), p('body', 'ind'), p('closing', 'ind'),
      h('div', { class: 'gap' }), p('written_date', 'c'), p('sender', 'c b'), (data.ps || '').trim() ? h('div', { class: 'gap' }) : null, p('ps', 'ps')].filter(Boolean));
    const n = filledCount(data);
    progress.textContent = `${n} / ${requiredCount} 칸 완성`;
    progress.classList.toggle('done', n === requiredCount);
  };

  // ---- 입력 줄 7개
  const rows = LETTER_FIELDS.map((f) => {
    const id = `f-${f.key}`;
    const [help, ex] = W_HELP[f.key];
    let input;
    if (f.key === 'written_date') {
      input = h('input', { class: 'wr-input', id, type: 'date', disabled: !canEdit, 'aria-describedby': `${id}-h` });
      input.value = koDateToISO(data.written_date);
      input.addEventListener('change', () => { data.written_date = isoToKo(input.value); saver && saver.set('written_date', data.written_date); paint(); });
    } else {
      input = f.multiline
        ? h('textarea', { class: 'wr-input wr-area', id, maxlength: String(f.max), placeholder: f.placeholder, readonly: !canEdit, 'aria-describedby': `${id}-h` })
        : h('input', { class: 'wr-input', id, maxlength: String(f.max), placeholder: f.placeholder, readonly: !canEdit, autocomplete: 'off', 'aria-describedby': `${id}-h` });
      input.value = data[f.key] || '';
      if (canEdit) {
        saver.bindInput(input);
        input.addEventListener('input', () => { data[f.key] = input.value; saver.set(f.key, input.value); paint(); if (cnt) cnt.textContent = `${input.value.length}/${f.max}`; });
      }
    }
    const cnt = f.multiline ? h('span', { class: 'wr-cnt', 'aria-hidden': 'true' }, `${input.value.length}/${f.max}`) : null;
    return h('div', { class: `wr-row ${f.multiline ? 'tall' : ''}` },
      h('img', { class: 'wr-ico', src: `/assets/write/${W_ICON[f.key]}.png`, alt: '', 'aria-hidden': 'true' }),
      h('label', { for: id, class: 'wr-label' }, f.key === 'ps' ? ['추신 ', h('span', { class: 'wr-opt' }, '선택')] : f.label),
      h('p', { class: 'wr-help', id: `${id}-h` }, help, ex ? h('br') : null, ex ? h('small', null, ex) : null),
      h('div', { class: `wr-field ${f.key === 'written_date' ? '' : 'has-zoom'}` }, input, cnt,
        f.key === 'written_date' ? null : zoomButton(input, { title: f.key === 'ps' ? '추신 (선택)' : f.label, hint: help, cls: f.multiline ? 'wr-zoom tall' : 'wr-zoom' })));
  });

  const memos = REFLECTION_QUESTIONS.filter((q) => (l.reflection[q.key] || '').trim());
  const memoBtn = h('button', { type: 'button', class: 'wr-chip-btn', onclick: () => confirmDialog({ title: '내 마음 메모', okLabel: '닫기', cancelLabel: '마음 떠올리기로', body: memos.length
    ? h('div', { class: 'memo-list' }, memos.map((q) => h('div', null, h('b', null, q.title), l.reflection[q.key])))
    : h('p', null, '아직 메모가 없어요.') }).then((ok) => { if (!ok) go('/student/reflection'); }) }, `내 마음 메모 (${memos.length})`);

  const layout = h('div', { class: 'wr-body', dataset: { tab: 'form' } });
  const tabForm = h('button', { type: 'button', class: 'wr-tab on', 'aria-pressed': 'true' }, '쓰기');
  const tabPrev = h('button', { type: 'button', class: 'wr-tab', 'aria-pressed': 'false' }, '미리보기');
  const setTab = (t) => { layout.dataset.tab = t; tabForm.classList.toggle('on', t === 'form'); tabPrev.classList.toggle('on', t === 'preview'); tabForm.setAttribute('aria-pressed', String(t === 'form')); tabPrev.setAttribute('aria-pressed', String(t === 'preview')); };
  tabForm.addEventListener('click', () => setTab('form')); tabPrev.addEventListener('click', () => setTab('preview'));

  const go2 = async (path) => { if (saver) await saver.flush(); go(path); };
  const btnRow = h('div', { class: 'wr-btns' },
    h('div', { class: 'wr-savebox' },
      canEdit ? h('button', { type: 'button', class: 'wr-btn cream', onclick: async () => { await saver.flush(); toast('임시 저장했어요!'); } },
        img('/assets/write/icons_pencil.png', '', { 'aria-hidden': 'true' }), '임시 저장') : null,
      saveEl),
    canEdit
      ? h('button', { type: 'button', class: 'wr-btn cream', onclick: () => go2('/student/reflection') }, '‹ 이전으로')
      : h('button', { type: 'button', class: 'wr-btn green', onclick: () => unsubmit(me, () => go('/student/write', { replace: true })) }, '다시 수정하기'),
    h('button', { type: 'button', class: 'wr-btn red', onclick: async () => {
      if (saver) await saver.flush();
      // 편지 쓰기를 마치고 꾸미기로 넘어갈 때 한 번 만족도 조사를 띄웁니다. (필요한 칸을 모두 썼을 때)
      const done = LETTER_FIELDS.filter((f) => f.required).every((f) => (data[f.key] || '').trim());
      if (done && !me.survey) {
        const saved = await surveyDialog('student', { save: (answers, comment) => api('POST', '/api/student/survey', { answers, comment }) });
        if (saved) me.survey = { answers: [], comment: '' };
      }
      go('/student/decorate');
    } }, img('/assets/write/decor_sparkles.png', '', { 'aria-hidden': 'true' }), '다음(편지 꾸미기) ›'));

  layout.append(
    h('section', { class: 'wr-panel wr-form', 'aria-labelledby': 'wr-form-t' },
      h('div', { class: 'wr-ribbon-cream' }, img('/assets/write/icons_book.png', '', { 'aria-hidden': 'true' }), h('h2', { id: 'wr-form-t' }, '편지의 짜임을 따라 천천히 써 보세요!')),
      h('div', { class: 'wr-tools' }, memoBtn, progress),
      ...feedbackBanner(me),
      canEdit ? null : lockedBanner(me, () => go('/student/write', { replace: true })),
      h('div', { class: 'wr-rows' }, rows),
      btnRow),
    h('div', { class: 'wr-right' },
      h('section', { class: 'wr-panel wr-preview', 'aria-labelledby': 'wr-pv-t' },
        h('div', { class: 'wr-ribbon-red' }, h('h2', { id: 'wr-pv-t' }, '🔍︎ 편지 미리보기')),
        h('div', { class: 'wr-paper' },
          img('/assets/write/decor_bow.png', '', { class: 'wr-paper-bow', 'aria-hidden': 'true' }),
          preview,
          img('/assets/write/characters_snowman.png', '', { class: 'wr-paper-snow', 'aria-hidden': 'true' }))),
      h('section', { class: 'wr-panel wr-tips', 'aria-labelledby': 'wr-tip-t' },
        h('h2', { id: 'wr-tip-t', class: 'wr-tip-title' }, img('/assets/write/icons_bulb.png', '', { 'aria-hidden': 'true' }), '4학년을 위한 편지 쓰기 도움말'),
        h('ul', null, W_TIPS.map(([k, t]) => h('li', null, h('b', null, `${k}: `), t))))));
  paint();

  const node = h('main', { id: 'main', class: 'wr' },
    h('header', { class: 'wr-head' },
      link('/student', { class: 'wr-logo', 'aria-label': '산타 우체국 홈' }, img('/assets/ui2/logo_post.webp', '')),
      h('h1', { class: 'wr-title' }, img('/assets/write/titles_blank_title.png', '', { 'aria-hidden': 'true' }),
        h('span', null, img('/assets/write/icons_envelope.png', '', { 'aria-hidden': 'true' }), '편지 쓰기')),
      h('div', { class: 'wr-guide' },
        h('p', { class: 'wr-bubble' }, '교과서에서 배운', h('br'), '편지의 짜임에 맞게', h('br'), '마음을 담아 써 보세요! ♥'),
        img('/assets/write/characters_child_writing.png', '', { class: 'wr-girl', 'aria-hidden': 'true' }))),
    h('div', { class: 'wr-main' },
      h('div', { class: 'wr-left' },
        pictureNav('/student/write'),
        h('div', { class: 'wr-left-deco', 'aria-hidden': 'true' },
          img('/assets/write/characters_snowman.png', '', { class: 'wr-sm' }), img('/assets/write/decor_gift_red.png', '', { class: 'wr-gift' }))),
      h('div', null, h('div', { class: 'wr-tabs', role: 'group', 'aria-label': '보기 전환' }, tabForm, tabPrev), layout)));
  return { node, cleanup: () => { if (saver) { saver.flush(); saver.destroy(); } } };
}

// ------------------------------------------------------------ 편지 꾸미기
const MARGIN_SPOTS = [[9, 7], [91, 7], [30, 5], [70, 5], [7, 32], [93, 32], [7, 58], [93, 58], [9, 93], [91, 93], [32, 95], [68, 95]];
const inText = (st) => st.x > TEXT_AREA.x1 && st.x < TEXT_AREA.x2 && st.y > TEXT_AREA.y1 && st.y < TEXT_AREA.y2;

export async function decorate() {
  const me = await loadMe();
  const l = me.letter;
  const canEdit = editable(l);
  const saveEl = h('span', { class: 'save-status', role: 'status', 'aria-live': 'polite' });
  const saver = canEdit ? new AutoSaver({ version: l.version, statusEl: saveEl, onConflict: conflictHandler, delay: 2000 }) : null;
  if (!canEdit) { saveEl.dataset.state = 'saved'; saveEl.textContent = '보낸 편지 (읽기 전용)'; }
  let style = normalizeStyle(l.style);
  let selected = -1;
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const save = (msg) => { style = normalizeStyle(style); if (saver) saver.set('style', style); if (msg) live.textContent = msg; };

  // ---- 가운데: 실시간 미리보기 + 자유 배치 스티커
  const layer = h('div', { class: 'sticker-layer editing' });
  const warn = h('p', { class: 'dc-warn', role: 'status', hidden: true }, '⚠ 스티커가 글자를 가리고 있어요. 편지지 가장자리로 옮겨 주세요.');
  const letterHost = h('div', { class: 'dc-letter' });
  function drawLetter() {
    const art = renderLetter({ ...l, style }, { placeholders: true, ariaLabel: '꾸민 편지 미리보기', stickerLayer: layer });
    letterHost.replaceChildren(art);
    drawStickers();
  }
  function drawStickers() {
    layer.replaceChildren(...style.stickers.map((st, i) => {
      const def = STICKERS.find((x) => x.id === st.id);
      const el = stickerEl(st, { alt: '', tabindex: canEdit ? '0' : null, role: canEdit ? 'button' : null,
        'aria-label': canEdit ? `${def.label} 스티커 (방향키로 옮기기, +/- 크기, Delete 지우기)` : null });
      el.classList.toggle('sel', i === selected);
      el.classList.toggle('covers', inText(st));
      if (canEdit) {
        el.addEventListener('pointerdown', (e) => startDrag(e, i));
        el.addEventListener('keydown', (e) => keyMove(e, i));
        el.addEventListener('focus', () => { if (selected !== i) { selected = i; syncSel(); } });
      }
      return el;
    }));
    warn.hidden = !style.stickers.some(inText);
    syncSel();
  }
  function syncSel() {
    [...layer.children].forEach((el, i) => el.classList.toggle('sel', i === selected));
    const has = selected >= 0 && selected < style.stickers.length;
    [minusBtn, plusBtn, delBtn].forEach((b) => { b.disabled = !canEdit || !has; });
    selLabel.textContent = has ? `${STICKERS.find((x) => x.id === style.stickers[selected].id).label} 스티커를 골랐어요` : '스티커를 눌러 고르면 크기 조절·삭제를 할 수 있어요';
  }
  function startDrag(e, i) {
    e.preventDefault();
    selected = i; syncSel();
    const box = layer.getBoundingClientRect();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const st = style.stickers[i];
      st.x = Math.round(Math.min(100, Math.max(0, ((ev.clientX - box.left) / box.width) * 100)) * 10) / 10;
      st.y = Math.round(Math.min(100, Math.max(0, ((ev.clientY - box.top) / box.height) * 100)) * 10) / 10;
      el.style.left = `${st.x}%`; el.style.top = `${st.y}%`;
      el.classList.toggle('covers', inText(st));
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); save(); drawStickers(); layer.children[i] && layer.children[i].focus({ preventScroll: true }); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function keyMove(e, i) {
    const st = style.stickers[i]; const step = e.shiftKey ? 5 : 1;
    const k = e.key;
    if (k === 'ArrowLeft') st.x -= step; else if (k === 'ArrowRight') st.x += step;
    else if (k === 'ArrowUp') st.y -= step; else if (k === 'ArrowDown') st.y += step;
    else if (k === '+' || k === '=') st.s += 0.2; else if (k === '-') st.s -= 0.2;
    else if (k === 'Delete' || k === 'Backspace') { removeSel(); e.preventDefault(); return; }
    else return;
    e.preventDefault();
    save(); drawStickers(); layer.children[i].focus();
  }
  function addSticker(id) {
    if (!canEdit) return;
    if (style.stickers.length >= MAX_STICKERS) { toast(`스티커는 ${MAX_STICKERS}개까지 붙일 수 있어요.`, { error: true }); return; }
    const spot = MARGIN_SPOTS.find(([x, y]) => !style.stickers.some((s) => Math.abs(s.x - x) < 6 && Math.abs(s.y - y) < 6)) || [50, 96];
    style.stickers.push({ id, x: spot[0], y: spot[1], s: 1 });
    selected = style.stickers.length - 1;
    save(`${STICKERS.find((x) => x.id === id).label} 스티커를 붙였어요. 끌어서 옮길 수 있어요.`);
    drawStickers();
  }
  function resizeSel(d) {
    const st = style.stickers[selected]; if (!st) return;
    st.s = Math.min(STICKER_MAX, Math.max(STICKER_MIN, Math.round((st.s + d) * 10) / 10));
    save(); drawStickers();
  }
  function removeSel() {
    if (!style.stickers[selected]) return;
    style.stickers.splice(selected, 1); selected = -1;
    save('스티커를 지웠어요.'); drawStickers();
  }

  // ---- 선택 버튼 공용
  const choice = (key, o, imgSrc, extraCls = '') => {
    const b = h('button', { type: 'button', class: `dc-opt ${extraCls}`, role: 'radio', 'aria-checked': String(style[key] === o.id), 'aria-label': o.label, disabled: !canEdit, dataset: { key, id: o.id } },
      img(imgSrc, '', { draggable: 'false' }), key === 'paper' ? h('span', null, o.label) : null);
    b.addEventListener('click', () => { style[key] = o.id; save(`${o.label}을(를) 골랐어요.`); syncChoices(); if (key === 'paper') drawLetter(); });
    return b;
  };
  const choiceBtns = [];
  const syncChoices = () => choiceBtns.forEach((b) => b.setAttribute('aria-checked', String(style[b.dataset.key] === b.dataset.id)));
  const paperBtns = PAPERS.map((o) => choice('paper', o, o.thumb, 'paper'));
  const envBtns = ENVELOPES.map((o) => choice('envelope', o, o.src, 'env'));
  const stampBtns = STAMPS.map((o) => choice('stamp', o, o.src, 'stamp'));
  choiceBtns.push(...paperBtns, ...envBtns, ...stampBtns);

  const stickerBtns = STICKERS.map((o) => h('button', { type: 'button', class: 'dc-stk', disabled: !canEdit, 'aria-label': `${o.label} 스티커 붙이기`, onclick: () => addSticker(o.id) }, img(o.src, '', { draggable: 'false' })));
  const minusBtn = h('button', { type: 'button', class: 'dc-mini', 'aria-label': '스티커 작게' }, '－ 작게');
  const plusBtn = h('button', { type: 'button', class: 'dc-mini', 'aria-label': '스티커 크게' }, '＋ 크게');
  const delBtn = h('button', { type: 'button', class: 'dc-trash', 'aria-label': '고른 스티커 지우기' }, img('/assets/deco/buttons_delete.png', ''));
  minusBtn.addEventListener('click', () => resizeSel(-0.2)); plusBtn.addEventListener('click', () => resizeSel(0.2)); delBtn.addEventListener('click', removeSel);
  const selLabel = h('span', { class: 'dc-sel-label' });

  const panelTitle = (icon, text) => h('h2', { class: 'dc-ptitle' }, img(icon, '', { 'aria-hidden': 'true' }), text);
  const go2 = async (path) => { if (saver) await saver.flush(); go(path); };
  const reset = async () => {
    if (!(await confirmDialog({ title: '꾸미기를 처음으로 되돌릴까요?', message: '편지지·봉투·우표·스티커만 처음 상태로 돌아가요.\n내가 쓴 편지 내용은 그대로 남아요.', okLabel: '초기화' }))) return;
    style = normalizeStyle(DEFAULT_STYLE); selected = -1; save('꾸미기를 처음으로 되돌렸어요.'); syncChoices(); drawLetter();
  };
  const showPreview = () => confirmDialog({ title: '부모님이 받으실 모습', okLabel: '닫기', cancelLabel: '계속 꾸미기',
    body: h('div', { class: 'dc-pv' }, renderEnvelope(style), h('div', { class: 'dc-pv-letter' }, renderLetter({ ...l, style }, { ariaLabel: '완성된 편지' }))) });

  drawLetter();
  const node = h('main', { id: 'main', class: 'dc' },
    h('header', { class: 'wr-head' },
      link('/student', { class: 'wr-logo', 'aria-label': '산타 우체국 홈' }, img('/assets/ui2/logo_post.webp', '')),
      h('h1', { class: 'wr-title' }, img('/assets/write/titles_blank_title.png', '', { 'aria-hidden': 'true' }),
        h('span', null, img('/assets/write/icons_palette.png', '', { 'aria-hidden': 'true' }), '편지 꾸미기')),
      h('div', { class: 'wr-guide' },
        h('p', { class: 'wr-bubble' }, '예쁜 편지지와', h('br'), '봉투, 우표, 스티커로', h('br'), '내 마음을 더 특별하게', h('br'), '꾸며 보세요! ♥'),
        img('/assets/deco/characters_child_smile.png', '', { class: 'wr-girl', 'aria-hidden': 'true' }))),
    h('div', { class: 'dc-main' },
      h('div', { class: 'wr-left' }, pictureNav('/student/decorate'),
        h('div', { class: 'wr-left-deco', 'aria-hidden': 'true' }, img('/assets/deco/characters_child_letter.png', '', { class: 'wr-sm' }), img('/assets/deco/decor_gifts.png', '', { class: 'wr-gift' }))),
      h('div', { class: 'dc-work' },
        h('section', { class: 'wr-panel dc-papers', 'aria-labelledby': 'dc-pp' },
          h('div', { id: 'dc-pp' }, panelTitle('/assets/write/icons_book.png', '편지지 선택')),
          h('div', { class: 'dc-paper-grid', role: 'radiogroup', 'aria-labelledby': 'dc-pp' }, paperBtns)),
        h('section', { class: 'dc-center', 'aria-label': '꾸미기 미리보기' },
          canEdit ? null : lockedBanner(me, () => go('/student/decorate', { replace: true })),
          letterHost, warn),
        h('div', { class: 'dc-right' },
          h('section', { class: 'wr-panel', 'aria-labelledby': 'dc-ev' },
            h('div', { id: 'dc-ev' }, panelTitle('/assets/write/icons_envelope.png', '봉투 선택')),
            h('div', { class: 'dc-row', role: 'radiogroup', 'aria-labelledby': 'dc-ev' }, envBtns)),
          h('section', { class: 'wr-panel', 'aria-labelledby': 'dc-st' },
            h('div', { id: 'dc-st' }, panelTitle('/assets/deco/stamps_santa.png', '우표 선택')),
            h('div', { class: 'dc-row', role: 'radiogroup', 'aria-labelledby': 'dc-st' }, stampBtns)),
          h('section', { class: 'wr-panel', 'aria-labelledby': 'dc-sk' },
            h('div', { id: 'dc-sk' }, panelTitle('/assets/write/icons_star.png', '스티커로 꾸미기')),
            h('div', { class: 'dc-row stk', role: 'group', 'aria-label': '스티커 붙이기' }, stickerBtns),
            h('div', { class: 'dc-hint' }, '✥ 스티커를 누르면 편지에 붙어요. 끌어서 옮기고, 글자를 가리지 않게 가장자리에 두세요!'),
            h('div', { class: 'dc-selbar' }, selLabel, minusBtn, plusBtn, delBtn))))),
    h('footer', { class: 'dc-foot' },
      h('button', { type: 'button', class: 'wr-btn cream', onclick: () => go2('/student/write') }, '← 이전으로'),
      h('button', { type: 'button', class: 'wr-btn brown', disabled: !canEdit, onclick: reset }, '⟳ 꾸미기 초기화'),
      h('button', { type: 'button', class: 'wr-btn brown', onclick: showPreview }, '👁︎ 미리보기'),
      h('div', { class: 'dc-next' }, h('button', { type: 'button', class: 'wr-btn red', onclick: () => go2('/student/send') }, '✔ 다음으로'), saveEl)),
    live);
  syncSel();
  return { node, cleanup: () => { if (saver) { saver.flush(); saver.destroy(); } } };
}

// ------------------------------------------------------------ 공통: 학생 화면 머리(로고·제목·안내 캐릭터)
const SND = '/assets/send/';
const MBX = '/assets/mbox/';
function studentHead({ titleIcon, title, bubble, character, cls = '' }) {
  return h('header', { class: `wr-head ${cls}` },
    link('/student', { class: 'wr-logo', 'aria-label': '산타 우체국 홈' }, img('/assets/ui2/logo_post.webp', '')),
    h('h1', { class: 'wr-title' }, img('/assets/write/titles_blank_title.png', '', { 'aria-hidden': 'true' }),
      h('span', null, img(titleIcon, '', { 'aria-hidden': 'true' }), title)),
    h('div', { class: 'wr-guide' },
      h('p', { class: 'wr-bubble' }, ...bubble.flatMap((t, i) => (i ? [h('br'), t] : [t]))),
      img(character, '', { class: 'wr-girl', 'aria-hidden': 'true' })));
}
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const kstText = (ms) => { const p = kstParts(ms); const d = new Date(ms + 9 * 3600e3);
  return `${d.getUTCFullYear()}년 ${p.m}월 ${p.d}일 (${'일월화수목금토'[d.getUTCDay()]}) ${p.h}시 ${p.mi}분`; };

function letterPreviewDialog(l, title = '부모님이 받으실 편지') {
  return confirmDialog({ title, okLabel: '닫기', cancelLabel: '편지 쓰기로 가기',
    body: h('div', { class: 'dc-pv' }, renderEnvelope(l.style), h('div', { class: 'dc-pv-letter' }, renderLetter(l, { placeholders: true, ariaLabel: '내 편지' }))) })
    .then((ok) => { if (ok === false && editable(l)) go('/student/write'); });
}

// ------------------------------------------------------------ 편지 보내기
const CHECKS = [
  ['편지의 짜임을 잘 지켰어요.', '받는 사람, 첫인사, 전하고 싶은 말, 끝인사, 쓴 날짜, 쓴 사람이 있어요.'],
  ['전하고 싶은 마음을 구체적인 경험과 함께 썼어요.', '고마웠던 일, 행복했던 일 같은 경험을 넣었어요.'],
  ['맞춤법과 띄어쓰기를 확인했어요.', '틀린 글자가 없는지 소리 내어 다시 읽어 봤어요.'],
  ['높임말을 바르게 사용했어요.', '부모님께 예의 바른 표현으로 썼어요.'],
  ['내가 전하고 싶은 마음이 진솔하게 담겼어요.', '부모님이 읽으시면 기뻐하실 거예요! ♥'],
];
export const SEND_DONE_MSG = '어린이 산타의 소중한 편지가 산타 우체국에 도착했어요! 12월 25일 00시 00분에 부모님께 마음이 전달돼요. 우리 함께 크리스마스를 기다려요!';

export async function send() {
  const me = await loadMe();
  const l = me.letter;
  const sent = l.status === 'submitted' || l.status === 'approved';
  const missing = LETTER_FIELDS.filter((f) => f.required && !(l[f.key] || '').trim());

  // ---- 오른쪽: 학생이 고른 봉투
  const envCard = h('section', { class: 'sd-env', 'aria-labelledby': 'sd-env-t' },
    h('div', { class: 'sd-ribbon' }, h('h2', { id: 'sd-env-t' }, sent ? '산타 우체국에 도착한 편지' : '이 편지를 산타 우체국으로 보낼까요?')),
    h('div', { class: 'sd-env-stage' },
      img(SND + 'icons_sparkles.png', '', { class: 'sd-spark l', 'aria-hidden': 'true' }),
      img(SND + 'icons_sparkles.png', '', { class: 'sd-spark r', 'aria-hidden': 'true' }),
      h('div', { class: 'sd-env-box' }, renderEnvelope(l.style),
        sent ? img('/assets/mail/postmark.png', '', { class: 'sd-postmark', 'aria-hidden': 'true' }) : null),
      img(SND + 'decor_holly.png', '', { class: 'sd-holly l', 'aria-hidden': 'true' }),
      img(SND + 'decor_holly.png', '', { class: 'sd-holly r', 'aria-hidden': 'true' }),
      img(SND + 'decor_snow_small.png', '', { class: 'sd-snow', 'aria-hidden': 'true' })),
    h('p', { class: 'sd-env-cap' }, '꾸미기에서 고른 봉투와 우표 그대로 배달돼요.'));

  const reviewBtn = h('button', { type: 'button', class: 'wr-btn cream', onclick: () => letterPreviewDialog(l) },
    img(SND + 'icons_envelope.png', '', { 'aria-hidden': 'true' }), '편지 다시 확인하기');

  let left, buttons;
  if (sent) {
    left = h('section', { class: 'sd-check', 'aria-labelledby': 'sd-chk-t' },
      h('div', { class: 'sd-heading' }, img(SND + 'icons_check_round.png', '', { 'aria-hidden': 'true' }), h('h2', { id: 'sd-chk-t' }, '편지를 산타 우체국에 보냈어요!')),
      h('ul', { class: 'sd-sent-list' },
        h('li', null, h('b', null, '보낸 시각'), h('span', null, formatKST(l.submitted_at))),
        h('li', null, h('b', null, '배달 상태'), h('span', null, `우체국에 안전하게 보관 중이에요.${l.status === 'approved' ? ' 선생님도 읽어 보셨어요!' : ''}`)),
        h('li', null, h('b', null, '부모님께'), h('span', null, `${kstText(me.class.opens_at)}에 전달돼요.`))),
      h('p', { class: 'sd-note' }, '고치고 싶은 곳이 생기면 [다시 고치기]를 눌러 우체통에서 꺼낼 수 있어요.'));
    buttons = [
      h('button', { type: 'button', class: 'wr-btn cream', onclick: () => unsubmit(me, () => go('/student/write')) }, '✎ 다시 고치기'),
      reviewBtn,
      h('button', { type: 'button', class: 'wr-btn red sd-send', onclick: () => go('/student/mailbox') }, img(SND + 'icons_gift.png', '', { 'aria-hidden': 'true' }), '나의 산타 우체통 보기')];
  } else {
    const boxes = CHECKS.map((c, i) => h('input', { type: 'checkbox', id: `chk-${i}`, class: 'sd-cb' }));
    const progress = h('p', { class: 'sd-progress', 'aria-live': 'polite' });
    const sendBtn = h('button', { type: 'button', class: 'wr-btn red sd-send', disabled: true },
      h('span', { class: 'sd-plane', 'aria-hidden': 'true' }, '✈'), '편지 보내기');
    const update = () => {
      const n = boxes.filter((b) => b.checked).length;
      const all = n === CHECKS.length;
      sendBtn.disabled = !all || missing.length > 0;
      boxes.forEach((b) => b.closest('.sd-row') && b.closest('.sd-row').classList.toggle('on', b.checked));
      progress.replaceChildren(
        missing.length
          ? h('span', { class: 'sd-miss' }, `아직 비어 있는 칸이 있어요: ${missing.map((f) => f.label).join(', ')} `, link('/student/write', { class: 'sd-miss-link' }, '편지 쓰기로 가기'))
          : all ? h('span', { class: 'sd-ready' }, '★ 모두 확인했어요! [편지 보내기]를 눌러 보세요.')
            : h('span', null, `자기 점검 ${n} / ${CHECKS.length} · 모두 확인하면 편지를 보낼 수 있어요.`));
    };
    boxes.forEach((b) => b.addEventListener('change', update));
    left = h('section', { class: 'sd-check', 'aria-labelledby': 'sd-chk-t' },
      h('div', { class: 'sd-heading' }, img(SND + 'icons_check_round.png', '', { 'aria-hidden': 'true' }), h('h2', { id: 'sd-chk-t' }, '보내기 전, 마지막으로 확인해요!')),
      ...feedbackBanner(me),
      h('ul', { class: 'sd-list', role: 'group', 'aria-labelledby': 'sd-chk-t' }, CHECKS.map(([t, hint], i) => h('li', null,
        h('label', { class: 'sd-row', for: `chk-${i}` }, boxes[i], h('span', { class: 'sd-box', 'aria-hidden': 'true' }),
          h('b', { class: 'sd-text' }, t), h('span', { class: 'sd-hint' }, hint))))),
      progress);
    update();

    let busy = false;
    sendBtn.addEventListener('click', async () => {
      if (busy || sendBtn.disabled) return;
      busy = true; sendBtn.disabled = true;
      await playSend({ me, l, onClosed: () => { busy = false; update(); } });
    });
    buttons = [
      h('button', { type: 'button', class: 'wr-btn cream', onclick: () => go('/student/decorate') }, '← 이전으로'),
      reviewBtn, sendBtn];
  }

  return h('main', { id: 'main', class: 'dc sd' },
    studentHead({ titleIcon: SND + 'icons_envelope.png', title: '편지 보내기', bubble: ['이제, 정성껏 쓴 편지를', '산타 우체국으로', '보내 볼까요? ♥'], character: SND + 'characters_santa.png', cls: 'santa' }),
    h('div', { class: 'dc-main' },
      h('div', { class: 'wr-left' }, pictureNav('/student/send'),
        h('div', { class: 'wr-left-deco', 'aria-hidden': 'true' }, img(SND + 'characters_child_letter.png', '', { class: 'wr-sm' }), img(SND + 'decor_gifts.png', '', { class: 'wr-gift' }))),
      h('div', { class: 'wr-panel sd-board' },
        h('div', { class: 'sd-grid' }, left, envCard),
        h('div', { class: 'sd-btns' }, ...buttons))),
    h('div', { class: 'sd-corner', 'aria-hidden': 'true' }, img(SND + 'decor_gifts.png', '', { class: 'g' }), img(SND + 'characters_reindeer.png', '', { class: 'r' })));
}

/** 보내기 애니메이션: ①편지지 등장 ②접혀 봉투로 ③봉투 닫힘·밀랍 도장 ④우체통으로 ⑤반짝임 ⑥완료 문구.
 *  ①~③은 서버 저장과 동시에 진행하고, ④부터는 서버 저장이 확인된 뒤에만 보여 줍니다. */
async function playSend({ me, l, onClosed }) {
  const wait = (ms) => sleep(reduceMotion() ? 0 : ms);
  const caption = h('p', { class: 'sf-caption', role: 'status', 'aria-live': 'polite' });
  const letterWrap = h('div', { class: 'sf-letter' }, h('div', { class: 'sf-letter-in' }, renderLetter(l, { ariaLabel: '보낼 편지' }), h('div', { class: 'sf-crease' })));
  const env = renderEnvelope(l.style, { sealed: true, open: true });
  const sparks = h('div', { class: 'sf-sparks' });
  const stage = h('div', { class: 'sf-stage' },
    h('div', { class: 'sf-glow' }),
    img('/assets/ui2/mailbox2.webp', '', { class: 'sf-mailbox' }),
    h('div', { class: 'sf-env' }, env), letterWrap, sparks);
  const card = h('div', { class: 'sf-card', hidden: true });
  const overlay = h('div', { class: 'sf', role: 'dialog', 'aria-modal': 'true', 'aria-label': '편지 보내는 중' },
    h('div', { class: 'sf-scale' }, stage), caption, card);
  document.body.append(overlay);
  const fit = () => { const k = Math.min(innerWidth / 760, (innerHeight - 170) / 540, 1.35); overlay.style.setProperty('--k', String(Math.max(.42, k))); };
  fit(); addEventListener('resize', fit);
  const close = () => { removeEventListener('resize', fit); overlay.remove(); };

  const say = (t) => { caption.textContent = t; };
  const submit = api('POST', '/api/student/letter/submit', { version: l.version }, { retries: 2 });
  submit.catch(() => {}); // 아래에서 처리

  await wait(60); overlay.classList.add('s1'); say('① 완성된 편지지가 나타나요.');
  await wait(1300); overlay.classList.add('s2'); say('② 편지지를 곱게 접어 봉투에 넣어요.');
  await wait(1500); overlay.classList.add('s3'); say('③ 봉투를 닫고 밀랍 도장을 꾹!');
  await wait(1300);

  let result;
  try {
    say('산타 우체국에 편지를 맡기는 중이에요…');
    result = await submit;
  } catch (e) {
    overlay.classList.add('fail');
    say('');
    card.hidden = false;
    const retry = h('button', { type: 'button', class: 'wr-btn red' }, '다시 보내기');
    const back = h('button', { type: 'button', class: 'wr-btn cream' }, '닫기');
    card.replaceChildren(
      img(SND + 'characters_child_thinking.png', '', { class: 'sf-card-girl', 'aria-hidden': 'true' }),
      h('h2', null, '앗, 편지를 아직 보내지 못했어요'),
      h('p', null, errMsg(e)),
      h('p', { class: 'sf-safe' }, '걱정 마세요! 쓴 편지와 꾸민 모습은 그대로 남아 있어요.'),
      h('div', { class: 'sf-card-btns' }, back, retry));
    retry.focus();
    back.addEventListener('click', () => { close(); onClosed(); });
    retry.addEventListener('click', async () => { close(); const fresh = await loadMe().catch(() => me); await playSend({ me: fresh, l: fresh.letter, onClosed }); });
    if (e.code === 'version_conflict') retry.textContent = '최신 내용으로 다시 보내기';
    return;
  }

  overlay.classList.add('s4'); say('④ 편지가 산타 우체통 속으로 쏙!');
  await wait(1400);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = 70 + (i % 3) * 38;
    sparks.append(img(i % 2 ? SND + 'icons_star.png' : SND + 'icons_snowflake.png', '', { class: 'sf-sp', style: {
      left: `${Math.round(612 + Math.cos(a) * r)}px`, top: `${Math.round(250 + Math.sin(a) * r * .8)}px`, animationDelay: `${(i % 8) * 90}ms` } }));
  }
  overlay.classList.add('s5'); say('⑤ 금빛 별과 눈송이가 반짝반짝!');
  await wait(1300);
  overlay.classList.add('s6'); say('');
  card.hidden = false;
  const goBtn = h('button', { type: 'button', class: 'wr-btn red', onclick: () => { close(); go('/student/mailbox'); } },
    img(SND + 'icons_gift.png', '', { 'aria-hidden': 'true' }), '나의 산타 우체통으로 가기');
  card.replaceChildren(
    img(SND + 'characters_child_excited.png', '', { class: 'sf-card-girl', 'aria-hidden': 'true' }),
    h('h2', null, result.already ? '이미 산타 우체국에 도착한 편지예요!' : '편지 제출 완료!'),
    h('p', { class: 'sf-done-msg' }, SEND_DONE_MSG),
    h('p', { class: 'sf-time' }, `보낸 시각: ${formatKST(result.submitted_at || l.submitted_at || serverNow())}`),
    h('div', { class: 'sf-card-btns' },
      h('button', { type: 'button', class: 'wr-btn cream', onclick: () => { close(); go('/student/send', { replace: true }); } }, '보낸 편지 보기'), goBtn));
  goBtn.focus();
}

// ------------------------------------------------------------ 나의 산타 우체통
export const XMAS_MSG = '메리 크리스마스! 어린이 산타의 소중한 마음이 도착하는 날이에요!';

/** 서버 데이터만으로 배달 단계를 계산합니다. (크리스마스가 되었다고 열람 완료로 바꾸지 않음) */
export function deliverySteps(me, now) {
  const l = me.letter;
  const opened = now >= me.class.opens_at;
  const sentNow = ['submitted', 'approved'].includes(l.status);
  const filled = filledCount(l);
  const S = [
    { key: 'write', icon: 'status_writing.png', title: '편지 작성',
      done: sentNow || filled === requiredCount, sub: sentNow || filled === requiredCount ? '완료' : filled ? '쓰는 중' : '시작 전' },
    { key: 'submit', icon: 'status_submitted.png', title: '편지 제출',
      done: sentNow, sub: sentNow ? '완료' : l.status === 'revision' ? '다시 다듬는 중' : '보내기 전' },
    { key: 'store', icon: 'status_stored.png', title: '산타 우체국 보관',
      done: sentNow && opened, sub: sentNow ? (opened ? '배달 출발' : '보관 중') : l.status === 'revision' ? '고쳐서 다시 보내요' : '대기 중' },
    { key: 'open', icon: 'status_locked.png', title: '부모님 열람',
      done: !!l.parent_opened, sub: l.parent_opened ? '열람 완료' : sentNow && opened ? '열어 보시길 기다리는 중' : '대기 중' },
    { key: 'reply', icon: 'status_reply.png', title: '부모님 답장',
      done: !!me.reply_arrived, sub: me.reply_arrived ? '답장 도착' : l.parent_opened ? '기다리는 중' : '대기 중' },
  ];
  // 보관 단계: 제출되어 크리스마스를 기다리는 동안은 '현재 진행' 상태로 표시
  let cur = S.findIndex((s) => !s.done);
  if (S[2].sub === '보관 중') cur = 2;
  S.forEach((s, i) => { s.state = s.done ? 'done' : i === cur ? 'now' : 'todo'; });
  return S;
}

function replyDialog(reply) {
  const paper = renderLetter({ recipient: reply.recipient, greeting: '', body: reply.body, closing: '', written_date: '', sender: reply.sender, ps: '',
    style: { paper: 'classic', envelope: 'red', stamp: 'santa', stickers: [] } }, { ariaLabel: '부모님 답장' });
  return confirmDialog({ title: '부모님의 답장이 도착했어요!', okLabel: '닫기', cancelLabel: '우체통으로',
    body: h('div', { class: 'mb-reply' }, img(MBX + 'decor_bells.png', '', { class: 'mb-reply-bells', 'aria-hidden': 'true' }), paper,
      h('p', { class: 'help', style: { textAlign: 'center' } }, '이 답장은 나만 볼 수 있어요.')) });
}

export async function mailbox() {
  const me = await loadMe();
  const l = me.letter;
  const opensAt = me.class.opens_at;
  let opened = serverNow() >= opensAt;
  const steps = deliverySteps(me, serverNow());
  const replyNew = me.reply_arrived && !me.reply_read;

  // ---- 카운트다운 (서버 시각 기준, 매초 갱신)
  const tiles = {};
  const tile = (k, unit) => h('div', { class: 'mb-unit' }, (tiles[k] = h('span', { class: 'mb-tile', 'aria-hidden': 'true' }, '00')), h('span', { class: 'mb-u', 'aria-hidden': 'true' }, unit));
  const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  const cdRow = h('div', { class: 'mb-cd-row', role: 'timer', 'aria-label': '크리스마스까지 남은 시간' },
    h('span', { class: 'mb-d', 'aria-hidden': 'true' }, 'D-'), tile('d', '일'), tile('h', '시간'), tile('m', '분'), tile('s', '초'), live);
  const xmasMsg = h('p', { class: 'mb-xmas', hidden: true }, XMAS_MSG);
  const cdPanel = h('section', { class: 'mb-cd', 'aria-labelledby': 'mb-cd-t' },
    h('div', { class: 'mb-clock' }, img(MBX + 'panels_clock_heading.png', '', { 'aria-hidden': 'true' }), h('h2', { id: 'mb-cd-t' }, opened ? '크리스마스가 되었어요!' : '크리스마스까지 남은 시간')),
    cdRow, xmasMsg,
    img(MBX + 'decor_holly_small.png', '', { class: 'mb-holly l', 'aria-hidden': 'true' }), img(MBX + 'decor_holly_small.png', '', { class: 'mb-holly r', 'aria-hidden': 'true' }));
  let lastMin = -1;
  const tick = () => {
    const left = opensAt - serverNow();
    if (left <= 0) {
      if (!opened) { opened = true; setTimeout(() => go('/student/mailbox', { replace: true }), 1200); }
      cdRow.hidden = true; xmasMsg.hidden = false; return;
    }
    const s = Math.floor(left / 1000);
    const v = { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
    for (const k of 'dhms') tiles[k].textContent = String(v[k]).padStart(2, '0');
    if (v.m !== lastMin) { lastMin = v.m; live.textContent = `크리스마스까지 ${v.d}일 ${v.h}시간 ${v.m}분 남았어요`; }
  };
  tick();
  const timer = setInterval(tick, 1000);

  // ---- 서버 상태 새로 확인 (선생님 수정 요청·부모님 열람·답장 도착을 새로고침 없이 반영)
  const sig = (m) => JSON.stringify([m.letter.status, m.letter.parent_opened, m.reply_arrived, m.reply_read]);
  const mySig = sig(me);
  // 화면을 켜 둔 채로 오래 두어도 30분 뒤에는 확인을 멈춰요 (접속량 절약, 새로고침하면 다시 확인)
  const pollUntil = Date.now() + 30 * 60e3;
  const poll = setInterval(async () => {
    if (Date.now() > pollUntil) { clearInterval(poll); return; }
    if (document.hidden) return;
    try { const m2 = await loadMe(); if (sig(m2) !== mySig) go('/student/mailbox', { replace: true }); } catch { /* 다음에 다시 */ }
  }, 120000);

  // ---- 배달 현황
  const stepNodes = [];
  steps.forEach((s, i) => {
    if (i) stepNodes.push(h('span', { class: `mb-arrow ${steps[i - 1].done ? 'on' : ''}`, 'aria-hidden': 'true' }, '➜'));
    stepNodes.push(h('li', { class: `mb-step ${s.state}`, 'aria-current': s.state === 'now' ? 'step' : null },
      h('span', { class: 'mb-ico' }, img(MBX + (s.key === 'store' && s.state === 'now' ? 'status_stored.png' : s.icon), '', { 'aria-hidden': 'true' }),
        s.done ? img(MBX + 'status_complete.png', '', { class: 'mb-ok', 'aria-hidden': 'true' }) : null),
      h('b', null, s.title), h('small', null, s.sub),
      h('span', { class: 'sr-only' }, s.state === 'done' ? ' (완료)' : s.state === 'now' ? ' (지금 단계)' : ' (아직)')));
  });
  const delivery = h('section', { class: 'wr-panel mb-del', 'aria-labelledby': 'mb-del-t' },
    h('div', { class: 'mb-ribbon' }, h('h2', { id: 'mb-del-t' }, '내 편지의 배달 현황')),
    h('ol', { class: 'mb-steps' }, stepNodes));

  // ---- 공개 일시
  const openPanel = h('section', { class: 'wr-panel mb-open', 'aria-labelledby': 'mb-open-t' },
    img(MBX + 'icons_calendar.png', '', { class: 'mb-cal', 'aria-hidden': 'true' }),
    h('div', null, h('h2', { id: 'mb-open-t' }, '편지 공개 시간'), h('p', null, kstText(opensAt))),
    img(MBX + 'decor_tree_small.png', '', { class: 'mb-tree', 'aria-hidden': 'true' }));

  // ---- 상세 현황
  const goBtn = (label, path) => h('button', { type: 'button', class: 'mb-go', onclick: () => go(path) }, label);
  const filled = filledCount(l);
  const sentNow = ['submitted', 'approved'].includes(l.status);
  const readReply = async () => {
    try { const r = await api('GET', '/api/student/reply'); if (r.reply) { await replyDialog(r.reply); if (replyNew) go('/student/mailbox', { replace: true }); } else toast('아직 도착한 답장이 없어요.'); }
    catch (e) { toast(errMsg(e), { error: true }); }
  };
  const rows = [
    ['status_writing.png', '내 편지 작성',
      sentNow || filled === requiredCount ? '편지에 필요한 칸을 모두 썼어요.' : `필요한 ${requiredCount}칸 중 ${filled}칸을 썼어요.`,
      !sentNow && filled < requiredCount ? goBtn('편지 쓰러 가기', filled ? '/student/write' : '/student/reflection') : null],
    ['status_submitted.png', '편지 제출',
      sentNow ? `${formatKST(l.submitted_at)}에 보냈어요.` : l.status === 'revision' ? '선생님이 조금 더 다듬어 보자고 했어요.' : '아직 보내지 않았어요.',
      !sentNow ? goBtn(l.status === 'revision' ? '고치러 가기' : '편지 보내러 가기', filled === requiredCount ? '/student/send' : '/student/write') : null],
    ['status_stored.png', '우체국 보관',
      sentNow ? (opened ? '크리스마스! 편지가 부모님께 배달되었어요.' : '우체국에 안전하게 보관 중이에요.') : l.status === 'revision' ? '선생님 의견대로 고쳐서 다시 보내 주세요.' : '편지를 보내면 우체국에 보관돼요.', null],
    ['status_locked.png', '부모님 열람',
      l.parent_opened ? `부모님이 편지를 열어 보셨어요!${l.parent_opened_at ? ` (${formatKST(l.parent_opened_at)})` : ''}`
        : !opened ? `${kstParts(opensAt).m}월 ${kstParts(opensAt).d}일 ${kstParts(opensAt).h}시부터 열람 가능해요.`
          : sentNow ? '부모님이 편지를 열어 보시면 여기에 표시돼요.' : '편지를 다시 보내면 부모님께 전달돼요.', null],
    ['status_reply.png', '부모님 답장',
      me.reply_arrived ? (replyNew ? '새 답장이 도착했어요!' : '답장을 읽었어요. 언제든 다시 볼 수 있어요.')
        : !opened ? '크리스마스 이후에 이곳에서 확인할 수 있어요.' : '답장은 가족마다 사정에 따라 늦거나 없을 수도 있어요. 내 마음은 편지에 잘 담겨 전해졌어요.',
      me.reply_arrived ? h('button', { type: 'button', class: `mb-go red ${replyNew ? 'new' : ''}`, onclick: readReply }, '부모님 답장 읽기') : null],
  ];
  const detail = h('section', { class: 'wr-panel mb-detail', 'aria-labelledby': 'mb-dt-t' },
    h('div', { class: 'mb-ribbon sm' }, h('h2', { id: 'mb-dt-t' }, '상세 현황')),
    h('ul', { class: 'mb-rows' }, rows.map(([ico, t, v, action]) => h('li', null,
      img(MBX + ico, '', { class: 'mb-row-ico', 'aria-hidden': 'true' }), h('b', null, t), h('span', { class: 'mb-row-v' }, v), action))));

  // ---- 빨간 우체통 (답장 도착 시 반짝임 + 작은 편지)
  const box = h(me.reply_arrived ? 'button' : 'div', { class: `mb-box ${replyNew ? 'has-reply' : ''}`, type: me.reply_arrived ? 'button' : null,
    'aria-label': me.reply_arrived ? '우체통에 도착한 부모님 답장 읽기' : null, onclick: me.reply_arrived ? readReply : null },
    h('span', { class: 'mb-box-glow', 'aria-hidden': 'true' }),
    img(MBX + 'decor_mailbox.png', '', { class: 'mb-box-img', 'aria-hidden': 'true' }),
    replyNew ? h('span', { class: 'mb-newmail', 'aria-hidden': 'true' }, img(SND + 'icons_envelope.png', ''), h('span', null, '새 편지!')) : null);

  // ---- 응원 메시지
  const cheer = opened
    ? (me.reply_arrived ? ['부모님의 마음이 담긴 답장이 우체통에 도착했어요!', '천천히 읽어 보고, 오늘의 따뜻한 마음을 기억해요 ♥']
      : [XMAS_MSG, '어린이 산타가 전한 마음이 오늘 가족에게 닿아요 ♥'])
    : sentNow ? ['크리스마스에 부모님이 내 편지를 읽으실 거예요!', '조금만 더 기다려요! 메리 크리스마스! ♥']
      : ['마음을 담아 편지를 완성하고 산타 우체통에 넣어 볼까요?', '어린이 산타, 힘내요! 메리 크리스마스! ♥'];
  const extra = [];
  if (me.edits.length) extra.push(h('button', { type: 'button', class: 'mb-chip', onclick: () => showEdits(me) }, `✎ 선생님이 고친 부분 ${me.edits.length}곳`));
  extra.push(h('button', { type: 'button', class: 'mb-chip', onclick: () => showSurvey(me) }, me.survey ? '★ 소감 고치기' : '★ 오늘 활동 소감 남기기'));
  if (filled) extra.push(h('button', { type: 'button', class: 'mb-chip', onclick: () => letterPreviewDialog(l, '내 편지') }, '✉ 내 편지 보기'));
  const cheerBox = h('section', { class: 'mb-cheer', 'aria-label': '응원 메시지' },
    img(MBX + 'decor_holly.png', '', { class: 'mb-holly l', 'aria-hidden': 'true' }), img(MBX + 'decor_holly.png', '', { class: 'mb-holly r', 'aria-hidden': 'true' }),
    h('p', { class: 'mb-cheer-1' }, h('span', { class: 'heart', 'aria-hidden': 'true' }, '♥ '), cheer[0]),
    h('p', { class: 'mb-cheer-2' }, cheer[1]),
    h('div', { class: 'mb-extra' }, extra));

  if (me.edits.some((e) => !e.seen_at)) api('POST', '/api/student/edits/seen').catch(() => {});

  const celebrate = opened ? h('div', { class: 'mb-celebrate', 'aria-hidden': 'true' },
    Array.from({ length: 14 }, (_, i) => img(i % 2 ? SND + 'icons_star.png' : SND + 'icons_snowflake.png', '', { style: { left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.9}s`, animationDuration: `${7 + (i % 4)}s` } }))) : null;

  const node = h('main', { id: 'main', class: `dc mb ${opened ? 'xmas' : ''}` },
    studentHead({ titleIcon: MBX + 'decor_gift.png', title: '나의 산타 우체통', bubble: ['내가 보낸 편지가', '지금 어디에 있는지,', '함께 확인해 봐요! ♥'], character: MBX + 'characters_child_peeking.png' }),
    h('div', { class: 'dc-main' },
      h('div', { class: 'wr-left' }, pictureNav('/student/mailbox'),
        h('div', { class: 'wr-left-deco', 'aria-hidden': 'true' }, img(MBX + 'characters_snowman.png', '', { class: 'wr-sm' }), img(MBX + 'decor_gift.png', '', { class: 'wr-gift' }))),
      h('div', { class: 'mb-work' },
        h('div', { class: 'mb-boxcol' }, img(MBX + 'decor_lantern.png', '', { class: 'mb-lantern', 'aria-hidden': 'true' }), box),
        h('div', { class: 'mb-center' }, h('div', { class: 'wr-panel mb-cd-wrap' }, cdPanel), delivery),
        h('div', { class: 'mb-right' }, openPanel, detail),
        cheerBox)),
    celebrate);
  return { node, cleanup: () => { clearInterval(timer); clearInterval(poll); } };
}

function showEdits(me) {
  confirmDialog({ title: '선생님이 고친 부분', okLabel: '닫기', cancelLabel: '편지 보기',
    body: h('div', { style: { display: 'grid', gap: '8px', maxHeight: '55vh', overflowY: 'auto' } }, me.edits.map((e) => h('div', { class: 'edit-item' },
      h('strong', null, `${e.field} · ${formatKST(e.created_at)}`),
      h('div', null, '고치기 전: ', h('del', null, e.before_text || '(빈칸)')),
      h('div', null, '고친 뒤: ', h('ins', null, e.after_text || '(빈칸)')),
      e.note ? h('div', { class: 'help' }, `선생님 메모: ${e.note}`) : null))) })
    .then((ok) => { if (ok === false) letterPreviewDialog(me.letter, '내 편지'); });
}

function showSurvey(me) {
  surveyDialog('student', { existing: me.survey, save: (answers, comment) => api('POST', '/api/student/survey', { answers, comment }) })
    .then((ok) => { if (ok) go('/student/mailbox', { replace: true }); });
}
