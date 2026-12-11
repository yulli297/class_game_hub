// =============================================================
//  릴레이 그림 그리기 — 주제 금칙어 필터 & 기본 미술 주제
//  · 욕설·성적 단어·변형(초성, 띄어쓰기, 숫자·기호 삽입, 자모 변형, 영문) 차단
//  · 정상 초등 미술 주제 오탐 방지 예외 목록 포함
//  · 교사 실시간 추가 금칙어 매칭 지원
// =============================================================

const TOPIC_MAX = 30;

// 오탐 방지 예외 단어 (정상적인 초등 미술·일상 어휘)
const SAFE_WHITELIST = [
  '고추장', '고추잠자리', '청양고추', '오이고추', '아삭이고추', '풋고추', '고추튀김', '고추밭',
  '보자기', '보지개', '자전거', '시발점', '시바견', '시바이누',
  '개발자', '개발새발', '개나리', '개구리', '개미', '개울', '개울가', '개학', '개천절', '개선문',
  '무지개', '번개', '날개', '조개', '안개', '베개', '찌개', '로봇', '로켓', '졸라맨',
  '병아리', '호랑이', '호두', '호수', '호박', '호루라기',
  '새우', '새싹', '새해', '새장', '새벽', '참새', '철새', '딱따구리',
  '닭가슴살', '색소폰', '섹소폰', '야구', '야채', '야옹', '야경', '야영', '야외',
  '포도', '포크', '포스터', '포장', '자두', '자석', '자동차', '자연', '자유',
  '변신', '변화', '창문', '창의', '창고', '창밖', '걸어가', '걸음',
  '죽순', '죽부인', '호박죽', '전복죽', '단팥죽',
  '불꽃', '불고기', '불빛', '부엌', '씹어먹', '씹는',
  '수박', '신발', '소방차', '소방관', '버스', '보석', '마차', '주전자', '지렁이', '지우개',
];

// 띄어쓰기까지 고려한 정상 표현 (예: '새끼 고양이', '자지 않는 부엉이')
const SAFE_PATTERNS = [
  /(?<![이저그개요]\s*)새끼\s?(?:고양이|강아지|호랑이|사자|곰|펭귄|오리|토끼|여우|새|양|코끼리|거북이|고래|사슴|공룡|늑대|판다|햄스터|다람쥐)/g,
  /[보자]지\s?(?:않|못)/g,
  /(?:하루|삼시)\s?세\s?끼/g,
  /(?:의|피|상|모|사|과|액|감)자위/g,
  /grape|peacock|sky/gi,
];

// 낱말 안에 붙어 있을 때만 금지 (예: '개 세 마리', '개 소리'는 정상)
const NO_SPACE_CROSS = new Set(['개새', '개세', '개색', '개섀', '개같', '개소리', '세끼', '나체']);

// 한글 욕설·성적·비하·폭력 단어 및 흔한 자모 변형
const BANNED_KO = [
  // 욕설·비속어 (변형 포함)
  '시발', '씨발', '시빨', '씨빨', '씌발', '쉬발', '시바', '씨바', '시벌', '씨벌', '시팔', '씨팔', '시펄', '씨펄',
  '십알', '십팔', '시ㅂ', '씨ㅂ', 'ㅅ발', 'ㅆ발', 'ㅅ빨', 'ㅆ빨',
  '병신', '뵹신', '빙신', '병쉰', '병ㅅ', 'ㅂ신', '븅신',
  '지랄', '지럴', '쥐랄', 'ㅈ랄', '지ㄹ',
  '개새', '개세', '개색', '개섀', '개ㅅㄲ', '개새끼', '새끼', '세끼', '새ㄲ', '쉐끼',
  '미친', '미췬', 'ㅁ친', '미ㅊ', '미틴',
  '존나', '졸라', '죶나', 'ㅈ나', '존ㄴ',
  '꺼져', '꺼지라', 'ㄲ져', '닥쳐', '닥치라', 'ㄷ쳐',
  '뒤져', '뒤지라', '뒈져', '뒈지라', '죽어라', '죽여버',
  '염병', '옘병', '썅', '쌍년', '쌍놈', '개년', '개놈', '호로새', '호로자',
  '느금', '니애미', '니엄마', '니애비', '애미', '애비', '패드립',
  '뻐큐', '퍽유', '엿먹어', '엿이나', '개같', '개소리', '개빡', '좆', '죶', '씹',
  // 성적·음란·부적절 단어
  '섹스', '쎅스', '색스', '섻', '섹ㅅ', 'ㅅㅅ',
  '야동', '야사', '야설', '포르노', '에로', '음란', '변태', '자위', '성교', '성관계',
  '강간', '성폭행', '성추행', '몰카',
  '보지', '자지', '불알', '부랄', '고추만지', '가슴만지', '엉덩이만지', '똥꼬',
  '창녀', '창남', '걸레년', '매춘', '원조교제', '알몸', '나체', '누드', '팬티벗', '속옷벗',
  // 자해·극단적 폭력
  '자살', '자해', '살인마', '토막살인', '테러범',
];

