// 화면 그리기 전담. 상태를 받아 HTML 문자열을 돌려주기만 하고, 상태는 건드리지 않습니다.

import { SLOTS, SLOT_BY_ID, SPECIALS, KINDS, RULES, MODES } from './constants.js';
import {
  currentPlayer, slotSum, toolCount, legalSlots, previewPlacement, handHasLegalPlay,
} from './engine.js';
import { icon } from './icons.js';
import { HISTORY, VERSION } from './version.js';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PLAYER_HUES = [38, 168, 265, 352, 205, 95];
const TEXT = {
  win: '무사히 자전거를 구출하고 친구와 자전거를 탑니다. 이후 술을 마십니다.',
  lose: '안타깝지만 자전거는 구하지 못했군요. 그래도 술은 마실 수 있죠.',
};

// ───────────────────────── 카드 ─────────────────────────

export function cardHTML(card, { size = 'md', action = '', selected = false, dimmed = false } = {}) {
  const tag = action ? 'button' : 'span';
  const attrs = action ? `type="button" data-action="${action}" data-card="${card.id}" aria-pressed="${selected}"` : '';
  const cls = `card card--${size} card--${card.kind}${selected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`;
  if (card.kind === 'special') {
    const sp = SPECIALS[card.special];
    if (sp.effect === 'unblock') {
      return `<${tag} class="${cls} card--restore" ${attrs} aria-label="특수 카드: ${sp.name}">
      <span class="card__tape">특수</span>
      <span class="card__art">${icon(card.special)}</span>
      <span class="card__name">${sp.name}</span>
    </${tag}>`;
    }
    return `<${tag} class="${cls}" ${attrs} aria-label="특수 카드: ${sp.name}">
      <span class="card__tape">특수</span>
      <span class="card__art">${icon(card.special)}</span>
      <span class="card__name">${sp.name}</span>
    </${tag}>`;
  }
  const kind = KINDS[card.kind];
  return `<${tag} class="${cls}" ${attrs} aria-label="${kind.name} ${card.value}">
    <span class="card__corner">${card.value}</span>
    <span class="card__art">${icon(card.kind)}</span>
    <span class="card__label">${kind.name}<small>${kind.hint}</small></span>
    <span class="card__corner card__corner--br" aria-hidden="true">${card.value}</span>
  </${tag}>`;
}

const cardBack = (size = 'md') => `<span class="card card--${size} card--back" aria-hidden="true">${icon('bike')}</span>`;

// ───────────────────────── 설정 화면 ─────────────────────────

