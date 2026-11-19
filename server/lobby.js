// 매칭과 대국 진행. 소켓을 직접 알지 못하고 { send(obj) } 모양의 client만 다루므로
// 네트워크 없이 테스트할 수 있습니다. 게임 규칙은 브라우저와 같은 js/engine.js를 그대로 씁니다.
//
// 구조: 대기열(queue, 특수 카드 설정별로 따로) → 방(room, 2인) → 세션(session, 접속이 끊겨도 token으로 이어 붙임)

import { randomBytes } from 'node:crypto';
import {
  createGame, placeCard, discardCard, legalSlots, handHasLegalPlay, setAutoDiscard,
} from '../js/engine.js';

export const DEFAULTS = {
  turnMs: 45_000, // 한 턴 제한 시간
  graceMs: 30_000, // 접속이 끊긴 뒤 돌아올 때까지 기다리는 시간
  maxMissedTurns: 2, // 연속으로 시간 초과하면 기권 처리
  maxQueue: 500,
  maxRooms: 2_000,
  nameLength: 8,
};

export class Lobby {
  constructor(options = {}) {
    this.opt = { ...DEFAULTS, ...options };
    this.rng = options.rng ?? Math.random;
    this.queues = new Map(); // 설정 키('specials' | 'plain') → 상대를 기다리는 세션 목록
    this.rooms = new Map(); // roomId → room
    this.sessions = new Map(); // token → session
    this.byClient = new Map(); // client → session
    this.stats = { matched: 0, finished: 0, forfeits: 0, rejected: 0 };
  }

  // ───────────── 들어오는 메시지 ─────────────

  /** @param {{send:(msg:object)=>void}} client */
  handle(client, msg) {
    if (!msg || typeof msg !== 'object') return this.error(client, 'bad_message', '알 수 없는 요청입니다.');
    switch (msg.t) {
      case 'join': return this.join(client, msg);
      case 'pref': return this.pref(client, msg);
      case 'resume': return this.resume(client, msg.token);
      case 'play': return this.move(client, (state) => placeCard(state, String(msg.card), String(msg.slot)));
      case 'discard': return this.move(client, (state) => discardCard(state, String(msg.card)));
      case 'leave': return this.leave(client);
      default: return this.error(client, 'bad_message', '알 수 없는 요청입니다.');
    }
  }

  get queueSize() {
    let n = 0;
    for (const q of this.queues.values()) n += q.length;
    return n;
  }

  join(client, { name: rawName, specials = true, autoDiscard = false } = {}) {
    if (this.byClient.has(client)) this.leave(client);
    if (this.queueSize >= this.opt.maxQueue || this.rooms.size >= this.opt.maxRooms) {
      this.stats.rejected += 1;
      return client.send({ t: 'busy', message: '지금은 접속자가 많습니다. 잠시 뒤에 다시 시도해 주세요.' });
    }
    const session = {
      token: randomBytes(16).toString('hex'),
      name: cleanName(rawName, this.opt.nameLength),
      // 특수 카드 사용 여부가 같은 사람끼리만 매칭한다
      queueKey: specials === false ? 'plain' : 'specials',
      autoDiscard: autoDiscard === true,
      client,
      room: null,
      seat: -1,
      missed: 0,
      graceTimer: null,
    };
    this.sessions.set(session.token, session);
    this.byClient.set(client, session);

    const queue = this.queues.get(session.queueKey) ?? [];
    this.queues.set(session.queueKey, queue);
    if (queue.length === 0) {
      queue.push(session);
      return client.send({ t: 'queued', token: session.token });
    }
    // 같은 설정으로 기다리는 사람 중 무작위 한 명과 붙인다
    const [opponent] = queue.splice(Math.floor(this.rng() * queue.length), 1);
    this.startRoom(opponent, session);
  }

  /** 내 자동 버리기 설정 변경 (게임 중에도 가능, 대기 중이면 시작할 때 적용) */
  pref(client, msg) {
    const session = this.byClient.get(client);
    if (!session) return;
    session.autoDiscard = msg.autoDiscard === true;
    const room = session.room;
    if (room && room.state.phase !== 'over') setAutoDiscard(room.state, session.autoDiscard, session.seat);
  }

  resume(client, token) {
    const session = typeof token === 'string' ? this.sessions.get(token) : null;
    if (!session) return client.send({ t: 'gone' });
    if (session.client && session.client !== client) {
      // 같은 사람이 다른 탭에서 다시 들어온 경우: 이전 연결은 내보낸다
      this.byClient.delete(session.client);
      session.client.send({ t: 'replaced' });
    }
    clearTimeout(session.graceTimer);
    session.graceTimer = null;
    session.client = client;
    this.byClient.set(client, session);
    if (!session.room) return client.send({ t: 'queued', token: session.token });
    client.send({ t: 'start', token: session.token, seat: session.seat });
    this.sendState(session.room, [], session);
    this.other(session)?.client?.send({ t: 'opponent', connected: true });
  }

  move(client, run) {
    const session = this.byClient.get(client);
    const room = session?.room;
    if (!room) return this.error(client, 'no_game', '진행 중인 게임이 없습니다.');
    if (room.state.phase === 'over') return;
    if (room.state.turn !== session.seat) return this.error(client, 'not_your_turn', '아직 내 차례가 아닙니다.');
    let events;
    try {
      events = run(room.state);
    } catch (err) {
      return this.error(client, 'illegal_move', err.message);
    }
    session.missed = 0;
    this.afterMove(room, events);
  }

  /** 대기 취소 또는 기권 */
  leave(client) {
    const session = this.byClient.get(client);
    if (!session) return;
    this.byClient.delete(client);
    session.client = null;
    if (session.room) this.forfeit(session.room, session.seat, 'left');
    else this.dropSession(session);
  }

