// 우리 반 비밀 산타 우체국 — Cloudflare Worker (API) 진입점
// 정적 화면(public/)은 Workers Static Assets 가 제공하고, /api/* 요청만 이 코드가 처리합니다.

import {
  HttpError, json, readJson, getCookie, cookieHeader, hmac, pbkdf2, timingSafeEqualHex,
  randomBytes, b64url, toHex, newId, newParentToken, normalizeParentToken, newPin, newClassCode,
  str, int, sealSmall, openSmall,
} from './lib.js';
import {
  LETTER_FIELDS, LETTER_KEYS, DEFAULT_OPENS_AT, normalizeStyle, normalizeReflection, REPLY_MAX, SURVEYS, normalizeFeedback, REGIONS,
} from '../public/js/shared.js';

const SESSION_COOKIE = { teacher: 'sp_t', student: 'sp_s', parent: 'sp_p' };
const SESSION_TTL = { teacher: 8 * 3600e3, student: 6 * 3600e3, parent: 24 * 3600e3 };
const PBKDF2_ITER = 60000;
const MAX_STUDENTS = 40;

// 테스트에서 시계를 바꿀 수 있도록 함수로 분리 (운영에서는 항상 실제 서버 시각)
let clock = () => Date.now();
export function __setClockForTests(fn) { clock = fn || (() => Date.now()); }

// ---------------------------------------------------------------- 공통
function pepper(env) {
  const p = env.PEPPER;
  if (!p || p.length < 16) throw new HttpError(500, 'server_misconfigured', '서버 비밀값(PEPPER)이 설정되지 않았어요.');
  return p;
}
const ip = (req) => req.headers.get('CF-Connecting-IP') || 'local';

async function audit(env, { classId = null, role, actorId = null, event, targetId = null }) {
  await env.DB.prepare(
    'INSERT INTO audit_events (id, class_id, actor_role, actor_id, event, target_id, created_at) VALUES (?,?,?,?,?,?,?)',
  ).bind(newId(), classId, role, actorId, event, targetId, clock()).run();
}

// ---------------------------------------------------------------- 실패 제한
async function assertNotLocked(env, key) {
  const row = await env.DB.prepare('SELECT locked_until FROM rate_limits WHERE key = ?').bind(key).first();
  const now = clock();
  if (row && row.locked_until > now) {
    const sec = Math.ceil((row.locked_until - now) / 1000);
    throw new HttpError(429, 'too_many_attempts', `여러 번 틀려서 잠시 잠겼어요. ${Math.ceil(sec / 60)}분 뒤에 다시 시도해 주세요.`, { retry_after: sec });
  }
}
async function recordFailure(env, key, max, windowMs, lockMs) {
  const now = clock();
  const cut = now - windowMs;
  await env.DB.prepare(`
    INSERT INTO rate_limits (key, count, window_start, locked_until) VALUES (?1, 1, ?2, 0)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
      locked_until = CASE WHEN (CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END) >= ?4 THEN ?5 ELSE locked_until END,
      window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
  `).bind(key, now, cut, max, now + lockMs).run();
}
async function clearFailures(env, key) {
  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}

// ---------------------------------------------------------------- 세션
async function createSession(env, role, subjectId) {
  const token = b64url(randomBytes(32));
  const idHash = await hmac(pepper(env), `sess:${token}`);
  const now = clock();
  await env.DB.prepare('INSERT INTO sessions (id_hash, role, subject_id, created_at, expires_at) VALUES (?,?,?,?,?)')
    .bind(idHash, role, subjectId, now, now + SESSION_TTL[role]).run();
  if (Math.random() < 0.05) {
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
  }
  return cookieHeader(SESSION_COOKIE[role], token, SESSION_TTL[role] / 1000);
}

async function readSession(env, request, role) {
  const token = getCookie(request, SESSION_COOKIE[role]);
  if (!token || token.length > 100) return null;
  const idHash = await hmac(pepper(env), `sess:${token}`);
  const row = await env.DB.prepare('SELECT * FROM sessions WHERE id_hash = ? AND role = ? AND expires_at > ?')
    .bind(idHash, role, clock()).first();
  return row ? { ...row, idHash } : null;
}

// 세션 확인과 사용자 정보를 한 번의 DB 왕복으로 읽습니다 (속도 개선).
async function sessionHash(env, request, role) {
  const token = getCookie(request, SESSION_COOKIE[role]);
  if (!token || token.length > 100) return null;
  return hmac(pepper(env), `sess:${token}`);
}
async function requireTeacher(env, request) {
  const idHash = await sessionHash(env, request, 'teacher');
  const t = idHash && await env.DB.prepare(`SELECT t.id, t.username, t.display_name, t.school, t.region, t.school_code
    FROM sessions se JOIN teachers t ON t.id = se.subject_id
    WHERE se.id_hash = ? AND se.role = 'teacher' AND se.expires_at > ?`).bind(idHash, clock()).first();
  if (!t) throw new HttpError(401, 'login_required', '선생님 로그인이 필요해요.');
  return t;
}

async function requireStudent(env, request) {
  const idHash = await sessionHash(env, request, 'student');
  if (!idHash) throw new HttpError(401, 'login_required', '다시 로그인해 주세요.');
  const row = await env.DB.prepare(`
    SELECT st.id AS student_id, st.number, st.name, c.id AS class_id, c.name AS class_name, c.opens_at, l.id AS letter_id
    FROM sessions se JOIN students st ON st.id = se.subject_id JOIN classes c ON c.id = st.class_id JOIN letters l ON l.student_id = st.id
    WHERE se.id_hash = ? AND se.role = 'student' AND se.expires_at > ?`).bind(idHash, clock()).first();
  if (!row) throw new HttpError(401, 'login_required', '다시 로그인해 주세요.');
  return row;
}

async function requireParent(env, request) {
  const idHash = await sessionHash(env, request, 'parent');
  if (!idHash) throw new HttpError(401, 'link_required', '보호자 비밀 링크로 다시 접속해 주세요.');
  const row = await env.DB.prepare(`
    SELECT pa.id AS access_id, pa.revoked_at, l.id AS letter_id, l.status, l.parent_opened_at, l.style_json, c.id AS class_id, c.name AS class_name, c.opens_at, c.bgm_volume, c.bgm_updated_at
    FROM sessions se LEFT JOIN parent_access pa ON pa.id = se.subject_id LEFT JOIN letters l ON l.id = pa.letter_id
    LEFT JOIN students st ON st.id = l.student_id LEFT JOIN classes c ON c.id = st.class_id
    WHERE se.id_hash = ? AND se.role = 'parent' AND se.expires_at > ?`).bind(idHash, clock()).first();
  if (!row) throw new HttpError(401, 'link_required', '보호자 비밀 링크로 다시 접속해 주세요.');
  if (!row.access_id || row.revoked_at || !row.letter_id) throw new HttpError(401, 'link_revoked', '이 링크는 더 이상 사용할 수 없어요. 선생님께 새 링크를 받아 주세요.');
  return row;
}

async function teacherClass(env, teacher, classId) {
  const c = await env.DB.prepare(`SELECT c.*, NOT EXISTS (SELECT 1 FROM students s WHERE s.class_id = c.id AND s.family_pin_enc IS NULL) AS pins_checked
    FROM classes c WHERE c.id = ? AND c.teacher_id = ?`).bind(classId, teacher.id).first();
  if (!c) throw new HttpError(404, 'not_found', '학급을 찾을 수 없어요.');
  return c;
}

async function teacherLetter(env, teacher, letterId) {
  const row = await env.DB.prepare(`
    SELECT l.*, st.number, st.name AS student_name, st.class_id, c.opens_at
    FROM letters l JOIN students st ON st.id = l.student_id JOIN classes c ON c.id = st.class_id
    WHERE l.id = ? AND c.teacher_id = ?`).bind(letterId, teacher.id).first();
  if (!row) throw new HttpError(404, 'not_found', '편지를 찾을 수 없어요.');
  return row;
}

// ---------------------------------------------------------------- 직렬화
function letterOut(l) {
  return {
    id: l.id,
    recipient: l.recipient, greeting: l.greeting, body: l.body, closing: l.closing,
    written_date: l.written_date, sender: l.sender, ps: l.ps,
    style: normalizeStyle(safeParse(l.style_json)),
    status: l.status, version: l.version,
    submitted_at: l.submitted_at, approved_at: l.approved_at, updated_at: l.updated_at,
  };
}
function safeParse(s) { try { return JSON.parse(s || '{}'); } catch { return {}; } }

function maskName(name) {
  const chars = [...name];
  if (chars.length <= 1) return name;
  if (chars.length === 2) return chars[0] + '○';
  return chars[0] + '○'.repeat(chars.length - 2) + chars[chars.length - 1];
}

function parentState(row, now) {
  if (now < row.opens_at) return 'waiting';
  // 선생님 승인 없이도 제출된 편지는 배달됩니다. (다시 쓰기 요청을 받아 고치는 중이거나 초안이면 아직)
  if (row.status !== 'approved' && row.status !== 'submitted') return 'not_ready';
  return 'ready';
}

function validateLetterPatch(patch) {
  const out = {};
  for (const f of LETTER_FIELDS) {
    if (patch[f.key] !== undefined) out[f.key] = str(patch[f.key], f.max, { label: f.label });
  }
  if (patch.reflection !== undefined) out.reflection_json = JSON.stringify(normalizeReflection(patch.reflection));
  if (patch.style !== undefined) out.style_json = JSON.stringify(normalizeStyle(patch.style));
  return out;
}

// ---------------------------------------------------------------- 공통 API
async function handleTime() {
  return json({ now: clock() });
}

async function handleLogout(env, request, body) {
  const role = body.role;
  if (!SESSION_COOKIE[role]) throw new HttpError(400, 'bad_input', '역할이 올바르지 않아요.');
  const s = await readSession(env, request, role);
  if (s) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(s.idHash).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(SESSION_COOKIE[role], '', 0) });
}

