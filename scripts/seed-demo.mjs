// 로컬 개발·시연용 예시 데이터 (실제 학생 정보가 아닙니다)
// 실행: BASE=http://127.0.0.1:8787 SIGNUP=local-signup-code node scripts/seed-demo.mjs
// 출력되는 학급 코드 / PIN / 보호자 링크로 화면을 둘러볼 수 있어요.

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SIGNUP = process.env.SIGNUP || 'local-signup-code';
const OPENS_AT = process.env.OPENS_AT ? Number(process.env.OPENS_AT) : undefined;

const jar = new Map();
async function call(method, path, body) {
  const headers = { 'X-Santa': '1' };
  if (body) headers['Content-Type'] = 'application/json';
  if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.message}`);
  return data;
}

const NAMES = ['김하윤', '박지호', '이서연', '정민준', '최예린', '강도윤', '조수아', '윤시우', '장하린', '임준서', '한지유', '오은우', '서아린', '신유준', '권나은', '황지안', '안로운', '송다온', '류하람', '전이현', '홍채원'];

const username = 'demo_teacher';
try { await call('POST', '/api/teacher/signup', { username, password: 'demo-password', display_name: '예시', school: '행복초등학교 (예시)', signup_code: SIGNUP }); }
catch { await call('POST', '/api/teacher/login', { username, password: 'demo-password' }); }
const cls = await call('POST', '/api/teacher/classes', { name: '4학년 4반 사랑가득반 (예시)', ...(OPENS_AT ? { opens_at: OPENS_AT } : {}) });
await call('POST', `/api/teacher/classes/${cls.id}/students`, { students: NAMES.map((name, i) => ({ number: i + 1, name })) });
const { pins } = await call('POST', `/api/teacher/classes/${cls.id}/pins`, { only_missing: true });

// 1번 학생은 예시 편지를 작성·제출, 교사가 승인
const sjar = new Map(jar); jar.clear();
await call('POST', '/api/student/login', { code: cls.code, student_id: pins[0].student_id, pin: pins[0].pin });
let me = await call('GET', '/api/student/me');
let v = me.letter.version;
v = (await call('PUT', '/api/student/letter', { version: v, patch: {
  reflection: { thanks: '감기에 걸렸을 때 밤새 이마를 짚어 주셨다.', happy: '여름에 바닷가에서 모래성을 같이 쌓았다.', together: '눈 오면 같이 눈사람 만들기', message: '항상 고맙고 사랑해요' },
  recipient: '사랑하는 엄마, 아빠께', greeting: '엄마, 아빠 안녕하세요? 저 하윤이에요.',
  body: '올해 제가 감기에 걸려서 많이 아팠을 때, 밤새 제 이마를 짚어 주시고 따뜻한 죽을 끓여 주셔서 정말 고마웠어요.\n그때 저는 아파서 힘들었지만 엄마, 아빠가 곁에 있어서 마음이 든든했어요.\n여름에 바닷가에서 같이 모래성을 쌓은 일도 정말 행복했어요.\n앞으로는 제가 먼저 방 정리도 하고, 동생도 잘 챙길게요.',
  closing: '앞으로도 건강하세요. 메리 크리스마스!', written_date: '2026년 12월 7일', sender: '사랑하는 딸 하윤 올림', ps: '추신: 눈이 오면 같이 눈사람 만들어요!',
  style: { paper: 'classic', envelope: 'red', stamp: 'santa', stickers: [{ id: 'star', x: 9, y: 7, s: 1 }, { id: 'holly', x: 91, y: 7, s: 1.2 }, { id: 'gingerbread', x: 8, y: 93, s: 1.1 }, { id: 'heart', x: 50, y: 95, s: 0.9 }] },
} })).version;
await call('POST', '/api/student/letter/submit', { version: v });

// 2번 학생은 작성 중
jar.clear();
await call('POST', '/api/student/login', { code: cls.code, student_id: pins[1].student_id, pin: pins[1].pin });
me = await call('GET', '/api/student/me');
await call('PUT', '/api/student/letter', { version: me.letter.version, patch: { recipient: '할머니께', greeting: '할머니, 안녕하세요?' } });

jar.clear(); for (const [k, val] of sjar) jar.set(k, val);
const det = await call('GET', `/api/teacher/classes/${cls.id}`);
await call('POST', `/api/teacher/letters/${det.students[0].letter_id}/review`, { action: 'approve', feedback: '바닷가 이야기가 눈앞에 그려지듯 생생해요!' });
const { links } = await call('POST', `/api/teacher/classes/${cls.id}/parent-links`, { letter_id: det.students[0].letter_id });

console.log(JSON.stringify({
  teacher: { username, password: 'demo-password' },
  class_code: cls.code,
  student1: { number: 1, name: NAMES[0], student_id: pins[0].student_id, pin: pins[0].pin },
  student2: { number: 2, name: NAMES[1], pin: pins[1].pin },
  parent_link_student1: `${BASE}/parent#${links[0].token}`,
}, null, 2));