export function renderSetup(view) {
  const s = view.setup;
  const modeCard = (m, art) => `
    <button type="button" class="mode${s.mode === m.id ? ' is-on' : ''}" data-action="set-mode" data-mode="${m.id}" aria-pressed="${s.mode === m.id}">
      <span class="mode__art">${art}</span>
      <span class="mode__name">${m.name}</span>
      <span class="mode__tag">${m.tagline}</span>
    </button>`;
  const online = s.mode === 'versus' && s.online;
  const names = Array.from({ length: online ? 1 : s.count }, (_, i) => `
    <label class="name" style="--hue:${PLAYER_HUES[i]}">
      <span class="name__dot">${i + 1}</span>
      <input type="text" maxlength="8" data-name="${i}" value="${esc(s.names[i] ?? '')}" placeholder="${online ? '내 이름' : `플레이어 ${i + 1}`}" autocomplete="off">
    </label>`).join('');
  const option = s.mode === 'coop' ? `
    <fieldset class="field">
      <legend>난이도</legend>
      <div class="seg">
        <button type="button" class="${!s.sharedTokens ? 'is-on' : ''}" data-action="set-difficulty" data-shared="0" aria-pressed="${!s.sharedTokens}">
          <b>보통</b><small>한 사람이 같은 도구 3회</small></button>
        <button type="button" class="${s.sharedTokens ? 'is-on' : ''}" data-action="set-difficulty" data-shared="1" aria-pressed="${s.sharedTokens}">
          <b>쉬움</b><small>팀이 합쳐서 같은 도구 3회</small></button>
      </div>
    </fieldset>` : `
    <fieldset class="field">
      <legend>플레이 방식</legend>
      <div class="seg">
        <button type="button" class="${!s.online ? 'is-on' : ''}" data-action="set-online" data-online="0" aria-pressed="${!s.online}">
          <b>한 기기에서</b><small>돌려 가며 2~6인</small></button>
        <button type="button" class="${s.online ? 'is-on' : ''}" data-action="set-online" data-online="1" aria-pressed="${Boolean(s.online)}">
          <b>온라인 1:1</b><small>접속한 사람과 무작위 매칭</small></button>
      </div>
      ${online ? '' : `<label class="check">
        <input type="checkbox" data-action="toggle-hide" ${s.hideHands ? 'checked' : ''}>
        <span>차례가 바뀔 때 손패 가리기 <small>한 기기를 돌려 쓸 때 켜 두세요</small></span>
      </label>`}
    </fieldset>`;

  return `
  <main class="setup">
    <header class="hero">
      <p class="hero__kicker">2~6인 · 협력형 / 대립형 카드 게임</p>
      <h1 class="hero__title"><span>Bicycle</span> <em>&amp;</em> <span>Drink</span></h1>
      <p class="hero__lead">자전거 잠금장치의 열쇠를 잃어버렸습니다.<br>경비에게 들키지 않고 잠금장치를 풀어, 자전거를 타고 술을 마시러 가세요!</p>
      <div class="hero__scene" aria-hidden="true">
        <span class="hero__bike">${icon('bike')}</span><span class="hero__lock">${icon('lock')}</span><span class="hero__beer">${icon('beer')}</span>
      </div>
    </header>

    <section class="panel setup__form" aria-label="게임 설정">
      <fieldset class="field">
        <legend>게임 방식</legend>
        <div class="modes">
          ${modeCard(MODES.coop, `${icon('bike')}${icon('guard')}`)}
          ${modeCard(MODES.versus, `${icon('wrench')}${icon('scissors')}`)}
        </div>
      </fieldset>
      ${option}
      <fieldset class="field">
        <legend>특수 카드</legend>
        <div class="seg">
          <button type="button" class="${s.specials !== false ? 'is-on' : ''}" data-action="set-specials" data-specials="1" aria-pressed="${s.specials !== false}">
            <b>사용</b><small>봉쇄·해제 카드 각 1장씩</small></button>
          <button type="button" class="${s.specials === false ? 'is-on' : ''}" data-action="set-specials" data-specials="0" aria-pressed="${s.specials === false}">
            <b>사용 안 함</b><small>숫자 카드만으로 진행</small></button>
        </div>
      </fieldset>
      <fieldset class="field">
        <legend>${online ? '내 이름' : '플레이어'} <span class="stepper" ${online ? 'hidden' : ''}>
          <button type="button" data-action="set-count" data-delta="-1" aria-label="한 명 줄이기" ${s.count <= RULES.minPlayers ? 'disabled' : ''}>−</button>
          <output>${s.count}명</output>
          <button type="button" data-action="set-count" data-delta="1" aria-label="한 명 늘리기" ${s.count >= RULES.maxPlayers ? 'disabled' : ''}>+</button>
        </span></legend>
        <div class="names">${names}</div>
      </fieldset>
      <button type="button" class="btn btn--primary btn--xl" data-action="start">${icon('bike')} ${online ? '상대 찾기' : '게임 시작'}</button>
    </section>

    <footer class="setup__foot">
      <button type="button" class="link" data-action="open-modal" data-modal="rules">${icon('book')} 룰 보기</button>
      <button type="button" class="link" data-action="open-modal" data-modal="history">v${VERSION} · 업데이트 내역</button>
    </footer>
  </main>`;
}

// ───────────────────────── 온라인 대기 화면 ─────────────────────────

export function renderLobby(view) {
  const o = view.online;
  const dead = o.status === 'unavailable' || o.status === 'busy';
  let title = '서버에 연결하는 중…';
  let sub = '잠시만 기다려 주세요.';
  if (o.status === 'unavailable') {
    title = '온라인 서버에 연결할 수 없습니다';
    sub = '서버가 꺼져 있거나 주소가 잘못되었습니다. 한 기기에서 하는 대립형은 그대로 즐길 수 있습니다.';
  } else if (o.status === 'busy') {
    title = '지금은 자리가 없습니다';
    sub = esc(o.message ?? '잠시 뒤에 다시 시도해 주세요.');
  } else if (o.status === 'reconnecting') {
    title = '다시 연결하는 중…';
    sub = '연결이 끊겼습니다. 자동으로 다시 시도합니다.';
  } else if (o.queued) {
    title = '상대를 기다리는 중…';
    sub = `특수 카드 <b>${view.setup.specials === false ? '사용 안 함' : '사용'}</b>으로 고른 사람과 매칭됩니다.<br>이 링크를 친구에게 보내 보세요.`;
  }
  return `
  <main class="lobby">
    <div class="panel lobby__card${dead ? ' is-dead' : ''}" role="status">
      <div class="lobby__art" aria-hidden="true">${icon('bike')}</div>
      <h1 class="lobby__title">${title}</h1>
      <p class="lobby__sub">${sub}</p>
      <div class="lobby__actions">
        ${o.queued && !dead ? `<button type="button" class="btn" data-action="copy-link">링크 복사</button>` : ''}
        ${o.status === 'busy' ? `<button type="button" class="btn btn--primary" data-action="start">다시 시도</button>` : ''}
        <button type="button" class="btn" data-action="cancel-online">${dead ? '돌아가기' : '취소'}</button>
      </div>
    </div>
  </main>`;
}

