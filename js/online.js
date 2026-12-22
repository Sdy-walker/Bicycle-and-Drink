// 온라인 대전 연결. 서버와 WebSocket으로 JSON 메시지를 주고받고,
// 끊기면 간격을 늘려 가며 다시 붙어 하던 게임을 이어 받습니다.

import { SERVER_URL } from './config.js';

const TOKEN_KEY = 'bicycle-and-drink:online-token';
const MAX_BLIND_TRIES = 3; // 한 번도 연결된 적 없이 이만큼 실패하면 서버가 없다고 본다

const store = {
  get() { try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set(v) { try { v ? sessionStorage.setItem(TOKEN_KEY, v) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ } },
};

export const savedToken = () => store.get();

function endpoint() {
  if (SERVER_URL) return `${SERVER_URL.replace(/\/$/, '')}/ws`;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

/**
 * @param {{name:string, options?:()=>object, onMessage:(msg:object)=>void, onStatus:(status:string)=>void}} params
 * options: 매칭할 때 보낼 설정({ specials, autoDiscard }). 다시 찾을 때마다 새로 읽는다.
 * status: 'connecting' | 'online' | 'reconnecting' | 'unavailable'
 */
export function connect({ name, options = () => ({}), onMessage, onStatus }) {
  let ws = null;
  let token = store.get();
  let closed = false;
  let everOpened = false;
  let tries = 0;
  let retryTimer = null;

  function open() {
    onStatus(everOpened ? 'reconnecting' : 'connecting');
    try {
      ws = new WebSocket(endpoint());
    } catch {
      return fail();
    }
    ws.onopen = () => {
      everOpened = true;
      tries = 0;
      onStatus('online');
      send(token ? { t: 'resume', token } : { t: 'join', name, ...options() });
    };
    ws.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.token) { token = msg.token; store.set(token); }
      if (msg.t === 'gone') { token = null; store.set(null); }
      if (msg.t === 'state' && msg.state.phase === 'over') { token = null; store.set(null); }
      if (msg.t === 'busy' || msg.t === 'replaced') { closed = true; token = null; store.set(null); }
      onMessage(msg);
    };
    ws.onclose = () => { if (!closed) fail(); };
    ws.onerror = () => { /* onclose가 이어서 불린다 */ };
  }

  function fail() {
    tries += 1;
    if (!everOpened && tries >= MAX_BLIND_TRIES) {
      closed = true;
      store.set(null);
      return onStatus('unavailable');
    }
    onStatus('reconnecting');
    // 지수 백오프 + 무작위 지연: 서버가 재시작됐을 때 모두가 한꺼번에 몰려오지 않게 한다
    const delay = Math.min(8000, 500 * 2 ** (tries - 1)) * (0.5 + Math.random());
    retryTimer = setTimeout(open, delay);
  }

  function send(msg) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    return ws?.readyState === WebSocket.OPEN;
  }

  open();

  return {
    send,
    /** 끝난 뒤 새 상대 찾기 */
    rejoin() { token = null; store.set(null); return send({ t: 'join', name, ...options() }); },
    /** 대기 취소·기권 후 연결 종료 */
    close() {
      closed = true;
      clearTimeout(retryTimer);
      store.set(null);
      send({ t: 'leave' });
      ws?.close();
    },
  };
}

/** 서버가 보내준 상태를 화면 코드가 쓰는 모양으로 맞춘다 (상대 손패·덱은 장수만 안다) */
export function hydrate(s) {
  return {
    ...s,
    drawn: null,
    deck: { length: s.deckCount },
    discard: { length: s.discardCount },
    players: s.players.map((p) => ({
      ...p,
      hand: p.hand ?? Array.from({ length: p.handCount }, (_, i) => ({ id: `hidden-${p.id}-${i}`, kind: 'hidden' })),
    })),
  };
}