  /** 소켓이 끊겼을 때: 대기 중이면 빼고, 대국 중이면 돌아올 시간을 준다 */
  disconnect(client) {
    const session = this.byClient.get(client);
    if (!session) return;
    this.byClient.delete(client);
    session.client = null;
    const room = session.room;
    if (!room) return this.dropSession(session);
    if (room.state.phase === 'over') return;
    this.other(session)?.client?.send({ t: 'opponent', connected: false, graceMs: this.opt.graceMs });
    session.graceTimer = setTimeout(() => this.forfeit(room, session.seat, 'disconnected'), this.opt.graceMs);
    session.graceTimer.unref?.();
  }

  // ───────────── 방 ─────────────

  startRoom(a, b) {
    const players = this.rng() < 0.5 ? [a, b] : [b, a]; // 선공도 무작위
    const room = {
      id: randomBytes(6).toString('hex'),
      players,
      state: createGame({ mode: 'versus', players: players.map((p) => p.name), specials: a.queueKey === 'specials', rng: this.rng }),
      turnTimer: null,
      turnEndsAt: 0,
    };
    players.forEach((p, seat) => {
      p.room = room;
      p.seat = seat;
      p.missed = 0;
      setAutoDiscard(room.state, p.autoDiscard, seat);
    });
    this.rooms.set(room.id, room);
    this.stats.matched += 1;
    for (const p of players) p.client?.send({ t: 'start', token: p.token, seat: p.seat });
    this.armTurn(room);
    this.sendState(room, []);
  }

  afterMove(room, events) {
    if (room.state.phase === 'over') return this.closeRoom(room, events);
    this.armTurn(room);
    this.sendState(room, events);
  }

  armTurn(room) {
    clearTimeout(room.turnTimer);
    room.turnEndsAt = Date.now() + this.opt.turnMs;
    room.turnTimer = setTimeout(() => this.onTurnTimeout(room), this.opt.turnMs);
    room.turnTimer.unref?.();
  }

  /** 시간 초과: 한 번은 대신 두어 주고, 연달아 놓치면 기권 */
  onTurnTimeout(room) {
    const state = room.state;
    if (state.phase === 'over') return;
    const session = room.players[state.turn];
    session.missed += 1;
    if (session.missed >= this.opt.maxMissedTurns) return this.forfeit(room, session.seat, 'timeout');
    const hand = state.players[state.turn].hand;
    const timeout = { type: 'timeout', player: session.seat };
    let events;
    if (handHasLegalPlay(state)) {
      const moves = hand.flatMap((card) => legalSlots(state, card).map((slot) => [card.id, slot]));
      const [cardId, slotId] = moves[Math.floor(this.rng() * moves.length)];
      events = placeCard(state, cardId, slotId);
    } else {
      events = discardCard(state, hand[0].id);
    }
    this.afterMove(room, [timeout, ...events]);
  }

  forfeit(room, loserSeat, reason) {
    if (!this.rooms.has(room.id) || room.state.phase === 'over') return;
    const winner = 1 - loserSeat;
    room.state.phase = 'over';
    room.state.result = { outcome: 'win', winner, by: winner, reason: 'forfeit', why: reason };
    this.stats.forfeits += 1;
    this.closeRoom(room, [{ type: 'over', result: room.state.result }]);
  }

  closeRoom(room, events) {
    clearTimeout(room.turnTimer);
    this.sendState(room, events);
    this.rooms.delete(room.id);
    this.stats.finished += 1;
    for (const p of room.players) {
      p.room = null;
      this.dropSession(p);
    }
  }

  dropSession(session) {
    clearTimeout(session.graceTimer);
    const queue = this.queues.get(session.queueKey);
    const i = queue ? queue.indexOf(session) : -1;
    if (i >= 0) queue.splice(i, 1);
    if (queue && queue.length === 0) this.queues.delete(session.queueKey);
    this.sessions.delete(session.token);
    if (session.client) this.byClient.delete(session.client);
  }

  // ───────────── 내보내는 메시지 ─────────────

  sendState(room, events, only = null) {
    const turnMs = Math.max(0, room.turnEndsAt - Date.now());
    for (const p of only ? [only] : room.players) {
      p.client?.send({
        t: 'state',
        state: viewFor(room.state, p.seat),
        events,
        turnMs: room.state.phase === 'over' ? 0 : turnMs,
        opponentConnected: Boolean(this.other(p)?.client),
      });
    }
  }

  other(session) {
    return session.room?.players[1 - session.seat] ?? null;
  }

  error(client, code, message) {
    client.send({ t: 'error', code, message });
  }

  snapshot() {
    return { queue: this.queueSize, rooms: this.rooms.size, sessions: this.sessions.size, ...this.stats };
  }

  /** 서버를 내릴 때 타이머를 모두 정리한다 */
  shutdown() {
    for (const room of this.rooms.values()) clearTimeout(room.turnTimer);
    for (const s of this.sessions.values()) clearTimeout(s.graceTimer);
  }
}

/** 한 플레이어에게 보여줄 상태: 상대 손패와 덱의 내용은 장수만 알려준다 */
export function viewFor(state, seat) {
  return {
    mode: state.mode,
    sharedTokens: false,
    specials: state.specials,
    players: state.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      tokens: p.tokens,
      hand: i === seat ? p.hand : null,
      handCount: p.hand.length,
      autoDiscard: p.autoDiscard,
    })),
    slots: state.slots,
    deckCount: state.deck.length,
    discardCount: state.discard.length,
    turn: state.turn,
    round: state.round,
    phase: state.phase,
    successes: state.successes,
    result: state.result,
  };
}

function cleanName(raw, max) {
  const name = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  return name || '플레이어';
}