// ---------------------------------------------------------------- 학생
async function classLookup(env, request, url) {
  const code = (url.searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const ipKey = `lookup:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const c = code ? await env.DB.prepare('SELECT id, name FROM classes WHERE code = ?').bind(code).first() : null;
  if (!c) {
    await recordFailure(env, ipKey, 150, 10 * 60e3, 3 * 60e3); // 한 학교가 같은 인터넷 주소를 쓰므로 넉넉하게
    throw new HttpError(404, 'class_not_found', '학급 코드를 다시 확인해 주세요.');
  }
  const { results } = await env.DB.prepare('SELECT id, number, name FROM students WHERE class_id = ? ORDER BY number').bind(c.id).all();
  // 이름은 가운데를 가려 최소한만 공개합니다.
  return json({ class: { name: c.name }, roster: results.map((s) => ({ id: s.id, number: s.number, label: maskName(s.name) })) });
}

async function studentLogin(env, request, body) {
  // 학생은 학급 코드 + 번호·이름만으로 들어와요 (PIN 없음). 가족 비밀번호는 보호자 화면에서만 써요.
  const code = str(body.code, 12, { required: true, label: '학급 코드' }).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const studentId = str(body.student_id, 64, { required: true, label: '이름' });
  const ipKey = `slogin-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const st = await env.DB.prepare(`
    SELECT st.id FROM students st JOIN classes c ON c.id = st.class_id WHERE st.id = ? AND c.code = ?`)
    .bind(studentId, code).first();
  if (!st) {
    await recordFailure(env, ipKey, 150, 10 * 60e3, 3 * 60e3);
    throw new HttpError(401, 'bad_student', '학급 코드와 이름을 다시 확인해 주세요.');
  }
  const cookie = await createSession(env, 'student', st.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function studentMe(env, request) {
  const me = await requireStudent(env, request);
  const now = clock();
  const [l, { results: edits }, rr, survey] = await Promise.all([
    env.DB.prepare('SELECT * FROM letters WHERE id = ?').bind(me.letter_id).first(),
    env.DB.prepare('SELECT id, field, before_text, after_text, note, created_at, seen_at FROM letter_edits WHERE letter_id = ? ORDER BY created_at DESC LIMIT 50').bind(me.letter_id).all(),
    now >= me.opens_at ? env.DB.prepare('SELECT student_read_at FROM replies WHERE letter_id = ?').bind(me.letter_id).first() : null,
    readFeedback(env, 'student', me.student_id),
  ]);
  const replyArrived = !!rr; const replyRead = !!(rr && rr.student_read_at);
  return json({
    server_now: now,
    student: { number: me.number, name: me.name },
    class: { name: me.class_name, opens_at: me.opens_at },
    letter: {
      ...letterOut(l),
      reflection: normalizeReflection(safeParse(l.reflection_json)),
      teacher_feedback: l.teacher_feedback, feedback_at: l.feedback_at,
      parent_opened: !!l.parent_opened_at,
      parent_opened_at: l.parent_opened_at || null,
    },
    edits,
    reply_arrived: replyArrived,
    reply_read: replyRead,
    survey: survey || null,
  });
}

async function studentSave(env, request, body) {
  const me = await requireStudent(env, request);
  const version = int(body.version, { min: 0, label: '버전' });
  const fields = validateLetterPatch(body.patch || {});
  const keys = Object.keys(fields);
  if (!keys.length) throw new HttpError(400, 'empty_patch', '저장할 내용이 없어요.');
  const onlyReflection = keys.length === 1 && keys[0] === 'reflection_json';
  const now = clock();
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const statusCond = onlyReflection ? '' : " AND status IN ('draft','revision')";
  const res = await env.DB.prepare(
    `UPDATE letters SET ${sets}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?${statusCond}`,
  ).bind(...keys.map((k) => fields[k]), now, me.letter_id, version).run();
  if (!res.meta.changes) {
    const cur = await env.DB.prepare('SELECT * FROM letters WHERE id = ?').bind(me.letter_id).first();
    if (!onlyReflection && !['draft', 'revision'].includes(cur.status)) {
      throw new HttpError(409, 'locked', '이미 보낸 편지예요. 고치려면 [다시 고치기]를 눌러 주세요.', { status: cur.status });
    }
    throw new HttpError(409, 'version_conflict', '다른 화면에서 먼저 고친 내용이 있어요. 최신 내용을 불러올게요.', {
      letter: { ...letterOut(cur), reflection: normalizeReflection(safeParse(cur.reflection_json)) },
    });
  }
  return json({ ok: true, version: version + 1, updated_at: now });
}

async function studentSubmit(env, request, body) {
  const me = await requireStudent(env, request);
  const version = int(body.version, { min: 0, label: '버전' });
  const l = await env.DB.prepare('SELECT * FROM letters WHERE id = ?').bind(me.letter_id).first();
  if (l.status === 'submitted' || l.status === 'approved') {
    return json({ ok: true, already: true, status: l.status, version: l.version });
  }
  const missing = LETTER_FIELDS.filter((f) => f.required && !String(l[f.key] || '').trim()).map((f) => f.label);
  if (missing.length) throw new HttpError(400, 'incomplete', `아직 비어 있는 칸이 있어요: ${missing.join(', ')}`, { missing });
  const now = clock();
  const res = await env.DB.prepare(`
    UPDATE letters SET status = 'submitted', submitted_at = ?, version = version + 1, updated_at = ?
    WHERE id = ? AND version = ? AND status IN ('draft','revision')`).bind(now, now, l.id, version).run();
  if (!res.meta.changes) {
    const cur = await env.DB.prepare('SELECT status, version FROM letters WHERE id = ?').bind(l.id).first();
    if (cur.status === 'submitted' || cur.status === 'approved') return json({ ok: true, already: true, status: cur.status, version: cur.version });
    throw new HttpError(409, 'version_conflict', '최신 내용을 다시 불러온 뒤 보내 주세요.');
  }
  await audit(env, { classId: me.class_id, role: 'student', actorId: me.student_id, event: 'letter_submitted', targetId: l.id });
  return json({ ok: true, status: 'submitted', version: version + 1, submitted_at: now });
}

async function studentUnsubmit(env, request) {
  const me = await requireStudent(env, request);
  const now = clock();
  const l = await env.DB.prepare('SELECT status FROM letters WHERE id = ?').bind(me.letter_id).first();
  if (!['submitted', 'approved'].includes(l.status)) return json({ ok: true, status: l.status });
  const res = await env.DB.prepare(`
    UPDATE letters SET status = 'draft', approved_at = NULL, version = version + 1, updated_at = ?
    WHERE id = ? AND status IN ('submitted','approved')`).bind(now, me.letter_id).run();
  await audit(env, { classId: me.class_id, role: 'student', actorId: me.student_id, event: l.status === 'approved' ? 'approval_withdrawn_by_student' : 'submission_withdrawn', targetId: me.letter_id });
  const cur = await env.DB.prepare('SELECT version FROM letters WHERE id = ?').bind(me.letter_id).first();
  return json({ ok: true, status: 'draft', version: cur.version, changed: !!res.meta.changes });
}

async function studentEditsSeen(env, request) {
  const me = await requireStudent(env, request);
  await env.DB.prepare('UPDATE letter_edits SET seen_at = ? WHERE letter_id = ? AND seen_at IS NULL').bind(clock(), me.letter_id).run();
  return json({ ok: true });
}

async function studentReply(env, request) {
  const me = await requireStudent(env, request);
  const now = clock();
  if (now < me.opens_at) throw new HttpError(403, 'locked', '크리스마스가 되면 확인할 수 있어요.', { opens_at: me.opens_at, server_now: now });
  const r = await env.DB.prepare('SELECT recipient, body, sender, created_at, student_read_at FROM replies WHERE letter_id = ?').bind(me.letter_id).first();
  if (r && !r.student_read_at) {
    await env.DB.prepare('UPDATE replies SET student_read_at = ? WHERE letter_id = ?').bind(now, me.letter_id).run();
  }
  return json({ reply: r ? { recipient: r.recipient, body: r.body, sender: r.sender, created_at: r.created_at } : null });
}

async function studentSurvey(env, request, body) {
  const me = await requireStudent(env, request);
  return saveFeedback(env, 'student', me.student_id, me.class_id, body);
}

// ---------------------------------------------------------------- 만족도 조사
async function saveFeedback(env, role, subjectId, classId, body) {
  const fb = normalizeFeedback(role, body);
  if (!fb) throw new HttpError(400, 'bad_input', '모든 문항에 답해 주세요.');
  const now = clock();
  await env.DB.prepare(`INSERT INTO feedback (id, role, subject_id, class_id, answers_json, comment, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(role, subject_id) DO UPDATE SET answers_json = excluded.answers_json, comment = excluded.comment, updated_at = excluded.updated_at`)
    .bind(newId(), role, subjectId, classId, JSON.stringify(fb.answers), fb.comment, now, now).run();
  return json({ ok: true });
}
async function readFeedback(env, role, subjectId) {
  const r = await env.DB.prepare('SELECT answers_json, comment FROM feedback WHERE role = ? AND subject_id = ?').bind(role, subjectId).first();
  return r ? { answers: safeParse(r.answers_json) || [], comment: r.comment } : null;
}

// ---------------------------------------------------------------- 보호자
async function parentSession(env, request, body) {
  const ipKey = `parent-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const token = normalizeParentToken(body.token);
  if (token.length < 28) {
    await recordFailure(env, ipKey, 100, 10 * 60e3, 5 * 60e3);
    throw new HttpError(401, 'bad_token', '접근 코드를 다시 확인해 주세요.');
  }
  const hash = await hmac(pepper(env), `parent:${token}`);
  const row = await env.DB.prepare('SELECT id, revoked_at FROM parent_access WHERE token_hash = ?').bind(hash).first();
  if (!row || row.revoked_at) {
    await recordFailure(env, ipKey, 100, 10 * 60e3, 5 * 60e3);
    throw new HttpError(401, row ? 'link_revoked' : 'bad_token',
      row ? '이 링크는 더 이상 사용할 수 없어요. 선생님께 새 링크를 받아 주세요.' : '접근 코드를 다시 확인해 주세요.');
  }
  await env.DB.prepare('UPDATE parent_access SET last_used_at = ? WHERE id = ?').bind(clock(), row.id).run();
  const cookie = await createSession(env, 'parent', row.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

// ---------------------------------------------------------------- 가족 비밀번호 (학급 코드 + 번호 + 4자리)
const FPIN_RE = /^\d{4}$/;
const fpinAad = (studentId) => `fpin:${studentId}`;
async function readFamilyPin(env, st) { return openSmall(pepper(env), st.family_pin_enc, fpinAad(st.id)); }
async function sameAsStudentPin(env, st, pin) {
  return !!st.pin_hash && timingSafeEqualHex(await hmac(pepper(env), `pin:${st.id}:${pin}`), st.pin_hash);
}
/** 가족 비밀번호가 없는 학생에게 자동으로 만들어 줍니다(학생 PIN과 겹치지 않게). */
async function ensureFamilyPins(env, classId) {
  const { results } = await env.DB.prepare('SELECT id, pin_hash FROM students WHERE class_id = ? AND family_pin_enc IS NULL').bind(classId).all();
  if (!results.length) return;
  const stmts = [];
  for (const st of results) {
    let pin = newPin();
    for (let i = 0; i < 5 && (await sameAsStudentPin(env, st, pin)); i++) pin = newPin();
    stmts.push(env.DB.prepare('UPDATE students SET family_pin_enc = ? WHERE id = ?').bind(await sealSmall(pepper(env), pin, fpinAad(st.id)), st.id));
  }
  await env.DB.batch(stmts);
}
/** 이 가족 비밀번호로 열린 보호자 화면을 모두 닫습니다. */
function revokePinAccessStmts(env, letterId, now) {
  return [
    env.DB.prepare(`DELETE FROM sessions WHERE role = 'parent' AND subject_id IN (SELECT id FROM parent_access WHERE letter_id = ? AND kind = 'pin')`).bind(letterId),
    env.DB.prepare(`UPDATE parent_access SET revoked_at = ? WHERE letter_id = ? AND kind = 'pin' AND revoked_at IS NULL`).bind(now, letterId),
  ];
}

async function parentPinLogin(env, request, body) {
  const ipKey = `parent-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const code = String(body.code || '').trim().toUpperCase().replace(/\s+/g, '');
  const number = Number.parseInt(String(body.number || '').trim(), 10);
  const pin = String(body.pin || '').trim();
  const bad = () => new HttpError(401, 'bad_family_pin', '학급 코드, 학생 번호, 가족 비밀번호를 다시 확인해 주세요.');
  if (!code || !Number.isInteger(number) || !FPIN_RE.test(pin)) { await recordFailure(env, ipKey, 100, 10 * 60e3, 5 * 60e3); throw bad(); }
  const st = await env.DB.prepare(`
    SELECT st.id, st.family_pin_enc, c.id AS class_id, l.id AS letter_id
    FROM students st JOIN classes c ON c.id = st.class_id JOIN letters l ON l.student_id = st.id
    WHERE c.code = ? AND st.number = ?`).bind(code, number).first();
  if (!st) { await recordFailure(env, ipKey, 100, 10 * 60e3, 5 * 60e3); throw bad(); }
  // 학생별 잠금: 5번 틀리면 15분 잠김 (4자리를 하나씩 넣어 보는 방법을 막음)
  const stKey = `fpin:${st.id}`;
  await assertNotLocked(env, stKey);
  const real = await readFamilyPin(env, st);
  const ok = real && timingSafeEqualHex(await hmac(pepper(env), `cmp:${pin}`), await hmac(pepper(env), `cmp:${real}`));
  if (!ok) {
    await recordFailure(env, stKey, 5, 15 * 60e3, 15 * 60e3);
    await recordFailure(env, ipKey, 100, 10 * 60e3, 5 * 60e3);
    throw bad();
  }
  await clearFailures(env, stKey);
  const now = clock();
  let acc = await env.DB.prepare(`SELECT id FROM parent_access WHERE letter_id = ? AND kind = 'pin' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`).bind(st.letter_id).first();
  if (!acc) {
    acc = { id: newId() };
    const hash = await hmac(pepper(env), `pinaccess:${acc.id}:${b64url(randomBytes(16))}`);
    await env.DB.prepare(`INSERT INTO parent_access (id, token_hash, letter_id, created_at, kind) VALUES (?,?,?,?, 'pin')`).bind(acc.id, hash, st.letter_id, now).run();
  }
  await env.DB.prepare('UPDATE parent_access SET last_used_at = ? WHERE id = ?').bind(now, acc.id).run();
  await audit(env, { classId: st.class_id, role: 'parent', actorId: acc.id, event: 'parent_pin_login', targetId: st.letter_id });
  const cookie = await createSession(env, 'parent', acc.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function setFamilyPin(env, request, studentId, body) {
  const t = await requireTeacher(env, request);
  const st = await env.DB.prepare(`
    SELECT s.id, s.number, s.name, s.pin_hash, s.class_id, l.id AS letter_id FROM students s
    JOIN classes c ON c.id = s.class_id JOIN letters l ON l.student_id = s.id WHERE s.id = ? AND c.teacher_id = ?`).bind(studentId, t.id).first();
  if (!st) throw new HttpError(404, 'not_found', '학생을 찾을 수 없어요.');
  let pin;
  if (body.pin === undefined || body.pin === null || body.pin === '') {
    pin = newPin();
    for (let i = 0; i < 5 && (await sameAsStudentPin(env, st, pin)); i++) pin = newPin();
  } else {
    pin = String(body.pin).trim();
    if (!FPIN_RE.test(pin)) throw new HttpError(400, 'bad_family_pin', '가족 비밀번호는 숫자 4자리로 정해 주세요.');
  }
  const now = clock();
  await env.DB.batch([
    env.DB.prepare('UPDATE students SET family_pin_enc = ? WHERE id = ?').bind(await sealSmall(pepper(env), pin, fpinAad(st.id)), st.id),
    ...revokePinAccessStmts(env, st.letter_id, now),
    env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(`fpin:${st.id}`),
  ]);
  await audit(env, { classId: st.class_id, role: 'teacher', actorId: t.id, event: 'family_pin_set', targetId: st.id });
  return json({ ok: true, family_pin: pin });
}

async function parentStatus(env, request) {
  const p = await requireParent(env, request);
  const now = clock();
  const state = parentState(p, now);
  // 공개 전에는 편지 본문·받는 사람·학생 이름 등 어떤 내용도 내려보내지 않습니다.
  // 봉투 색과 우표만은 선물함 겉모습을 위해 보냅니다 (글 내용 없음).
  const [rep, fb] = await Promise.all([
    state === 'ready' ? env.DB.prepare('SELECT 1 AS x FROM replies WHERE letter_id = ?').bind(p.letter_id).first() : null,
    readFeedback(env, 'parent', p.letter_id),
  ]);
  const hasReply = !!rep; const fbDone = !!fb;
  const ns = normalizeStyle(safeParse(p.style_json));
  const bgm = state === 'ready' && p.bgm_updated_at ? { volume: p.bgm_volume ?? 60, v: p.bgm_updated_at } : null;
  return json({ server_now: now, opens_at: p.opens_at, state, class_name: p.class_name, has_reply: hasReply, bgm, opened: state === 'ready' && !!p.parent_opened_at, feedback_done: fbDone,
    envelope: { envelope: ns.envelope, stamp: ns.stamp } });
}

async function parentLetter(env, request) {
  const p = await requireParent(env, request);
  const now = clock();
  const state = parentState(p, now);
  if (state !== 'ready') {
    throw new HttpError(403, 'locked', state === 'waiting' ? '아직 열 수 없는 편지예요.' : '선생님이 편지를 확인하고 있어요. 조금만 기다려 주세요.',
      { state, opens_at: p.opens_at, server_now: now });
  }
  const l = await env.DB.prepare('SELECT * FROM letters WHERE id = ?').bind(p.letter_id).first();
  if (!l.parent_opened_at) {
    await env.DB.prepare('UPDATE letters SET parent_opened_at = ? WHERE id = ? AND parent_opened_at IS NULL').bind(now, l.id).run();
    await audit(env, { classId: p.class_id, role: 'parent', actorId: p.access_id, event: 'letter_opened', targetId: l.id });
  }
  const out = letterOut(l);
  delete out.version; delete out.submitted_at; delete out.approved_at; delete out.updated_at; delete out.status;
  return json({ letter: out, server_now: now, bgm: p.bgm_updated_at ? { volume: p.bgm_volume ?? 60, v: p.bgm_updated_at } : null });
}

async function parentReplyGet(env, request) {
  const p = await requireParent(env, request);
  if (parentState(p, clock()) !== 'ready') throw new HttpError(403, 'locked', '아직 열 수 없는 편지예요.');
  const r = await env.DB.prepare('SELECT recipient, body, sender, created_at FROM replies WHERE letter_id = ?').bind(p.letter_id).first();
  return json({ reply: r || null });
}

async function parentReplyPost(env, request, body) {
  const p = await requireParent(env, request);
  const now = clock();
  if (parentState(p, now) !== 'ready') throw new HttpError(403, 'locked', '편지를 연 뒤에 답장을 보낼 수 있어요.');
  const recipient = str(body.recipient, 60, { required: true, label: '받는 사람' });
  const text = str(body.body, REPLY_MAX, { required: true, label: '전하고 싶은 마음' });
  const sender = str(body.sender, 60, { required: true, label: '쓴 사람' });
  const res = await env.DB.prepare(`INSERT INTO replies (id, letter_id, recipient, body, sender, created_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(letter_id) DO NOTHING`).bind(newId(), p.letter_id, recipient, text, sender, now).run();
  if (!res.meta.changes) throw new HttpError(409, 'already_replied', '이미 답장을 보냈어요.');
  await audit(env, { classId: p.class_id, role: 'parent', actorId: p.access_id, event: 'reply_sent', targetId: p.letter_id });
  return json({ ok: true, created_at: now });
}

// ---------------------------------------------------------------- 교사
function validUsername(u) {
  const v = str(u, 40, { required: true, label: '아이디' }).trim().toLowerCase();
  if (!/^[a-z0-9_.@-]{3,40}$/.test(v)) throw new HttpError(400, 'bad_input', '아이디는 영문 소문자·숫자·_.@- 로 3자 이상 써 주세요.');
  return v;
}

async function teacherSignup(env, request, body) {
  if (!env.TEACHER_SIGNUP_CODE) throw new HttpError(503, 'signup_disabled', '선생님 가입이 꺼져 있어요. 관리자에게 가입 코드를 받아 주세요.');
  const ipKey = `tsignup-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const code = str(body.signup_code, 200, { required: true, label: '가입 코드' });
  const p = pepper(env);
  if (!timingSafeEqualHex(await hmac(p, `signup:${code}`), await hmac(p, `signup:${env.TEACHER_SIGNUP_CODE}`))) {
    await recordFailure(env, ipKey, 5, 30 * 60e3, 30 * 60e3);
    throw new HttpError(403, 'bad_signup_code', '가입 코드가 맞지 않아요.');
  }
  const username = validUsername(body.username);
  const password = str(body.password, 200, { required: true, label: '비밀번호' });
  if (password.length < 8) throw new HttpError(400, 'weak_password', '비밀번호는 8자 이상으로 정해 주세요.');
  const displayName = str(body.display_name, 30, { required: true, label: '선생님 이름' }).trim();
  const school = str(body.school, 40, { label: '학교 이름' }).trim();
  const salt = toHex(randomBytes(16));
  const hash = await pbkdf2(`${p}:${password}`, salt, PBKDF2_ITER);
  const id = newId();
  try {
    await env.DB.prepare('INSERT INTO teachers (id, username, display_name, pw_hash, pw_salt, created_at, school) VALUES (?,?,?,?,?,?,?)')
      .bind(id, username, displayName, hash, salt, clock(), school).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'username_taken', '이미 사용 중인 아이디예요.');
    throw e;
  }
  const cookie = await createSession(env, 'teacher', id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function teacherLogin(env, request, body) {
  const username = validUsername(body.username);
  const password = str(body.password, 200, { required: true, label: '비밀번호' });
  const uKey = `tlogin:${username}`;
  const ipKey = `tlogin-ip:${ip(request)}`;
  await assertNotLocked(env, uKey);
  await assertNotLocked(env, ipKey);
  const t = await env.DB.prepare('SELECT * FROM teachers WHERE username = ?').bind(username).first();
  const hash = t ? await pbkdf2(`${pepper(env)}:${password}`, t.pw_salt, PBKDF2_ITER) : null;
  if (!t || !timingSafeEqualHex(hash, t.pw_hash)) {
    await recordFailure(env, uKey, 6, 15 * 60e3, 15 * 60e3);
    await recordFailure(env, ipKey, 30, 15 * 60e3, 15 * 60e3);
    throw new HttpError(401, 'bad_login', '아이디 또는 비밀번호가 맞지 않아요.');
  }
  await clearFailures(env, uKey);
  const cookie = await createSession(env, 'teacher', t.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

// ---------------------------------------------------------------- 새 학급 만들기 (학교 검색 + 학급 이름 + 학급 코드 + 비밀번호)
const REGION_NAME = Object.fromEntries(REGIONS.filter(([c]) => c));
async function searchSchools(env, request) {
  const u = new URL(request.url);
  const q = (u.searchParams.get('q') || '').trim().slice(0, 30);
  const region = (u.searchParams.get('region') || '').trim();
  if (q.length < 2) throw new HttpError(400, 'bad_input', '학교 이름을 두 글자 이상 넣어 주세요.');
  if (region && !REGION_NAME[region]) throw new HttpError(400, 'bad_input', '시·도를 다시 골라 주세요.');
  const ipKey = `school-search:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  await recordFailure(env, ipKey, 120, 10 * 60e3, 5 * 60e3); // 과도한 검색 방지 (10분 120회)
  const neis = new URL('https://open.neis.go.kr/hub/schoolInfo');
  neis.searchParams.set('Type', 'json'); neis.searchParams.set('pIndex', '1'); neis.searchParams.set('pSize', '100');
  neis.searchParams.set('SCHUL_NM', q);
  if (region) neis.searchParams.set('ATPT_OFCDC_SC_CODE', region);
  if (env.NEIS_API_KEY) neis.searchParams.set('KEY', env.NEIS_API_KEY);
  // 나이스 서버가 일부 요청(헤더 없는 요청 등)을 거절할 때가 있어 브라우저와 비슷한 헤더로 보내고, https가 안 되면 http로 한 번 더 시도해요.
  let data = null, why = '';
  for (const scheme of ['https:', 'http:']) {
    neis.protocol = scheme;
    try {
      const res = await fetch(neis.toString(), { headers: {
        Accept: 'application/json, text/plain, */*', 'User-Agent': 'Mozilla/5.0 (compatible; SantaPostOffice/1.0; +https://santa-post-office.cheetamin.workers.dev)',
        'Accept-Language': 'ko-KR,ko;q=0.9' } });
      const text = await res.text();
      if (!res.ok) { why = `${scheme}${res.status}`; continue; }
      try { data = JSON.parse(text); break; } catch { why = `${scheme}notjson:${text.slice(0, 60).replace(/\s+/g, ' ')}`; }
    } catch (e) { why = `${scheme}${String(e && e.message || e).slice(0, 80)}`; }
  }
  if (!data) {
    console.log('neis school search failed', why);
    throw new HttpError(503, 'school_search_unavailable', '지금은 학교 검색을 쓸 수 없어요. 학교 이름을 직접 입력해 주세요.', { reason: why });
  }
  const head = data.RESULT; // 검색 결과가 없을 때 등: { RESULT: { CODE: 'INFO-200', ... } }
  if (head && head.CODE && head.CODE !== 'INFO-000' && head.CODE !== 'INFO-200') {
    console.log('neis result', head.CODE, head.MESSAGE);
    throw new HttpError(503, 'school_search_unavailable', '지금은 학교 검색을 쓸 수 없어요. 학교 이름을 직접 입력해 주세요.', { reason: head.CODE });
  }
  const rows = (data && data.schoolInfo && data.schoolInfo[1] && data.schoolInfo[1].row) || [];
  // 초등학교를 먼저 보여 줘요 (중·고·특수학교는 뒤로)
  rows.sort((x, y) => (x.SCHUL_KND_SC_NM === '초등학교' ? 0 : 1) - (y.SCHUL_KND_SC_NM === '초등학교' ? 0 : 1));
  return json({ schools: rows.slice(0, 30).map((r) => ({
    name: r.SCHUL_NM, code: r.SD_SCHUL_CODE, region: r.ATPT_OFCDC_SC_CODE, region_name: REGION_NAME[r.ATPT_OFCDC_SC_CODE] || r.LCTN_SC_NM || '',
    kind: r.SCHUL_KND_SC_NM || '', address: String(r.ORG_RDNMA || '').split(' ').slice(0, 3).join(' ') })) });
}

function validSchool(body) {
  const s = body.school || {};
  const name = str(s.name, 40, { required: true, label: '학교' }).trim();
  if (name.length < 2) throw new HttpError(400, 'bad_input', '학교를 검색해서 고르거나 이름을 입력해 주세요.');
  const region = REGION_NAME[s.region] ? s.region : '';
  const code = /^[0-9A-Za-z]{1,12}$/.test(String(s.code || '')) ? String(s.code) : '';
  return { name, region, code };
}

async function registerClass(env, request, body) {
  const ipKey = `creg-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const school = validSchool(body);
  const className = str(body.class_name, 40, { required: true, label: '학급 이름' }).trim();
  if (!className) throw new HttpError(400, 'required', '학급 이름을 적어 주세요.');
  const password = str(body.password, 200, { required: true, label: '선생님 비밀번호' });
  if (password.length < 4) throw new HttpError(400, 'weak_password', '선생님 비밀번호는 4자리 이상으로 정해 주세요.');
  if (body.password2 !== undefined && body.password2 !== password) throw new HttpError(400, 'password_mismatch', '비밀번호가 서로 달라요. 다시 확인해 주세요.');
  const code = body.code ? validClassCode(body.code) : newClassCode();
  const salt = toHex(randomBytes(16));
  const hash = await pbkdf2(`${pepper(env)}:${password}`, salt, PBKDF2_ITER);
  const tid = newId(), cid = newId(), now = clock();
  const username = `c_${toHex(randomBytes(6))}`; // 내부용 (화면에 쓰지 않음, 학급 코드 + 비밀번호로 로그인)
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO teachers (id, username, display_name, pw_hash, pw_salt, created_at, school, region, school_code) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(tid, username, '선생님', hash, salt, now, school.name, school.region, school.code),
      env.DB.prepare('INSERT INTO classes (id, teacher_id, code, name, opens_at, created_at) VALUES (?,?,?,?,?,?)').bind(cid, tid, code, className, DEFAULT_OPENS_AT, now),
    ]);
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'code_taken', '이미 쓰이고 있는 학급 코드예요. 다른 코드를 정하거나 비워 두세요.');
    throw e;
  }
  await recordFailure(env, ipKey, 40, 60 * 60e3, 30 * 60e3); // 한 곳(학교 인터넷)에서 1시간에 40개까지
  await audit(env, { classId: cid, role: 'teacher', actorId: tid, event: 'class_registered', targetId: cid });
  const cookie = await createSession(env, 'teacher', tid);
  return json({ ok: true, class_id: cid, code }, 200, { 'Set-Cookie': cookie });
}

async function classLogin(env, request, body) {
  const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const password = str(body.password, 200, { required: true, label: '선생님 비밀번호' });
  const ipKey = `tlogin-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const row = code ? await env.DB.prepare('SELECT c.id AS class_id, t.* FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE c.code = ?').bind(code).first() : null;
  const cKey = `tclogin:${row ? row.class_id : code}`;
  await assertNotLocked(env, cKey);
  const hash = row ? await pbkdf2(`${pepper(env)}:${password}`, row.pw_salt, PBKDF2_ITER) : null;
  if (!row || !timingSafeEqualHex(hash, row.pw_hash)) {
    await recordFailure(env, cKey, 5, 15 * 60e3, 15 * 60e3);
    await recordFailure(env, ipKey, 30, 15 * 60e3, 15 * 60e3);
    throw new HttpError(401, 'bad_login', '학급 코드 또는 선생님 비밀번호가 맞지 않아요.');
  }
  await clearFailures(env, cKey);
  const cookie = await createSession(env, 'teacher', row.id);
  return json({ ok: true, class_id: row.class_id }, 200, { 'Set-Cookie': cookie });
}

async function teacherMe(env, request) {
  const t = await requireTeacher(env, request);
  const [{ results }, fb] = await Promise.all([env.DB.prepare(`
    SELECT c.id, c.name, c.code, c.opens_at, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count,
      (SELECT COUNT(*) FROM letters l JOIN students s ON s.id = l.student_id WHERE s.class_id = c.id AND l.status IN ('submitted','approved')) AS submitted_count
    FROM classes c WHERE c.teacher_id = ? ORDER BY c.created_at`).bind(t.id).all(), readFeedback(env, 'teacher', t.id)]);
  return json({ server_now: clock(), teacher: { username: t.username, display_name: t.display_name, school: t.school || '', region: t.region || '', region_name: REGION_NAME[t.region] || '', class_login: t.username.startsWith('c_') }, classes: results,
    submitted_total: results.reduce((a, c) => a + c.submitted_count, 0), feedback_done: !!fb, feedback: fb });
}

async function teacherUpdateMe(env, request, body) {
  const t = await requireTeacher(env, request);
  let school = { name: t.school, region: t.region, code: t.school_code };
  if (body.school && typeof body.school === 'object') school = validSchool(body);
  else if (body.school !== undefined) school = { name: str(body.school, 40, { label: '학교 이름' }).trim(), region: t.region, code: t.school_code };
  const name = body.display_name === undefined ? t.display_name : str(body.display_name, 30, { required: true, label: '선생님 이름' }).trim();
  await env.DB.prepare('UPDATE teachers SET school = ?, region = ?, school_code = ?, display_name = ? WHERE id = ?').bind(school.name, school.region || '', school.code || '', name, t.id).run();
  return json({ ok: true });
}

async function teacherFeedback(env, request, body) {
  const t = await requireTeacher(env, request);
  return saveFeedback(env, 'teacher', t.id, null, body);
}

async function parentFeedback(env, request, body) {
  const p = await requireParent(env, request);
  return saveFeedback(env, 'parent', p.letter_id, p.class_id, body);
}

function validClassCode(v) {
  const code = str(v, 12, { label: '학급 코드' }).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) throw new HttpError(400, 'bad_input', '학급 코드는 영문·숫자 4~12자로 정해 주세요.');
  return code;
}
function validOpensAt(v) {
  return int(v, { min: Date.UTC(2020, 0, 1), max: Date.UTC(2100, 0, 1), label: '공개 시각' });
}

async function createClass(env, request, body) {
  const t = await requireTeacher(env, request);
  const name = str(body.name, 40, { required: true, label: '학급 이름' }).trim();
  const code = body.code ? validClassCode(body.code) : newClassCode();
  const opensAt = body.opens_at !== undefined ? validOpensAt(body.opens_at) : DEFAULT_OPENS_AT;
  const id = newId();
  try {
    await env.DB.prepare('INSERT INTO classes (id, teacher_id, code, name, opens_at, created_at) VALUES (?,?,?,?,?,?)')
      .bind(id, t.id, code, name, opensAt, clock()).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'code_taken', '이미 쓰이고 있는 학급 코드예요. 다른 코드를 정해 주세요.');
    throw e;
  }
  await audit(env, { classId: id, role: 'teacher', actorId: t.id, event: 'class_created', targetId: id });
  return json({ ok: true, id, code });
}

async function updateClass(env, request, classId, body) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  const name = body.name !== undefined ? str(body.name, 40, { required: true, label: '학급 이름' }).trim() : c.name;
  const code = body.code !== undefined ? validClassCode(body.code) : c.code;
  const opensAt = body.opens_at !== undefined ? validOpensAt(body.opens_at) : c.opens_at;
  try {
    await env.DB.prepare('UPDATE classes SET name = ?, code = ?, opens_at = ? WHERE id = ?').bind(name, code, opensAt, c.id).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'code_taken', '이미 쓰이고 있는 학급 코드예요.');
    throw e;
  }
  if (opensAt !== c.opens_at) await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'opens_at_changed', targetId: String(opensAt) });
  return json({ ok: true });
}

