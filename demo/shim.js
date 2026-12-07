// 미리보기 데모 전용: 실제 서버 코드(worker)를 브라우저 안에서 그대로 실행합니다.
// - D1 대신 sql.js(브라우저용 SQLite)를 쓰고, 데이터는 이 브라우저에만 남습니다.
// - 여러 기기 간 공유·진짜 시간 잠금은 배포된 Cloudflare 버전에서만 의미가 있습니다.
import { handleApi } from './server.js';

const STORE = 'santa-demo-db-v1';
const INFO = 'santa-demo-info-v1';
globalThis.__SANTA_DEMO_COOKIE = true;
const env = { PEPPER: 'demo-only-pepper-not-secret-000000', TEACHER_SIGNUP_CODE: 'demo', ADMIN_PASSWORD: 'admin1234' };
const appJar = new Map();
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
  let setCookies = [];
  globalThis.__santaCookieSink = (v) => setCookies.push(v);
  const res = await handleApi(new Request('https://demo.local' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  globalThis.__santaCookieSink = null;
  for (const c of setCookies) {
    const [kv] = c.split(';'); const i = kv.indexOf('=');
    if (/Max-Age=0/.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
  if (method !== 'GET') save();
  return res;
}

async function seed() {
  const jar = new Map();
  const j = async (m, p, b) => { const r = await call(jar, m, p, b); const d = await r.json(); if (!r.ok) throw new Error(d.message); return d; };
  await j('POST', '/api/teacher/signup', { username: 'demo', password: 'demo1234', display_name: '예시', school: '행복초등학교 (예시)', signup_code: 'demo' });
  const cls = await j('POST', '/api/teacher/classes', { name: '4학년 4반 사랑가득반 (예시)', code: 'SANTA24' });
  const names = ['김하윤', '박지호', '이서연', '정민준', '최예린', '강도윤', '조수아', '윤시우', '장하린', '임준서'];
  await j('POST', `/api/teacher/classes/${cls.id}/students`, { students: names.map((name, i) => ({ number: i + 1, name })) });
  const { pins } = await j('POST', `/api/teacher/classes/${cls.id}/pins`, { only_missing: true });
  // 1번 예시 편지 (작성·제출·승인 완료)
  const sj = new Map();
  const s = async (m, p, b) => { const r = await call(sj, m, p, b); return r.json(); };
  await s('POST', '/api/student/login', { code: cls.code, student_id: pins[0].student_id, pin: pins[0].pin });
  const me = await s('GET', '/api/student/me');
  const r = await s('PUT', '/api/student/letter', { version: me.letter.version, patch: {
    reflection: { thanks: '감기에 걸렸을 때 밤새 이마를 짚어 주셨다.', happy: '여름 바닷가에서 모래성을 같이 쌓았다.' },
    recipient: '사랑하는 엄마, 아빠께', greeting: '엄마, 아빠 안녕하세요? 저 하윤이에요.',
    body: '올해 제가 감기에 걸려서 많이 아팠을 때, 밤새 제 이마를 짚어 주시고 따뜻한 죽을 끓여 주셔서 정말 고마웠어요.\n그때 저는 아파서 힘들었지만 엄마, 아빠가 곁에 있어서 마음이 든든했어요.\n앞으로는 제가 먼저 방 정리도 하고, 동생도 잘 챙길게요.',
    closing: '앞으로도 건강하세요. 메리 크리스마스!', written_date: '2026년 12월 7일', sender: '사랑하는 딸 하윤 올림', ps: '추신: 눈이 오면 같이 눈사람 만들어요!',
    style: { paper: 'classic', envelope: 'red', stamp: 'santa', stickers: [{ id: 'star', x: 9, y: 7, s: 1 }, { id: 'holly', x: 91, y: 7, s: 1.2 }, { id: 'gingerbread', x: 8, y: 93, s: 1.1 }, { id: 'heart', x: 50, y: 95, s: 0.9 }] },
  } });
  await s('POST', '/api/student/letter/submit', { version: r.version });
  const det = await j('GET', `/api/teacher/classes/${cls.id}`);
  await j('POST', `/api/teacher/letters/${det.students[0].letter_id}/review`, { action: 'approve', feedback: '바닷가 이야기가 생생해요!' });
  const { links } = await j('POST', `/api/teacher/classes/${cls.id}/parent-links`, { letter_id: det.students[0].letter_id });
  const info = { classId: cls.id, code: cls.code, pins: pins.slice(0, 3).map((p) => ({ number: p.number, name: p.name, pin: p.pin })), token: links[0].token };
  localStorage.setItem(INFO, JSON.stringify(info));
  return info;
}

const origFetch = window.fetch.bind(window);
const ready = (async () => {
  const SQL = await window.initSqlJs();
  let restored = false;
  try {
    const b64 = localStorage.getItem(STORE);
    if (b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); db = new SQL.Database(u); restored = true; }
  } catch { restored = false; }
  if (!restored) {
    db = new SQL.Database();
    db.run('PRAGMA foreign_keys = ON;');
    const ddl = await (await origFetch('./migrations/0001_init.sql')).text();
    db.exec(ddl);
  } else db.run('PRAGMA foreign_keys = ON;');
  // 추가 마이그레이션: 저장된 미리보기 DB에도 한 문장씩 적용 (이미 있으면 건너뜀)
  for (const file of ['0002_family_pin.sql', '0003_feedback_admin.sql', '0004_school_region.sql']) {
    const sql = await (await origFetch('./migrations/' + file)).text();
    for (const stmt of sql.split(';').map((x) => x.replace(/--.*$/gm, '').trim()).filter(Boolean)) { try { db.run(stmt); } catch { /* 이미 적용됨 */ } }
  }
  let info = null;
  try { info = JSON.parse(localStorage.getItem(INFO) || 'null'); } catch { info = null; }
  if (!restored || !info) info = await seed();
  return info;
})();

window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith('/api/')) return origFetch(input, init);
  await ready;
  return call(appJar, init.method || 'GET', url, init.body !== undefined ? JSON.parse(init.body) : undefined)
    .catch((e) => new Response(JSON.stringify({ error: 'server_error', message: String(e.message) }), { status: 500 }));
};