// ───────────────────────── 게임 화면 ─────────────────────────

/** 지금 놓으려는 카드: 협력형은 뽑은 카드, 대립형은 고른 손패 */
export function activeCard(view) {
  const g = view.game;
  if (g.phase === 'over' || view.flash) return null;
  if (g.mode === 'coop') return g.drawn;
  return currentPlayer(g).hand.find((c) => c.id === view.selected) ?? null;
}

function previewFor(g, card, slotId) {
  const kind = previewPlacement(g, card, slotId);
  if (kind === 'block') return { kind, label: '봉쇄하기' };
  if (kind === 'unblock') return { kind, label: '다시 열기' };
  if (kind === 'bust') return { kind, label: '꽝 · 칸 비움' };
  const def = SLOT_BY_ID[slotId];
  if (kind === 'open') return { kind, label: `${slotSum(g, slotId) + card.value} / ${def.target}` };
  const player = currentPlayer(g);
  const wins = def.group === 'instant' || toolCount(g, slotId, player.id) + 1 >= RULES.toolWins;
  if (wins) return { kind: 'win', label: '승리!' };
  if (g.mode === 'coop' && g.successes + 1 >= RULES.guardLimit) return { kind: 'danger', label: '성공하지만 경비 발각!' };
  return { kind, label: '성공!' };
}

function slotHTML(view, def) {
  const g = view.game;
  const slot = g.slots[def.id];
  const flash = view.flash?.slot === def.id ? view.flash : null;
  const cards = flash ? flash.cards : slot.cards;
  const sum = cards.reduce((t, c) => t + (c.value ?? 0), 0);
  const active = activeCard(view);
  const legal = active ? legalSlots(g, active).includes(def.id) : false;
  const preview = legal ? previewFor(g, active, def.id) : null;
  const blocked = slot.blocked && !(flash && flash.status === 'block');

  const wells = Array.from({ length: RULES.maxCardsPerSlot }, (_, i) =>
    `<span class="well">${cards[i] ? cardHTML(cards[i], { size: 'sm' }) : ''}</span>`).join('');

  let goal;
  if (def.group === 'instant') {
    goal = `<span class="slot__goal">1회 성공하면 바로 승리</span>`;
  } else {
    const count = g.phase === 'over' && g.result.by != null ? toolCount(g, def.id, g.result.by) : toolCount(g, def.id, currentPlayer(g).id);
    const pips = Array.from({ length: RULES.toolWins }, (_, i) => `<i class="${i < count ? 'is-on' : ''}"></i>`).join('');
    goal = `<span class="slot__goal"><span class="pips" aria-label="성공 ${count}회 / ${RULES.toolWins}회">${pips}</span>${g.sharedTokens ? '팀' : esc(currentPlayer(g).name)} ${count}/${RULES.toolWins}</span>`;
  }

  const cls = ['slot', `slot--${def.kind}`];
  if (legal) cls.push('is-legal', `is-preview-${preview.kind}`);
  else if (active) cls.push('is-off');
  if (blocked) cls.push('is-blocked');
  if (flash) cls.push(`is-flash-${flash.status}`);

  const tag = legal ? 'button' : 'div';
  const attrs = legal ? `type="button" data-action="place" data-slot="${def.id}" aria-label="${def.name} 칸에 놓기: ${preview.label}"` : '';
  const pct = Math.min(100, Math.round((sum / def.target) * 100));

  return `<${tag} class="${cls.join(' ')}" ${attrs}>
    <span class="slot__head">
      <span class="slot__icon">${icon(def.id)}</span>
      <span class="slot__title"><b>${def.name}</b><small>${KINDS[def.kind].name} 카드</small></span>
      <span class="slot__target"><small>목표</small>${def.target}</span>
    </span>
    <span class="slot__wells">${wells}${preview ? `<span class="slot__preview">${preview.label}</span>` : ''}</span>
    <span class="slot__meter" aria-hidden="true"><i style="width:${pct}%"></i></span>
    <span class="slot__foot">
      <span class="slot__sum">합 <b>${sum}</b> / ${def.target}</span>
      ${goal}
    </span>
    ${flash ? `<span class="slot__stamp">${{ success: '성공!', bust: '꽝', block: '봉쇄', unblock: '다시 열림!' }[flash.status]}</span>` : ''}
    ${blocked ? `<span class="slot__blocked"><span>${icon(def.id === 'key' ? 'brokenKey' : 'notMine')}${def.id === 'key' ? SPECIALS.brokenKey.name : SPECIALS.notMine.name}</span></span>` : ''}
  </${tag}>`;
}