async function deleteClass(env, request, classId, body) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  if (str(body.confirm_code, 12, { label: '확인 코드' }).toUpperCase() !== c.code) {
    throw new HttpError(400, 'confirm_mismatch', '확인을 위해 학급 코드를 정확히 입력해 주세요.');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE role = ? AND subject_id IN (SELECT id FROM students WHERE class_id = ?)').bind('student', c.id),
    env.DB.prepare(`DELETE FROM sessions WHERE role = 'parent' AND subject_id IN (
      SELECT pa.id FROM parent_access pa JOIN letters l ON l.id = pa.letter_id JOIN students s ON s.id = l.student_id WHERE s.class_id = ?)`).bind(c.id),
    env.DB.prepare('DELETE FROM feedback WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM classes WHERE id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM audit_events WHERE class_id = ?').bind(c.id),
  ]);
  if (c.bgm_updated_at) { try { await deleteMedia(env, c.id); } catch { /* */ } }
  return json({ ok: true });
}

async function classDetail(env, request, classId) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  if (c.pins_checked !== 1) await ensureFamilyPins(env, c.id);
  const { results } = await env.DB.prepare(`
    SELECT s.id, s.number, s.name, (s.pin_hash IS NOT NULL) AS has_pin, s.family_pin_enc,
      l.id AS letter_id, l.status, l.version, l.submitted_at, l.approved_at, l.updated_at, l.parent_opened_at,
      (length(l.recipient) + length(l.greeting) + length(l.body) + length(l.closing) + length(l.sender)) AS chars,
      (SELECT COUNT(*) FROM parent_access pa WHERE pa.letter_id = l.id AND pa.revoked_at IS NULL AND pa.kind = 'link') AS active_links,
      (SELECT MAX(pa.created_at) FROM parent_access pa WHERE pa.letter_id = l.id AND pa.revoked_at IS NULL AND pa.kind = 'link') AS link_created_at,
      (SELECT created_at FROM replies r WHERE r.letter_id = l.id) AS reply_at,
      fb.answers_json AS survey_answers, fb.comment AS survey_comment
    FROM students s JOIN letters l ON l.student_id = s.id LEFT JOIN feedback fb ON fb.role = 'student' AND fb.subject_id = s.id
    WHERE s.class_id = ? ORDER BY s.number`).bind(c.id).all();
  return json({
    server_now: clock(),
    class: { id: c.id, name: c.name, code: c.code, opens_at: c.opens_at, bgm: bgmInfo(c) },
    students: await Promise.all(results.map(async ({ family_pin_enc, survey_answers, ...r }) => ({ ...r, has_pin: !!r.has_pin, has_reply: !!r.reply_at, reply_at: r.reply_at,
      survey: survey_answers ? { answers: safeParse(survey_answers) || [], comment: r.survey_comment } : null,
      family_pin: await openSmall(pepper(env), family_pin_enc, fpinAad(r.id)) }))),
  });
}