// ---- 데모 안내 상자
ready.then((info) => {
  const box = document.createElement('details');
  box.className = 'demo-panel no-print';
  box.innerHTML = `<summary>미리보기 데모 안내</summary><div class="demo-body"></div>`;
  const body = box.querySelector('.demo-body');
  const p = (t) => { const e = document.createElement('p'); e.textContent = t; body.append(e); return e; };
  p('실제 서버 코드를 이 브라우저 안에서 돌리는 체험판이에요. 내용은 이 브라우저에만 저장되고 다른 기기와 공유되지 않아요. 예시 이름은 가상의 이름이에요.');
  p(`학급 코드: ${info.code}`);
  for (const s of info.pins) p(`${s.number}번 ${s.name} PIN: ${s.pin}`);
  const famLine = p('1번 가족 비밀번호: 불러오는 중…');
  (async () => {
    try {
      const jar = new Map();
      await call(jar, 'POST', '/api/teacher/login', { username: 'demo', password: 'demo1234' });
      const d = await (await call(jar, 'GET', `/api/teacher/classes/${info.classId}`)).json();
      const s1 = d.students.find((x) => x.number === 1);
      famLine.textContent = `학부모 입장: 학급 코드 ${info.code} + 1번 + 가족 비밀번호 ${s1.family_pin}`;
    } catch { famLine.textContent = '가족 비밀번호는 선생님 관리실 › 배달 탭에서 볼 수 있어요.'; }
  })();
  p(`선생님 관리실: [내 학급 관리]에서 학급 코드 ${info.code} + 선생님 비밀번호 demo1234`);
  p('전체 관리자 화면: 첫 화면 맨 아래 [관리자] 또는 주소 #/admin · 비밀번호 admin1234 (실제 서버에서는 ADMIN_PASSWORD 비밀값으로 정해요)');
  const mk = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', fn); body.append(b); return b; };
  mk('1번 보호자 QR 링크로 바로 열기', () => { location.hash = `#/parent?t=${info.token}`; });
  mk('공개 시각을 1분 뒤로 바꾸기', async () => {
    const jar = new Map();
    await call(jar, 'POST', '/api/teacher/login', { username: 'demo', password: 'demo1234' });
    await call(jar, 'PATCH', `/api/teacher/classes/${info.classId}`, { opens_at: Date.now() + 60000 });
    location.hash = '#/parent'; location.reload();
  });
  mk('데모 처음 상태로 되돌리기', () => { try { localStorage.removeItem(STORE); localStorage.removeItem(INFO); } catch { /* */ } location.hash = '#/'; location.reload(); });
  document.body.append(box);
});