/** 보드 한쪽의 잠긴 자전거: 지금 판세를 한눈에 보여준다 */
function rackHTML(g) {
  const freed = g.result?.outcome === 'win';
  const best = Math.max(...SLOTS.filter((s) => s.group === 'tool').map((s) =>
    Math.max(...g.players.map((p) => toolCount(g, s.id, p.id)))));
  const facts = g.mode === 'coop'
    ? [['남은 덱', `${g.deck.length}장`], ['총 성공', `${g.successes} / ${RULES.guardLimit}`], ['도구 최고', `${best} / ${RULES.toolWins}`]]
    : [['남은 덱', `${g.deck.length}장`], ['버린 카드', `${g.discard.length}장`], ['도구 최고', `${best} / ${RULES.toolWins}`]];
  return `<div class="rack${freed ? ' is-freed' : ''}">
    <div class="rack__art" aria-hidden="true">${icon('bike')}<span class="rack__lock">${icon('lock')}</span></div>
    <div class="rack__info">
      <p class="rack__state">${freed ? '잠금 해제!' : '잠겨 있음'}</p>
      <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    </div>
  </div>`;
}

function guardHTML(g) {
  const steps = Array.from({ length: RULES.guardLimit }, (_, i) =>
    `<i class="${i < g.successes ? 'is-on' : ''}${i === g.successes - 1 ? ' is-head' : ''}">${i === g.successes - 1 ? icon('guard') : ''}</i>`).join('');
  const left = RULES.guardLimit - g.successes;
  return `<div class="guard${left <= 2 ? ' is-hot' : ''}" role="img" aria-label="경비 접근 ${g.successes} / ${RULES.guardLimit}">
    <span class="guard__label">${icon('guard')}경비</span>
    <span class="guard__track">${steps}</span>
    <span class="guard__bike">${icon('bike')}</span>
    <span class="guard__note">성공 <b>${left}</b>번 더 하면 발각</span>
  </div>`;
}

function playersHTML(g, online) {
  const tag = (i) => {
    if (!online) return '';
    if (i === online.seat) return '<em class="player__tag">나</em>';
    return online.opponentConnected ? '' : '<em class="player__tag player__tag--off">연결 끊김</em>';
  };
  return g.players.map((p, i) => {
    const tokens = SLOTS.filter((s) => p.tokens[s.id] > 0)
      .map((s) => `<span class="token token--${s.kind}" title="${s.name} ${p.tokens[s.id]}회">${icon(s.id)}${p.tokens[s.id] > 1 ? `<b>${p.tokens[s.id]}</b>` : ''}</span>`).join('');
    const on = g.phase !== 'over' && g.turn === i;
    const won = g.result?.outcome === 'win' && (g.result.winner === i || (g.mode === 'coop' && g.result.by === i));
    return `<li class="player${on ? ' is-turn' : ''}${won ? ' is-winner' : ''}" style="--hue:${PLAYER_HUES[i]}">
      <span class="player__dot">${i + 1}</span>
      <span class="player__name">${esc(p.name)}${tag(i)}${on ? '<small>차례</small>' : ''}</span>
      <span class="player__tokens">${tokens || '<small>토큰 없음</small>'}</span>
    </li>`;
  }).join('');
}

/** 막힌 칸의 카드 자동 버리기 스위치 (특수 카드를 쓰는 판에서만 보인다) */
function autoToggleHTML(view) {
  if (!view.game.specials) return '';
  const on = Boolean(view.setup.autoDiscard);
  const anyBlocked = view.game.slots.key.blocked || view.game.slots.code.blocked;
  return `<label class="autotoggle${anyBlocked ? ' is-relevant' : ''}" title="열쇠·비밀번호 칸이 막혀 있을 때 그 칸의 관찰력·기억력 카드를 뽑으면 바로 버리고 넘어갑니다.${view.game.mode === 'versus' ? ' 손패를 채울 때 새로 뽑습니다.' : ''}">
    <input type="checkbox" role="switch" data-action="toggle-autodiscard" ${on ? 'checked' : ''}>
    <span class="autotoggle__track" aria-hidden="true"></span>
    <span class="autotoggle__text">막힌 칸 카드 자동 버리기</span>
  </label>`;
}

