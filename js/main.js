// 조작 담당: 입력을 받아 엔진을 호출하고, 결과를 화면 상태(view)에 반영합니다.

import { SLOT_BY_ID, SPECIALS, RULES } from './constants.js';
import { createGame, currentPlayer, drawCard, placeCard, discardCard, legalSlots, setAutoDiscard } from './engine.js';
import { renderSetup, renderGame, renderLobby, renderOverlay, esc } from './ui.js';
import { connect, hydrate, savedToken } from './online.js';

const SETTINGS_KEY = 'bicycle-and-drink:settings';
const FLASH_MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 500 : 950;

const app = document.getElementById('app');
const overlayRoot = document.getElementById('overlay-root');
const toastRoot = document.getElementById('toast-root');

const view = {
  screen: 'setup',
  setup: { mode: 'coop', count: 3, names: [], sharedTokens: false, hideHands: true, online: false, specials: true, autoDiscard: false, ...loadSettings() },
  game: null,
  selected: null, // 대립형: 고른 손패 카드 id
  flash: null, // 성공/꽝/봉쇄 연출 중인 칸
  cover: false, // 대립형: 기기 넘기기 가림막
  modal: null,
  log: [],
  online: null, // 온라인 대전 중일 때: { status, seat, deadline, opponentConnected, pending }
};

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {};
  } catch {
    return {};
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(view.setup));
  } catch { /* 저장이 막힌 환경에서는 그냥 넘어간다 */ }
}

// ───────────────────────── 그리기 ─────────────────────────

let lastOverlay = '';

/** 다시 그려도 키보드 초점이 같은 버튼에 남도록, 버튼을 가리키는 선택자를 만든다 */
function focusKey(el) {
  if (!el?.dataset?.action || !app.contains(el)) return null;
  const extra = ['card', 'slot', 'mode', 'shared', 'delta', 'modal', 'online', 'specials']
    .filter((k) => el.dataset[k] != null).map((k) => `[data-${k}="${el.dataset[k]}"]`).join('');
  return `[data-action="${el.dataset.action}"]${extra}`;
}

function render() {
  const key = focusKey(document.activeElement);
  app.innerHTML = view.screen === 'setup' ? renderSetup(view) : view.screen === 'lobby' ? renderLobby(view) : renderGame(view);
  tickTimer();
  if (key) app.querySelector(key)?.focus({ preventScroll: true });
  const overlay = renderOverlay(view);
  if (overlay !== lastOverlay) {
    overlayRoot.innerHTML = overlay;
    lastOverlay = overlay;
    overlayRoot.querySelector('[data-autofocus]')?.focus();
  }
  document.body.classList.toggle('has-overlay', overlay !== '');
  revealLegalSlot();
}

/** 작은 화면에서 놓을 수 있는 칸이 전부 화면 밖이면 그쪽으로 스크롤한다 */
function revealLegalSlot() {
  const slots = [...app.querySelectorAll('.slot.is-legal')];
  if (slots.length === 0) return;
  const bottom = app.querySelector('.tray')?.getBoundingClientRect().top ?? innerHeight;
  const visible = slots.some((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= bottom;
  });
  if (visible) return;
  const first = slots[0].getBoundingClientRect();
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollBy({ top: first.top - Math.max(12, (bottom - first.height) / 2), behavior: smooth ? 'smooth' : 'auto' });
}

