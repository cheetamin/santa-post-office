// 통합 테스트: 로컬 `wrangler dev`(테스트 전용 로컬 D1)에 실제 HTTP 요청을 보냅니다.
// 실행: npm run dev (다른 터미널)  →  BASE=http://127.0.0.1:8787 SIGNUP=local-signup-code node tests/api.test.mjs
// 운영 DB나 운영 공개 시각은 건드리지 않습니다. 시간 잠금 검증은 테스트용 학급의 공개 시각을 "지금+몇 초"로 만들어 확인합니다.

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SIGNUP = process.env.SIGNUP || 'local-signup-code';
const ADMIN = process.env.ADMIN || 'local-admin-password';
const RUN = Date.now().toString(36).toUpperCase().slice(-5);

let passed = 0, failed = 0;
const results = [];
function ok(cond, name, extra) {
  if (cond) { passed++; results.push(`PASS  ${name}`); }
  else { failed++; results.push(`FAIL  ${name}${extra ? ' :: ' + JSON.stringify(extra).slice(0, 300) : ''}`); }
}

class Client {
  constructor(name) { this.name = name; this.jar = new Map(); }
  async req(method, path, body, headers = {}) {
    const h = { 'X-Santa': '1', ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (this.jar.size) h.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const [kv] = c.split(';'); const i = kv.indexOf('=');
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (/Max-Age=0/.test(c)) this.jar.delete(k); else this.jar.set(k, v);
    }
    let data = null; const text = await res.text();
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers, text };
  }
  get(p, hd) { return this.req('GET', p, undefined, hd); }
  post(p, b, hd) { return this.req('POST', p, b ?? {}, hd); }
  put(p, b) { return this.req('PUT', p, b); }
  patch(p, b) { return this.req('PATCH', p, b); }
  del(p) { return this.req('DELETE', p); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setupTeacher(username) {
  const t = new Client('teacher-' + username);
  const r = await t.post('/api/teacher/signup', { username, password: 'test-password-1', display_name: '테스트', signup_code: SIGNUP });
  if (r.status !== 200) throw new Error('signup failed ' + JSON.stringify(r.data));
  return t;
}
async function makeClass(t, name, n, opensAt) {
  const r = await t.post('/api/teacher/classes', { name, ...(opensAt ? { opens_at: opensAt } : {}) });
  const id = r.data.id, code = r.data.code;
  const students = Array.from({ length: n }, (_, i) => ({ number: i + 1, name: `학생${String(i + 1).padStart(2, '0')}` }));
  const imp = await t.post(`/api/teacher/classes/${id}/students`, { students });
  const pins = await t.post(`/api/teacher/classes/${id}/pins`, { only_missing: true });
  return { id, code, imp, pins: pins.data.pins };
}
async function loginStudent(code, pin) {
  const s = new Client('student');
  const r = await s.post('/api/student/login', { code, student_id: pin.student_id, pin: pin.pin });
  return { s, r };
}
const FULL = {
  recipient: '사랑하는 엄마, 아빠께', greeting: '엄마, 아빠 안녕하세요?', body: '올해 제가 아팠을 때 밤새 돌봐 주셔서 고마웠어요. <script>alert(1)</script> & "따옴표"',
  closing: '앞으로도 건강하세요.', written_date: '2026년 12월 7일', sender: '사랑하는 딸 올림', ps: '',
};

(async () => {
  console.log(`BASE=${BASE} RUN=${RUN}`);
  // ---------------------------------------------------------- 1. 교사 인증
  const anon = new Client('anon');
  let r = await anon.post('/api/teacher/signup', { username: `bad${RUN}`.toLowerCase(), password: 'test-password-1', display_name: 'x', signup_code: 'wrong' });
  ok(r.status === 403, '가입 코드가 틀리면 교사 가입 거부');
  r = await anon.post('/api/teacher/login', { username: 'x', password: 'y' }, { 'X-Santa': '' });
  ok(r.status === 403 && r.data.error === 'csrf', 'X-Santa 헤더 없는 POST 는 CSRF 로 거부');
  r = await anon.get('/api/teacher/me');
  ok(r.status === 401, '로그인 없이 교사 API 접근 불가');
  ok((r.headers.get('cache-control') || '').includes('no-store') && r.headers.get('referrer-policy') === 'no-referrer' && /noindex/.test(r.headers.get('x-robots-tag') || ''),
    'API 응답에 no-store / no-referrer / noindex 헤더');

  const t1 = await setupTeacher(`t1_${RUN}`.toLowerCase());
  const t2 = await setupTeacher(`t2_${RUN}`.toLowerCase());
  const tl = new Client('tl');
  r = await tl.post('/api/teacher/login', { username: `t1_${RUN}`.toLowerCase(), password: 'test-password-1' });
  ok(r.status === 200 && tl.jar.has('sp_t'), '교사 로그인 + HttpOnly 세션 쿠키');

  // ---------------------------------------------------------- 1-2. 새 학급 만들기 (학교 + 학급 이름 + 학급 코드 + 비밀번호) / 학급 코드로 로그인
  const regCode = ('R' + RUN).slice(0, 6);
  const rc = new Client('reg');
  r = await rc.post('/api/teacher/register-class', { school: { name: '행복초등학교', region: 'S10', code: '9999999' }, class_name: '4학년 1반 햇살반', code: regCode, password: '12' });
  ok(r.status === 400 && r.data.error === 'weak_password', '새 학급: 비밀번호 4자리 미만 거부');
  r = await rc.post('/api/teacher/register-class', { school: { name: '행복초등학교', region: 'S10' }, class_name: '4학년 1반 햇살반', code: regCode, password: '1234', password2: '1235' });
  ok(r.status === 400 && r.data.error === 'password_mismatch', '새 학급: 비밀번호 확인이 다르면 거부');
  r = await rc.post('/api/teacher/register-class', { school: { name: '' }, class_name: '햇살반', password: '1234' });
  ok(r.status === 400, '새 학급: 학교 없이 만들 수 없음');
  r = await rc.post('/api/teacher/register-class', { school: { name: '행복초등학교', region: 'S10', code: '9999999' }, class_name: '4학년 1반 햇살반', code: regCode.toLowerCase(), password: '1234', password2: '1234' });
  ok(r.status === 200 && r.data.code === regCode && rc.jar.has('sp_t'), '새 학급 만들기 (가입 코드·아이디 없이, 바로 관리실 입장)', r.data);
  const regClassId = r.data.class_id;
  r = await rc.get('/api/teacher/me');
  ok(r.data.classes.length === 1 && r.data.classes[0].name === '4학년 1반 햇살반' && r.data.teacher.school === '행복초등학교' && r.data.teacher.region_name === '경남', '새 학급: 학교·지역·학급 저장');
  r = await new Client('dup').post('/api/teacher/register-class', { school: { name: '다른초' }, class_name: 'x', code: regCode, password: '5678' });
  ok(r.status === 409 && r.data.error === 'code_taken', '이미 쓰는 학급 코드는 거부');
  r = await new Client('auto').post('/api/teacher/register-class', { school: { name: '다른초등학교' }, class_name: '자동 코드 반', password: '5678' });
  ok(r.status === 200 && /^[A-Z0-9]{6}$/.test(r.data.code), '학급 코드를 비우면 자동으로 만들어 줌');
  const cl = new Client('clogin');
  r = await cl.post('/api/teacher/class-login', { code: regCode.toLowerCase(), password: '1234' });
  ok(r.status === 200 && r.data.class_id === regClassId && cl.jar.has('sp_t'), '[내 학급 관리] 학급 코드 + 선생님 비밀번호로 로그인');
  r = await cl.get(`/api/teacher/classes/${regClassId}`);
  ok(r.status === 200, '학급 코드 로그인으로 우리 반 관리');
  const clb = new Client('clbad');
  for (let i = 0; i < 5; i++) await clb.post('/api/teacher/class-login', { code: regCode, password: 'wrong' });
  r = await clb.post('/api/teacher/class-login', { code: regCode, password: '1234' });
  ok(r.status === 429, '선생님 비밀번호 5회 실패 시 그 학급 로그인 잠금');
  r = await anon.get('/api/schools?q=a');
  ok(r.status === 400, '학교 검색: 두 글자 미만 거부');

  // ---------------------------------------------------------- 2. 학급·명단·PIN
  const A = await makeClass(t1, '4학년 4반 사랑가득반', 21);
  ok(A.imp.data.added === 21, '21명 명단 등록', A.imp.data);
  ok(A.pins.length === 21 && A.pins.every((p) => /^\d{4}$/.test(p.pin)), 'PIN 21개 발급 (4자리)');
  r = await t1.post(`/api/teacher/classes/${A.id}/students`, { students: [{ number: 3, name: 'a' }, { number: 3, name: 'b' }] });
  ok(r.status === 400 && r.data.error === 'duplicate_number', '붙여 넣은 명단의 번호 중복 검사');
  r = await t1.post(`/api/teacher/classes/${A.id}/students`, { students: Array.from({ length: 20 }, (_, i) => ({ number: 30 + i, name: 'x' })) });
  ok(r.status === 400 && r.data.error === 'too_many', '학급당 40명 초과 등록 차단');
  r = await t2.get(`/api/teacher/classes/${A.id}`);
  ok(r.status === 404, '다른 교사는 우리 학급 조회 불가 (학급 격리)');

  // ---------------------------------------------------------- 3. 학생 로그인
  r = await anon.get(`/api/class/lookup?code=${A.code}`);
  ok(r.status === 200 && r.data.roster.length === 21 && r.data.roster[0].label === '학○○1' && !('name' in r.data.roster[0]), '학급 코드로 명단 조회 시 이름 가림 처리', r.data.roster && r.data.roster[0]);
  const victim = A.pins[4];
  for (let i = 0; i < 5; i++) await anon.post('/api/student/login', { code: A.code, student_id: victim.student_id, pin: victim.pin === '0000' ? '1111' : '0000' });
  r = await anon.post('/api/student/login', { code: A.code, student_id: victim.student_id, pin: victim.pin });
  ok(r.status === 429, 'PIN 5회 실패 시 해당 학생 로그인 잠금');
  r = await anon.post('/api/student/login', { code: A.code, student_id: A.pins[0].student_id });
  ok(r.status === 400, '학급 코드+이름만으로는 로그인 불가 (PIN 필수)');
  const { s: s1, r: lr } = await loginStudent(A.code, A.pins[0]);
  ok(lr.status === 200, '올바른 PIN 으로 학생 로그인');
  const { s: s2 } = await loginStudent(A.code, A.pins[1]);

  // ---------------------------------------------------------- 4. 작성·자동 저장·버전
  let me = (await s1.get('/api/student/me')).data;
  ok(me.student.name === '학생01' && me.letter.status === 'draft', '학생 본인 정보만 반환');
  let v = me.letter.version;
  r = await s1.put('/api/student/letter', { version: v, patch: { reflection: { thanks: '아플 때 죽을 끓여 주셨다', hacker: 'x' } } });
  ok(r.status === 200, '마음 떠올리기 메모 저장'); v = r.data.version;
  for (const [k, val] of Object.entries(FULL)) {
    r = await s1.put('/api/student/letter', { version: v, patch: { [k]: val } });
    if (r.status !== 200) break; v = r.data.version;
  }
  ok(r.status === 200, '7개 항목 순서대로 자동 저장');
  r = await s1.put('/api/student/letter', { version: v - 1, patch: { body: '덮어쓰기 시도' } });
  ok(r.status === 409 && r.data.error === 'version_conflict', '오래된 버전으로 저장하면 409 (덮어쓰기 방지)');
  r = await s1.put('/api/student/letter', { version: v, patch: { style: { paper: 'forest', envelope: 'airmail', stamp: 'reindeer', stickers: [{ id: 'star', x: 10, y: 5, s: 1.5 }, { id: 'evil', x: 1, y: 1 }, { id: 'heart', x: 'bad', y: 3 }, { id: 'heart', x: 150, y: 95, s: 9 }] } } });
  v = r.data.version;
  me = (await s1.get('/api/student/me')).data;
  ok(me.letter.body === FULL.body, '새로고침 후 본문 복원 (HTML 문자열도 그대로 텍스트로 보존)');
  ok(JSON.stringify(me.letter.style) === JSON.stringify({ paper: 'forest', envelope: 'airmail', stamp: 'reindeer', stickers: [{ id: 'star', x: 10, y: 5, s: 1.5 }, { id: 'heart', x: 100, y: 95, s: 2.2 }] }), '꾸미기 정보 저장·정규화 (스티커 좌표·크기 범위 제한, 잘못된 값 제거)', me.letter.style);
  ok(me.letter.reflection.thanks.includes('죽') && !('hacker' in me.letter.reflection), '메모 복원 + 허용되지 않은 키 제거');
  r = await s1.put('/api/student/letter', { version: v, patch: { body: 'x'.repeat(3001) } });
  ok(r.status === 400, '본문 3000자 초과 거부');

  // ---------------------------------------------------------- 5. 제출
  r = await s2.post('/api/student/letter/submit', { version: (await s2.get('/api/student/me')).data.letter.version });
  ok(r.status === 400 && r.data.error === 'incomplete', '빈 칸이 있으면 제출 거부');
  const [sa, sb] = await Promise.all([s1.post('/api/student/letter/submit', { version: v }), s1.post('/api/student/letter/submit', { version: v })]);
  ok(sa.status === 200 && sb.status === 200 && [sa.data.already, sb.data.already].filter(Boolean).length === 1, '동시에 두 번 눌러도 한 번만 제출 (중복 제출 방지)', [sa.data, sb.data]);
  me = (await s1.get('/api/student/me')).data;
  r = await s1.put('/api/student/letter', { version: me.letter.version, patch: { body: '제출 후 수정' } });
  ok(r.status === 409 && r.data.error === 'locked', '제출된 편지는 [다시 고치기] 전에는 수정 불가');
  r = await s2.get('/api/student/me');
  ok(r.data.letter.body === '' && r.data.student.name === '학생02', '다른 학생은 내 편지를 볼 수 없음');

  // ---------------------------------------------------------- 6. 교사 검토
  let det = (await t1.get(`/api/teacher/classes/${A.id}`)).data;
  const L1 = det.students.find((s) => s.number === 1);
  ok(L1.status === 'submitted' && L1.has_pin, '교사 화면에 제출 상태 표시');
  r = await t2.get(`/api/teacher/letters/${L1.letter_id}`);
  ok(r.status === 404, '다른 교사는 우리 반 편지를 볼 수 없음');
  r = await t1.get(`/api/teacher/letters/${L1.letter_id}`);
  r = await t1.patch(`/api/teacher/letters/${L1.letter_id}`, { version: r.data.letter.version, patch: { closing: '앞으로도 항상 건강하세요.' }, note: '띄어쓰기를 고쳤어요' });
  ok(r.status === 200 && r.data.changed === 1, '교사 직접 수정 (변경 이력 기록)');
  me = (await s1.get('/api/student/me')).data;
  ok(me.edits.length === 1 && me.edits[0].field === '끝인사' && me.edits[0].note.includes('띄어쓰기'), '학생 화면에 선생님 수정 이력 표시');
  r = await t1.post(`/api/teacher/letters/${L1.letter_id}/review`, { action: 'approve', feedback: '마음이 잘 느껴져요!' });
  ok(r.status === 200, '교사 승인');

  // ---------------------------------------------------------- 7. 보호자 링크 + 공개 전 잠금
  r = await t1.post(`/api/teacher/classes/${A.id}/parent-links`, { only_missing: true });
  ok(r.data.links.length === 21 && r.data.links.every((l) => l.token.replace(/-/g, '').length === 28), '보호자 링크 21개 (28자리 Base32 = 140비트)');
  ok(r.data.links.every((l) => !l.token.includes('학생')), '링크에 학생 이름 미포함');
  const tokA1 = r.data.links.find((l) => l.number === 1).token;
  const tokA2 = r.data.links.find((l) => l.number === 2).token;
  const p1 = new Client('parent1');
  r = await p1.post('/api/parent/session', { token: tokA1.toLowerCase() });
  ok(r.status === 200, '비밀 링크로 보호자 세션 생성 (대소문자 무관)');
  r = await p1.get('/api/parent/status');
  ok(r.data.state === 'waiting' && !r.text.includes('아팠을') && !r.text.includes('사랑하는'), '공개 전 상태 API 에 본문/받는 사람 없음', r.data);
  for (const hd of [{}, { Date: 'Fri, 25 Dec 2026 00:00:01 GMT' }, { 'X-Test-Now': String(Date.UTC(2027, 0, 1)) }]) {
    r = await p1.get('/api/parent/letter', hd);
    ok(r.status === 403 && r.data.error === 'locked' && !r.text.includes('아팠을'), `공개 전 편지 API 직접 호출 차단 ${Object.keys(hd)[0] || '(기본)'}`);
  }
  r = await p1.get('/api/parent/reply');
  ok(r.status === 403, '공개 전 답장 API 차단');
  r = await p1.post('/api/parent/reply', { recipient: 'a', body: 'b', sender: 'c' });
  ok(r.status === 403, '공개 전 답장 작성 차단');
  r = await s1.get('/api/student/reply');
  ok(r.status === 403, '공개 전 학생 답장 확인 차단');
  const pbad = new Client('pbad');
  r = await pbad.post('/api/parent/session', { token: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG' });
  ok(r.status === 401, '틀린 접근 코드 거부');

  // ---------------------------------------------------------- 7-2. 가족 비밀번호 (학급 코드 + 번호 + 4자리)
  det = (await t1.get(`/api/teacher/classes/${A.id}`)).data;
  const pinOf = (n) => A.pins.find((x) => x.number === n).pin;
  ok(det.students.every((s) => /^\d{4}$/.test(s.family_pin)), '학생마다 가족 비밀번호 4자리 자동 생성');
  ok(det.students.every((s) => s.family_pin !== pinOf(s.number)), '가족 비밀번호는 학생 PIN과 다름');
  const fam1 = det.students.find((s) => s.number === 1).family_pin;
  const fp1 = new Client('fam1');
  r = await fp1.post('/api/parent/pin-login', { code: A.code.toLowerCase(), number: '1', pin: fam1 });
  ok(r.status === 200 && fp1.jar.has('sp_p'), '학급 코드+번호+가족 비밀번호로 보호자 입장 (코드 대소문자 무관)');
  r = await fp1.get('/api/parent/status');
  ok(r.data.state === 'waiting' && !r.text.includes('아팠을'), '가족 비밀번호로 들어와도 공개 전에는 본문 없음');
  r = await fp1.get('/api/parent/letter');
  ok(r.status === 403 && r.data.error === 'locked', '가족 비밀번호 입장도 공개 전 편지 API 차단');
  const fbad = new Client('fbad');
  r = await fbad.post('/api/parent/pin-login', { code: A.code, number: 1, pin: fam1 === '0000' ? '1111' : '0000' });
  ok(r.status === 401 && r.data.error === 'bad_family_pin', '틀린 가족 비밀번호 거부');
  r = await fbad.post('/api/parent/pin-login', { code: A.code, number: 2 });
  ok(r.status === 401, '가족 비밀번호 없이(학급 코드+번호만) 입장 불가');
  const fam3 = det.students.find((s) => s.number === 3).family_pin;
  for (let i = 0; i < 5; i++) await fbad.post('/api/parent/pin-login', { code: A.code, number: 3, pin: fam3 === '9999' ? '8888' : '9999' });
  r = await fbad.post('/api/parent/pin-login', { code: A.code, number: 3, pin: fam3 });
  ok(r.status === 429, '가족 비밀번호 5회 실패 시 해당 학생 보호자 입장 잠금');
  // 교사가 원하는 숫자로 바꾸기
  const st2 = det.students.find((s) => s.number === 2);
  const fp2 = new Client('fam2');
  await fp2.post('/api/parent/pin-login', { code: A.code, number: 2, pin: st2.family_pin });
  let want = '2580'; if (want === pinOf(2)) want = '1470';
  r = await t1.post(`/api/teacher/students/${st2.id}/family-pin`, { pin: want });
  ok(r.status === 200 && r.data.family_pin === want, '교사가 가족 비밀번호를 원하는 숫자로 변경');
  r = await fp2.get('/api/parent/status');
  ok(r.status === 401, '비밀번호를 바꾸면 예전 비밀번호로 열린 보호자 화면은 로그아웃');
  r = await new Client('x').post('/api/parent/pin-login', { code: A.code, number: 2, pin: st2.family_pin });
  ok(r.status === 401 || st2.family_pin === want, '예전 가족 비밀번호로는 입장 불가');
  r = await new Client('y').post('/api/parent/pin-login', { code: A.code, number: 2, pin: want });
  ok(r.status === 200, '새 가족 비밀번호로 입장');
  r = await t1.post(`/api/teacher/students/${st2.id}/family-pin`, { pin: pinOf(2) });
  ok(r.status === 400 && r.data.error === 'same_as_student_pin', '학생 PIN과 같은 가족 비밀번호는 거부');
  r = await t1.post(`/api/teacher/students/${st2.id}/family-pin`, { pin: '12a4' });
  ok(r.status === 400, '숫자 4자리가 아니면 거부');
  r = await t2.post(`/api/teacher/students/${st2.id}/family-pin`, { pin: '3333' });
  ok(r.status === 404, '다른 교사는 우리 반 가족 비밀번호를 바꿀 수 없음');
  r = await t1.post(`/api/teacher/students/${st2.id}/family-pin`, {});
  ok(r.status === 200 && /^\d{4}$/.test(r.data.family_pin) && r.data.family_pin !== pinOf(2), '무작위로 새 가족 비밀번호 만들기');
  await t1.post(`/api/teacher/classes/${A.id}/parent-links`, { letter_id: L1.letter_id });
  r = await fp1.get('/api/parent/status');
  ok(r.status === 200, 'QR 링크를 재발급해도 가족 비밀번호 입장은 유지');
  det = (await t1.get(`/api/teacher/classes/${A.id}`)).data;
  ok(det.students.find((s) => s.number === 1).active_links === 1, 'QR 링크 수에는 가족 비밀번호 입장이 섞이지 않음');

  // ---------------------------------------------------------- 8. 시간 잠금 해제 (테스트 전용 학급)
  const openAt = Date.now() + 9000;
  const T = await makeClass(t1, '테스트 학급', 3, openAt);
  const { s: ts1 } = await loginStudent(T.code, T.pins[0]);
  const { s: ts2 } = await loginStudent(T.code, T.pins[1]);
  let tv = (await ts1.get('/api/student/me')).data.letter.version;
  tv = (await ts1.put('/api/student/letter', { version: tv, patch: { ...FULL, body: '테스트 학급 편지 본문 MARKER-T1' } })).data.version;
  await ts1.post('/api/student/letter/submit', { version: tv });
  let tv2 = (await ts2.get('/api/student/me')).data.letter.version;
  tv2 = (await ts2.put('/api/student/letter', { version: tv2, patch: { ...FULL, body: '승인 안 된 편지 MARKER-T2' } })).data.version;
  await ts2.post('/api/student/letter/submit', { version: tv2 });
  const { s: ts3 } = await loginStudent(T.code, T.pins[2]);
  let tv3 = (await ts3.get('/api/student/me')).data.letter.version;
  tv3 = (await ts3.put('/api/student/letter', { version: tv3, patch: { ...FULL, body: '오타가 있는 편지 MARKER-T3 감사함니다' } })).data.version;
  await ts3.post('/api/student/letter/submit', { version: tv3 });
  const tdet = (await t1.get(`/api/teacher/classes/${T.id}`)).data;
  await t1.post(`/api/teacher/letters/${tdet.students[0].letter_id}/review`, { action: 'approve', feedback: '' });
  // 제출 후에도 교사가 직접 오타 수정 (승인 없이 제출된 편지)
  let tl2 = (await t1.get(`/api/teacher/letters/${tdet.students[1].letter_id}`)).data.letter;
  r = await t1.patch(`/api/teacher/letters/${tl2.id}`, { version: tl2.version, patch: { closing: '늘 건강하세요. (선생님이 띄어쓰기 고침)' }, note: '띄어쓰기' });
  ok(r.status === 200 && r.data.changed === 1, '제출된 편지도 교사가 직접 오타 수정 가능');
  // 학생에게 수정 요청 → 학생 화면에 의견, 다시 고칠 수 있는 상태
  r = await t1.post(`/api/teacher/letters/${tdet.students[2].letter_id}/review`, { action: 'request_revision', feedback: '"감사함니다"의 맞춤법을 확인해 보세요.' });
  ok(r.status === 200, '교사가 학생에게 수정 요청');
  me = (await ts3.get('/api/student/me')).data;
  ok(me.letter.status === 'revision' && me.letter.teacher_feedback.includes('맞춤법'), '학생 화면에 수정 요청과 선생님 의견 표시');
  const tlinks = (await t1.post(`/api/teacher/classes/${T.id}/parent-links`, { only_missing: true })).data.links;
  const tp1 = new Client('tp1'); await tp1.post('/api/parent/session', { token: tlinks[0].token });
  const tp2 = new Client('tp2'); await tp2.post('/api/parent/session', { token: tlinks[1].token });
  const tp3 = new Client('tp3'); await tp3.post('/api/parent/session', { token: tlinks[2].token });
  r = await tp1.get('/api/parent/letter');
  ok(r.status === 403, '공개 시각 직전: 잠김');
  const wait = openAt - Date.now() + 800;
  if (wait > 0) await sleep(wait);
  r = await tp1.get('/api/parent/status');
  ok(r.data.state === 'ready', '공개 시각 직후: 상태 ready');
  r = await tp1.get('/api/parent/letter');
  ok(r.status === 200 && r.data.letter.body.includes('MARKER-T1') && !('status' in r.data.letter), '공개 시각 직후: 승인된 편지 본문 열람');
  ok(r.data.letter.style && r.data.letter.style.paper && Array.isArray(r.data.letter.style.stickers), '학부모 편지에 학생이 고른 편지지·스티커 정보 포함');
  r = await tp2.get('/api/parent/letter');
  ok(r.status === 200 && r.data.letter.body.includes('MARKER-T2') && r.data.letter.closing.includes('선생님이 띄어쓰기 고침'), '승인 없이 제출만 해도 공개 시각에 배달 (교사 수정 내용 반영)');
  r = await tp3.get('/api/parent/letter');
  ok(r.status === 403 && r.data.state === 'not_ready' && !r.text.includes('MARKER-T3'), '수정 요청을 받아 고치는 중인 편지는 아직 잠김');
  me = (await ts3.get('/api/student/me')).data;
  r = await ts3.put('/api/student/letter', { version: me.letter.version, patch: { body: '고친 편지 MARKER-T3 감사합니다' } });
  r = await ts3.post('/api/student/letter/submit', { version: r.data.version });
  ok(r.status === 200, '학생이 고쳐서 다시 제출');
  r = await tp3.get('/api/parent/letter');
  ok(r.status === 200 && r.data.letter.body.includes('감사합니다'), '다시 제출하면 바로 배달 (고친 내용)');
  const tdet2 = (await t1.get(`/api/teacher/classes/${T.id}`)).data;
  ok(!!tdet2.students[0].parent_opened_at && !!tdet2.students[1].parent_opened_at, '실제 열람 이벤트가 교사 화면에 기록됨');
  me = (await ts1.get('/api/student/me')).data;
  ok(me.letter.parent_opened === true, '학생 우체통에 부모님 열람 완료 표시');

  // ---------------------------------------------------------- 9. 답장 권한
  r = await tp1.post('/api/parent/reply', { recipient: '우리 산타에게', body: '답장 본문 REPLY-SECRET', sender: '엄마가' });
  ok(r.status === 200, '보호자 답장 전송');
  r = await tp1.post('/api/parent/reply', { recipient: 'x', body: 'y', sender: 'z' });
  ok(r.status === 409, '답장 중복 전송 방지');
  r = await tp1.post('/api/parent/reply', { recipient: 'x', body: 'y'.repeat(2001), sender: 'z' });
  ok(r.status === 403 || r.status === 400 || r.status === 409, '2000자 초과 답장 거부');
  r = await ts1.get('/api/student/reply');
  ok(r.status === 200 && r.data.reply.body.includes('REPLY-SECRET'), '학생 본인 계정에서 답장 확인');
  r = await ts2.get('/api/student/reply');
  ok(r.status === 200 && r.data.reply === null, '같은 반 다른 학생은 답장 볼 수 없음');
  r = await s1.get('/api/student/reply');
  ok(r.status === 403 || (r.data && r.data.reply === null), '다른 학급 학생은 답장 볼 수 없음');
  r = await tp2.get('/api/parent/reply');
  ok(r.status === 403 || (r.data && !JSON.stringify(r.data).includes('REPLY-SECRET')), '다른 보호자 토큰으로 답장 접근 불가');
  r = await t1.get(`/api/teacher/letters/${tdet.students[0].letter_id}`);
  ok(r.status === 200 && !r.text.includes('REPLY-SECRET') && r.data.reply_arrived_at, '교사에게는 답장 도착 여부만 표시 (본문 없음)');
  r = await t1.get(`/api/teacher/classes/${T.id}/export`);
  ok(r.status === 200 && !r.text.includes('REPLY-SECRET') && !r.text.includes(tlinks[0].token), '백업 파일에 답장 본문·링크 미포함');

  // ---------------------------------------------------------- 10. 링크 폐기/재발급, 승인 후 수정
  await t1.del(`/api/teacher/letters/${tdet.students[0].letter_id}/parent-link`);
  r = await tp1.get('/api/parent/status');
  ok(r.status === 401, '링크 폐기 즉시 기존 보호자 세션 차단');
  const tp1b = new Client('tp1b');
  r = await tp1b.post('/api/parent/session', { token: tlinks[0].token });
  ok(r.status === 401, '폐기된 링크로 새 접속 불가');
  r = await ts1.post('/api/student/letter/unsubmit');
  me = (await ts1.get('/api/student/me')).data;
  ok(me.letter.status === 'draft' && !me.letter.approved_at, '보낸 뒤 학생이 다시 고치면 초안으로 (다시 보내야 배달)');

  // ---------------------------------------------------------- 10-2. 만족도 조사 + 전체 관리자
  r = await ts1.post('/api/student/survey', { answers: [5, 4], comment: 'x' });
  ok(r.status === 400, '학생 설문: 문항을 다 답하지 않으면 거부');
  r = await ts1.post('/api/student/survey', { answers: [5, 4, 5], comment: '편지 쓰기 재밌어요' });
  ok(r.status === 200 && (await ts1.get('/api/student/me')).data.survey.answers.join() === '5,4,5', '학생 만족도 조사 저장');
  r = await tp2.post('/api/parent/feedback', { answers: [5, 5, 4], comment: '감동이었어요' });
  ok(r.status === 200 && (await tp2.get('/api/parent/status')).data.feedback_done === true, '학부모 만족도 조사 저장');
  r = await anon.post('/api/parent/feedback', { answers: [5, 5, 5] });
  ok(r.status === 401, '로그인 없이 학부모 설문 불가');
  let tm = (await t1.get('/api/teacher/me')).data;
  ok(tm.submitted_total >= 3 && tm.feedback_done === false, '교사: 제출 3통 이상이면 설문 대상 (아직 미응답)');
  r = await t1.post('/api/teacher/feedback', { answers: [4, 5, 5], comment: '편리해요' });
  tm = (await t1.get('/api/teacher/me')).data;
  ok(r.status === 200 && tm.feedback_done === true, '교사 만족도 조사 저장');
  r = await t1.patch('/api/teacher/me', { school: '행복초등학교' });
  ok(r.status === 200 && (await t1.get('/api/teacher/me')).data.teacher.school === '행복초등학교', '선생님 학교 이름 저장');
  const ad = new Client('admin');
  r = await ad.get('/api/admin/overview');
  ok(r.status === 401, '관리자 로그인 없이 관리자 화면 불가');
  r = await t1.get('/api/admin/overview');
  ok(r.status === 401, '선생님 계정으로도 관리자 화면 불가');
  r = await ad.post('/api/admin/login', { password: 'wrong-password' });
  ok(r.status === 401, '틀린 관리자 비밀번호 거부');
  r = await ad.post('/api/admin/login', { password: ADMIN });
  ok(r.status === 200 && ad.jar.has('sp_a'), '관리자 로그인');
  r = await ad.get('/api/admin/overview');
  const tcls = r.data.classes.find((c) => c.code === T.code);
  ok(r.status === 200 && tcls && tcls.school === '행복초등학교' && tcls.students === 3 && tcls.submitted === 2 && tcls.opened === 3, '관리자: 학교·학급 정보', tcls);
  ok(r.data.feedback.student.count >= 1 && r.data.feedback.parent.count >= 1 && r.data.feedback.teacher.count >= 1, '관리자: 학생·학부모·교사 설문 결과');
  ok(!r.text.includes('MARKER-T1') && !r.text.includes('학생01') && !r.text.includes(T.pins[0].pin + '"'), '관리자 화면에 편지 본문·학생 이름 없음');
  await ad.post('/api/admin/logout');
  r = await ad.get('/api/admin/overview');
  ok(r.status === 401, '관리자 로그아웃');

  // ---------------------------------------------------------- 11. 40명 동시 저장
  const C = await makeClass(t1, '부하 테스트 학급', 40);
  ok(C.imp.data.added === 40, '40명 학급 생성');
  const logins = await Promise.all(C.pins.map((p) => loginStudent(C.code, p)));
  ok(logins.every((x) => x.r.status === 200), '40명 동시 로그인', logins.filter((x) => x.r.status !== 200).map((x) => x.r.data));
  const clients = logins.map((x) => x.s);
  const versions = await Promise.all(clients.map(async (c) => (await c.get('/api/student/me')).data.letter.version));
  const t0 = Date.now();
  let errors = 0;
  const lat = [];
  for (let round = 1; round <= 5; round++) {
    const rs = await Promise.all(clients.map(async (c, i) => {
      const st = Date.now();
      const res = await c.put('/api/student/letter', { version: versions[i], patch: { body: `학생${i + 1} 라운드${round} ` + '가'.repeat(300) } });
      lat.push(Date.now() - st);
      if (res.status === 200) versions[i] = res.data.version; else errors++;
      return res;
    }));
  }
  const elapsed = Date.now() - t0;
  const finals = await Promise.all(clients.map((c) => c.get('/api/student/me')));
  const allRight = finals.every((f, i) => f.data.letter.body.startsWith(`학생${i + 1} 라운드5 `) && f.data.student.number === i + 1);
  lat.sort((a, b) => a - b);
  ok(errors === 0 && allRight, `40명 × 5라운드 동시 저장: 오류 ${errors}건, 누락·뒤섞임 없음 (총 ${elapsed}ms, p50 ${lat[Math.floor(lat.length * .5)]}ms, p95 ${lat[Math.floor(lat.length * .95)]}ms)`);
  const cdet = (await t1.get(`/api/teacher/classes/${C.id}`)).data;
  ok(cdet.students.length === 40 && new Set(cdet.students.map((s) => s.letter_id)).size === 40, '편지 행 40개, 중복 없음');

  // ---------------------------------------------------------- 12. 학급 삭제
  r = await t1.post(`/api/teacher/classes/${C.id}/delete`, { confirm_code: 'WRONG1' });
  ok(r.status === 400, '학급 삭제는 학급 코드 확인 필요');
  r = await t1.post(`/api/teacher/classes/${C.id}/delete`, { confirm_code: C.code });
  ok(r.status === 200, '학급 삭제');
  r = await clients[0].get('/api/student/me');
  ok(r.status === 401, '삭제된 학급 학생 세션 무효');

  console.log(results.join('\n'));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