async function importStudents(env, request, classId, body) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  if (!Array.isArray(body.students) || !body.students.length) throw new HttpError(400, 'bad_input', '학생 명단이 비어 있어요.');
  const seen = new Set();
  const list = body.students.map((s, i) => {
    const number = int(s.number, { min: 1, max: 99, label: `${i + 1}번째 줄 번호` });
    const name = str(s.name, 20, { required: true, label: `${i + 1}번째 줄 이름` }).trim();
    if (seen.has(number)) throw new HttpError(400, 'duplicate_number', `${number}번이 두 번 들어 있어요.`);
    seen.add(number);
    return { number, name };
  });
  const { results: existing } = await env.DB.prepare('SELECT id, number, name FROM students WHERE class_id = ?').bind(c.id).all();
  const byNum = new Map(existing.map((e) => [e.number, e]));
  const newOnes = list.filter((s) => !byNum.has(s.number));
  if (existing.length + newOnes.length > MAX_STUDENTS) throw new HttpError(400, 'too_many', `한 학급은 최대 ${MAX_STUDENTS}명까지 등록할 수 있어요.`);
  const now = clock();
  const stmts = [];
  let updated = 0;
  for (const s of list) {
    const ex = byNum.get(s.number);
    if (ex) {
      if (ex.name !== s.name) { stmts.push(env.DB.prepare('UPDATE students SET name = ? WHERE id = ?').bind(s.name, ex.id)); updated++; }
    } else {
      const sid = newId();
      stmts.push(env.DB.prepare('INSERT INTO students (id, class_id, number, name, created_at) VALUES (?,?,?,?,?)').bind(sid, c.id, s.number, s.name, now));
      stmts.push(env.DB.prepare('INSERT INTO letters (id, student_id, updated_at) VALUES (?,?,?)').bind(newId(), sid, now));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'roster_imported', targetId: String(list.length) });
  await ensureFamilyPins(env, c.id);
  return json({ ok: true, added: newOnes.length, updated });
}

