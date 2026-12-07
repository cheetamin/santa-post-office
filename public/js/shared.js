// 서버(Worker)와 화면(브라우저)이 함께 쓰는 상수와 검증 규칙
// 이 파일을 고치면 서버와 화면이 동시에 같은 규칙을 따릅니다.

export const DEFAULT_OPENS_AT = Date.UTC(2026, 11, 24, 15, 0, 0); // 2026-12-25 00:00 (Asia/Seoul)

/** 교과서 편지의 짜임 7가지 */
export const LETTER_FIELDS = [
  { key: 'recipient', label: '받는 사람', max: 60, required: true, multiline: false,
    help: '편지를 받을 사람을 부르는 말을 써요.', placeholder: '예) 사랑하는 엄마, 아빠께' },
  { key: 'greeting', label: '첫인사', max: 200, required: true, multiline: false,
    help: '안부를 묻거나 반갑게 인사해요.', placeholder: '예) 엄마, 아빠 안녕하세요? 저 ○○이에요.' },
  { key: 'body', label: '전하고 싶은 말', max: 3000, required: true, multiline: true,
    help: '있었던 일과 그때의 마음을 구체적으로 써요. 읽는 분이 그 장면을 떠올릴 수 있게요.',
    placeholder: '예) 올해 제가 ~했을 때 ~해 주셔서 정말 고마웠어요. 그때 저는 ~한 마음이었어요.' },
  { key: 'closing', label: '끝인사', max: 200, required: true, multiline: false,
    help: '건강이나 행복을 바라는 말로 마무리해요.', placeholder: '예) 앞으로도 건강하세요. 메리 크리스마스!' },
  { key: 'written_date', label: '쓴 날짜', max: 30, required: true, multiline: false,
    help: '편지를 쓴 날짜예요. 바꿀 수 있어요.', placeholder: '예) 2026년 12월 7일' },
  { key: 'sender', label: '쓴 사람', max: 60, required: true, multiline: false,
    help: '받는 분과의 관계와 이름을 써요.', placeholder: '예) 사랑하는 딸 ○○ 올림' },
  { key: 'ps', label: '추신 (선택)', max: 300, required: false, multiline: false,
    help: '본문을 다 쓴 뒤 더 하고 싶은 말이 있으면 써요. 비워 두어도 괜찮아요.', placeholder: '예) 추신: 크리스마스에 같이 눈사람 만들어요!' },
];
export const LETTER_KEYS = LETTER_FIELDS.map((f) => f.key);

/** 마음 떠올리기 질문 (모두 선택 사항) */
export const REFLECTION_QUESTIONS = [
  { key: 'thanks', icon: 'heart', title: '고마웠던 순간', hint: '언제, 어디서, 누가 무엇을 해 주셨나요?' },
  { key: 'happy', icon: 'star', title: '행복했던 순간', hint: '함께 웃었던 날을 떠올려 보아요.' },
  { key: 'sorry', icon: 'snowflake', title: '미안했던 순간', hint: '말하지 못했던 마음이 있나요? (쓰고 싶을 때만)' },
  { key: 'together', icon: 'gift', title: '앞으로 함께하고 싶은 일', hint: '내년에 같이 해 보고 싶은 일이 있나요?' },
  { key: 'message', icon: 'letter', title: '꼭 전하고 싶은 마음', hint: '한 문장으로 표현한다면?' },
];
export const REFLECTION_MAX = 500;