function trayHTML(view) {
  // 모든 차례 안내 블록의 끝(오른쪽 아래)에 자동 버리기 스위치를 붙인다
  const toggle = autoToggleHTML(view);
  return trayInner(view).replace(/(<div class="tray__msg">[\s\S]*?)(<\/div>)/, (_, msg, end) => msg + toggle + end);
}

function trayInner(view) {
  const g = view.game;
  const p = currentPlayer(g);
  const who = `<b class="who" style="--hue:${PLAYER_HUES[p.id]}">${esc(p.name)}</b>`;
  const deck = (asButton) => {
    const inner = `<span class="deck__stack">${cardBack('md')}${cardBack('md')}${cardBack('md')}</span><span class="deck__count">${g.deck.length}장</span>`;
    return asButton
      ? `<button type="button" class="deck is-ready" data-action="draw" aria-label="덱에서 카드 뽑기, ${g.deck.length}장 남음">${inner}<span class="deck__cta">뽑기</span></button>`
      : `<span class="deck">${inner}</span>`;
  };

  if (g.mode === 'coop') {
    const dawn = `<span class="dawn">${icon('sun')}덱이 다 떨어지면 날이 밝습니다</span>`;
    if (g.phase === 'draw' && !view.flash) {
      return `<div class="tray__msg"><p>${who} 차례</p><p class="tray__hint">덱을 눌러 카드를 한 장 뽑으세요.</p>${dawn}</div>
        <div class="tray__cards">${deck(true)}</div>`;
    }
    const card = g.drawn;
    const stuck = card && legalSlots(g, card).length === 0;
    return `<div class="tray__msg"><p>${who} 차례</p>
        <p class="tray__hint">${!card ? '&nbsp;' : stuck ? '이 카드를 놓을 칸이 막혔습니다.' : '빛나는 칸 중 하나를 골라 카드를 놓으세요.'}</p>
        ${stuck ? `<button type="button" class="btn" data-action="discard" data-card="${card.id}">${icon('trash')} 버리기</button>` : dawn}</div>
      <div class="tray__cards">${deck(false)}${card ? `<span class="drawn">${cardHTML(card, { size: 'lg' })}</span>` : ''}</div>`;
  }

  if (view.online) {
    const o = view.online;
    const me = g.players[o.seat];
    const mine = g.turn === o.seat;
    const timer = '<span class="timer" data-timer></span>';
    const title = `<p>${mine ? '<b class="who" style="--hue:' + PLAYER_HUES[me.id] + '">내</b> 차례' : `${who} 차례`} ${timer}</p>`;
    if (o.status === 'reconnecting' || !mine || view.flash || o.pending) {
      const note = o.status === 'reconnecting' ? '연결이 끊겼습니다. 다시 연결하는 중…'
        : mine ? '&nbsp;' : o.opponentConnected ? '상대가 카드를 고르는 중입니다.' : '상대의 연결이 끊겼습니다. 돌아오기를 기다리는 중…';
      return `<div class="tray__msg">${title}<p class="tray__hint">${note}</p></div>
        <div class="tray__cards">${deck(false)}<span class="hand is-waiting">${me.hand.map((c) => cardHTML(c, { size: 'lg' })).join('')}</span></div>`;
    }
  }
  if (view.flash || view.cover) {
    // 연출 중이거나 기기를 넘기는 중에는 다음 사람의 손패를 보여주지 않는다
    const backs = p.hand.map(() => `<span class="card card--lg card--back" aria-hidden="true">${icon('bike')}</span>`).join('');
    return `<div class="tray__msg"><p>${who} 차례</p><p class="tray__hint">&nbsp;</p></div>
      <div class="tray__cards">${deck(false)}<span class="hand">${backs}</span></div>`;
  }
  const stuck = !handHasLegalPlay(g);
  const selected = p.hand.find((c) => c.id === view.selected);
  const hand = p.hand.map((c) => {
    const playable = legalSlots(g, c).length > 0;
    return cardHTML(c, { size: 'lg', action: 'select-card', selected: c.id === view.selected, dimmed: !stuck && !playable });
  }).join('');
  let hint = '낼 카드를 고르세요.';
  if (stuck) hint = selected ? '이 카드를 버립니다.' : '놓을 수 있는 카드가 없습니다. 버릴 카드를 고르세요.';
  else if (selected) hint = legalSlots(g, selected).length ? '빛나는 칸 중 하나를 골라 카드를 놓으세요.' : '이 카드는 놓을 칸이 막혔습니다. 다른 카드를 고르세요.';
  const turnLabel = view.online
    ? `<b class="who" style="--hue:${PLAYER_HUES[p.id]}">내</b> 차례 <span class="timer" data-timer></span>` : `${who} 차례`;
  return `<div class="tray__msg"><p>${turnLabel}</p><p class="tray__hint">${hint}</p>
      ${stuck && selected ? `<button type="button" class="btn" data-action="discard" data-card="${selected.id}">${icon('trash')} 버리기</button>` : ''}</div>
    <div class="tray__cards">${deck(false)}<span class="hand">${hand}</span></div>`;
}

