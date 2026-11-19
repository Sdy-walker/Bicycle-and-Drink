import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck, createGame, drawCard, placeCard, discardCard,
  legalSlots, previewPlacement, seededRng, slotSum, isDeadCard, setAutoDiscard,
} from '../js/engine.js';

const card = (kind, value, id = `t${Math.random()}`) => ({ id, kind, value });
const special = (name, id = `s${Math.random()}`) => ({ id, kind: 'special', special: name });

/** 협력형에서 다음에 뽑힐 카드를 지정해 한 턴을 진행 */
function coopTurn(state, c, slotId) {
  state.deck.push(c);
  drawCard(state);
  return state.phase === 'place' ? placeCard(state, c.id, slotId) : [];
}

test('덱 구성: 힘 30, 관찰력 15, 기억력 15, 특수 카드는 종류별 1장씩 4장', () => {
  const deck = createDeck(seededRng(1));
  const count = (f) => deck.filter(f).length;
  assert.equal(deck.length, 64);
  assert.equal(count((c) => c.kind === 'power'), 30);
  assert.equal(count((c) => c.kind === 'observe'), 15);
  assert.equal(count((c) => c.kind === 'memory'), 15);
  for (const sp of ['brokenKey', 'notMine', 'fixedKey', 'recall']) {
    assert.equal(count((c) => c.special === sp), 1, sp);
  }
  assert.equal(new Set(deck.map((c) => c.id)).size, 64);
});

test('특수 카드를 끄면 덱에 특수 카드가 없다', () => {
  const deck = createDeck(seededRng(1), { specials: false });
  assert.equal(deck.length, 60);
  assert.equal(deck.some((c) => c.kind === 'special'), false);
  const g = createGame({ mode: 'versus', players: ['a', 'b'], specials: false, rng: seededRng(2) });
  assert.equal(g.specials, false);
  assert.equal([...g.deck, ...g.players.flatMap((p) => p.hand)].some((c) => c.kind === 'special'), false);
});

test('같은 시드는 같은 덱을 만든다', () => {
  assert.deepEqual(createDeck(seededRng(7)), createDeck(seededRng(7)));
});

test('카드 종류에 맞는 칸에만 놓을 수 있다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  assert.deepEqual(legalSlots(s, card('power', 3)), ['wrench', 'scissors', 'cutter', 'saw']);
  assert.deepEqual(legalSlots(s, card('observe', 3)), ['key']);
  assert.deepEqual(legalSlots(s, card('memory', 3)), ['code']);
});

test('합이 칸 숫자와 같으면 성공하고 토큰을 얻는다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  coopTurn(s, card('power', 5), 'cutter'); // a
  const events = coopTurn(s, card('power', 5), 'cutter'); // b: 5+5=10
  assert.ok(events.some((e) => e.type === 'success'));
  assert.equal(s.players[1].tokens.cutter, 1);
  assert.equal(s.successes, 1);
  assert.equal(slotSum(s, 'cutter'), 0);
});

test('3장을 채우고도 못 맞추거나 합이 넘치면 칸을 비운다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  coopTurn(s, card('power', 1), 'wrench');
  coopTurn(s, card('power', 1), 'wrench');
  assert.equal(previewPlacement(s, card('power', 1), 'wrench'), 'bust');
  const events = coopTurn(s, card('power', 1), 'wrench');
  assert.ok(events.some((e) => e.type === 'bust'));
  assert.equal(s.slots.wrench.cards.length, 0);

  coopTurn(s, card('power', 5), 'cutter');
  coopTurn(s, card('power', 4), 'cutter');
  const over = coopTurn(s, card('power', 3), 'cutter'); // 12 > 10
  assert.ok(over.some((e) => e.type === 'bust'));
});

test('열쇠나 비밀번호는 1회 성공으로 승리', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  coopTurn(s, card('observe', 5), 'key');
  coopTurn(s, card('observe', 5), 'key');
  coopTurn(s, card('observe', 1), 'key');
  assert.equal(s.phase, 'over');
  assert.deepEqual([s.result.outcome, s.result.reason], ['win', 'key']);
});