const DECO = '/assets/deco/';
export const PAPERS = [
  { id: 'classic', label: '클래식 크리스마스', thumb: DECO + 'paper_airmail.png' },
  { id: 'forest', label: '눈 내리는 겨울 숲', thumb: DECO + 'paper_snow_forest.png' },
  { id: 'ribbon', label: '크리스마스 리본', thumb: DECO + 'paper_holly.png' },
  { id: 'snowman', label: '분홍빛 눈사람', thumb: DECO + 'paper_pink_check.png' },
  { id: 'village', label: '겨울밤 마을', thumb: DECO + 'paper_winter_village.png' },
  { id: 'gold', label: '금빛 눈송이', thumb: DECO + 'paper_gold_snowflake.png' },
];
export const ENVELOPES = [
  { id: 'red', label: '빨간 크리스마스 봉투', color: '#C82925', src: DECO + 'envelopes_red.png' },
  { id: 'airmail', label: '항공 우편 봉투', color: '#FBF3E2', src: DECO + 'envelopes_airmail.png' },
  { id: 'green', label: '초록색 크리스마스 봉투', color: '#3E7A3A', src: DECO + 'envelopes_green.png' },
];
export const STAMPS = [
  { id: 'santa', label: '산타 우표', src: DECO + 'stamps_santa.png' },
  { id: 'reindeer', label: '루돌프 우표', src: DECO + 'stamps_reindeer.png' },
  { id: 'tree', label: '트리 우표', src: DECO + 'stamps_tree.png' },
  { id: 'gift', label: '선물 우표', src: DECO + 'stamps_gift.png' },
  { id: 'stocking', label: '크리스마스 양말 우표', src: DECO + 'stamps_stocking.png' },
];
export const STICKERS = [
  { id: 'holly', label: '홀리', src: DECO + 'stickers_holly.png' },
  { id: 'star', label: '별', src: DECO + 'stickers_star.png' },
  { id: 'heart', label: '하트', src: DECO + 'stickers_heart.png' },
  { id: 'gingerbread', label: '진저브레드 쿠키', src: DECO + 'stickers_gingerbread.png' },
  { id: 'candy', label: '지팡이 사탕', src: DECO + 'stickers_candy_cane.png' },
  { id: 'snowflake', label: '눈송이', src: DECO + 'stickers_snowflake.png' },
];
export const MAX_STICKERS = 24;
export const STICKER_MIN = 0.6;
export const STICKER_MAX = 2.2;
/** 편지 글자가 있는 영역(%) — 스티커 중심이 여기 들어오면 '글자를 가릴 수 있어요' 안내 */
export const TEXT_AREA = { x1: 13, x2: 87, y1: 13, y2: 86 };

export const DEFAULT_STYLE = { paper: 'classic', envelope: 'red', stamp: 'santa', stickers: [] };

// 예전 저장 형식 → 새 형식
const OLD_PAPER = { christmas: 'classic', snow: 'gold', postoffice: 'classic' };
const OLD_ENV = { gold: 'airmail', cream: 'airmail' };
const OLD_STAMP = { snowman: 'santa', bells: 'tree' };
const OLD_STICKER = { holly: 'holly', heart: 'heart', star: 'star', snowflake: 'snowflake', wreath: 'holly', bells: 'star', tree: 'star', sparkles: 'star' };
const OLD_SLOT = { t1: [12, 6], t2: [37, 6], t3: [63, 6], t4: [88, 6], b1: [12, 94], b2: [37, 94], b3: [63, 94], b4: [88, 94] };

const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const round1 = (n) => Math.round(n * 10) / 10;

/** 저장된 꾸미기 정보를 정규화. 잘못된 값은 버리고 기본값으로 채웁니다. */
export function normalizeStyle(input) {
  const s = input && typeof input === 'object' ? input : {};
  const pick = (list, v, old, d) => { v = old[v] || v; return list.some((x) => x.id === v) ? v : d; };
  const out = {
    paper: pick(PAPERS, s.paper, OLD_PAPER, DEFAULT_STYLE.paper),
    envelope: pick(ENVELOPES, s.envelope, OLD_ENV, DEFAULT_STYLE.envelope),
    stamp: pick(STAMPS, s.stamp, OLD_STAMP, DEFAULT_STYLE.stamp),
    stickers: [],
  };
  if (Array.isArray(s.stickers)) {
    for (const st of s.stickers.slice(0, MAX_STICKERS)) {
      if (!st || typeof st !== 'object') continue;
      const id = STICKERS.some((x) => x.id === st.id) ? st.id : OLD_STICKER[st.id];
      if (!id) continue;
      let x = st.x, y = st.y;
      if ((x === undefined || y === undefined) && OLD_SLOT[st.slot]) [x, y] = OLD_SLOT[st.slot];
      x = clampNum(x, 0, 100, null); y = clampNum(y, 0, 100, null);
      if (x === null || y === null) continue;
      out.stickers.push({ id, x: round1(x), y: round1(y), s: round1(clampNum(st.s, STICKER_MIN, STICKER_MAX, 1)) });
    }
  }
  return out;
}

