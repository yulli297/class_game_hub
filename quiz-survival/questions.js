// =============================================================
//  살아남아라 상식퀴즈! — 기본 상식 퀴즈 60문항 (초등 6학년 눈높이)
//  · type: 'ox' (answer: 0 = O 파랑, 1 = X 빨강)
//  · type: 'mc' (choices: 4개 [빨강, 노랑, 초록, 파랑], answer: 0~3)
//  · 학교 특정 정보 없음, 사실관계 검증 완료 문항만 수록
// =============================================================

const DEFAULT_QUESTIONS = [
  // ===== OX 퀴즈 (25문항) =====
  { id: 'ox01', type: 'ox', category: '지리', text: '우리나라에서 가장 높은 산은 한라산이다.', answer: 1, explain: '한반도에서 가장 높은 산은 백두산(2,744m)이에요. 남한에서는 한라산이 가장 높아요.' },
  { id: 'ox02', type: 'ox', category: '과학', text: '물의 어는점은 1기압에서 섭씨 0도이다.', answer: 0, explain: '1기압에서 순수한 물은 0℃에서 얼고 100℃에서 끓어요.' },
  { id: 'ox03', type: 'ox', category: '역사', text: '훈민정음을 창제한 조선의 왕은 세종대왕이다.', answer: 0, explain: '세종대왕은 1443년에 훈민정음을 창제하고 1446년에 반포했어요.' },
  { id: 'ox04', type: 'ox', category: '자연', text: '고래는 물속에 살지만 어류가 아니라 포유류이다.', answer: 0, explain: '고래는 폐로 숨을 쉬고 새끼에게 젖을 먹이는 포유류예요.' },
  { id: 'ox05', type: 'ox', category: '과학', text: '태양계에서 가장 큰 행성은 토성이다.', answer: 1, explain: '태양계에서 가장 큰 행성은 목성이에요.' },
  { id: 'ox06', type: 'ox', category: '지리', text: '호주의 수도는 시드니이다.', answer: 1, explain: '호주의 수도는 캔버라예요.' },
  { id: 'ox07', type: 'ox', category: '과학', text: '소리는 진공 상태인 우주 공간에서도 잘 전달된다.', answer: 1, explain: '소리는 공기 같은 매질이 있어야 전달되므로 진공에서는 들리지 않아요.' },
  { id: 'ox08', type: 'ox', category: '자연', text: '박쥐는 날개가 있지만 조류가 아니라 포유류이다.', answer: 0, explain: '박쥐는 하늘을 날 수 있는 유일한 포유류예요.' },
  { id: 'ox09', type: 'ox', category: '역사', text: '임진왜란 때 거북선을 이끌고 활약한 장군은 이순신이다.', answer: 0, explain: '이순신 장군은 한산도 대첩, 명량 해전 등에서 큰 승리를 거두었어요.' },
  { id: 'ox10', type: 'ox', category: '생활', text: '대한민국의 국화(나라꽃)는 무궁화이다.', answer: 0, explain: '무궁화는 우리나라를 상징하는 나라꽃이에요.' },
  { id: 'ox11', type: 'ox', category: '과학', text: '달은 스스로 빛을 내는 천체이다.', answer: 1, explain: '달은 스스로 빛을 내지 못하고 태양 빛을 반사해 밝게 보여요.' },
  { id: 'ox12', type: 'ox', category: '자연', text: '문어의 심장은 3개이다.', answer: 0, explain: '문어는 몸에 혈액을 보내는 심장 1개와 아가미 심장 2개, 총 3개가 있어요.' },
  { id: 'ox13', type: 'ox', category: '지리', text: '세계에서 가장 넓은 대양(바다)은 태평양이다.', answer: 0, explain: '태평양은 지구 표면의 약 3분의 1을 차지하는 가장 큰 바다예요.' },
  { id: 'ox14', type: 'ox', category: '우리말', text: '"가뭄에 콩 나듯"은 어떤 일이 아주 자주 일어난다는 뜻이다.', answer: 1, explain: '매우 드물게 일어난다는 뜻의 속담이에요.' },
  { id: 'ox15', type: 'ox', category: '과학', text: '식물은 광합성을 할 때 이산화 탄소를 흡수하고 산소를 내보낸다.', answer: 0, explain: '식물은 빛에너지를 이용해 이산화 탄소와 물로 양분을 만들고 산소를 내보내요.' },
  { id: 'ox16', type: 'ox', category: '스포츠', text: '올림픽 오륜기의 다섯 고리는 다섯 대륙을 상징한다.', answer: 0, explain: '파랑·노랑·검정·초록·빨강 다섯 고리는 세계 다섯 대륙의 화합을 뜻해요.' },
  { id: 'ox17', type: 'ox', category: '역사', text: '삼국을 통일한 나라는 고구려이다.', answer: 1, explain: '신라가 백제와 고구려를 차례로 무너뜨리고 삼국을 통일했어요.' },
  { id: 'ox18', type: 'ox', category: '자연', text: '북극곰은 남극에 살고 펭귄은 북극에 산다.', answer: 1, explain: '반대예요! 북극곰은 북극에, 대부분의 펭귄은 남반구(남극 등)에 살아요.' },
  { id: 'ox19', type: 'ox', category: '과학', text: '지구는 하루에 한 바퀴씩 스스로 도는 자전을 한다.', answer: 0, explain: '지구의 자전 때문에 낮과 밤이 번갈아 나타나요.' },
  { id: 'ox20', type: 'ox', category: '생활', text: '우리나라의 1년 중 낮이 가장 긴 절기는 동지이다.', answer: 1, explain: '낮이 가장 긴 날은 하지이고, 동지는 밤이 가장 긴 날이에요.' },
  { id: 'ox21', type: 'ox', category: '우리말', text: '한글의 자음과 모음 중 기본 자음은 발음 기관의 모양을 본떠 만들었다.', answer: 0, explain: 'ㄱ, ㄴ, ㅁ, ㅅ, ㅇ은 혀·입술·이·목구멍 모양을 본떠 만들었어요.' },
  { id: 'ox22', type: 'ox', category: '자연', text: '거미는 다리가 6개인 곤충이다.', answer: 1, explain: '거미는 다리가 8개이며 곤충이 아니라 거미류(절지동물)예요.' },
  { id: 'ox23', type: 'ox', category: '지리', text: '우리나라에서 가장 큰 섬은 제주도이다.', answer: 0, explain: '제주도는 우리나라에서 면적이 가장 넓은 섬이에요.' },
  { id: 'ox24', type: 'ox', category: '과학', text: '빛은 소리보다 훨씬 빠르게 이동한다.', answer: 0, explain: '빛은 1초에 약 30만 km, 소리는 공기 중에서 1초에 약 340m 이동해요.' },
  { id: 'ox25', type: 'ox', category: '예술', text: '피아노의 검은 건반은 흰 건반보다 수가 더 많다.', answer: 1, explain: '표준 88건반 피아노는 흰 건반 52개, 검은 건반 36개예요.' },

  // ===== 4지선다 퀴즈 (35문항) — choices: [빨강, 노랑, 초록, 파랑] =====
  { id: 'mc01', type: 'mc', category: '지리', text: '우리나라(한반도)에서 가장 높은 산은?', choices: ['한라산', '백두산', '지리산', '설악산'], answer: 1, explain: '백두산은 높이 2,744m로 한반도에서 가장 높아요.' },
  { id: 'mc02', type: 'mc', category: '과학', text: '태양계에서 태양과 가장 가까운 행성은?', choices: ['수성', '금성', '지구', '화성'], answer: 0, explain: '태양에서 수성–금성–지구–화성 순서로 가까워요.' },
  { id: 'mc03', type: 'mc', category: '역사', text: '고려 시대에 세계 최초로 금속 활자로 인쇄한 책은?', choices: ['삼국사기', '직지심체요절', '동의보감', '훈민정음'], answer: 1, explain: '직지심체요절(1377년)은 현존하는 세계에서 가장 오래된 금속 활자본이에요.' },
  { id: 'mc04', type: 'mc', category: '자연', text: '육지에 사는 동물 중 가장 빠르게 달리는 동물은?', choices: ['사자', '타조', '치타', '얼룩말'], answer: 2, explain: '치타는 시속 100km 이상으로 달릴 수 있어요.' },
  { id: 'mc05', type: 'mc', category: '지리', text: '우리나라에서 가장 긴 강은?', choices: ['한강', '금강', '낙동강', '압록강'], answer: 3, explain: '한반도 전체에서는 압록강(약 790km)이 가장 길고, 남한에서는 낙동강이 가장 길어요.' },
  { id: 'mc06', type: 'mc', category: '과학', text: '공기 중에서 가장 많은 비율을 차지하는 기체는?', choices: ['산소', '질소', '이산화 탄소', '수소'], answer: 1, explain: '공기의 약 78%는 질소, 약 21%는 산소예요.' },
  { id: 'mc07', type: 'mc', category: '생활', text: '화재나 응급 환자가 생겼을 때 신고하는 번호는?', choices: ['112', '114', '119', '120'], answer: 2, explain: '화재·구조·구급은 119, 범죄 신고는 112예요.' },
  { id: 'mc08', type: 'mc', category: '역사', text: '우리나라 최초의 국가는?', choices: ['고조선', '고구려', '백제', '신라'], answer: 0, explain: '단군왕검이 세운 고조선이 우리나라 최초의 국가예요.' },
  { id: 'mc09', type: 'mc', category: '과학', text: '빛의 삼원색(빨강, 초록, 파랑)을 모두 합치면 어떤 색이 될까요?', choices: ['검은색', '노란색', '흰색', '보라색'], answer: 2, explain: '빛의 삼원색을 모두 합치면 흰색 빛이 돼요.' },
  { id: 'mc10', type: 'mc', category: '지리', text: '프랑스의 수도는 어디일까요?', choices: ['런던', '로마', '베를린', '파리'], answer: 3, explain: '에펠탑과 루브르 박물관이 있는 파리가 프랑스의 수도예요.' },
  { id: 'mc11', type: 'mc', category: '자연', text: '다음 중 곤충의 몸을 이루는 세 부분으로 알맞은 것은?', choices: ['머리·가슴·배', '머리·목·꼬리', '얼굴·등·다리', '머리·날개·배'], answer: 0, explain: '곤충의 몸은 머리, 가슴, 배 세 부분으로 나뉘고 다리가 6개예요.' },
  { id: 'mc12', type: 'mc', category: '우리말', text: '다음 중 맞춤법이 올바른 표현은?', choices: ['금새', '어떻해', '며칠', '안됀다'], answer: 2, explain: '며칠이 맞고, 나머지는 금세·어떡해·안 된다가 맞아요.' },
  { id: 'mc13', type: 'mc', category: '스포츠', text: '축구 경기에서 한 팀이 경기장에 동시에 뛰는 선수는 몇 명?', choices: ['9명', '10명', '11명', '12명'], answer: 2, explain: '골키퍼 1명을 포함해 한 팀에 11명이 뛰어요.' },
  { id: 'mc14', type: 'mc', category: '과학', text: '우리 몸에서 음식물의 영양소를 대부분 흡수하는 기관은?', choices: ['식도', '작은창자', '큰창자', '폐'], answer: 1, explain: '작은창자(소장)에서 대부분의 영양소가 흡수돼요.' },
  { id: 'mc15', type: 'mc', category: '역사', text: '조선 시대 의학서 <동의보감>을 지은 인물은?', choices: ['장영실', '허준', '정약용', '김정호'], answer: 1, explain: '허준이 백성들을 위해 동의보감을 완성했어요.' },
  { id: 'mc16', type: 'mc', category: '예술', text: '빈센트 반 고흐의 대표적인 그림은?', choices: ['모나리자', '절규', '별이 빛나는 밤', '씨름'], answer: 2, explain: '소용돌이치는 밤하늘을 그린 <별이 빛나는 밤>이 고흐의 대표작이에요.' },
  { id: 'mc17', type: 'mc', category: '지리', text: '우리나라 동쪽 끝에 있는 섬은?', choices: ['마라도', '백령도', '울릉도', '독도'], answer: 3, explain: '독도는 우리나라 가장 동쪽에 위치한 소중한 영토예요.' },
  { id: 'mc18', type: 'mc', category: '과학', text: '고체가 액체를 거치지 않고 바로 기체로 변하는 현상은?', choices: ['융해', '응고', '승화', '액화'], answer: 2, explain: '드라이아이스가 바로 기체가 되는 현상이 승화예요.' },
  { id: 'mc19', type: 'mc', category: '자연', text: '식물의 뿌리가 하는 가장 중요한 역할이 아닌 것은?', choices: ['물 흡수', '식물 지탱', '양분 저장', '광합성'], answer: 3, explain: '광합성은 주로 잎에서 일어나요.' },
  { id: 'mc20', type: 'mc', category: '생활', text: '우리나라의 광복절은 몇 월 며칠일까요?', choices: ['3월 1일', '6월 6일', '8월 15일', '10월 9일'], answer: 2, explain: '1945년 8월 15일 나라의 빛을 되찾은 날을 기념하는 광복절이에요.' },
  { id: 'mc21', type: 'mc', category: '우리말', text: '"티끌 모아 태산"과 뜻이 가장 비슷한 말은?', choices: ['작은 것이 모여 큰 것이 됨', '시작이 반이다', '말을 조심해야 함', '서두르면 일을 망침'], answer: 0, explain: '아무리 작은 것이라도 꾸준히 모으면 큰 성과를 이룬다는 뜻이에요.' },
  { id: 'mc22', type: 'mc', category: '과학', text: '자석의 같은 극끼리 가까이 가져가면 어떻게 될까요?', choices: ['서로 끌어당긴다', '서로 밀어낸다', '아무 변화 없다', '전기가 사라진다'], answer: 1, explain: 'N극과 N극, S극과 S극처럼 같은 극은 서로 밀어내요.' },
  { id: 'mc23', type: 'mc', category: '지리', text: '세계에서 면적이 가장 넓은 나라는?', choices: ['미국', '중국', '캐나다', '러시아'], answer: 3, explain: '러시아는 세계에서 영토 면적이 가장 넓은 나라예요.' },
  { id: 'mc24', type: 'mc', category: '역사', text: '1919년 전국에서 일어난 독립 만세 운동은?', choices: ['동학 농민 운동', '3·1 운동', '4·19 혁명', '6월 민주 항쟁'], answer: 1, explain: '1919년 3월 1일 시작된 3·1 운동은 대한민국 임시 정부 수립의 계기가 되었어요.' },
  { id: 'mc25', type: 'mc', category: '스포츠', text: '배구에서 한 팀이 코트에 들어가는 선수 수는?', choices: ['5명', '6명', '7명', '9명'], answer: 1, explain: '배구는 한 팀 6명, 농구는 5명, 야구는 9명이에요.' },
  { id: 'mc26', type: 'mc', category: '과학', text: '지구에서 가장 가까운 별(스스로 빛을 내는 항성)은?', choices: ['달', '북극성', '태양', '금성'], answer: 2, explain: '태양도 스스로 빛을 내는 별(항성)이며 지구에서 가장 가까워요.' },
  { id: 'mc27', type: 'mc', category: '자연', text: '세계에서 가장 큰 포유류는?', choices: ['아프리카코끼리', '기린', '대왕고래', '북극곰'], answer: 2, explain: '대왕고래(흰긴수염고래)는 몸길이 30m에 달하는 지구 역사상 가장 큰 동물이에요.' },
  { id: 'mc28', type: 'mc', category: '예술', text: '우리나라 전통 악기 중 줄을 뜯어 소리 내는 현악기는?', choices: ['장구', '대금', '가야금', '꽹과리'], answer: 2, explain: '가야금은 12개의 줄을 뜯거나 튕겨서 연주하는 전통 현악기예요.' },
  { id: 'mc29', type: 'mc', category: '생활', text: '한글날은 매년 몇 월 며칠일까요?', choices: ['5월 15일', '10월 3일', '10월 9일', '11월 11일'], answer: 2, explain: '10월 9일은 훈민정음 반포를 기념하는 한글날이에요.' },
  { id: 'mc30', type: 'mc', category: '지리', text: '이집트를 흐르는 세계적으로 유명한 긴 강은?', choices: ['나일강', '아마존강', '양쯔강', '미시시피강'], answer: 0, explain: '나일강은 고대 이집트 문명이 꽃핀 강이에요.' },
  { id: 'mc31', type: 'mc', category: '역사', text: '조선 시대 전국을 발로 걸어 <대동여지도>를 만든 인물은?', choices: ['김홍도', '신윤복', '김정호', '이황'], answer: 2, explain: '고산자 김정호가 1861년에 대동여지도를 목판으로 제작했어요.' },
  { id: 'mc32', type: 'mc', category: '과학', text: '지진의 세기를 나타내는 단위로 뉴스에서 자주 쓰는 것은?', choices: ['데시벨', '규모', '파스칼', '볼트'], answer: 1, explain: '지진 자체의 에너지 크기는 규모(예: 규모 5.0)로 나타내요.' },
  { id: 'mc33', type: 'mc', category: '우리말', text: '다음 중 순우리말이 아닌 것은?', choices: ['하늘', '구름', '바다', '학교'], answer: 3, explain: '학교(學校)는 한자어이고, 하늘·구름·바다는 순우리말이에요.' },
  { id: 'mc34', type: 'mc', category: '자연', text: '지구에 사는 새 중 가장 크지만 날지 못하는 새는?', choices: ['독수리', '타조', '백조', '올빼미'], answer: 1, explain: '타조는 현존하는 가장 큰 새이며 날지 못하는 대신 아주 빠르게 달려요.' },
  { id: 'mc35', type: 'mc', category: '생활', text: '탄소 발자국을 줄이기 위한 실천으로 가장 알맞은 것은?', choices: ['일회용 컵 매일 쓰기', '가까운 거리 걷거나 자전거 타기', '빈 방 불 켜 두기', '음식 많이 남기기'], answer: 1, explain: '가까운 거리를 걷거나 자전거를 타면 온실가스 배출을 크게 줄일 수 있어요.' },
];