export function renderGame(view) {
  const g = view.game;
  const mode = MODES[g.mode];
  const log = view.log.slice(0, 6).map((l, i) => `<li class="${i === 0 ? 'is-new' : ''}">${l}</li>`).join('');
  return `
  <div class="game game--${g.mode}">
    <header class="bar">
      <span class="bar__brand">${icon('bike')}<b>Bicycle &amp; Drink</b></span>
      <span class="bar__mode">${mode.name}${g.mode === 'coop' ? ` · ${g.sharedTokens ? '쉬움' : '보통'}` : ''}${view.online ? ' · 온라인' : ''}${g.specials ? '' : ' · 특수 카드 없음'} · ${g.round}라운드</span>
      <span class="bar__actions">
        <button type="button" class="iconbtn" data-action="open-modal" data-modal="rules" aria-label="룰 보기">${icon('book')}<span>룰</span></button>
        <button type="button" class="iconbtn" data-action="home" aria-label="${view.online ? '게임 나가기' : '처음 화면으로'}">${icon(view.online ? 'close' : 'restart')}<span>${view.online ? '나가기' : '새 게임'}</span></button>
      </span>
    </header>

    ${g.mode === 'coop' ? guardHTML(g) : ''}

    <div class="table">
      <section class="board" aria-label="잠금장치 제거 방법">
        <h2 class="board__label"><span>도구로 자른다</span><small>같은 도구로 3회 성공</small></h2>
        <div class="board__tools">${SLOTS.filter((s) => s.group === 'tool').map((s) => slotHTML(view, s)).join('')}</div>
        <h2 class="board__label"><span>머리를 쓴다</span><small>1회 성공하면 승리${g.specials ? ' · 특수 카드에 막혔다가 다시 열릴 수 있음' : ''}</small></h2>
        <div class="board__instant">${SLOTS.filter((s) => s.group === 'instant').map((s) => slotHTML(view, s)).join('')}${rackHTML(g)}</div>
      </section>

      <aside class="side">
        <section class="panel">
          <h2 class="panel__title">플레이어</h2>
          <ol class="players">${playersHTML(g, view.online)}</ol>
        </section>
        <section class="panel panel--log">
          <h2 class="panel__title">기록</h2>
          <ol class="log">${log || '<li class="log__empty">아직 조용한 밤입니다.</li>'}</ol>
        </section>
      </aside>
    </div>

    <footer class="tray" aria-label="내 차례">${g.phase === 'over' ? '' : trayHTML(view)}</footer>
  </div>`;
}

// ───────────────────────── 오버레이 ─────────────────────────