export function normalizeReflection(input) {
  const s = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const q of REFLECTION_QUESTIONS) {
    let v = typeof s[q.key] === 'string' ? s[q.key] : '';
    v = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, REFLECTION_MAX);
    out[q.key] = v;
  }
  return out;
}

export const STATUS_LABEL = {
  draft: '작성 중',
  submitted: '제출 완료 · 선생님 확인 중',
  revision: '다시 고쳐 쓰기 요청',
  approved: '배달 승인',
};

export const REPLY_MAX = 2000;

// ---------------------------------------------------------------- 만족도 조사 (5점 척도 3문항 + 한 줄 의견)
export const SURVEY_SCALE = [
  { v: 5, label: '아주 좋아요', face: '😍' },
  { v: 4, label: '좋아요', face: '😊' },
  { v: 3, label: '보통이에요', face: '🙂' },
  { v: 2, label: '조금 아쉬워요', face: '😐' },
  { v: 1, label: '아쉬워요', face: '😟' },
];
export const SURVEYS = {
  student: {
    title: '어린이 산타 만족도 조사',
    intro: '편지 쓰기를 마쳤어요! 꾸미기 전에 오늘 활동이 어땠는지 알려 주세요.',
    questions: ['편지 쓰기 활동이 재미있었나요?', '읽는 사람(부모님)을 생각하며 편지를 쓸 수 있었나요?', '다음에도 산타 우체국에서 편지를 쓰고 싶나요?'],
    commentLabel: '하고 싶은 말 (선택)',
  },
  parent: {
    title: '학부모님 만족도 조사',
    intro: '아이의 편지는 잘 받아 보셨나요? 짧은 의견을 남겨 주시면 수업을 더 좋게 만드는 데 큰 도움이 됩니다.',
    questions: ['아이의 편지를 받고 만족하셨나요?', '편지를 열고 답장하는 과정이 편리했나요?', '이런 활동이 아이와의 관계에 도움이 된다고 느끼셨나요?'],
    commentLabel: '선생님께 남기고 싶은 말씀 (선택)',
  },
  teacher: {
    title: '선생님 만족도 조사',
    intro: '학생 편지가 3통 이상 도착했어요! 지금까지 사용해 보신 느낌을 알려 주세요.',
    questions: ['수업 목표(읽는 이를 생각하며 편지 쓰기) 달성에 도움이 되었나요?', '학생 관리·검토·배달 기능이 편리했나요?', '다른 선생님께 추천하고 싶으신가요?'],
    commentLabel: '개선 의견이나 바라는 점 (선택)',
  },
};
export function normalizeFeedback(role, body) {
  const s = SURVEYS[role];
  const a = Array.isArray(body && body.answers) ? body.answers : [];
  if (a.length !== s.questions.length || !a.every((x) => Number.isInteger(x) && x >= 1 && x <= 5)) return null;
  return { answers: a, comment: String((body && body.comment) || '').slice(0, 500) };
}

// 시·도 교육청 코드 (나이스 학교 검색용)
export const REGIONS = [
  ['', '전체'], ['B10', '서울'], ['C10', '부산'], ['D10', '대구'], ['E10', '인천'], ['F10', '광주'], ['G10', '대전'], ['H10', '울산'], ['I10', '세종'],
  ['J10', '경기'], ['K10', '강원'], ['M10', '충북'], ['N10', '충남'], ['P10', '전북'], ['Q10', '전남'], ['R10', '경북'], ['S10', '경남'], ['T10', '제주'],
];