test('협력형(보통): 한 사람이 같은 도구로 3회 성공해야 승리', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  for (let i = 0; i < 3; i++) {
    coopTurn(s, card('power', 5), 'cutter'); // a가 깔고
    coopTurn(s, card('power', 5), 'cutter'); // b가 성공
  }
  assert.equal(s.result.outcome, 'win');
  assert.equal(s.players[1].tokens.cutter, 3);
});

test('협력형(쉬움): 팀 전체가 같은 도구 3회면 승리', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b', 'c'], sharedTokens: true, rng: seededRng(1) });
  // 성공하는 사람이 b, a, c로 매번 달라도 팀 합계 3회면 된다
  for (let i = 0; i < 6; i++) coopTurn(s, card('power', 5), 'cutter');
  assert.equal(s.result.outcome, 'win');
  assert.deepEqual(s.players.map((p) => p.tokens.cutter), [1, 1, 1]);
});

test('협력형: 승리 없이 총 6회 성공하면 경비에게 걸린다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  // 5회까지는 여러 도구에 흩어져 성공한 상태
  s.successes = 5;
  Object.assign(s.players[0].tokens, { cutter: 2, saw: 1 });
  Object.assign(s.players[1].tokens, { wrench: 2 });
  s.slots.saw.cards = [card('power', 5), card('power', 5)];
  coopTurn(s, card('power', 2), 'saw'); // a의 톱 2회째 = 총 6회째 성공
  assert.deepEqual([s.result.outcome, s.result.reason], ['lose', 'guard']);
});

test('협력형: 6회째 성공이 승리 조건을 채우면 승리가 먼저다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  s.successes = 5;
  s.players[0].tokens.cutter = 2;
  s.slots.cutter.cards = [card('power', 5)];
  coopTurn(s, card('power', 5), 'cutter');
  assert.equal(s.result.outcome, 'win');
});

test('협력형: 덱이 다 떨어지면 패배', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  s.deck = [card('power', 1, 'last')];
  drawCard(s);
  placeCard(s, 'last', 'wrench');
  assert.deepEqual([s.result.outcome, s.result.reason], ['lose', 'dawn']);
});

test('협력형: 특수 카드는 뽑는 즉시 칸을 봉쇄한다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  coopTurn(s, card('observe', 5), 'key');
  s.deck.push(special('brokenKey'));
  const events = drawCard(s);
  assert.ok(events.some((e) => e.type === 'block' && e.slot === 'key'));
  assert.equal(s.slots.key.blocked, true);
  assert.equal(s.slots.key.cards.length, 0);
  assert.equal(s.turn, 0); // a → b → a
  // 봉쇄된 칸의 카드는 버릴 수밖에 없다
  const dead = card('observe', 2, 'dead');
  s.deck.push(dead);
  drawCard(s);
  assert.deepEqual(legalSlots(s, dead), []);
  assert.throws(() => placeCard(s, 'dead', 'key'));
  discardCard(s, 'dead');
  assert.equal(s.turn, 1);
});

test('대립형: 3장씩 받고, 낸 뒤 다시 3장으로 채운다', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b', 'c'], rng: seededRng(3) });
  assert.deepEqual(s.players.map((p) => p.hand.length), [3, 3, 3]);
  assert.equal(s.deck.length, 64 - 9);
  s.players[0].hand[0] = card('power', 2, 'x');
  placeCard(s, 'x', 'saw');
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(s.turn, 1);
});

test('대립형: 특수 카드를 칸에 놓으면 봉쇄, 먼저 조건을 채운 사람이 승리', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b'], rng: seededRng(3) });
  s.players[0].hand[0] = special('notMine', 'sp');
  placeCard(s, 'sp', 'code');
  assert.equal(s.slots.code.blocked, true);

  s.slots.key.cards = [card('observe', 5), card('observe', 5)];
  s.players[1].hand[0] = card('observe', 1, 'win');
  placeCard(s, 'win', 'key');
  assert.equal(s.result.outcome, 'win');
  assert.equal(s.result.winner, 1);
});