async function teacherStudent(env, teacher, studentId) {
  const s = await env.DB.prepare(`SELECT s.* FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ? AND c.teacher_id = ?`)
    .bind(studentId, teacher.id).first();
  if (!s) throw new HttpError(404, 'not_found', '학생을 찾을 수 없어요.');
  return s;
}

async function updateStudent(env, request, studentId, body) {
  const t = await requireTeacher(env, request);
  const s = await teacherStudent(env, t, studentId);
  const number = body.number !== undefined ? int(body.number, { min: 1, max: 99, label: '번호' }) : s.number;
  const name = body.name !== undefined ? str(body.name, 20, { required: true, label: '이름' }).trim() : s.name;
  try {
    await env.DB.prepare('UPDATE students SET number = ?, name = ? WHERE id = ?').bind(number, name, s.id).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'duplicate_number', '같은 번호의 학생이 이미 있어요.');
    throw e;
  }
  return json({ ok: true });
}

async function deleteStudent(env, request, studentId) {
  const t = await requireTeacher(env, request);
  const s = await teacherStudent(env, t, studentId);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id = ?").bind(s.id),
    env.DB.prepare(`DELETE FROM sessions WHERE role = 'parent' AND subject_id IN (
      SELECT pa.id FROM parent_access pa JOIN letters l ON l.id = pa.letter_id WHERE l.student_id = ?)`).bind(s.id),
    env.DB.prepare("DELETE FROM feedback WHERE (role = 'student' AND subject_id = ?) OR (role = 'parent' AND subject_id IN (SELECT id FROM letters WHERE student_id = ?))").bind(s.id, s.id),
    env.DB.prepare('DELETE FROM students WHERE id = ?').bind(s.id),
  ]);
  await audit(env, { classId: s.class_id, role: 'teacher', actorId: t.id, event: 'student_deleted', targetId: s.id });
  return json({ ok: true });
}

async function issuePins(env, request, classId, body) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  const onlyMissing = body.only_missing !== false;
  let sql = 'SELECT id, number, name, family_pin_enc FROM students WHERE class_id = ?';
  if (body.student_id) sql += ' AND id = ?';
  else if (onlyMissing) sql += ' AND pin_hash IS NULL';
  sql += ' ORDER BY number';
  const q = env.DB.prepare(sql);
  const { results } = await (body.student_id ? q.bind(c.id, String(body.student_id)) : q.bind(c.id)).all();
  const now = clock();
  const out = [];
  const stmts = [];
  for (const s of results) {
    const fam = await readFamilyPin(env, s);
    let pin = newPin();
    for (let i = 0; i < 5 && pin === fam; i++) pin = newPin(); // 가족 비밀번호와 겹치지 않게
    const hash = await hmac(pepper(env), `pin:${s.id}:${pin}`);
    stmts.push(env.DB.prepare('UPDATE students SET pin_hash = ?, pin_set_at = ? WHERE id = ?').bind(hash, now, s.id));
    stmts.push(env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id = ?").bind(s.id));
    stmts.push(env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(`slogin:${s.id}`));
    out.push({ student_id: s.id, number: s.number, name: s.name, pin });
  }
  if (stmts.length) await env.DB.batch(stmts);
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'pins_issued', targetId: String(out.length) });
  // PIN 원문은 이 응답에서 한 번만 보여 줍니다. 서버에는 해시만 남습니다.
  return json({ ok: true, pins: out });
}

async function teacherGetLetter(env, request, letterId) {
  const t = await requireTeacher(env, request);
  const l = await teacherLetter(env, t, letterId);
  const { results: edits } = await env.DB.prepare(
    'SELECT field, before_text, after_text, note, created_at, seen_at FROM letter_edits WHERE letter_id = ? ORDER BY created_at DESC',
  ).bind(l.id).all();
  const reply = await env.DB.prepare('SELECT created_at FROM replies WHERE letter_id = ?').bind(l.id).first();
  return json({
    student: { number: l.number, name: l.student_name },
    letter: {
      ...letterOut(l), reflection: normalizeReflection(safeParse(l.reflection_json)),
      teacher_feedback: l.teacher_feedback, feedback_at: l.feedback_at, parent_opened_at: l.parent_opened_at,
    },
    edits,
    // 답장은 도착 여부만 알려 줍니다 (본문은 학생과 보호자만 볼 수 있음)
    reply_arrived_at: reply ? reply.created_at : null,
  });
}

