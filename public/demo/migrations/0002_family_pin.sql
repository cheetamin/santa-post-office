-- 가족 비밀번호(4자리): 학급 코드 + 학생 번호 + 가족 비밀번호로 보호자 화면에 들어갈 수 있게 합니다.
-- 선생님이 안내 카드를 다시 인쇄할 수 있도록 원문을 서버 비밀값(PEPPER)으로 암호화(AES-GCM)해 저장합니다.
ALTER TABLE students ADD COLUMN family_pin_enc TEXT;
-- 보호자 접근 방식: 'link'(QR·비밀 링크) / 'pin'(가족 비밀번호)
ALTER TABLE parent_access ADD COLUMN kind TEXT NOT NULL DEFAULT 'link';
