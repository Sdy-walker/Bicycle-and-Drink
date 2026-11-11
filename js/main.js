// 조작 담당: 입력을 받아 엔진을 호출하고, 결과를 화면 상태(view)에 반영합니다.

import { SLOT_BY_ID, SPECIALS, RULES } from './constants.js';
import { createGame, currentPlayer, drawCard, placeCard, discardCard, legalSlots } from './engine.js';
import { renderSetup, renderGame, renderOverlay, esc } from './ui.js';

const SETTINGS_KEY = 'bicycle-and-drink:settings';
const FLASH_MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 500 : 950;

const app = document.getElementById('app');
const overlayRoot = document.getElementById('overlay-root');
const toastRoot = document.getElementById('toast-root');

const view = {
  screen: 'setup',
  setup: { mode: 'coop', count: 3, names: [], sharedTokens: false, hideHands: true, ...loadSettings() },
  game: null,
  selected: null, // 대립형: 고른 손패 카드 id
  flash: null, // 성공/꽝/봉쇄 연출 중인 칸
  cover: false, // 대립형: 기기 넘기기 가림막
  modal: null,
  log: [],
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
  const extra = ['card', 'slot', 'mode', 'shared', 'delta', 'modal']
    .filter((k) => el.dataset[k] != null).map((k) => `[data-${k}="${el.dataset[k]}"]`).join('');
  return `[data-action="${el.dataset.action}"]${extra}`;
}

function render() {
  const key = focusKey(document.activeElement);
  app.innerHTML = view.screen === 'setup' ? renderSetup(view) : renderGame(view);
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
  view.game = createGame({ mode: s.mode, players, sharedTokens: s.sharedTokens });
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
  for (const e of events) {
    if (e.type === 'success') {
      view.log.unshift(`${name(e.player)} — ${SLOT_BY_ID[e.slot].name} 성공`);
      toast(`${g.players[e.player].name}: ${SLOT_BY_ID[e.slot].name} 성공!`, 'good');
    } else if (e.type === 'bust') {
      view.log.unshift(`${name(e.player)} — ${SLOT_BY_ID[e.slot].name} 꽝 (합 ${e.sum})`);
    } else if (e.type === 'block') {
      view.log.unshift(`「${SPECIALS[e.special].name}」 ${SLOT_BY_ID[e.slot].name} 칸 봉쇄`);
      toast(`${SPECIALS[e.special].name} ${SPECIALS[e.special].text}`, 'bad');
    } else if (e.type === 'discard') {
      view.log.unshift(`${name(e.player)} — 카드 1장 버림`);
    } else if (e.type === 'reshuffle') {
      view.log.unshift('버린 카드를 섞어 덱을 다시 만들었습니다');
    }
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

  const hit = events.find((e) => ['success', 'bust', 'block'].includes(e.type));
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
    cards: hit.type === 'block' ? [] : [...before, card],
  };
  render();
  setTimeout(after, FLASH_MS);
}

const actions = {
  'set-mode': (el) => { view.setup.mode = el.dataset.mode; },
  'set-difficulty': (el) => { view.setup.sharedTokens = el.dataset.shared === '1'; },
  'toggle-hide': (el) => { view.setup.hideHands = el.checked; },
  'set-count': (el) => {
    const next = view.setup.count + Number(el.dataset.delta);
    view.setup.count = Math.min(RULES.maxPlayers, Math.max(RULES.minPlayers, next));
  },
  start: startGame,
  restart: startGame,
  home: () => {
    const g = view.game;
    const midGame = g && g.phase !== 'over' && view.log.length > 0;
    if (midGame && !view.confirmHome) {
      view.confirmHome = true;
      toast('진행 중인 게임이 사라집니다. 한 번 더 누르면 처음으로 돌아갑니다.');
      setTimeout(() => { view.confirmHome = false; }, 3000);
      return;
    }
    view.confirmHome = false;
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
    act(() => placeCard(g, card.id, el.dataset.slot), { slotId: el.dataset.slot, card });
    return false;
  },
  discard: (el) => {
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
  if (g.mode === 'versus' && ['1', '2', '3'].includes(event.key)) {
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
