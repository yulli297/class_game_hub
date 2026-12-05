// =============================================================
//  동시 사용 반 수 제한 (게임마다 따로)
//  · 게임마다 지금 '쓰고 있는' 반을 세요. (카드 대전 6반, 초성 퀴즈 6반 … 각각)
//  · 쓰고 있는 반 = 지금 접속한 기기가 1대라도 있거나, 마지막 사용 후 5분이 안 지난 반
//    (새로고침·잠깐 끊김 때 자리를 뺏기지 않게 5분 여유를 둬요)
//  · 이미 쓰고 있는 반에 들어가는 건 언제나 되고,
//    새 반을 만들거나 쉬고 있던 반을 다시 깨울 때만 자리가 있는지 확인해요.
//  · 게임마다 최대 반 수는 Render 환경변수 MAX_CLASSES로 바꿀 수 있어요 (없으면 6반)
// =============================================================
const MAX = Math.max(1, parseInt(process.env.MAX_CLASSES, 10) || 6);
const GRACE_MS = 5 * 60 * 1000;

const games = new Map();   // 게임 이름 -> () => [{ id, online, last }]

// 각 게임이 자기 반 목록을 알려 주는 함수를 등록해요
function register(game, listFn) { games.set(game, listFn); }

// 그 게임에서 지금 쓰고 있는 반 id 목록
function activeIds(game) {
  const now = Date.now(), out = new Set(), fn = games.get(game);
  if (!fn) return out;
  let list = [];
  try { list = fn() || []; } catch (e) { console.error('[반 수 제한] 목록 오류', game, e); }
  for (const c of list) if (c.online > 0 || now - (c.last || 0) < GRACE_MS) out.add(c.id);
  return out;
}

// 들어가도 되면 '' / 자리가 없으면 안내 문구
// id: 들어가려는 반 (새로 만드는 반이면 비워 둠)
function check(game, id) {
  const act = activeIds(game);
  if (id != null && act.has(id)) return '';
  if (act.size < MAX) return '';
  console.log(`[반 수 제한] ${game} 입장 막음 (지금 쓰는 반 ${act.size}/${MAX})`);
  return `지금 이 게임을 쓰고 있는 반이 많아요 (최대 ${MAX}반). 다른 반 수업이 끝나면 들어올 수 있어요. 몇 분 뒤에 다시 해 주세요.`;
}

// 게임마다 지금 쓰는 반 수 (예: { max: 6, card: 2, chosung: 0, ... })
function usage() {
  const out = { max: MAX };
  for (const g of games.keys()) out[g] = activeIds(g).size;
  return out;
}

module.exports = { register, check, usage, MAX };
