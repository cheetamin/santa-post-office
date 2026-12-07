-- 학교 검색(나이스 학교기본정보)으로 고른 학교의 지역·학교 코드 (관리자 통계용)
ALTER TABLE teachers ADD COLUMN region TEXT NOT NULL DEFAULT '';
ALTER TABLE teachers ADD COLUMN school_code TEXT NOT NULL DEFAULT '';