test('대립형: 놓을 수 있는 카드가 있으면 버릴 수 없다', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b'], rng: seededRng(3) });
  s.players[0].hand = [card('power', 1, 'p'), card('memory', 1, 'm'), card('observe', 1, 'o')];
  assert.throws(() => discardCard(s, 'p'));
  s.slots.key.blocked = true;
  s.slots.code.blocked = true;
  s.players[0].hand = [card('memory', 1, 'm'), card('observe', 1, 'o'), special('brokenKey', 'k')];
  discardCard(s, 'm');
  assert.equal(s.turn, 1);
});

test('대립형: 덱이 떨어지면 버린 카드를 섞어 다시 쓴다', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b'], rng: seededRng(3) });
  s.deck = [];
  s.discard = [card('power', 1), card('power', 2)];
  s.players[0].hand[0] = card('power', 1, 'x');
  const events = placeCard(s, 'x', 'wrench');
  assert.ok(events.some((e) => e.type === 'reshuffle'));
  assert.equal(s.players[0].hand.length, 3);
});

test('협력형: 해제 카드는 봉쇄 뒤에 나오면 칸을 다시 연다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  s.deck.push(special('brokenKey'));
  drawCard(s);
  assert.equal(s.slots.key.blocked, true);
  s.deck.push(special('fixedKey'));
  const events = drawCard(s);
  assert.ok(events.some((e) => e.type === 'unblock' && e.slot === 'key'));
  assert.equal(s.slots.key.blocked, false);
  assert.deepEqual(legalSlots(s, card('observe', 3)), ['key']);

  s.deck.push(special('notMine'));
  drawCard(s);
  s.deck.push(special('recall'));
  drawCard(s);
  assert.equal(s.slots.code.blocked, false);
});

test('협력형: 해제 카드가 봉쇄보다 먼저 나오면 아무 일도 없다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  s.deck.push(special('recall'));
  const events = drawCard(s);
  assert.ok(events.some((e) => e.type === 'fizzle' && e.slot === 'code'));
  assert.equal(s.slots.code.blocked, false);
  assert.equal(s.turn, 1);
  s.deck.push(special('notMine'));
  drawCard(s);
  assert.equal(s.slots.code.blocked, true); // 해제 카드는 이미 써 버렸으므로 이제 계속 막힘
});

test('대립형: 해제 카드는 막힌 칸에만 놓을 수 있다', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b'], rng: seededRng(3) });
  const fix = special('fixedKey', 'fix');
  assert.deepEqual(legalSlots(s, fix), []);
  assert.equal(previewPlacement(s, special('brokenKey'), 'key'), 'block');
  s.players[0].hand[0] = special('brokenKey', 'bk');
  placeCard(s, 'bk', 'key');
  assert.equal(s.slots.key.blocked, true);
  assert.deepEqual(legalSlots(s, fix), ['key']);
  assert.equal(previewPlacement(s, fix, 'key'), 'unblock');
  s.players[1].hand[0] = fix;
  const events = placeCard(s, 'fix', 'key');
  assert.ok(events.some((e) => e.type === 'unblock'));
  assert.equal(s.slots.key.blocked, false);
});

test('막힌 칸의 카드 판정', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  assert.equal(isDeadCard(s, card('observe', 1)), false);
  s.slots.key.blocked = true;
  assert.equal(isDeadCard(s, card('observe', 1)), true);
  assert.equal(isDeadCard(s, card('memory', 1)), false);
  assert.equal(isDeadCard(s, card('power', 1)), false);
  assert.equal(isDeadCard(s, special('fixedKey')), false); // 특수 카드는 자동으로 버리지 않는다
});

