// 「화면 예시」 전용: 실제 서버 코드를 이 브라우저 안에서만 돌립니다.
// - 진짜 우리 반 데이터(서버)에는 전혀 연결되지 않아요. 내용은 이 기기 브라우저에만 남습니다.
// - 주소 ?as=student | parent-wait | parent-open 으로 바로 그 화면에 들어갑니다.
import { handleApi } from './server.js';

const STORE = 'santa-example-db-v2';
const INFO = 'santa-example-info-v2';
globalThis.__SANTA_DEMO_COOKIE = true;
const env = { PEPPER: 'example-only-pepper-not-secret-0000', TEACHER_SIGNUP_CODE: 'example', ADMIN_PASSWORD: '' };
const T_USER = 'example_teacher'; const T_PASS = 'example-only-1234';
let appJar = new Map();
let db;

class Stmt {
  constructor(sql) { this.sql = sql; this.args = []; }
  bind(...a) { this.args = a.map((x) => (x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x)); return this; }
  async first() { const s = db.prepare(this.sql); s.bind(this.args); const r = s.step() ? s.getAsObject() : null; s.free(); return r; }
  async all() { const s = db.prepare(this.sql); s.bind(this.args); const out = []; while (s.step()) out.push(s.getAsObject()); s.free(); return { results: out }; }
  async run() { db.run(this.sql, this.args); return { meta: { changes: db.getRowsModified() } }; }
  _runSync() { db.run(this.sql, this.args); return { meta: { changes: db.getRowsModified() } }; }
}
env.DB = {
  prepare: (sql) => new Stmt(sql),
  async batch(stmts) {
    db.run('BEGIN');
    try { const r = stmts.map((s) => s._runSync()); db.run('COMMIT'); return r; } catch (e) { db.run('ROLLBACK'); throw e; }
  },
};
function save() {
  try {
    const bytes = db.export();
    let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    localStorage.setItem(STORE, btoa(s));
  } catch { /* 저장 공간이 없으면 이번 방문 동안만 유지 */ }
}
async function call(jar, method, path, body) {
  const headers = { 'X-Santa': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (jar.size) headers['X-Demo-Cookie'] = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const setCookies = [];
  globalThis.__santaCookieSink = (v) => setCookies.push(v);
  const res = await handleApi(new Request('https://example.local' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  globalThis.__santaCookieSink = null;
  for (const c of setCookies) {
    const [kv] = c.split(';'); const i = kv.indexOf('=');
    if (/Max-Age=0/.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
  if (method !== 'GET') save();
  return res;
}
const jj = (jar) => async (m, p, b) => { const r = await call(jar, m, p, b); const d = await r.json(); if (!r.ok) throw new Error(d.message || p); return d; };

async function seed() {
  const t = jj(new Map());
  await t('POST', '/api/teacher/signup', { username: T_USER, password: T_PASS, display_name: '예시', school: '행복초등학교 (예시)', signup_code: 'example' });
  const cls = await t('POST', '/api/teacher/classes', { name: '4학년 1반 행복반 (예시)', code: 'HAPPY41' });
  const names = ['김하윤', '박지호', '이서연', '정민준', '최예린', '강도윤', '조수아', '윤시우', '장하린', '임준서'];
  await t('POST', `/api/teacher/classes/${cls.id}/students`, { students: names.map((name, i) => ({ number: i + 1, name })) });
  await t('POST', `/api/teacher/classes/${cls.id}/pins`, { only_missing: false });
  const det = await t('GET', `/api/teacher/classes/${cls.id}`);
  // 1번 예시 편지 (작성·꾸미기·제출 완료)
  const s = jj(new Map());
  await s('POST', '/api/student/login', { code: cls.code, student_id: det.students[0].id });
  const me = await s('GET', '/api/student/me');
  const r = await s('PUT', '/api/student/letter', { version: me.letter.version, patch: {
    reflection: { thanks: '감기에 걸렸을 때 밤새 이마를 짚어 주셨다.', happy: '여름 바닷가에서 모래성을 같이 쌓았다.' },
    recipient: '사랑하는 엄마, 아빠께', greeting: '엄마, 아빠 안녕하세요? 저 하윤이에요.',
    body: '올해 제가 감기에 걸려서 많이 아팠을 때, 밤새 제 이마를 짚어 주시고 따뜻한 죽을 끓여 주셔서 정말 고마웠어요.\n그때 저는 아파서 힘들었지만 엄마, 아빠가 곁에 있어서 마음이 든든했어요.\n앞으로는 제가 먼저 방 정리도 하고, 동생도 잘 챙길게요.',
    closing: '앞으로도 건강하세요. 메리 크리스마스!', written_date: '2026년 12월 7일', sender: '사랑하는 딸 하윤 올림', ps: '추신: 눈이 오면 같이 눈사람 만들어요!',
    style: { paper: 'classic', envelope: 'red', stamp: 'santa', stickers: [{ id: 'star', x: 9, y: 7, s: 1 }, { id: 'holly', x: 91, y: 7, s: 1.2 }, { id: 'gingerbread', x: 8, y: 93, s: 1.1 }, { id: 'heart', x: 50, y: 95, s: 0.9 }] },
  } });
  await s('POST', '/api/student/letter/submit', { version: r.version });
  const info = { classId: cls.id, code: cls.code };
  localStorage.setItem(INFO, JSON.stringify(info));
  return info;
}
function christmas() {
  // 다가오는 크리스마스 0시(한국 시각). 이미 지났으면 내년.
  const now = Date.now(); const y = new Date(now + 9 * 3600e3).getUTCFullYear();
  let t = Date.UTC(y, 11, 25) - 9 * 3600e3;
  if (t <= now) t = Date.UTC(y + 1, 11, 25) - 9 * 3600e3;
  return t;
}
async function enterAs(role, info) {
  appJar = new Map();
  const t = jj(new Map());
  await t('POST', '/api/teacher/login', { username: T_USER, password: T_PASS });
  if (role === 'student') {
    const det = await t('GET', `/api/teacher/classes/${info.classId}`);
    const st = det.students.find((x) => x.number === 2);
    await jj(appJar)('POST', '/api/student/login', { code: info.code, student_id: st.id });
    return '#/student';
  }
  await t('PATCH', `/api/teacher/classes/${info.classId}`, { opens_at: role === 'parent-wait' ? christmas() : Date.now() - 60e3 });
  const det = await t('GET', `/api/teacher/classes/${info.classId}`);
  const s1 = det.students.find((x) => x.number === 1);
  await jj(appJar)('POST', '/api/parent/pin-login', { code: info.code, number: 1, pin: s1.family_pin });
  return '#/parent';
}

const ROLES = { student: '학생 화면', 'parent-wait': '학부모(가족) 화면 · 편지 도착 전', 'parent-open': '학부모(가족) 화면 · 편지 열기' };
const params = new URLSearchParams(location.search);
let role = params.get('as');
if (!ROLES[role]) role = 'student';
// 앱이 그리기 전에 주소를 정리하고 첫 화면을 정해 둡니다.
history.replaceState(null, '', location.pathname + (role === 'student' ? '#/student' : '#/parent'));

const origFetch = window.fetch.bind(window);
async function openDb(SQL, fresh) {
  let restored = false;
  if (fresh) { try { localStorage.removeItem(STORE); localStorage.removeItem(INFO); } catch { /* */ } }
  try {
    const b64 = fresh ? null : localStorage.getItem(STORE);
    if (b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); db = new SQL.Database(u); restored = true; }
  } catch { restored = false; }
  if (!restored) db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON;');
  for (const file of ['0001_init.sql', '0002_family_pin.sql', '0003_feedback_admin.sql', '0004_school_region.sql', '0005_class_bgm.sql', '0006_bgm_chunks.sql']) {
    const sql = await (await origFetch('/demo/migrations/' + file, { cache: 'no-store' })).text();
    if (!restored && file === '0001_init.sql') { db.exec(sql); continue; }
    for (const stmt of sql.split(';').map((x) => x.replace(/--.*$/gm, '').trim()).filter(Boolean)) { try { db.run(stmt); } catch { /* 이미 적용됨 */ } }
  }
  let info = null;
  try { info = JSON.parse(localStorage.getItem(INFO) || 'null'); } catch { info = null; }
  // 지난번 준비가 중간에 끊겨 예시 반 정보가 없으면, 남은 기록을 지우고 새로 만듭니다.
  if (!info) { if (restored) return openDb(SQL, true); info = await seed(); }
  await enterAs(role, info);
  return info;
}
const ready = (async () => {
  const SQL = await window.initSqlJs();
  try { return await openDb(SQL, false); }
  catch (e) { console.warn('예시 화면을 새로 준비합니다', e && e.message); return openDb(SQL, true); }
})();
ready.catch(() => {});

window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith('/api/')) return origFetch(input, init);
  try { await ready; } catch {
    return new Response(JSON.stringify({ error: 'example_failed', message: '예시 화면을 준비하지 못했어요. 아래 [예시 처음 상태로]를 누르거나 새로고침해 주세요.' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
  let body;
  if (init.body !== undefined && typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = undefined; } }
  return call(appJar, init.method || 'GET', url, body)
    .catch((e) => new Response(JSON.stringify({ error: 'server_error', message: String(e.message) }), { status: 500 }));
};

// ---- 예시 안내 띠
function panel() {
  const box = document.createElement('div');
  box.className = 'demo-panel no-print'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', '화면 예시 안내');
  const title = document.createElement('p'); title.className = 'demo-title';
  title.textContent = `👀 화면 예시 · ${ROLES[role]}`;
  const note = document.createElement('p'); note.className = 'demo-note';
  note.textContent = '가상의 예시 반이에요. 여기서 쓰고 누른 내용은 이 기기에만 남고, 우리 반 기록에는 전혀 반영되지 않아요.';
  const row = document.createElement('div'); row.className = 'demo-row';
  for (const [k, label] of Object.entries(ROLES)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    if (k === role) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => { location.href = location.pathname + '?as=' + k; });
    row.append(b);
  }
  const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'demo-reset'; reset.textContent = '예시 처음 상태로';
  reset.addEventListener('click', () => { try { localStorage.removeItem(STORE); localStorage.removeItem(INFO); } catch { /* */ } location.href = location.pathname + '?as=' + role; });
  row.append(reset);
  const fold = document.createElement('button'); fold.type = 'button'; fold.className = 'demo-fold'; fold.textContent = '접기';
  fold.addEventListener('click', () => { const c = box.classList.toggle('folded'); fold.textContent = c ? '👀 예시 안내' : '접기'; });
  box.append(fold, title, note, row);
  document.body.append(box);
  // 화면을 가리지 않도록 잠시 뒤 작게 접어 둡니다.
  setTimeout(() => { if (!box.matches(':hover, :focus-within')) { box.classList.add('folded'); fold.textContent = '👀 예시 안내'; } }, 4000);
}
// 준비에 실패해도 [예시 처음 상태로] 버튼은 보이게 합니다.
ready.then(panel, panel);
