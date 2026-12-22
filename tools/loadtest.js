// 부하 시험: 가짜 플레이어 N명을 붙여 끝날 때까지 무작위로 두게 합니다.
//   node tools/loadtest.js [접속자 수=1000] [서버 주소=ws://localhost:8000/ws]
// 서버는 시험용으로 제한을 풀어서 띄우세요:
//   MAX_CONNECTIONS_PER_IP=100000 MAX_ROOMS=100000 node server/server.js

import WebSocket from 'ws';
import { legalSlots, previewPlacement } from '../js/engine.js';
import { hydrate } from '../js/online.js';

const TOTAL = Number(process.argv[2] ?? 1000);
const URL = process.argv[3] ?? 'ws://localhost:8000/ws';
const THINK_MS = Number(process.env.THINK_MS ?? 300); // 한 수 두기 전 생각하는 시간(평균)

const stat = { opened: 0, failed: 0, matched: 0, finished: 0, moves: 0, errors: 0, latency: [] };

function player(i) {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    let seat = -1;
    let sentAt = 0;
    ws.on('open', () => { stat.opened += 1; ws.send(JSON.stringify({ t: 'join', name: `bot${i}` })); });
    ws.on('error', () => { stat.failed += 1; resolve(); });
    ws.on('close', () => resolve());
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.t === 'start') { seat = msg.seat; stat.matched += 1; }
      if (msg.t === 'error') stat.errors += 1;
      if (msg.t === 'busy') { stat.failed += 1; ws.close(); }
      if (msg.t !== 'state') return;
      if (sentAt) { stat.latency.push(performance.now() - sentAt); sentAt = 0; }
      const g = hydrate(msg.state);
      if (g.phase === 'over') { stat.finished += 1; return ws.close(); }
      if (g.turn !== seat) return;
      setTimeout(() => {
        const hand = g.players[seat].hand;
        const moves = hand.flatMap((card) => legalSlots(g, card).map((slot) => ({ card, slot })));
        const pick = moves.find((m) => previewPlacement(g, m.card, m.slot) === 'success') ?? moves[Math.floor(Math.random() * moves.length)];
        if (ws.readyState !== WebSocket.OPEN) return;
        sentAt = performance.now();
        stat.moves += 1;
        ws.send(JSON.stringify(pick ? { t: 'play', card: pick.card.id, slot: pick.slot } : { t: 'discard', card: hand[0].id }));
      }, THINK_MS * (0.5 + Math.random()));
    });
  });
}

const started = performance.now();
const all = [];
for (let i = 0; i < TOTAL; i++) {
  all.push(player(i));
  if (i % 100 === 99) await new Promise((r) => setTimeout(r, 50)); // 초당 약 2000명씩 몰려오는 상황
}
const progress = setInterval(() => console.log(`  접속 ${stat.opened} · 매칭 ${stat.matched} · 종료 ${stat.finished} · 수 ${stat.moves}`), 2000);
await Promise.all(all);
clearInterval(progress);

const sorted = stat.latency.sort((a, b) => a - b);
const pct = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(1) : '-');
console.log(`\n접속자 ${TOTAL}명 · ${((performance.now() - started) / 1000).toFixed(1)}초`);
console.log(`접속 성공 ${stat.opened} / 실패·거절 ${stat.failed} / 매칭 ${stat.matched} / 끝까지 진행 ${stat.finished} / 서버 오류 응답 ${stat.errors}`);
console.log(`둔 수 ${stat.moves}회 · 응답 시간(ms) 중앙값 ${pct(0.5)} · p95 ${pct(0.95)} · p99 ${pct(0.99)} · 최대 ${pct(1)}`);