function sanitizeText(s, maxLen) {
  return String(s || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function validateCustomQuestion(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, msg: '문제 형식이 올바르지 않아요.' };
  const type = raw.type === 'ox' ? 'ox' : 'mc';
  const text = sanitizeText(raw.text, 120);
  if (text.length < 3) return { ok: false, msg: '문제 내용을 3글자 이상 입력해 주세요.' };
  const category = sanitizeText(raw.category || '직접 추가', 12) || '직접 추가';
  const explain = sanitizeText(raw.explain || '', 120);

  if (type === 'ox') {
    const answer = Number(raw.answer) === 1 ? 1 : 0;
    return {
      ok: true,
      question: { id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), type: 'ox', category, text, answer, explain, custom: true },
    };
  }
  const rawChoices = Array.isArray(raw.choices) ? raw.choices : [];
  if (rawChoices.length !== 4) return { ok: false, msg: '4지선다 보기는 4개를 모두 입력해 주세요.' };
  const choices = rawChoices.map(c => sanitizeText(c, 32));
  if (choices.some(c => !c)) return { ok: false, msg: '비어 있는 보기가 있어요.' };
  const answer = parseInt(raw.answer, 10);
  if (!Number.isInteger(answer) || answer < 0 || answer > 3) return { ok: false, msg: '정답 번호(1~4)를 선택해 주세요.' };
  return {
    ok: true,
    question: { id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), type: 'mc', category, text, choices, answer, explain, custom: true },
  };
}

module.exports = { DEFAULT_QUESTIONS, validateCustomQuestion, sanitizeText };