// 단독 초성·자모 욕설 (완성형 음절에서 추출하지 않고, 실제 자모 문자 시퀀스에서만 검사)
const BANNED_JAMO = [
  'ㅅㅂ', 'ㅆㅂ', 'ㅅㅃ', 'ㅆㅃ', 'ㅅㅍ', 'ㅆㅍ', 'ㅅㅂㄹ',
  'ㅂㅅ', 'ㅂㅅㅇ', 'ㅂㅅㄴ',
  'ㅈㄹ', 'ㅈㄴ', 'ㅈㄲ', 'ㅈ같',
  'ㄱㅅㄲ', 'ㅅㄲ', 'ㅁㅊ', 'ㅁㅊㄴ',
  'ㄲㅈ', 'ㄷㅊ', 'ㄴㄱㅁ', 'ㅅㅅ',
  'ㅗ', '凸',
];

// 영문 욕설·성적 단어
const BANNED_EN = [
  'fuck', 'fuk', 'fck', 'fuq', 'fack', 'phuck', 'motherfucker',
  'shit', 'shyt', 'bitch', 'btch', 'asshole', 'bastard',
  'dick', 'cock', 'pussy', 'cunt', 'whore', 'slut',
  'porn', 'porno', 'sex', 'xxx', 'hentai', 'nude', 'naked',
  'boob', 'tits', 'penis', 'vagina', 'dildo', 'rape',
  'wtf', 'stfu', 'kys',
];

// 안전한 기본 미술 주제 (미입력 시 자동 배정)
const SAFE_TOPICS = [
  '우주선을 타는 고양이',
  '무지개 위를 달리는 강아지',
  '케이크를 굽는 곰돌이',
  '바닷속 문어 악단',
  '구름 위 자전거 여행',
  '마법사 모자를 쓴 토끼',
  '눈사람과 펭귄의 소풍',
  '사과를 나르는 개미 대장',
  '별빛 아래 캠핑카',
  '비 오는 날 우산 쓴 개구리',
  '아이스크림으로 만든 성',
  '수박을 먹는 다람쥐',
  '열기구를 탄 판다',
  '로봇과 강아지의 산책',
  '꽃밭에서 춤추는 나비',
  '피자를 배달하는 거북이',
  '스케이트보드 타는 공룡',
  '도서관의 부엉이 선생님',
  '달나라 떡방아 토끼',
  '해바라기 밭을 달리는 기차',
  '보물섬의 앵무새 선장',
  '라면을 끓이는 셰프 곰',
  '봄바람에 날리는 연',
  '노을 지는 바닷가 등대',
  '선물 상자를 여는 여우',
  '기타 치는 개구리 가수',
  '구름 낚시하는 어린이',
  '사막의 오아시스 낙타',
  '숲속 나무 위의 오두막',
  '별똥별을 보는 여름 캠핑',
  '도넛을 지키는 고슴도치',
  '잠수함을 운전하는 돌고래',
  '단풍잎 배를 탄 다람쥐',
  '솜사탕 구름을 먹는 양',
  '자전거 타는 기린',
  '물감 놀이를 하는 코끼리',
  '하늘을 나는 고래',
  '책을 읽는 공룡',
  '우주에서 축구하는 외계인',
  '꽃다발을 든 햄스터',
  '눈꽃 마법을 부리는 여우',
  '햄버거 가게의 펭귄',
  '풍선을 타고 나는 강아지',
  '피아노 치는 고양이',
  '해적선을 탄 너구리',
  '딸기 밭의 미니 기차',
  '별을 모으는 반딧불이',
  '수영하는 북극곰 가족',
];

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF\u00AD]/g;