test('협력형 자동 버리기: 켜면 막힌 칸의 카드를 뽑자마자 버리고 차례를 넘긴다', () => {
  const s = createGame({ mode: 'coop', players: ['a', 'b'], rng: seededRng(1) });
  s.slots.key.blocked = true;
  s.deck.push(card('observe', 2, 'o1'));
  drawCard(s);
  assert.equal(s.phase, 'place'); // 꺼져 있으면 직접 버려야 한다
  discardCard(s, 'o1');
  setAutoDiscard(s, true);
  s.deck.push(card('observe', 3, 'o2'));
  const events = drawCard(s);
  assert.ok(events.some((e) => e.type === 'autodiscard' && e.card.id === 'o2'));
  assert.equal(s.phase, 'draw');
  assert.equal(s.turn, 0);
  assert.equal(s.discard.at(-1).id, 'o2');
  // 열린 칸의 카드는 그대로 놓는다
  s.deck.push(card('memory', 3, 'm1'));
  drawCard(s);
  assert.equal(s.phase, 'place');
});

test('대립형 자동 버리기: 손패를 채울 때 쓸 수 없는 카드를 버리고 새로 뽑는다', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b'], rng: seededRng(3) });
  s.slots.code.blocked = true;
  setAutoDiscard(s, true, 0);
  s.players[0].hand = [card('power', 1, 'p'), card('memory', 2, 'dead1'), card('power', 2, 'q')];
  s.deck.push(card('power', 4, 'next'), card('memory', 5, 'dead2'));
  const events = placeCard(s, 'p', 'wrench');
  const auto = events.filter((e) => e.type === 'autodiscard').map((e) => e.card.id);
  assert.ok(auto.includes('dead1') && auto.includes('dead2'), auto.join());
  assert.equal(s.players[0].hand.length, 3);
  assert.equal(s.players[0].hand.some((c) => isDeadCard(s, c)), false);
  // 끈 플레이어는 그대로
  s.players[1].hand = [card('power', 1, 'r'), card('memory', 2, 'keep'), card('power', 2, 't')];
  placeCard(s, 'r', 'saw');
  assert.ok(s.players[1].hand.some((c) => c.id === 'keep'));
});

test('대립형 자동 버리기: 남은 카드가 전부 쓸 수 없는 카드여도 멈추지 않는다', () => {
  const s = createGame({ mode: 'versus', players: ['a', 'b'], rng: seededRng(3) });
  s.slots.key.blocked = true;
  s.slots.code.blocked = true;
  setAutoDiscard(s, true);
  s.deck = Array.from({ length: 5 }, (_, i) => card('observe', 1, `d${i}`));
  s.discard = [card('memory', 1)];
  s.players[0].hand = [card('power', 1, 'p'), card('power', 1), card('power', 1)];
  placeCard(s, 'p', 'wrench');
  assert.equal(s.players[0].hand.length, 3); // 상한에 걸리면 쓸 수 없는 카드라도 받는다
});

test('무작위 대국 500판이 예외 없이 끝난다', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const rng = seededRng(seed);
    const mode = seed % 2 ? 'coop' : 'versus';
    const s = createGame({
      mode, players: Array.from({ length: 2 + (seed % 5) }, (_, i) => `p${i}`), rng,
      specials: seed % 3 !== 0, autoDiscard: seed % 4 < 2,
    });
    let guard = 0;
    while (s.phase !== 'over') {
      assert.ok(guard++ < 20000, `seed ${seed} 무한 루프`);
      if (s.phase === 'draw') { drawCard(s); continue; }
      const cards = mode === 'coop' ? [s.drawn] : s.players[s.turn].hand;
      const moves = cards.flatMap((c) => legalSlots(s, c).map((slot) => [c.id, slot]));
      if (moves.length === 0) discardCard(s, cards[0].id);
      else placeCard(s, ...moves[Math.floor(rng() * moves.length)]);
    }
    assert.ok(['win', 'lose', 'draw'].includes(s.result.outcome));
  }
});