function resultHTML(view) {
  const g = view.game;
  const r = g.result;
  const o = view.online;
  // 온라인에서는 내 입장에서 승패를 보여준다
  const win = r.outcome === 'win' && (!o || r.winner === o.seat);
  const by = r.by != null ? g.players[r.by] : null;
  let title, sub;
  if (r.reason === 'forfeit') {
    const iWon = !o || r.winner === o.seat;
    title = iWon ? '승리!' : '기권패';
    sub = {
      left: iWon ? '상대가 게임을 나갔습니다.' : '게임을 나갔습니다.',
      disconnected: iWon ? '상대의 연결이 끊겨 돌아오지 않았습니다.' : '연결이 끊긴 동안 게임이 끝났습니다.',
      timeout: iWon ? '상대가 제한 시간 안에 두지 않았습니다.' : '제한 시간 안에 두지 않아 기권 처리되었습니다.',
    }[r.why] ?? '';
  } else if (o && r.outcome === 'win') {
    const how = { key: '열쇠를 찾아냈습니다', code: '비밀번호를 기억해냈습니다', tool: `${SLOT_BY_ID[r.slot].name}(으)로 잠금장치를 끊었습니다` }[r.reason];
    title = win ? '승리!' : '패배…';
    sub = `${esc(by.name)} — ${how}.`;
  } else if (win) {
    const how = { key: '열쇠를 찾아냈습니다', code: '비밀번호를 기억해냈습니다', tool: `${SLOT_BY_ID[r.slot].name}(으)로 잠금장치를 끊었습니다` }[r.reason];
    title = g.mode === 'versus' ? `${esc(by.name)} 승리!` : '구출 성공!';
    sub = `${esc(by.name)} — ${how}.`;
  } else if (r.reason === 'guard') {
    title = '경비에게 걸렸다!';
    sub = `소란을 ${RULES.guardLimit}번이나 피웠는데도 잠금장치를 풀지 못했습니다.`;
  } else if (r.reason === 'dawn') {
    title = '날이 밝아버렸다';
    sub = '카드를 다 쓸 때까지 잠금장치를 풀지 못해 경비에게 들켰습니다.';
  } else {
    title = '아무도 풀지 못했다';
    sub = '카드가 모두 떨어졌습니다.';
  }
  const tally = g.players.map((p, i) => {
    const n = SLOTS.reduce((t, s) => t + p.tokens[s.id], 0);
    return `<li style="--hue:${PLAYER_HUES[i]}"><span class="player__dot">${i + 1}</span>${esc(p.name)}<b>토큰 ${n}</b></li>`;
  }).join('');
  return `<div class="overlay overlay--result ${win ? 'is-win' : 'is-lose'}" role="dialog" aria-modal="true" aria-labelledby="result-title">
    <div class="result">
      <div class="result__art" aria-hidden="true">${win ? `${icon('bike')}${icon('beer')}` : `${icon('guard')}${icon('beer')}`}</div>
      <p class="result__kicker">${win ? '성공' : '실패'}</p>
      <h2 id="result-title" class="result__title">${title}</h2>
      <p class="result__sub">${sub}</p>
      <p class="result__story">${win ? TEXT.win : TEXT.lose}</p>
      ${win && g.mode === 'versus' && !o ? `<p class="result__aside">나머지 분들은… ${TEXT.lose.split('. ')[1]}</p>` : ''}
      <ul class="result__tally">${tally}</ul>
      <div class="result__actions">
        <button type="button" class="btn btn--primary" data-action="restart" data-autofocus>${icon('restart')} ${o ? '다른 상대 찾기' : '한 판 더'}</button>
        <button type="button" class="btn" data-action="home">${o ? '그만하기' : '설정으로'}</button>
      </div>
    </div>
  </div>`;
}

function coverHTML(view) {
  const p = currentPlayer(view.game);
  return `<div class="overlay overlay--cover" role="dialog" aria-modal="true" aria-labelledby="cover-title">
    <div class="cover" style="--hue:${PLAYER_HUES[p.id]}">
      <p class="cover__kicker">기기를 넘겨 주세요</p>
      <h2 id="cover-title" class="cover__title"><span class="player__dot">${p.id + 1}</span>${esc(p.name)}</h2>
      <p class="cover__sub">다른 사람은 화면을 보지 마세요.</p>
      <button type="button" class="btn btn--primary btn--xl" data-action="reveal" data-autofocus>손패 보기</button>
    </div>
  </div>`;
}

