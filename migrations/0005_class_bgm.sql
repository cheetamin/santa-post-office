-- 학급 배경음악 (학부모 편지 열기 화면에서 재생). 파일 자체는 R2(MEDIA)에 보관합니다.
ALTER TABLE classes ADD COLUMN bgm_name TEXT;
ALTER TABLE classes ADD COLUMN bgm_type TEXT;
ALTER TABLE classes ADD COLUMN bgm_size INTEGER;
ALTER TABLE classes ADD COLUMN bgm_volume INTEGER NOT NULL DEFAULT 60;
ALTER TABLE classes ADD COLUMN bgm_updated_at INTEGER;