function sanitizeTopic(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(ZERO_WIDTH_RE, '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TOPIC_MAX);
}

// 공백·숫자·특수기호 제거한 한글/영문 문자열
function stripSeparators(s) {
  return String(s || '')
    .normalize('NFC')
    .replace(ZERO_WIDTH_RE, '')
    .toLowerCase()
    .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-z凸]/g, '');
}

// 영문 변형(leet-speak) 정규화: 0->o, 1->i, 3->e, 4->a, 5->s, @->a, $->s, !->i
function normalizeAsciiLeet(s) {
  return String(s || '')
    .normalize('NFC')
    .replace(ZERO_WIDTH_RE, '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/[^a-z]/g, '');
}

// 반복 문자 축약 (예: 씨이이발 -> 씨이발, fuuuuck -> fuck)
function collapseRepeats(s) {
  return s.replace(/(.)\1{2,}/g, '$1$1');
}
function collapseSingle(s) {
  return s.replace(/(.)\1+/g, '$1');
}

// 단독 자모 문자만 추출 (숫자·기호·공백 끼워넣기 꼼수 차단, 완성형 음절은 제외)
function extractStandaloneJamo(s) {
  return String(s || '')
    .normalize('NFC')
    .replace(ZERO_WIDTH_RE, '')
    .replace(/[^ㄱ-ㅎㅏ-ㅣ凸]/g, '');
}

// 예외 단어를 공백으로 치환해 정상 어휘의 오탐 방지
function maskWhitelist(text) {
  let out = text;
  for (const re of SAFE_PATTERNS) out = out.replace(re, ' '); // 낱말 목록보다 먼저 (뒤에 하면 '새끼 호랑이'의 '호랑이'가 먼저 지워짐)
  for (const safe of SAFE_WHITELIST) {
    if (out.includes(safe)) out = out.split(safe).join(' ');
  }
  return out;
}

// 글자마다 어느 낱말 소속인지 기억해 둔다 (띄어쓰기 꼼수와 정상 띄어쓰기를 구분하기 위함)
function toLetters(text) {
  const out = [];
  text.split(/\s+/).forEach((word, wi) => {
    const s = stripSeparators(word);
    for (let i = 0; i < s.length; i++) {
      out.push({ c: s[i], word: wi, mid: i > 0 && /[가-힣]/.test(s[i - 1]) });
    }
  });
  return out;
}

// 같은 글자가 max번보다 많이 이어지면 줄임
function squeeze(letters, max) {
  let run = 0;
  return letters.filter((x, i) => {
    run = i > 0 && letters[i - 1].c === x.c ? run + 1 : 1;
    return run <= max;
  });
}

// '시 발'은 막고, 앞 낱말의 끝과 뒤 낱말이 우연히 이어진 '의자 위', '다시 발견'은 통과
function hasBadWord(letters, bad) {
  const s = letters.map(x => x.c).join('');
  for (let i = s.indexOf(bad); i !== -1; i = s.indexOf(bad, i + 1)) {
    const crosses = letters[i].word !== letters[i + bad.length - 1].word;
    if (!crosses) return true;
    if (!letters[i].mid && !NO_SPACE_CROSS.has(bad)) return true;
  }
  return false;
}

function normalizeCustomWord(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(ZERO_WIDTH_RE, '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
}

// 주제 검사: { ok: true, text } 또는 { ok: false, msg, reason }
function checkTopic(raw, customBanned = []) {
  const clean = sanitizeTopic(raw);
  if (!clean) {
    return { ok: false, reason: 'empty', msg: '주제를 입력해 주세요.' };
  }
  if (clean.length < 2) {
    return { ok: false, reason: 'short', msg: '주제는 2글자 이상 써 주세요.' };
  }

  // 1) 교사 추가 금칙어 최우선 검사 (오탐 예외보다 우선)
  const fullNoSep = stripSeparators(clean);
  const fullLower = clean.toLowerCase();
  const fullCompact = clean.toLowerCase().replace(/\s+/g, '');
  if (Array.isArray(customBanned)) {
    for (const rawWord of customBanned) {
      const w = normalizeCustomWord(rawWord);
      if (!w) continue;
      const wLower = w.toLowerCase();
      const wNoSep = stripSeparators(w);
      const wCompact = wLower.replace(/\s+/g, '');
      if (
        fullLower.includes(wLower) ||
        (wCompact.length >= 1 && fullCompact.includes(wCompact)) ||
        (wNoSep.length >= 2 && fullNoSep.includes(wNoSep))
      ) {
        return { ok: false, reason: 'custom', msg: '선생님이 금지한 단어가 들어 있어요. 다른 주제를 써 주세요.' };
      }
    }
  }

  // 2) 오탐 예외 마스킹 후 한글·자모·영문 금칙어 검사
  const masked = maskWhitelist(clean);
  const letters = toLetters(masked);
  const lettersCollapsed = squeeze(letters, 2);
  const lettersSingle = squeeze(letters, 1);

  // 2-a) 한글 욕설·성적 단어
  for (const bad of BANNED_KO) {
    if (hasBadWord(letters, bad) || hasBadWord(lettersCollapsed, bad)) {
      return { ok: false, reason: 'ko', msg: '사용할 수 없는 단어가 들어 있어요. 바른 주제를 써 주세요.' };
    }
  }

  // 2-b) 단독 초성·자모 욕설 (공백·숫자·특수문자 끼워넣기 포함)
  const jamoOnly = extractStandaloneJamo(masked);
  if (jamoOnly.length > 0) {
    const jamoCollapsed = collapseRepeats(jamoOnly);
    for (const bad of BANNED_JAMO) {
      if (jamoOnly.includes(bad) || jamoCollapsed.includes(bad)) {
        return { ok: false, reason: 'jamo', msg: '사용할 수 없는 초성이나 기호가 들어 있어요. 바른 주제를 써 주세요.' };
      }
    }
  }

  // 2-c) 영문 욕설·성적 단어 (leet-speak 및 숫자·기호 끼워넣기 포함)
  const asciiLeet = normalizeAsciiLeet(masked);
  const asciiAlphaOnly = masked.toLowerCase().replace(/[^a-z]/g, '');
  const asciiCollapsed = collapseSingle(asciiLeet);
  const asciiAlphaCollapsed = collapseSingle(asciiAlphaOnly);
  if (asciiLeet.length >= 3 || asciiAlphaOnly.length >= 3) {
    for (const bad of BANNED_EN) {
      const badSingle = collapseSingle(bad);
      if (
        asciiLeet.includes(bad) ||
        asciiAlphaOnly.includes(bad) ||
        (badSingle.length >= 3 && (asciiCollapsed.includes(badSingle) || asciiAlphaCollapsed.includes(badSingle)))
      ) {
        return { ok: false, reason: 'en', msg: '사용할 수 없는 단어가 들어 있어요. 바른 주제를 써 주세요.' };
      }
    }
  }

  // 2-d) 한글 자음+모음 반복으로 의미 없는 도배 차단 (예: ㅋㅋㅋ만 입력, ㅎ만 입력)
  if (!/[가-힣a-zA-Z0-9]/.test(clean)) {
    return { ok: false, reason: 'jamo_only', msg: '완성된 낱말로 주제를 써 주세요.' };
  }

  // 2-e) 축약 후 핵심 2자 이상 욕설 재확인 (예: 시이이이이발 -> 시발)
  for (const bad of ['시발', '씨발', '병신', '지랄', '섹스', '야동', '자살', '강간']) {
    if (hasBadWord(lettersSingle, bad)) {
      return { ok: false, reason: 'ko_repeat', msg: '사용할 수 없는 단어가 들어 있어요. 바른 주제를 써 주세요.' };
    }
  }

  return { ok: true, text: clean };
}

function pickSafeTopic(usedSet) {
  const pool = SAFE_TOPICS.filter(t => !usedSet || !usedSet.has(t));
  const list = pool.length ? pool : SAFE_TOPICS;
  const pick = list[Math.floor(Math.random() * list.length)];
  if (usedSet) usedSet.add(pick);
  return pick;
}

module.exports = {
  TOPIC_MAX,
  SAFE_TOPICS,
  sanitizeTopic,
  normalizeCustomWord,
  checkTopic,
  pickSafeTopic,
};
