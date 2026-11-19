import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createServer } from '../server/server.js';
import { legalSlots, previewPlacement } from '../js/engine.js';
import { hydrate } from '../js/online.js';

async function boot(overrides = {}) {
  const app = createServer({ port: 0, host: '127.0.0.1', ...overrides });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const { port } = app.server.address();
  return { app, port, http: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}/ws` };
}

/** 메시지를 순서대로 꺼내 쓸 수 있는 테스트용 클라이언트 */
async function client(url, first) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    const i = waiters.findIndex((w) => w.match(msg));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else inbox.push(msg);
  });
  await once(ws, 'open');
  const api = {
    ws,
    send: (msg) => ws.send(JSON.stringify(msg)),
    next(type, ms = 3000) {
      const match = (m) => m.t === type;
      const i = inbox.findIndex(match);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`'${type}' 메시지를 받지 못했습니다`)), ms);
        waiters.push({ match, resolve: (m) => { clearTimeout(timer); resolve(m); } });
      });
    },
  };
  if (first) api.send(first);
  return api;
}

/** 두 사람을 매칭시키고 좌석 순서대로 돌려준다 */
async function matchTwo(url) {
  const a = await client(url, { t: 'join', name: '다영' });
  await a.next('queued');
  const b = await client(url, { t: 'join', name: '민수' });
  const [sa, sb] = await Promise.all([a.next('start'), b.next('start')]);
  const [stateA, stateB] = await Promise.all([a.next('state'), b.next('state')]);
  a.seat = sa.seat; a.token = sa.token; a.state = stateA.state;
  b.seat = sb.seat; b.token = sb.token; b.state = stateB.state;
  return a.seat === 0 ? [a, b] : [b, a];
}

test('정적 파일: 공개 경로만 내보내고 ETag로 재검증한다', async () => {
  const { app, http } = await boot();
  const res = await fetch(`${http}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Bicycle and Drink/);
  const again = await fetch(`${http}/`, { headers: { 'if-none-match': res.headers.get('etag') } });
  assert.equal(again.status, 304);
  assert.equal((await fetch(`${http}/js/engine.js`)).status, 200);
  for (const hidden of ['/server/server.js', '/package.json', '/js/../package.json', '/.git/config']) {
    assert.equal((await fetch(`${http}${hidden}`)).status, 404, hidden);
  }
  const health = await (await fetch(`${http}/healthz`)).json();
  assert.equal(health.ok, true);
  await app.close();
});

test('두 사람이 들어오면 매칭되고, 상대 손패는 보이지 않는다', async () => {
  const { app, ws } = await boot();
  const [p0, p1] = await matchTwo(ws);
  assert.notEqual(p0.token, p1.token);
  assert.equal(p0.state.players[0].hand.length, 3);
  assert.equal(p0.state.players[1].hand, null);
  assert.equal(p0.state.players[1].handCount, 3);
  assert.equal(p1.state.players[0].hand, null);
  assert.equal('deck' in p0.state, false);
  assert.equal(p0.state.deckCount, 64 - 6);
  assert.equal(app.lobby.snapshot().rooms, 1);
  await app.close();
});

test('특수 카드 설정이 같은 사람끼리만 매칭되고, 자동 버리기는 각자 정한다', async () => {
  const { app, ws } = await boot();
  const a = await client(ws, { t: 'join', name: 'a', specials: false });
  await a.next('queued');
  const b = await client(ws, { t: 'join', name: 'b' }); // 특수 카드 사용(기본값)
  await b.next('queued');
  assert.equal(app.lobby.snapshot().queue, 2); // 설정이 달라 서로 매칭되지 않음
  const c = await client(ws, { t: 'join', name: 'c', specials: false, autoDiscard: true });
  const [sa, sc] = await Promise.all([a.next('start'), c.next('start')]);
  const { state } = await c.next('state');
  assert.equal(state.specials, false);
  assert.equal(state.players[sc.seat].autoDiscard, true);
  assert.equal(state.players[sa.seat].autoDiscard, false);
  assert.equal(app.lobby.snapshot().queue, 1);

  a.send({ t: 'pref', autoDiscard: true });
  await new Promise((r) => setTimeout(r, 50));
  const [room] = app.lobby.rooms.values();
  assert.equal(room.state.players[sa.seat].autoDiscard, true);
  assert.equal(room.state.players[sc.seat].autoDiscard, true);
  await app.close();
});

test('내 차례가 아니거나 규칙에 어긋난 수는 서버가 거절한다', async () => {
  const { app, ws } = await boot();
  const [p0, p1] = await matchTwo(ws);
  p1.send({ t: 'play', card: p1.state.players[1].hand[0].id, slot: 'wrench' });
  assert.equal((await p1.next('error')).code, 'not_your_turn');
  p0.send({ t: 'play', card: 'no-such-card', slot: 'wrench' });
  assert.equal((await p0.next('error')).code, 'illegal_move');
  p0.send({ t: 'play', card: p1.state.players[1].hand[0].id, slot: 'wrench' }); // 남의 카드
  assert.equal((await p0.next('error')).code, 'illegal_move');
  await app.close();
});

