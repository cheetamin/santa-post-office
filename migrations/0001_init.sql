-- 우리 반 비밀 산타 우체국 : 초기 스키마 (Cloudflare D1 / SQLite)
-- 모든 시각은 UTC 기준 epoch milliseconds(INTEGER)로 저장합니다.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teachers (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  pw_hash       TEXT NOT NULL,
  pw_salt       TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id          TEXT PRIMARY KEY,
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  opens_at    INTEGER NOT NULL DEFAULT 1798124400000, -- 2026-12-25 00:00 Asia/Seoul
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id);

CREATE TABLE IF NOT EXISTS students (
  id          TEXT PRIMARY KEY,
  class_id    TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  number      INTEGER NOT NULL,
  name        TEXT NOT NULL,
  pin_hash    TEXT,
  pin_set_at  INTEGER,
  created_at  INTEGER NOT NULL,
  UNIQUE (class_id, number)
);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);

CREATE TABLE IF NOT EXISTS letters (
  id               TEXT PRIMARY KEY,
  student_id       TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  recipient        TEXT NOT NULL DEFAULT '',
  greeting         TEXT NOT NULL DEFAULT '',
  body             TEXT NOT NULL DEFAULT '',
  closing          TEXT NOT NULL DEFAULT '',
  written_date     TEXT NOT NULL DEFAULT '',
  sender           TEXT NOT NULL DEFAULT '',
  ps               TEXT NOT NULL DEFAULT '',
  reflection_json  TEXT NOT NULL DEFAULT '{}',
  style_json       TEXT NOT NULL DEFAULT '{}',
  status           TEXT NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','submitted','revision','approved')),
  version          INTEGER NOT NULL DEFAULT 0,
  submitted_at     INTEGER,
  approved_at      INTEGER,
  teacher_feedback TEXT NOT NULL DEFAULT '',
  feedback_at      INTEGER,
  parent_opened_at INTEGER,
  updated_at       INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_letters_student ON letters(student_id);

-- 교사가 학생 글을 고친 이력 (학생 화면에 표시)
CREATE TABLE IF NOT EXISTS letter_edits (
  id           TEXT PRIMARY KEY,
  letter_id    TEXT NOT NULL REFERENCES letters(id) ON DELETE CASCADE,
  field        TEXT NOT NULL,
  before_text  TEXT NOT NULL,
  after_text   TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  seen_at      INTEGER
);
CREATE INDEX IF NOT EXISTS idx_edits_letter ON letter_edits(letter_id);

-- 보호자 비밀 링크: 토큰 원문은 저장하지 않고 HMAC 해시만 저장
CREATE TABLE IF NOT EXISTS parent_access (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  letter_id   TEXT NOT NULL REFERENCES letters(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  revoked_at  INTEGER,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_access_letter ON parent_access(letter_id);

CREATE TABLE IF NOT EXISTS replies (
  id              TEXT PRIMARY KEY,
  letter_id       TEXT NOT NULL UNIQUE REFERENCES letters(id) ON DELETE CASCADE,
  recipient       TEXT NOT NULL,
  body            TEXT NOT NULL,
  sender          TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  student_read_at INTEGER
);

-- 세션: 쿠키 원문은 저장하지 않고 해시만 저장
CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,
  role        TEXT NOT NULL CHECK (role IN ('teacher','student','parent')),
  subject_id  TEXT NOT NULL,      -- teacher.id / student.id / parent_access.id
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- 인증 실패 제한
CREATE TABLE IF NOT EXISTS rate_limits (
  key           TEXT PRIMARY KEY,
  count         INTEGER NOT NULL,
  window_start  INTEGER NOT NULL,
  locked_until  INTEGER NOT NULL DEFAULT 0
);

-- 활동 소감 (점수·순위가 아닌 단순 만족도)
CREATE TABLE IF NOT EXISTS surveys (
  student_id  TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 3),
  comment     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);

-- 감사 기록: 편지 본문·토큰·PIN 은 절대 기록하지 않습니다.
CREATE TABLE IF NOT EXISTS audit_events (
  id          TEXT PRIMARY KEY,
  class_id    TEXT,
  actor_role  TEXT NOT NULL,
  actor_id    TEXT,
  event       TEXT NOT NULL,
  target_id   TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_class ON audit_events(class_id, created_at);
