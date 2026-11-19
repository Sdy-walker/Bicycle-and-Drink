// 순수 게임 로직. DOM을 전혀 모르므로 node에서 그대로 테스트할 수 있습니다.
// 모든 행동 함수는 state를 직접 고치고, 화면 연출에 쓸 이벤트 배열을 돌려줍니다.

import { SLOTS, SLOT_BY_ID, SPECIALS, RULES } from './constants.js';

/** Fisher–Yates 셔플 (sort(() => Math.random() - 0.5)는 편향이 있어 교체) */
export function shuffle(items, rng = Math.random) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 테스트와 재현용 시드 난수 (mulberry32) */
export function seededRng(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDeck(rng = Math.random, { specials = true } = {}) {
  const { powerSets, observeSets, memorySets, specialCopies } = RULES.deck;
  const cards = [];
  let n = 0;
  const add = (kind, sets) => {
    for (let s = 0; s < sets; s++) {
      for (let value = 1; value <= 5; value++) cards.push({ id: `c${n++}`, kind, value });
    }
  };
  add('power', powerSets);
  add('observe', observeSets);
  add('memory', memorySets);
  if (specials) {
    for (const special of Object.keys(SPECIALS)) {
      for (let i = 0; i < specialCopies; i++) cards.push({ id: `c${n++}`, kind: 'special', special });
    }
  }
  return shuffle(cards, rng);
}

const emptyTokens = () => Object.fromEntries(SLOTS.map((s) => [s.id, 0]));

/**
 * @param {{mode:'coop'|'versus', players:string[], sharedTokens?:boolean, specials?:boolean, autoDiscard?:boolean, rng?:()=>number}} options
 * sharedTokens(협력형 전용): true면 팀이 토큰을 함께 센다(쉬움). false면 한 사람이 같은 도구 3회(보통).
 * specials: false면 특수 카드 없이 진행한다.
 * autoDiscard: 막힌 칸의 관찰력/기억력 카드를 뽑으면 자동으로 버린다 (플레이어마다 따로 바꿀 수 있음).
 */
export function createGame({ mode, players, sharedTokens = false, specials = true, autoDiscard = false, rng = Math.random }) {
  if (mode !== 'coop' && mode !== 'versus') throw new Error(`알 수 없는 모드: ${mode}`);
  if (players.length < RULES.minPlayers || players.length > RULES.maxPlayers) {
    throw new Error(`플레이어는 ${RULES.minPlayers}~${RULES.maxPlayers}명이어야 합니다.`);
  }
  const state = {
    mode,
    sharedTokens: mode === 'coop' && sharedTokens,
    specials,
    players: players.map((name, i) => ({ id: i, name, hand: [], tokens: emptyTokens(), autoDiscard })),
    slots: Object.fromEntries(SLOTS.map((s) => [s.id, { cards: [], blocked: false }])),
    deck: createDeck(rng, { specials }),
    discard: [],
    turn: 0,
    round: 1,
    drawn: null, // 협력형: 뽑아서 아직 놓지 않은 카드
    phase: mode === 'coop' ? 'draw' : 'play', // 'draw' | 'place' | 'play' | 'over'
    successes: 0,
    result: null,
    rng,
  };
  if (mode === 'versus') {
    for (let i = 0; i < RULES.handSize; i++) {
      for (const p of state.players) p.hand.push(state.deck.pop());
    }
  }
  return state;
}

export const currentPlayer = (state) => state.players[state.turn];
export const slotSum = (state, slotId) => state.slots[slotId].cards.reduce((sum, c) => sum + c.value, 0);

/** 도구별 성공 횟수: 팀 공유면 전원 합, 아니면 해당 플레이어 것 */
export function toolCount(state, slotId, playerId) {
  if (state.sharedTokens) return state.players.reduce((sum, p) => sum + p.tokens[slotId], 0);
  return state.players[playerId].tokens[slotId];
}

/** 이 카드를 놓을 수 있는 칸 id 목록 */
export function legalSlots(state, card) {
  if (!card) return [];
  if (card.kind === 'special') {
    const sp = SPECIALS[card.special];
    const blocked = state.slots[sp.slot].blocked;
    // 봉쇄 카드는 열린 칸에만, 해제 카드는 막힌 칸에만 효과가 있다
    return (sp.effect === 'block' ? !blocked : blocked) ? [sp.slot] : [];
  }
  return SLOTS.filter((s) => s.kind === card.kind && !state.slots[s.id].blocked).map((s) => s.id);
}

/** 놓았을 때 어떤 일이 생기는지 미리 보기: 'success' | 'bust' | 'block' | 'open' */
export function previewPlacement(state, card, slotId) {
  if (card.kind === 'special') return SPECIALS[card.special].effect; // 'block' | 'unblock'
  const def = SLOT_BY_ID[slotId];
  const sum = slotSum(state, slotId) + card.value;
  const count = state.slots[slotId].cards.length + 1;
  if (sum === def.target) return 'success';
  if (sum > def.target || count >= RULES.maxCardsPerSlot) return 'bust';
  return 'open';
}

/** 칸이 막혀서 쓸 데가 없는 관찰력/기억력 카드인지 (자동 버리기 대상) */
export function isDeadCard(state, card) {
  if (!card || card.kind === 'special') return false;
  const slots = SLOTS.filter((s) => s.kind === card.kind);
  return slots.every((s) => state.slots[s.id].blocked);
}

/** 플레이어별 자동 버리기 설정. playerId를 빼면 모두에게 적용 */
export function setAutoDiscard(state, on, playerId = null) {
  for (const p of state.players) if (playerId == null || p.id === playerId) p.autoDiscard = Boolean(on);
}

export function handHasLegalPlay(state, player = currentPlayer(state)) {
  return player.hand.some((c) => legalSlots(state, c).length > 0);
}

// ───────────────────────── 행동 ─────────────────────────

/** 협력형: 덱에서 한 장 뽑는다 */
export function drawCard(state) {
  assertPhase(state, 'draw');
  const events = [];
  const card = state.deck.pop();
  const player = currentPlayer(state);
  events.push({ type: 'draw', player: player.id, card });
  if (card.kind === 'special') {
    // 협력형에서는 뽑는 즉시 발동
    applySpecial(state, card, events);
    state.discard.push(card);
    endTurn(state, events);
  } else if (player.autoDiscard && isDeadCard(state, card)) {
    state.discard.push(card);
    events.push({ type: 'autodiscard', player: player.id, card });
    endTurn(state, events);
  } else {
    state.drawn = card;
    state.phase = 'place';
  }
  return events;
}

/** 카드를 칸에 놓는다. 협력형은 뽑은 카드, 대립형은 손패의 카드 */
export function placeCard(state, cardId, slotId) {
  const events = [];
  const player = currentPlayer(state);
  const card = takeCard(state, cardId);
  if (!legalSlots(state, card).includes(slotId)) {
    returnCard(state, card);
    throw new Error('그 칸에는 놓을 수 없는 카드입니다.');
  }
  events.push({ type: 'place', player: player.id, card, slot: slotId });

  if (card.kind === 'special') {
    applySpecial(state, card, events);
    state.discard.push(card);
  } else {
    const slot = state.slots[slotId];
    const def = SLOT_BY_ID[slotId];
    slot.cards.push(card);
    const sum = slotSum(state, slotId);
    if (sum === def.target) {
      clearSlot(state, slotId);
      player.tokens[slotId] += 1;
      state.successes += 1;
      events.push({ type: 'success', player: player.id, slot: slotId, total: state.successes });
      const won = def.group === 'instant' || toolCount(state, slotId, player.id) >= RULES.toolWins;
      if (won) {
        return finish(state, events, {
          outcome: 'win',
          winner: state.mode === 'versus' ? player.id : null,
          by: player.id,
          slot: slotId,
          reason: def.group === 'instant' ? slotId : 'tool',
        });
      }
      if (state.mode === 'coop' && state.successes >= RULES.guardLimit) {
        return finish(state, events, { outcome: 'lose', reason: 'guard' });
      }
    } else if (sum > def.target || slot.cards.length >= RULES.maxCardsPerSlot) {
      // 합이 넘쳤거나 3장을 채우고도 못 맞추면 그 칸의 카드는 모두 버린다
      events.push({ type: 'bust', player: player.id, slot: slotId, sum, cards: slot.cards.length });
      clearSlot(state, slotId);
    }
  }
  endTurn(state, events);
  return events;
}

/** 놓을 곳이 없는 카드를 버린다 (봉쇄된 칸의 카드 등) */
export function discardCard(state, cardId) {
  const events = [];
  const player = currentPlayer(state);
  if (state.mode === 'versus' && handHasLegalPlay(state)) {
    throw new Error('놓을 수 있는 카드가 있으면 버릴 수 없습니다.');
  }
  const card = takeCard(state, cardId);
  if (state.mode === 'coop' && legalSlots(state, card).length > 0) {
    returnCard(state, card);
    throw new Error('놓을 수 있는 카드는 버릴 수 없습니다.');
  }
  state.discard.push(card);
  events.push({ type: 'discard', player: player.id, card });
  endTurn(state, events);
  return events;
}

// ───────────────────────── 내부 ─────────────────────────

function assertPhase(state, phase) {
  if (state.phase !== phase) throw new Error(`지금은 할 수 없는 행동입니다. (현재 단계: ${state.phase})`);
}

function takeCard(state, cardId) {
  if (state.mode === 'coop') {
    assertPhase(state, 'place');
    if (!state.drawn || state.drawn.id !== cardId) throw new Error('뽑은 카드가 아닙니다.');
    const card = state.drawn;
    state.drawn = null;
    return card;
  }
  assertPhase(state, 'play');
  const hand = currentPlayer(state).hand;
  const i = hand.findIndex((c) => c.id === cardId);
  if (i < 0) throw new Error('손패에 없는 카드입니다.');
  return hand.splice(i, 1)[0];
}

function returnCard(state, card) {
  if (state.mode === 'coop') state.drawn = card;
  else currentPlayer(state).hand.push(card);
}

function clearSlot(state, slotId) {
  const slot = state.slots[slotId];
  state.discard.push(...slot.cards);
  slot.cards = [];
}

function applySpecial(state, card, events) {
  const sp = SPECIALS[card.special];
  const slot = state.slots[sp.slot];
  if (sp.effect === 'block') {
    if (slot.blocked) return events.push({ type: 'fizzle', slot: sp.slot, special: card.special });
    clearSlot(state, sp.slot);
    slot.blocked = true;
    return events.push({ type: 'block', slot: sp.slot, special: card.special });
  }
  // 해제 카드: 짝인 봉쇄 카드가 먼저 나와 칸이 막혀 있을 때만 효과가 있다
  if (!slot.blocked) return events.push({ type: 'fizzle', slot: sp.slot, special: card.special });
  slot.blocked = false;
  events.push({ type: 'unblock', slot: sp.slot, special: card.special });
}

function finish(state, events, result) {
  state.phase = 'over';
  state.result = result;
  events.push({ type: 'over', result });
  return events;
}

function endTurn(state, events) {
  if (state.mode === 'coop') {
    if (state.deck.length === 0) {
      // 덱은 한 바퀴뿐: 다 쓰면 날이 밝아 경비에게 들킨다
      finish(state, events, { outcome: 'lose', reason: 'dawn' });
      return;
    }
    advance(state);
    state.phase = 'draw';
    events.push({ type: 'turn', player: state.turn });
    return;
  }

  // 대립형: 손패를 다시 채운다. 덱이 떨어지면 버린 카드를 섞어 쓴다.
  const player = currentPlayer(state);
  if (player.autoDiscard) {
    // 자동 버리기: 손패에 남은 쓸 수 없는 카드부터 정리
    for (const card of player.hand.filter((c) => isDeadCard(state, c))) {
      player.hand.splice(player.hand.indexOf(card), 1);
      state.discard.push(card);
      events.push({ type: 'autodiscard', player: player.id, card });
    }
  }
  // 남은 카드가 전부 쓸 수 없는 카드여도 끝없이 돌지 않도록 버리는 횟수에 상한을 둔다
  let autoLeft = state.deck.length + state.discard.length;
  while (player.hand.length < RULES.handSize) {
    if (state.deck.length === 0) {
      if (state.discard.length === 0) break;
      state.deck = shuffle(state.discard, state.rng);
      state.discard = [];
      events.push({ type: 'reshuffle' });
    }
    const card = state.deck.pop();
    if (player.autoDiscard && autoLeft > 0 && isDeadCard(state, card)) {
      autoLeft -= 1;
      state.discard.push(card);
      events.push({ type: 'autodiscard', player: player.id, card });
      continue;
    }
    player.hand.push(card);
  }
  for (let i = 0; i < state.players.length; i++) {
    advance(state);
    if (currentPlayer(state).hand.length > 0) {
      events.push({ type: 'turn', player: state.turn });
      return;
    }
  }
  finish(state, events, { outcome: 'draw', reason: 'exhausted' });
}

function advance(state) {
  state.turn = (state.turn + 1) % state.players.length;
  if (state.turn === 0) state.round += 1;
}