test('한 판을 끝까지 둘 수 있다', async () => {
  // 사람보다 훨씬 빨리 두므로 이 테스트에서만 속도 제한을 푼다
  const { app, ws } = await boot({ msgPerSec: 1e6, msgBurst: 1e6 });
  const seats = await matchTwo(ws);
  let state = seats[0].state;
  for (let turn = 0; turn < 3000 && state.phase !== 'over'; turn++) {
    const me = seats[state.turn];
    const g = hydrate(me.state);
    const hand = g.players[state.turn].hand;
    const moves = hand.flatMap((c) => legalSlots(g, c).map((slot) => ({ card: c, slot })));
    const best = moves.find((m) => previewPlacement(g, m.card, m.slot) === 'success') ?? moves[turn % Math.max(1, moves.length)];
    me.send(best ? { t: 'play', card: best.card.id, slot: best.slot } : { t: 'discard', card: hand[0].id });
    const [m0, m1] = await Promise.all([seats[0].next('state'), seats[1].next('state')]);
    seats[0].state = m0.state;
    seats[1].state = m1.state;
    state = m0.state;
  }
  assert.equal(state.phase, 'over');
  assert.equal(state.result.outcome, 'win');
  assert.deepEqual(app.lobby.snapshot().rooms, 0);
  assert.equal(app.lobby.snapshot().sessions, 0);
  await app.close();
});

test('끊겼다가 토큰으로 돌아오면 게임을 이어 받는다', async () => {
  const { app, ws } = await boot();
  const [p0, p1] = await matchTwo(ws);
  p0.ws.close();
  assert.equal((await p1.next('opponent')).connected, false);
  const back = await client(ws, { t: 'resume', token: p0.token });
  assert.equal((await back.next('start')).seat, 0);
  const { state } = await back.next('state');
  assert.deepEqual(state.players[0].hand, p0.state.players[0].hand);
  assert.equal((await p1.next('opponent')).connected, true);
  const stranger = await client(ws, { t: 'resume', token: 'nope' });
  await stranger.next('gone');
  await app.close();
});

test('돌아오지 않으면 상대가 기권승, 나가면 즉시 기권', async () => {
  const { app, ws } = await boot({ lobby: { graceMs: 80 } });
  const [p0, p1] = await matchTwo(ws);
  p0.ws.close();
  let over = (await p1.next('state')).state;
  assert.deepEqual([over.phase, over.result.winner, over.result.why], ['over', 1, 'disconnected']);

  const [q0, q1] = await matchTwo(ws);
  q1.send({ t: 'leave' });
  over = (await q0.next('state')).state;
  assert.deepEqual([over.result.winner, over.result.why], [0, 'left']);
  assert.equal(app.lobby.snapshot().rooms, 0);
  await app.close();
});

test('시간 초과: 한 번은 대신 두고, 연달아 놓치면 기권', async () => {
  const { app, ws } = await boot({ lobby: { turnMs: 60, maxMissedTurns: 2 } });
  const [p0, p1] = await matchTwo(ws);
  const auto = await p0.next('state');
  assert.ok(auto.events.some((e) => e.type === 'timeout' && e.player === 0));
  // 이후 둘 다 가만히 있으면 누군가는 두 번째 시간 초과로 기권 처리된다
  let last = auto;
  while (last.state.phase !== 'over') last = await p1.next('state');
  assert.equal(last.state.result.why, 'timeout');
  await app.close();
});

test('대기 중 끊기면 대기열에서 빠진다', async () => {
  const { app, ws } = await boot();
  const a = await client(ws, { t: 'join', name: 'a' });
  await a.next('queued');
  a.ws.close();
  await once(a.ws, 'close');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(app.lobby.snapshot().queue, 0);
  assert.equal(app.lobby.snapshot().sessions, 0);
  await app.close();
});

test('과부하 보호: 속도 제한, 큰 메시지, 접속 수 상한, 혼잡 응답', async () => {
  const { app, ws } = await boot({ msgPerSec: 1, msgBurst: 5, maxPerIp: 3, lobby: { maxRooms: 1 } });
  const spam = await client(ws);
  for (let i = 0; i < 30; i++) spam.send({ t: 'nope' });
  assert.equal((await once(spam.ws, 'close'))[0], 1008);

  const big = await client(ws);
  big.ws.send('x'.repeat(5000));
  assert.equal((await once(big.ws, 'close'))[0], 1009);

  const held = await Promise.all([client(ws), client(ws), client(ws)]);
  const extra = new WebSocket(ws);
  const [err] = await once(extra, 'error');
  assert.match(err.message, /429/);
  held.forEach((c) => c.ws.close());
  await Promise.all(held.map((c) => once(c.ws, 'close')));

  await matchTwo(ws); // 방 1개로 가득 참
  const late = await client(ws, { t: 'join', name: 'late' });
  await late.next('busy');
  await app.close();
});