async function teacherReview(env, request, letterId, body) {
  const t = await requireTeacher(env, request);
  const l = await teacherLetter(env, t, letterId);
  const action = body.action;
  const feedback = str(body.feedback, 1000, { label: '선생님 의견' });
  const now = clock();
  let res;
  if (action === 'approve') {
    res = await env.DB.prepare(`UPDATE letters SET status = 'approved', approved_at = ?, teacher_feedback = CASE WHEN ? <> '' THEN ? ELSE teacher_feedback END,
      feedback_at = CASE WHEN ? <> '' THEN ? ELSE feedback_at END, version = version + 1 WHERE id = ? AND status = 'submitted'`)
      .bind(now, feedback, feedback, feedback, now, l.id).run();
    if (!res.meta.changes) throw new HttpError(409, 'bad_state', '제출된 편지만 승인할 수 있어요.');
  } else if (action === 'request_revision') {
    if (!feedback.trim()) throw new HttpError(400, 'required', '어떤 부분을 고치면 좋을지 의견을 적어 주세요.');
    res = await env.DB.prepare(`UPDATE letters SET status = 'revision', approved_at = NULL, teacher_feedback = ?, feedback_at = ?, version = version + 1
      WHERE id = ? AND status IN ('submitted','approved')`).bind(feedback, now, l.id).run();
    if (!res.meta.changes) throw new HttpError(409, 'bad_state', '제출되었거나 승인된 편지만 다시 쓰기를 요청할 수 있어요.');
  } else if (action === 'comment') {
    await env.DB.prepare('UPDATE letters SET teacher_feedback = ?, feedback_at = ? WHERE id = ?').bind(feedback, now, l.id).run();
  } else {
    throw new HttpError(400, 'bad_input', '알 수 없는 작업이에요.');
  }
  await audit(env, { classId: l.class_id, role: 'teacher', actorId: t.id, event: `review_${action}`, targetId: l.id });
  return json({ ok: true });
}

async function approveAll(env, request, classId) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  const now = clock();
  const res = await env.DB.prepare(`UPDATE letters SET status = 'approved', approved_at = ?, version = version + 1
    WHERE status = 'submitted' AND student_id IN (SELECT id FROM students WHERE class_id = ?)`).bind(now, c.id).run();
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'approve_all', targetId: String(res.meta.changes) });
  return json({ ok: true, approved: res.meta.changes });
}

async function teacherEditLetter(env, request, letterId, body) {
  const t = await requireTeacher(env, request);
  const l = await teacherLetter(env, t, letterId);
  const version = int(body.version, { min: 0, label: '버전' });
  const note = str(body.note, 300, { label: '고친 이유' });
  const patch = body.patch || {};
  const changes = [];
  for (const f of LETTER_FIELDS) {
    if (patch[f.key] === undefined) continue;
    const v = str(patch[f.key], f.max, { label: f.label });
    if (v !== l[f.key]) changes.push({ key: f.key, label: f.label, before: l[f.key], after: v });
  }
  if (!changes.length) return json({ ok: true, changed: 0, version: l.version });
  const now = clock();
  const sets = changes.map((c) => `${c.key} = ?`).join(', ');
  const res = await env.DB.prepare(`UPDATE letters SET ${sets}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`)
    .bind(...changes.map((c) => c.after), now, l.id, version).run();
  if (!res.meta.changes) throw new HttpError(409, 'version_conflict', '학생이 방금 내용을 고쳤어요. 다시 불러온 뒤 수정해 주세요.');
  await env.DB.batch(changes.map((c) => env.DB.prepare(
    'INSERT INTO letter_edits (id, letter_id, field, before_text, after_text, note, created_at) VALUES (?,?,?,?,?,?,?)',
  ).bind(newId(), l.id, c.label, c.before, c.after, note, now)));
  await audit(env, { classId: l.class_id, role: 'teacher', actorId: t.id, event: 'teacher_edit', targetId: l.id });
  return json({ ok: true, changed: changes.length, version: version + 1 });
}

async function issueParentLinks(env, request, classId, body) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  let sql = `SELECT l.id AS letter_id, s.number, s.name FROM letters l JOIN students s ON s.id = l.student_id WHERE s.class_id = ?`;
  const binds = [c.id];
  if (body.letter_id) { sql += ' AND l.id = ?'; binds.push(String(body.letter_id)); }
  else if (body.only_missing !== false) sql += " AND NOT EXISTS (SELECT 1 FROM parent_access pa WHERE pa.letter_id = l.id AND pa.revoked_at IS NULL AND pa.kind = 'link')";
  sql += ' ORDER BY s.number';
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  const now = clock();
  const stmts = [];
  const out = [];
  for (const r of results) {
    // 재발급: 기존 링크는 폐기하고 그 링크로 만든 세션도 지웁니다.
    stmts.push(env.DB.prepare(`DELETE FROM sessions WHERE role = 'parent' AND subject_id IN (SELECT id FROM parent_access WHERE letter_id = ? AND revoked_at IS NULL AND kind = 'link')`).bind(r.letter_id));
    stmts.push(env.DB.prepare("UPDATE parent_access SET revoked_at = ? WHERE letter_id = ? AND revoked_at IS NULL AND kind = 'link'").bind(now, r.letter_id));
    const token = newParentToken();
    const hash = await hmac(pepper(env), `parent:${normalizeParentToken(token)}`);
    stmts.push(env.DB.prepare('INSERT INTO parent_access (id, token_hash, letter_id, created_at) VALUES (?,?,?,?)').bind(newId(), hash, r.letter_id, now));
    out.push({ letter_id: r.letter_id, number: r.number, name: r.name, token });
  }
  if (stmts.length) await env.DB.batch(stmts);
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'parent_links_issued', targetId: String(out.length) });
  return json({ ok: true, links: out });
}

async function revokeParentLink(env, request, letterId) {
  const t = await requireTeacher(env, request);
  const l = await teacherLetter(env, t, letterId);
  const now = clock();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sessions WHERE role = 'parent' AND subject_id IN (SELECT id FROM parent_access WHERE letter_id = ? AND kind = 'link')`).bind(l.id),
    env.DB.prepare("UPDATE parent_access SET revoked_at = ? WHERE letter_id = ? AND revoked_at IS NULL AND kind = 'link'").bind(now, l.id),
  ]);
  await audit(env, { classId: l.class_id, role: 'teacher', actorId: t.id, event: 'parent_link_revoked', targetId: l.id });
  return json({ ok: true });
}

// ---------------------------------------------------------------- 전체 관리자 (ADMIN_PASSWORD 비밀값이 있을 때만)
const ADMIN_COOKIE = 'sp_a';
const ADMIN_TTL = 4 * 3600e3;
async function adminToken(env, exp) { return `${exp}.${await hmac(pepper(env), `admin:${exp}:${env.ADMIN_PASSWORD}`)}`; }
async function requireAdmin(env, request) {
  if (!env.ADMIN_PASSWORD) throw new HttpError(503, 'admin_disabled', '관리자 화면이 꺼져 있어요. 서버에 ADMIN_PASSWORD 비밀값을 설정해 주세요.');
  const tok = getCookie(request, ADMIN_COOKIE) || '';
  const [exp, sig] = tok.split('.');
  const e = Number(exp);
  if (!sig || !Number.isFinite(e) || e < clock()) throw new HttpError(401, 'admin_login_required', '관리자 로그인이 필요해요.');
  const want = (await adminToken(env, e)).split('.')[1];
  if (!timingSafeEqualHex(sig, want)) throw new HttpError(401, 'admin_login_required', '관리자 로그인이 필요해요.');
}
async function adminLogin(env, request, body) {
  if (!env.ADMIN_PASSWORD) throw new HttpError(503, 'admin_disabled', '관리자 화면이 꺼져 있어요. 서버에 ADMIN_PASSWORD 비밀값을 설정해 주세요.');
  const ipKey = `admin-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const pw = str(body.password, 200, { required: true, label: '관리자 비밀번호' });
  const p = pepper(env);
  if (!timingSafeEqualHex(await hmac(p, `adminpw:${pw}`), await hmac(p, `adminpw:${env.ADMIN_PASSWORD}`))) {
    await recordFailure(env, ipKey, 5, 30 * 60e3, 30 * 60e3);
    throw new HttpError(401, 'bad_admin_password', '관리자 비밀번호가 맞지 않아요.');
  }
  await clearFailures(env, ipKey);
  const exp = clock() + ADMIN_TTL;
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(ADMIN_COOKIE, await adminToken(env, exp), ADMIN_TTL / 1000) });
}
async function adminLogout() {
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(ADMIN_COOKIE, '', 0) });
}
async function adminOverview(env, request) {
  await requireAdmin(env, request);
  const { results: classes } = await env.DB.prepare(`
    SELECT c.id, c.name, c.code, c.opens_at, c.created_at, t.id AS teacher_id, t.school, t.region, t.display_name AS teacher_name, t.username AS teacher_username, t.created_at AS teacher_created_at,
      (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS students,
      (SELECT COUNT(*) FROM letters l JOIN students s ON s.id = l.student_id WHERE s.class_id = c.id AND (length(l.recipient) + length(l.body)) > 0) AS started,
      (SELECT COUNT(*) FROM letters l JOIN students s ON s.id = l.student_id WHERE s.class_id = c.id AND l.status IN ('submitted','approved')) AS submitted,
      (SELECT COUNT(*) FROM letters l JOIN students s ON s.id = l.student_id WHERE s.class_id = c.id AND l.status = 'revision') AS revision,
      (SELECT COUNT(*) FROM letters l JOIN students s ON s.id = l.student_id WHERE s.class_id = c.id AND l.parent_opened_at IS NOT NULL) AS opened,
      (SELECT COUNT(*) FROM replies r JOIN letters l ON l.id = r.letter_id JOIN students s ON s.id = l.student_id WHERE s.class_id = c.id) AS replies,
      (SELECT COUNT(*) FROM feedback f WHERE f.class_id = c.id AND f.role = 'student') AS fb_student,
      (SELECT COUNT(*) FROM feedback f WHERE f.class_id = c.id AND f.role = 'parent') AS fb_parent
    FROM classes c JOIN teachers t ON t.id = c.teacher_id ORDER BY t.school, c.name`).all();
  const { results: teachers } = await env.DB.prepare(`SELECT t.id, t.school, t.region, t.display_name, t.username, t.created_at,
    (SELECT COUNT(*) FROM classes c WHERE c.teacher_id = t.id) AS classes FROM teachers t ORDER BY t.school, t.created_at`).all();
  const { results: fbRows } = await env.DB.prepare(`
    SELECT f.role, f.subject_id, f.class_id, f.answers_json, f.comment, f.updated_at, c.name AS class_name, COALESCE(t1.school, t2.school) AS school,
      COALESCE(t1.display_name, t2.display_name) AS teacher_name
    FROM feedback f LEFT JOIN classes c ON c.id = f.class_id LEFT JOIN teachers t1 ON t1.id = c.teacher_id
    LEFT JOIN teachers t2 ON f.role = 'teacher' AND t2.id = f.subject_id ORDER BY f.updated_at DESC`).all();
  const feedback = {};
  for (const role of ['student', 'parent', 'teacher']) {
    const rows = fbRows.filter((r) => r.role === role).map((r) => ({ ...r, answers: safeParse(r.answers_json) || [] }));
    const qn = SURVEYS[role].questions.length;
    const avg = Array.from({ length: qn }, (_, i) => rows.length ? +(rows.reduce((a, r) => a + (r.answers[i] || 0), 0) / rows.length).toFixed(2) : null);
    const dist = Array.from({ length: qn }, (_, i) => [1, 2, 3, 4, 5].map((v) => rows.filter((r) => r.answers[i] === v).length));
    feedback[role] = { count: rows.length, questions: SURVEYS[role].questions, avg, dist,
      responses: rows.map((r) => ({ school: r.school || '', class_name: r.class_name || '', teacher_name: role === 'teacher' ? r.teacher_name : undefined,
        answers: r.answers, comment: r.comment, at: r.updated_at })) };
  }
  for (const c of classes) c.region_name = REGION_NAME[c.region] || '';
  for (const t of teachers) t.region_name = REGION_NAME[t.region] || '';
  const sum = (k) => classes.reduce((a, c) => a + c[k], 0);
  return json({ server_now: clock(),
    summary: { schools: new Set(teachers.map((t) => t.school || '(학교 미입력)')).size, teachers: teachers.length, classes: classes.length,
      students: sum('students'), submitted: sum('submitted'), opened: sum('opened'), replies: sum('replies') },
    teachers, classes, feedback });
}