function toast(message, tone = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast--${tone}`;
  el.textContent = message;
  toastRoot.append(el);
  setTimeout(() => el.remove(), 2600);
}

// ───────────────────────── 게임 흐름 ─────────────────────────

function startGame() {
  const s = view.setup;
  const players = Array.from({ length: s.count }, (_, i) => (s.names[i] ?? '').trim() || `플레이어 ${i + 1}`);
  saveSettings();
  view.game = createGame({ mode: s.mode, players, sharedTokens: s.sharedTokens, specials: s.specials !== false, autoDiscard: Boolean(s.autoDiscard) });
  view.screen = 'game';
  view.selected = null;
  view.flash = null;
  view.log = [];
  view.cover = s.mode === 'versus' && s.hideHands;
  render();
  window.scrollTo(0, 0);
}

/** 엔진 이벤트를 기록과 알림으로 옮긴다 */
function report(events) {
  const g = view.game;
  const name = (id) => `<b>${esc(g.players[id].name)}</b>`;
  reportAutoDiscard(events, name);
  for (const e of events) {
    if (e.type === 'success') {
      view.log.unshift(`${name(e.player)} — ${SLOT_BY_ID[e.slot].name} 성공`);
      toast(`${g.players[e.player].name}: ${SLOT_BY_ID[e.slot].name} 성공!`, 'good');
    } else if (e.type === 'bust') {
      view.log.unshift(`${name(e.player)} — ${SLOT_BY_ID[e.slot].name} 꽝 (합 ${e.sum})`);
    } else if (e.type === 'block') {
      view.log.unshift(`「${SPECIALS[e.special].name}」 ${SLOT_BY_ID[e.slot].name} 칸 봉쇄`);
      toast(`${SPECIALS[e.special].name} ${SPECIALS[e.special].text}`, 'bad');
    } else if (e.type === 'unblock') {
      view.log.unshift(`「${SPECIALS[e.special].name}」 ${SLOT_BY_ID[e.slot].name} 칸 다시 열림`);
      toast(`${SPECIALS[e.special].name} ${SPECIALS[e.special].text}`, 'good');
    } else if (e.type === 'fizzle') {
      view.log.unshift(`「${SPECIALS[e.special].name}」 — 아무 일도 없었다`);
      toast(`${SPECIALS[e.special].name} …하지만 ${SLOT_BY_ID[e.slot].name} 칸은 멀쩡해서 아무 일도 없었습니다.`);
    } else if (e.type === 'autodiscard') {
      continue; // 아래에서 한 번에 묶어서 알린다
    } else if (e.type === 'discard') {
      view.log.unshift(`${name(e.player)} — 카드 1장 버림`);
    } else if (e.type === 'reshuffle') {
      view.log.unshift('버린 카드를 섞어 덱을 다시 만들었습니다');
    } else if (e.type === 'timeout') {
      view.log.unshift(`${name(e.player)} — 시간 초과, 자동으로 진행`);
    }
  }
}

/** 자동 버리기는 한 번에 여러 장이 나올 수 있어 한 줄로 묶는다 */
function reportAutoDiscard(events, name) {
  const auto = events.filter((e) => e.type === 'autodiscard');
  if (auto.length === 0) return;
  const who = auto[0].player;
  const label = (c) => `${c.kind === 'observe' ? '관찰력' : '기억력'} ${c.value}`;
  const cards = auto.map((e) => label(e.card));
  const list = cards.length <= 3 ? cards.join(', ') : `${cards.slice(0, 3).join(', ')} 외 ${cards.length - 3}장`;
  view.log.unshift(`${name(who)} — 막힌 칸의 카드 자동으로 버림 (${list})`);
  // 온라인에서는 내 카드일 때만 알림을 띄운다
  if (!view.online || who === view.online.seat) {
    toast(cards.length === 1 ? `${cards[0]} 카드는 칸이 막혀 있어 자동으로 버렸습니다.` : `칸이 막힌 카드 ${cards.length}장을 자동으로 버렸습니다.`);
  }
}

/** 행동 하나를 실행하고, 칸에 변화가 있으면 잠깐 보여준 뒤 다음 차례로 넘긴다 */
function act(run, { slotId = null, card = null } = {}) {
  const g = view.game;
  if (view.flash) return;
  const before = slotId ? g.slots[slotId].cards.slice() : [];
  let events;
  try {
    events = run();
  } catch (err) {
    toast(err.message, 'bad');
    return;
  }
  view.selected = null;
  report(events);

  const hit = events.find((e) => ['success', 'bust', 'block', 'unblock'].includes(e.type));
  const turnChanged = events.some((e) => e.type === 'turn');
  const after = () => {
    view.flash = null;
    view.cover = g.mode === 'versus' && view.setup.hideHands && turnChanged && g.phase !== 'over';
    render();
  };
  if (!hit) return after();
  view.flash = {
    slot: hit.slot,
    status: hit.type,
    cards: hit.type === 'block' || hit.type === 'unblock' ? [] : [...before, card],
  };
  render();
  setTimeout(after, FLASH_MS);
}

// ───────────────────────── 온라인 대전 ─────────────────────────

let conn = null;
let flashTimer = null;

function startOnline() {
  saveSettings();
  const name = (view.setup.names[0] ?? '').trim() || '플레이어';
  conn?.close();
  view.game = null;
  view.log = [];
  view.selected = null;
  view.flash = null;
  view.cover = false;
  view.screen = 'lobby';
  view.online = { status: 'connecting', seat: -1, deadline: 0, opponentConnected: true, pending: false, queued: false };
  conn = connect({
    name,
    options: () => ({ specials: view.setup.specials !== false, autoDiscard: Boolean(view.setup.autoDiscard) }),
    onMessage: onServerMessage,
    onStatus: onConnectionStatus,
  });
  render();
}

function stopOnline() {
  conn?.close();
  conn = null;
  clearTimeout(flashTimer);
  view.online = null;
  view.game = null;
  view.flash = null;
  view.screen = 'setup';
}

function onConnectionStatus(status) {
  if (!view.online) return;
  view.online.status = status;
  if (status === 'reconnecting') view.online.pending = false;
  render();
}

function onServerMessage(msg) {
  const o = view.online;
  if (!o) return;
  switch (msg.t) {
    case 'queued':
      o.queued = true;
      view.game = null;
      view.screen = 'lobby';
      break;
    case 'start':
      o.seat = msg.seat;
      o.queued = false;
      view.log = [];
      // 끊긴 사이 바꾼 설정이 있을 수 있으니 시작(재접속)할 때마다 내 설정을 다시 알린다
      conn.send({ t: 'pref', autoDiscard: Boolean(view.setup.autoDiscard) });
      break;
    case 'state':
      return applyServerState(msg);
    case 'opponent':
      o.opponentConnected = msg.connected;
      toast(msg.connected ? '상대가 다시 연결되었습니다.' : `상대의 연결이 끊겼습니다. ${Math.round(msg.graceMs / 1000)}초 동안 기다립니다.`, msg.connected ? 'good' : 'bad');
      break;
    case 'error':
      o.pending = false;
      toast(msg.message, 'bad');
      break;
    case 'busy':
      o.status = 'busy';
      o.message = msg.message;
      view.screen = 'lobby';
      break;
    case 'gone': // 이어 받으려던 게임이 이미 끝났다
      stopOnline();
      toast('이전 게임은 이미 종료되었습니다.');
      break;
    case 'replaced':
      stopOnline();
      toast('다른 창에서 이 게임을 이어서 하고 있습니다.');
      break;
    default:
      return;
  }
  render();
}

/** 서버가 확정한 상태를 받아 화면에 반영한다. 칸에 변화가 있으면 로컬 대전과 같은 연출을 보여준다 */
function applyServerState(msg) {
  const o = view.online;
  const prev = view.game;
  view.game = hydrate(msg.state);
  view.screen = 'game';
  view.selected = null;
  o.pending = false;
  o.opponentConnected = msg.opponentConnected;
  o.deadline = msg.turnMs ? Date.now() + msg.turnMs : 0;
  report(msg.events);

  const hit = msg.events.find((e) => ['success', 'bust', 'block', 'unblock'].includes(e.type));
  const placed = msg.events.find((e) => e.type === 'place');
  clearTimeout(flashTimer);
  view.flash = null;
  if (hit && prev) {
    view.flash = {
      slot: hit.slot,
      status: hit.type,
      cards: hit.type === 'block' || hit.type === 'unblock' || !placed ? [] : [...prev.slots[hit.slot].cards, placed.card],
    };
    flashTimer = setTimeout(() => { view.flash = null; render(); }, FLASH_MS);
  }
  render();
  if (!prev) window.scrollTo(0, 0);
}

function sendMove(msg) {
  const o = view.online;
  const g = view.game;
  if (o.pending || view.flash || g.phase === 'over' || g.turn !== o.seat) return;
  if (!conn.send(msg)) return toast('연결이 끊겼습니다. 다시 연결하는 중입니다.', 'bad');
  o.pending = true;
  view.selected = null;
  render();
}

/** 남은 시간 표시만 따로 갱신한다 (전체를 다시 그리지 않는다) */
function tickTimer() {
  const el = app.querySelector('[data-timer]');
  if (!el || !view.online?.deadline) return;
  const left = Math.max(0, Math.ceil((view.online.deadline - Date.now()) / 1000));
  el.textContent = `${left}초`;
  el.classList.toggle('is-low', left <= 10);
}
setInterval(tickTimer, 500);

const actions = {
  'set-mode': (el) => { view.setup.mode = el.dataset.mode; },
  'set-difficulty': (el) => { view.setup.sharedTokens = el.dataset.shared === '1'; },
  'toggle-hide': (el) => { view.setup.hideHands = el.checked; },
  'set-online': (el) => { view.setup.online = el.dataset.online === '1'; },
  'set-specials': (el) => { view.setup.specials = el.dataset.specials === '1'; },
  'toggle-autodiscard': (el) => {
    view.setup.autoDiscard = el.checked;
    if (view.online) conn?.send({ t: 'pref', autoDiscard: el.checked });
    else if (view.game) setAutoDiscard(view.game, el.checked);
    toast(el.checked ? '막힌 칸의 카드를 뽑으면 자동으로 버립니다.' : '자동 버리기를 껐습니다.');
  },
  'set-count': (el) => {
    const next = view.setup.count + Number(el.dataset.delta);
    view.setup.count = Math.min(RULES.maxPlayers, Math.max(RULES.minPlayers, next));
  },
  start: () => (view.setup.mode === 'versus' && view.setup.online ? startOnline() : startGame()),
  restart: () => {
    if (!view.online) return startGame();
    view.game = null;
    view.log = [];
    view.screen = 'lobby';
    view.online.queued = false;
    if (!conn.rejoin()) startOnline();
  },
  'cancel-online': stopOnline,
  'copy-link': () => {
    navigator.clipboard?.writeText(location.href).then(() => toast('링크를 복사했습니다.', 'good'), () => toast('복사하지 못했습니다. 주소창의 링크를 직접 복사해 주세요.'));
    return false;
  },
  home: () => {
    const g = view.game;
    const midGame = g && g.phase !== 'over' && (view.online || view.log.length > 0);
    if (midGame && !view.confirmHome) {
      view.confirmHome = true;
      toast(view.online ? '지금 나가면 기권 처리됩니다. 한 번 더 누르면 나갑니다.' : '진행 중인 게임이 사라집니다. 한 번 더 누르면 처음으로 돌아갑니다.');
      setTimeout(() => { view.confirmHome = false; }, 3000);
      return;
    }
    view.confirmHome = false;
    if (view.online) return stopOnline();
    view.screen = 'setup';
    view.game = null;
    view.cover = false;
  },
  'open-modal': (el) => { view.modal = el.dataset.modal; },
  'close-modal': (el, event) => {
    if (el.hasAttribute('data-backdrop') && event.target !== el) return;
    view.modal = null;
  },
  reveal: () => { view.cover = false; },
  draw: () => {
    const g = view.game;
    act(() => drawCard(g), { slotId: null });
    return false;
  },
  'select-card': (el) => {
    view.selected = view.selected === el.dataset.card ? null : el.dataset.card;
  },
  place: (el) => {
    const g = view.game;
    const card = g.mode === 'coop' ? g.drawn : currentPlayer(g).hand.find((c) => c.id === view.selected);
    if (!card) return;
    if (view.online) return sendMove({ t: 'play', card: card.id, slot: el.dataset.slot }), false;
    act(() => placeCard(g, card.id, el.dataset.slot), { slotId: el.dataset.slot, card });
    return false;
  },
  discard: (el) => {
    if (view.online) return sendMove({ t: 'discard', card: el.dataset.card }), false;
    act(() => discardCard(view.game, el.dataset.card));
    return false;
  },
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || el.disabled || el.matches('input[type="checkbox"]')) return;
  const handled = actions[el.dataset.action]?.(el, event);
  if (handled !== false) render();
});

document.addEventListener('change', (event) => {
  const el = event.target;
  if (el.matches('input[data-action]')) {
    actions[el.dataset.action]?.(el, event);
    saveSettings();
  }
});

// 이름 입력은 다시 그리지 않고 값만 기억한다 (그리면 커서가 튄다)
document.addEventListener('input', (event) => {
  const el = event.target;
  if (el.matches('input[data-name]')) view.setup.names[Number(el.dataset.name)] = el.value;
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && view.modal) {
    view.modal = null;
    render();
    return;
  }
  if (event.target.matches('input') || event.metaKey || event.ctrlKey || event.altKey) return;
  const g = view.game;
  if (view.screen !== 'game' || !g || g.phase === 'over' || view.flash || view.modal || view.cover) return;
  // 숫자 키 1~3: 손패 고르기 / 스페이스: 뽑기
  if (g.mode === 'versus' && ['1', '2', '3'].includes(event.key) && (!view.online || g.turn === view.online.seat)) {
    const card = currentPlayer(g).hand[Number(event.key) - 1];
    if (card) {
      view.selected = view.selected === card.id ? null : card.id;
      render();
    }
  } else if (g.mode === 'coop' && g.phase === 'draw' && event.key === ' ' && event.target === document.body) {
    event.preventDefault();
    actions.draw();
  } else if (g.mode === 'coop' && g.phase === 'place' && event.key === 'Enter' && event.target === document.body) {
    // 놓을 칸이 하나뿐이면 Enter로 바로 놓는다
    const slots = legalSlots(g, g.drawn);
    if (slots.length === 1) actions.place({ dataset: { slot: slots[0] } });
  }
});

render();
// 새로고침했는데 하던 온라인 게임이 있으면 이어 받는다
if (savedToken()) startOnline();
