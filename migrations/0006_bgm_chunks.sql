-- R2를 쓰지 않을 때 배경음악 파일을 D1에 1MB 조각(base64)으로 나눠 보관합니다.
CREATE TABLE IF NOT EXISTS bgm_chunks (
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (class_id, idx)
);