async function exportClass(env, request, classId) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  const { results } = await env.DB.prepare(`
    SELECT s.number, s.name, l.* , (SELECT created_at FROM replies r WHERE r.letter_id = l.id) AS reply_at,
      fb.answers_json AS survey_answers, fb.comment AS survey_comment
    FROM students s JOIN letters l ON l.student_id = s.id LEFT JOIN feedback fb ON fb.role = 'student' AND fb.subject_id = s.id
    WHERE s.class_id = ? ORDER BY s.number`).bind(c.id).all();
  const letters = [];
  for (const r of results) {
    const { results: edits } = await env.DB.prepare('SELECT field, before_text, after_text, note, created_at FROM letter_edits WHERE letter_id = ? ORDER BY created_at').bind(r.id).all();
    letters.push({
      number: r.number, name: r.name,
      letter: { ...letterOut(r), reflection: normalizeReflection(safeParse(r.reflection_json)), teacher_feedback: r.teacher_feedback, parent_opened_at: r.parent_opened_at },
      edits,
      reply_arrived_at: r.reply_at, // 답장 본문은 백업에 포함하지 않습니다.
      survey: r.survey_answers ? { answers: safeParse(r.survey_answers) || [], comment: r.survey_comment } : null,
    });
  }
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'class_exported' });
  return json({
    exported_at: clock(), format: 'santa-post-office/v1',
    class: { name: c.name, code: c.code, opens_at: c.opens_at },
    note: 'PIN, 보호자 링크, 답장 본문은 보안을 위해 백업에 포함되지 않습니다.',
    students: letters,
  });
}

// ---------------------------------------------------------------- 학급 배경음악 (학부모 편지 열기 화면)
// 파일은 R2(MEDIA)에 학급별로 하나만 보관합니다. 선생님(자기 학급)과
// 편지를 열 수 있는 상태의 보호자만 들을 수 있고, 주소만으로는 받을 수 없어요.
const BGM_MAX = 20 * 1024 * 1024;
const BGM_TYPES = new Set(['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/webm']);
function bgmKey(classId) { return `bgm/${classId}`; }
function bgmInfo(c) {
  if (!c.bgm_updated_at) return null;
  return { name: c.bgm_name, type: c.bgm_type, size: c.bgm_size, volume: c.bgm_volume ?? 60, v: c.bgm_updated_at };
}
async function parentBgmInfo(env, classId) {
  const c = await env.DB.prepare('SELECT bgm_volume, bgm_updated_at FROM classes WHERE id = ?').bind(classId).first();
  return c && c.bgm_updated_at ? { volume: c.bgm_volume ?? 60, v: c.bgm_updated_at } : null;
}
const CHUNK = 1024 * 1024;
function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(str) { const bin = atob(str); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
async function putMedia(env, classId, buf, type) {
  if (env.MEDIA) { await env.MEDIA.put(bgmKey(classId), buf, { httpMetadata: { contentType: type } }); return; }
  const u8 = new Uint8Array(buf);
  await env.DB.prepare('DELETE FROM bgm_chunks WHERE class_id = ?').bind(classId).run();
  for (let i = 0, idx = 0; i < u8.length; i += CHUNK, idx++) {
    await env.DB.prepare('INSERT INTO bgm_chunks (class_id, idx, data) VALUES (?, ?, ?)').bind(classId, idx, toB64(u8.subarray(i, i + CHUNK))).run();
  }
}
async function deleteMedia(env, classId) {
  if (env.MEDIA) { try { await env.MEDIA.delete(bgmKey(classId)); } catch { /* */ } }
  await env.DB.prepare('DELETE FROM bgm_chunks WHERE class_id = ?').bind(classId).run();
}
function sniffAudio(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  const asc = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  if (asc(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return true; // mp3 / aac(adts)
  if (asc(4, 4) === 'ftyp') return true; // m4a / mp4
  if (asc(0, 4) === 'RIFF' && asc(8, 4) === 'WAVE') return true;
  if (asc(0, 4) === 'OggS') return true;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return true; // webm
  return false;
}
async function uploadBgm(env, request, classId) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  const type = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!BGM_TYPES.has(type)) throw new HttpError(415, 'bad_type', 'mp3, m4a, wav, ogg 같은 소리 파일만 올릴 수 있어요.');
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > BGM_MAX) throw new HttpError(413, 'too_large', '파일이 너무 커요. 20MB 이하로 올려 주세요.');
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) throw new HttpError(400, 'empty', '파일이 비어 있어요.');
  if (buf.byteLength > BGM_MAX) throw new HttpError(413, 'too_large', '파일이 너무 커요. 20MB 이하로 올려 주세요.');
  if (!sniffAudio(buf)) throw new HttpError(415, 'bad_type', '소리 파일이 아닌 것 같아요. mp3, m4a, wav 파일을 올려 주세요.');
  let name = '';
  try { name = decodeURIComponent(request.headers.get('X-File-Name') || ''); } catch { name = ''; }
  name = name.replace(/[\u0000-\u001f<>]/g, '').slice(0, 80) || '우리 반 캐롤';
  await env.DB.prepare('UPDATE classes SET bgm_updated_at = NULL WHERE id = ?').bind(c.id).run();
  await putMedia(env, c.id, buf, type);
  const now = clock();
  await env.DB.prepare('UPDATE classes SET bgm_name = ?, bgm_type = ?, bgm_size = ?, bgm_updated_at = ? WHERE id = ?')
    .bind(name, type, buf.byteLength, now, c.id).run();
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'bgm_uploaded' });
  return json({ ok: true, bgm: { name, type, size: buf.byteLength, volume: c.bgm_volume ?? 60, v: now } });
}
async function updateBgm(env, request, classId, body) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  const volume = int(body.volume, { min: 5, max: 100, label: '음량' });
  await env.DB.prepare('UPDATE classes SET bgm_volume = ? WHERE id = ?').bind(volume, c.id).run();
  return json({ ok: true, volume });
}
async function deleteBgm(env, request, classId) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  await env.DB.prepare('UPDATE classes SET bgm_name = NULL, bgm_type = NULL, bgm_size = NULL, bgm_updated_at = NULL WHERE id = ?').bind(c.id).run();
  await deleteMedia(env, c.id);
  await audit(env, { classId: c.id, role: 'teacher', actorId: t.id, event: 'bgm_deleted' });
  return json({ ok: true });
}
async function streamBgm(env, request, classId) {
  const c = await env.DB.prepare('SELECT bgm_type, bgm_size, bgm_updated_at FROM classes WHERE id = ?').bind(classId).first();
  if (!c || !c.bgm_updated_at) throw new HttpError(404, 'no_bgm', '배경음악이 없어요.');
  const size = c.bgm_size;
  const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Type': c.bgm_type || 'audio/mpeg' });
  let start = 0; let end = size - 1; let status = 200;
  const m = (request.headers.get('Range') || '').match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] !== '' || m[2] !== '')) {
    start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    end = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    status = 206; headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  headers.set('Content-Length', String(end - start + 1));
  if (env.MEDIA) {
    const obj = await env.MEDIA.get(bgmKey(classId), { range: { offset: start, length: end - start + 1 } });
    if (!obj) throw new HttpError(404, 'no_bgm', '배경음악이 없어요.');
    return new Response(obj.body, { status, headers });
  }
  const last = Math.floor(end / CHUNK);
  let idx = Math.floor(start / CHUNK);
  const body = new ReadableStream({
    async pull(ctrl) {
      if (idx > last) { ctrl.close(); return; }
      const row = await env.DB.prepare('SELECT data FROM bgm_chunks WHERE class_id = ? AND idx = ?').bind(classId, idx).first();
      if (!row) { ctrl.error(new Error('missing chunk')); return; }
      const u8 = fromB64(row.data); const base = idx * CHUNK;
      idx++;
      ctrl.enqueue(u8.subarray(Math.max(0, start - base), Math.min(u8.length, end - base + 1)));
    },
  });
  return new Response(body, { status, headers });
}
async function teacherBgmFile(env, request, classId) {
  const t = await requireTeacher(env, request);
  const c = await teacherClass(env, t, classId);
  return streamBgm(env, request, c.id);
}
async function parentBgmFile(env, request) {
  const p = await requireParent(env, request);
  if (parentState(p, clock()) !== 'ready') throw new HttpError(403, 'locked', '편지를 열 수 있을 때 들을 수 있어요.');
  return streamBgm(env, request, p.class_id);
}

