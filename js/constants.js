// 게임 전체에서 쓰는 고정 데이터. 룰 수치를 바꾸려면 이 파일만 고치면 됩니다.

/** 카드 종류 */
export const KINDS = {
  power: { id: 'power', name: '힘', hint: '도구' },
  observe: { id: 'observe', name: '관찰력', hint: '열쇠' },
  memory: { id: 'memory', name: '기억력', hint: '비밀번호' },
  special: { id: 'special', name: '특수', hint: '방해' },
};

/** 잠금장치 제거 방법 칸. target = 카드 합이 정확히 맞아야 하는 숫자 */
export const SLOTS = [
  { id: 'wrench', name: '뺀치', kind: 'power', target: 15, group: 'tool' },
  { id: 'scissors', name: '가위', kind: 'power', target: 14, group: 'tool' },
  { id: 'cutter', name: '절단기', kind: 'power', target: 10, group: 'tool' },
  { id: 'saw', name: '톱', kind: 'power', target: 12, group: 'tool' },
  { id: 'key', name: '열쇠', kind: 'observe', target: 11, group: 'instant' },
  { id: 'code', name: '비밀번호', kind: 'memory', target: 11, group: 'instant' },
];

export const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s]));

/**
 * 특수 카드. 한 판에 종류별 1장씩.
 *  effect 'block'   : 칸을 막는다
 *  effect 'unblock' : 막힌 칸을 다시 연다 (짝이 되는 봉쇄 카드가 먼저 나와야 효과가 있다)
 */
export const SPECIALS = {
  brokenKey: { id: 'brokenKey', name: '열쇠가 망가졌다!', effect: 'block', slot: 'key', text: '열쇠로는 잠금장치를 풀 수 없습니다.' },
  notMine: { id: 'notMine', name: '내가 잠근 게 아니야!', effect: 'block', slot: 'code', text: '비밀번호를 기억해낼 수 없습니다.' },
  fixedKey: { id: 'fixedKey', name: '사실 안 망가졌다!', effect: 'unblock', slot: 'key', pair: 'brokenKey', text: '열쇠 칸이 다시 열렸습니다.' },
  recall: { id: 'recall', name: '기억이 날랑말랑?', effect: 'unblock', slot: 'code', pair: 'notMine', text: '비밀번호 칸이 다시 열렸습니다.' },
};

/** 각 칸을 막는 특수 카드 */
export const BLOCKER_OF = { key: 'brokenKey', code: 'notMine' };

export const RULES = {
  minPlayers: 2,
  maxPlayers: 6,
  maxCardsPerSlot: 3,
  handSize: 3, // 대립형 손패
  toolWins: 3, // 같은 도구 성공 횟수
  guardLimit: 6, // 협력형: 총 성공 횟수가 여기에 닿으면 경비에게 걸림
  deck: { powerSets: 6, observeSets: 3, memorySets: 3, specialCopies: 1 },
};

export const MODES = {
  coop: { id: 'coop', name: '협력형', tagline: '다 같이 한 대를 구출한다' },
  versus: { id: 'versus', name: '대립형', tagline: '먼저 푸는 사람이 탄다' },
};
