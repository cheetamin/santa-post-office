-- 학교 이름(관리자 화면의 학교·학급 정보용)
ALTER TABLE teachers ADD COLUMN school TEXT NOT NULL DEFAULT '';
-- 학생·학부모·교사 만족도 조사 (한 사람당 1개, 다시 내면 고쳐짐)
--  role=student → subject_id = students.id / role=parent → letters.id(가정 단위) / role=teacher → teachers.id
CREATE TABLE IF NOT EXISTS feedback (
  id           TEXT PRIMARY KEY,
  role         TEXT NOT NULL CHECK (role IN ('student','parent','teacher')),
  subject_id   TEXT NOT NULL,
  class_id     TEXT,
  answers_json TEXT NOT NULL,
  comment      TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  UNIQUE (role, subject_id)
);
CREATE INDEX IF NOT EXISTS idx_feedback_role ON feedback(role);