// ---------------------------------------------------------------- 비밀번호 잊었을 때 (전체 관리자) / 비밀번호 바꾸기 (선생님)
const TEMP_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function tempPassword() {
  const b = randomBytes(8); let out = '';
  for (let i = 0; i < 8; i++) out += TEMP_ALPHA[b[i] % TEMP_ALPHA.length];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}
async function setTeacherPassword(env, teacherId, password) {
  const salt = toHex(randomBytes(16));
  const hash = await pbkdf2(`${pepper(env)}:${password}`, salt, PBKDF2_ITER);
  await env.DB.prepare('UPDATE teachers SET pw_hash = ?, pw_salt = ? WHERE id = ?').bind(hash, salt, teacherId).run();
}
async function adminResetTeacherPassword(env, request, teacherId) {
  await requireAdmin(env, request);
  const t = await env.DB.prepare('SELECT id FROM teachers WHERE id = ?').bind(teacherId).first();
  if (!t) throw new HttpError(404, 'not_found', '선생님 계정을 찾지 못했어요.');
  const temp = tempPassword();
  await setTeacherPassword(env, t.id, temp);
  const { results: cls } = await env.DB.prepare('SELECT id FROM classes WHERE teacher_id = ?').bind(t.id).all();
  await env.DB.batch([
    // 예전 비밀번호로 열려 있던 관리실은 모두 로그아웃, 잠금도 풀어 줍니다.
    env.DB.prepare(`DELETE FROM sessions WHERE role = 'teacher' AND subject_id = ?`).bind(t.id),
    ...cls.map((c) => env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(`tclogin:${c.id}`)),
  ]);
  await audit(env, { role: 'admin', event: 'teacher_password_reset', targetId: t.id });
  return json({ ok: true, temp_password: temp });
}
async function changeTeacherPassword(env, request, body) {
  const t = await requireTeacher(env, request);
  const current = str(body.current, 200, { required: true, label: '지금 비밀번호' });
  const next = str(body.password, 200, { required: true, label: '새 비밀번호' });
  if (next.length < 4) throw new HttpError(400, 'weak_password', '새 비밀번호는 4자리 이상으로 정해 주세요.');
  if (body.password2 !== undefined && body.password2 !== next) throw new HttpError(400, 'password_mismatch', '새 비밀번호가 서로 달라요. 다시 확인해 주세요.');
  const key = `tpw:${t.id}`;
  await assertNotLocked(env, key);
  const row = await env.DB.prepare('SELECT pw_hash, pw_salt FROM teachers WHERE id = ?').bind(t.id).first();
  const hash = await pbkdf2(`${pepper(env)}:${current}`, row.pw_salt, PBKDF2_ITER);
  if (!timingSafeEqualHex(hash, row.pw_hash)) {
    await recordFailure(env, key, 5, 15 * 60e3, 15 * 60e3);
    throw new HttpError(401, 'bad_password', '지금 비밀번호가 맞지 않아요.');
  }
  await clearFailures(env, key);
  await setTeacherPassword(env, t.id, next);
  await audit(env, { role: 'teacher', actorId: t.id, event: 'teacher_password_changed', targetId: t.id });
  return json({ ok: true });
}

// ---------------------------------------------------------------- 라우터
const routes = [];
function route(method, pattern, handler, { csrf = method !== 'GET', raw = false } = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, csrf, raw });
}

route('GET', '/api/time', () => handleTime());
route('POST', '/api/logout', (env, req, p, body) => handleLogout(env, req, body));

route('GET', '/api/class/lookup', (env, req, p, body, url) => classLookup(env, req, url));
route('POST', '/api/student/login', (env, req, p, body) => studentLogin(env, req, body));
route('GET', '/api/student/me', (env, req) => studentMe(env, req));
route('PUT', '/api/student/letter', (env, req, p, body) => studentSave(env, req, body));
route('POST', '/api/student/letter/submit', (env, req, p, body) => studentSubmit(env, req, body));
route('POST', '/api/student/letter/unsubmit', (env, req) => studentUnsubmit(env, req));
route('POST', '/api/student/edits/seen', (env, req) => studentEditsSeen(env, req));
route('GET', '/api/student/reply', (env, req) => studentReply(env, req));
route('POST', '/api/student/survey', (env, req, p, body) => studentSurvey(env, req, body));

route('POST', '/api/parent/session', (env, req, p, body) => parentSession(env, req, body));
route('POST', '/api/parent/pin-login', (env, req, p, body) => parentPinLogin(env, req, body));
route('GET', '/api/parent/status', (env, req) => parentStatus(env, req));
route('GET', '/api/parent/letter', (env, req) => parentLetter(env, req));
route('GET', '/api/parent/reply', (env, req) => parentReplyGet(env, req));
route('POST', '/api/parent/reply', (env, req, p, body) => parentReplyPost(env, req, body));

route('POST', '/api/teacher/signup', (env, req, p, body) => teacherSignup(env, req, body));
route('POST', '/api/teacher/register-class', (env, req, p, body) => registerClass(env, req, body));
route('POST', '/api/teacher/class-login', (env, req, p, body) => classLogin(env, req, body));
route('GET', '/api/schools', (env, req) => searchSchools(env, req));
route('POST', '/api/teacher/login', (env, req, p, body) => teacherLogin(env, req, body));
route('GET', '/api/teacher/me', (env, req) => teacherMe(env, req));
route('PATCH', '/api/teacher/me', (env, req, p, body) => teacherUpdateMe(env, req, body));
route('POST', '/api/teacher/feedback', (env, req, p, body) => teacherFeedback(env, req, body));
route('GET', '/api/parent/bgm', (env, req) => parentBgmFile(env, req));
route('POST', '/api/parent/feedback', (env, req, p, body) => parentFeedback(env, req, body));
route('POST', '/api/admin/login', (env, req, p, body) => adminLogin(env, req, body));
route('POST', '/api/admin/logout', (env, req) => adminLogout(env, req));
route('GET', '/api/admin/overview', (env, req) => adminOverview(env, req));
route('POST', '/api/admin/teachers/:id/reset-password', (env, req, p) => adminResetTeacherPassword(env, req, p.id));
route('POST', '/api/teacher/password', (env, req, p, body) => changeTeacherPassword(env, req, body));
route('POST', '/api/teacher/classes', (env, req, p, body) => createClass(env, req, body));
route('GET', '/api/teacher/classes/:id', (env, req, p) => classDetail(env, req, p.id));
route('PATCH', '/api/teacher/classes/:id', (env, req, p, body) => updateClass(env, req, p.id, body));
route('POST', '/api/teacher/classes/:id/delete', (env, req, p, body) => deleteClass(env, req, p.id, body));
route('POST', '/api/teacher/classes/:id/students', (env, req, p, body) => importStudents(env, req, p.id, body));
route('POST', '/api/teacher/classes/:id/pins', (env, req, p, body) => issuePins(env, req, p.id, body));
route('POST', '/api/teacher/classes/:id/approve-all', (env, req, p) => approveAll(env, req, p.id));
route('PUT', '/api/teacher/classes/:id/bgm', (env, req, p) => uploadBgm(env, req, p.id), { raw: true });
route('PATCH', '/api/teacher/classes/:id/bgm', (env, req, p, body) => updateBgm(env, req, p.id, body));
route('DELETE', '/api/teacher/classes/:id/bgm', (env, req, p) => deleteBgm(env, req, p.id));
route('GET', '/api/teacher/classes/:id/bgm', (env, req, p) => teacherBgmFile(env, req, p.id));
route('POST', '/api/teacher/classes/:id/parent-links', (env, req, p, body) => issueParentLinks(env, req, p.id, body));
route('GET', '/api/teacher/classes/:id/export', (env, req, p) => exportClass(env, req, p.id));
route('PATCH', '/api/teacher/students/:id', (env, req, p, body) => updateStudent(env, req, p.id, body));
route('POST', '/api/teacher/students/:id/family-pin', (env, req, p, body) => setFamilyPin(env, req, p.id, body));
route('DELETE', '/api/teacher/students/:id', (env, req, p) => deleteStudent(env, req, p.id));
route('GET', '/api/teacher/letters/:id', (env, req, p) => teacherGetLetter(env, req, p.id));
route('POST', '/api/teacher/letters/:id/review', (env, req, p, body) => teacherReview(env, req, p.id, body));
route('PATCH', '/api/teacher/letters/:id', (env, req, p, body) => teacherEditLetter(env, req, p.id, body));
route('DELETE', '/api/teacher/letters/:id/parent-link', (env, req, p) => revokeParentLink(env, req, p.id));

export async function handleApi(request, env) {
  const url = new URL(request.url);
  try {
    const m = routes.find((r) => r.method === request.method && r.re.test(url.pathname));
    if (!m) {
      const exists = routes.some((r) => r.re.test(url.pathname));
      throw new HttpError(exists ? 405 : 404, exists ? 'method_not_allowed' : 'not_found', '요청한 기능을 찾을 수 없어요.');
    }
    if (m.csrf) {
      // CSRF 방지: SameSite=Strict 쿠키 + 사용자 정의 헤더 + Origin 확인
      if (request.headers.get('X-Santa') !== '1') throw new HttpError(403, 'csrf', '허용되지 않은 요청이에요.');
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) throw new HttpError(403, 'csrf', '허용되지 않은 요청이에요.');
    }
    const params = {};
    const mm = url.pathname.match(m.re);
    m.keys.forEach((k, i) => { params[k] = decodeURIComponent(mm[i + 1]); });
    const body = request.method === 'GET' || request.method === 'DELETE' || m.raw ? {} : await readJson(request);
    const res = await m.handler(env, request, params, body, url);
    res.headers.set('X-Server-Time', String(clock()));
    return res;
  } catch (e) {
    if (e instanceof HttpError) {
      return json({ error: e.code, message: e.message, ...e.extra }, e.status, { 'X-Server-Time': String(clock()) });
    }
    // 로그에는 편지 본문·토큰이 남지 않도록 경로와 오류 종류만 기록합니다.
    console.error('api_error', request.method, url.pathname, e && e.name, e && String(e.message).slice(0, 200));
    // 데이터베이스가 붐빌 때(한꺼번에 몰릴 때)는 '잠시 후 다시'라고 알려 줍니다.
    if (/overload|too many|rate limit|exceeded|timed? ?out|network connection lost|unavailable/i.test(String(e && e.message))) {
      return json({ error: 'busy', message: '지금 접속이 많아 편지함이 붐벼요. 잠시 후 다시 시도해 주세요. 계속 안 되면 오전 9시 이후에 다시 열어 주세요. (편지는 25일 아침 이후에도 계속 열 수 있어요)' }, 503, { 'Retry-After': '5' });
    }
    return json({ error: 'server_error', message: '서버에 잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    // 그 밖의 요청은 정적 화면으로 (SPA)
    return env.ASSETS.fetch(request);
  },
};