const RULES_HTML = `
  <h3>목표</h3>
  <p>경비에게 들키기 전에 자전거 잠금장치를 풉니다. 푸는 방법은 세 가지입니다.</p>
  <table class="rules__table">
    <thead><tr><th>방법</th><th>칸 (목표 숫자)</th><th>쓰는 카드</th><th>승리 조건</th></tr></thead>
    <tbody>
      <tr><td>도구를 쓴다</td><td>뺀치 15 · 가위 14 · 절단기 10 · 톱 12</td><td>힘</td><td>같은 도구로 3회 성공</td></tr>
      <tr><td>열쇠를 찾는다</td><td>열쇠 11</td><td>관찰력</td><td>1회 성공</td></tr>
      <tr><td>비밀번호를 기억한다</td><td>비밀번호 11</td><td>기억력</td><td>1회 성공</td></tr>
    </tbody>
  </table>
  <h3>카드 놓기</h3>
  <ul>
    <li>카드에는 1~5의 숫자가 있고, 종류가 맞는 칸에만 놓을 수 있습니다.</li>
    <li>칸에 놓인 카드의 합이 <b>목표 숫자와 정확히 같으면</b> 1회 성공. 성공한 사람이 그 칸의 토큰을 가져가고 칸은 비웁니다.</li>
    <li>한 칸에는 최대 3장. 3장을 채우고도 못 맞추거나 합이 목표를 넘으면 그 칸의 카드는 모두 버립니다(꽝).</li>
  </ul>
  <h3>협력형</h3>
  <ul>
    <li>돌아가며 덱에서 1장을 뽑아 바로 칸에 놓습니다.</li>
    <li>성공할 때마다 경비가 한 칸씩 다가옵니다. 승리하지 못한 채 <b>총 6회 성공</b>하면 경비에게 걸려 패배합니다.</li>
    <li>덱은 한 바퀴뿐입니다. 다 쓰도록 못 풀어도 패배합니다.</li>
    <li>특수 카드는 뽑는 즉시 발동합니다.</li>
    <li>난이도 <b>보통</b>은 한 사람이 같은 도구로 3회, <b>쉬움</b>은 팀이 합쳐서 3회 성공하면 됩니다.</li>
  </ul>
  <h3>대립형</h3>
  <ul>
    <li>각자 3장씩 받습니다. 자기 차례에 1장을 놓고 1장을 다시 뽑습니다.</li>
    <li>칸은 모두가 함께 씁니다. 남이 깔아 둔 카드에 얹어 성공해도 토큰은 마지막에 놓은 사람 것입니다.</li>
    <li>특수 카드는 열쇠/비밀번호 칸에 놓아서 씁니다. 봉쇄 카드는 열린 칸에, 해제 카드는 막힌 칸에만 놓을 수 있습니다.</li>
    <li>놓을 수 있는 카드가 한 장도 없을 때만 1장을 버리고 새로 뽑습니다.</li>
    <li>먼저 승리 조건을 채운 사람이 자전거를 탑니다.</li>
  </ul>
  <h3>특수 카드</h3>
  <p>한 판에 종류별로 1장씩, 모두 4장입니다. 게임을 시작할 때 아예 빼고 할 수도 있습니다.</p>
  <ul>
    <li><b>열쇠가 망가졌다!</b> — 열쇠 칸을 막습니다.</li>
    <li><b>내가 잠근 게 아니야!</b> — 비밀번호 칸을 막습니다.</li>
    <li><b>사실 안 망가졌다!</b> — 「열쇠가 망가졌다!」 뒤에 나오면 열쇠 칸이 다시 열립니다. 먼저 나오면 아무 일도 없습니다.</li>
    <li><b>기억이 날랑말랑?</b> — 「내가 잠근 게 아니야!」 뒤에 나오면 비밀번호 칸이 다시 열립니다. 먼저 나오면 아무 일도 없습니다.</li>
  </ul>
  <p>칸이 막혀 있는 동안 그 칸의 카드를 뽑으면 직접 버려야 합니다. 게임 화면 아래의 <b>막힌 칸 카드 자동 버리기</b>를 켜면 알아서 버려 줍니다.</p>
  <h3>게임이 끝나면</h3>
  <ul>
    <li><b>성공</b> — ${TEXT.win}</li>
    <li><b>실패</b> — ${TEXT.lose}</li>
  </ul>`;

function modalHTML(kind) {
  const title = kind === 'rules' ? '룰' : '업데이트 내역';
  const body = kind === 'rules' ? RULES_HTML : HISTORY.map((h, i) => `
    <article class="release">
      <h3><span class="release__ver">v${h.version}</span>${esc(h.title)}${i === 0 ? '<span class="release__now">현재</span>' : ''}<time datetime="${h.date}">${h.date}</time></h3>
      <ul>${h.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    </article>`).join('');
  return `<div class="overlay overlay--modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" data-action="close-modal" data-backdrop>
    <div class="modal">
      <header class="modal__head"><h2 id="modal-title">${title}</h2>
        <button type="button" class="iconbtn" data-action="close-modal" aria-label="닫기" data-autofocus>${icon('close')}</button></header>
      <div class="modal__body ${kind === 'rules' ? 'rules' : 'releases'}">${body}</div>
    </div>
  </div>`;
}

export function renderOverlay(view) {
  if (view.modal) return modalHTML(view.modal);
  if (view.screen !== 'game' || view.flash) return '';
  if (view.game.phase === 'over') return resultHTML(view);
  if (view.cover) return coverHTML(view);
  return '';
}
