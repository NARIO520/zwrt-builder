/**
 * 斗地主状态机（T04.4 / T04.6）。
 *
 * 阶段：`Idle → Dealing → Bidding → RevealBottom → Doubling → Playing → Settle → RoundOver`
 *
 * 几条硬规则：
 * - 非法动作**不抛异常**：返回原 state（同一引用）+ 一条 `rejected` 事件。
 * - 叫分制 0/1/2/3，**3 分立即定地主**；全员不叫 → 重发；
 *   连续全员不叫**达到 `maxRedeal`(3) 次**时，**当场强制首位叫 1 分**（GDD A-F3，不是第 4 次）。
 * - 加倍阶段三家独立选择、互相不可见；`DOUBLE_TIMEOUT` 兜底为不加倍（`×1`）。
 * - `enableDoubling=false` → `RevealBottom` 直接进 `Playing`，**不进 Doubling 态**。
 * - 连续两家 `PASS` → 清空 `lastPlay`，回到最后出牌者自由出牌。
 * - 步数护栏：超限抛 `InvariantError`（宁可崩，也不要静默死循环）。
 *
 * 本文件零 DOM、零 `Math.random`、零 `Date.now`、纯函数 reducer。
 */

import { InvariantError, assertLegal } from '../core/assert';
import type { DoudizhuConfig } from '../game/config';
import { DOUDIZHU_DEFAULT } from '../game/config';
import { deal, sortCards } from './cards';
import { canBeat, findBeats, identifyPattern } from './rules';
import { calcSettle, springMultiplier, springTypeOf } from './score';
import {
  DD_ALL_SEATS,
  DOUBLE_CHOICES,
  MAX_STEPS_PER_ROUND,
  createDdState,
  farmersOf,
  nextSeat,
  seatLabel,
} from './types';
import type {
  DdAction,
  DdEvent,
  DdPhase,
  DdSeat,
  DdState,
  DdTableView,
  DoubleChoice,
  DoublingState,
  PlayRecord,
} from './types';

/** reduce 返回值。 */
export interface DdReduceResult {
  state: DdState;
  events: DdEvent[];
}

/** 校验结果。 */
export interface DdValidateResult {
  ok: boolean;
  reason: string;
}

const OK: DdValidateResult = { ok: true, reason: '' };

function fail(reason: string): DdValidateResult {
  return { ok: false, reason };
}

// ---------------------------------------------------------------------------
// 深拷贝（reducer 绝不修改入参）
// ---------------------------------------------------------------------------

function cloneDoubling(doubling: DoublingState): DoublingState {
  return {
    order: doubling.order.slice(),
    received: { ...doubling.received },
    revealed: doubling.revealed,
  };
}

function cloneState(state: DdState): DdState {
  return {
    ...state,
    config: { ...state.config },
    hands: state.hands.map((hand) => hand.slice()),
    bottom: state.bottom.slice(),
    bidding: { ...state.bidding },
    doubling: cloneDoubling(state.doubling),
    playCounts: [state.playCounts[0], state.playCounts[1], state.playCounts[2]],
    roundDelta: [state.roundDelta[0], state.roundDelta[1], state.roundDelta[2]],
    settleItems: state.settleItems.map((item) => ({ ...item })),
    matchScores: state.matchScores.map((row) => row.slice()),
    lastPlay: state.lastPlay
      ? {
          seat: state.lastPlay.seat,
          pattern: { ...state.lastPlay.pattern },
          cards: state.lastPlay.cards.slice(),
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

/** 某座位当前生效的加倍倍率（未选择视为 ×1）。 */
export function multiplierOf(state: DdState, seat: DdSeat): DoubleChoice {
  return state.doubling.received[seat] ?? 1;
}

/** 某座位手牌（拷贝）。 */
export function handOf(state: DdState, seat: DdSeat): number[] {
  return (state.hands[seat] ?? []).slice();
}

/** 炸弹 + 王炸总数（倍数指数用）。 */
export function bombTotal(state: DdState): number {
  return state.bombCount + state.rocketCount;
}

/** 从手牌里移除一组牌（牌 id 唯一，逐个删即可）。 */
function removeCards(hand: number[], cards: readonly number[]): void {
  for (const card of cards) {
    const index = hand.indexOf(card);
    assertLegal(index >= 0, `手牌里没有这张牌：${card}（校验应已拦截）`);
    hand.splice(index, 1);
  }
}

/** 开局发牌（`isRedeal` 时不递增局号、不清零 `redealCount`）。 */
function startRound(draft: DdState, seed: number, events: DdEvent[], isRedeal: boolean): void {
  const dealt = deal(seed);
  draft.phase = 'Dealing';
  draft.hands = dealt.hands.map((hand) => hand.slice());
  draft.bottom = dealt.bottom.slice();
  draft.bottomRevealed = false;
  draft.rngState = dealt.rngState;
  draft.landlord = null;
  draft.callScore = 0;
  draft.bidding = {
    turn: dealt.firstSeat,
    highest: 0,
    highestSeat: null,
    acted: 0,
    firstSeat: dealt.firstSeat,
  };
  draft.doubling = { order: [0, 1, 2], received: {}, revealed: false };
  draft.turn = dealt.firstSeat;
  draft.leadMode = 'LEAD';
  draft.lastPlay = null;
  draft.lastPlaySeat = null;
  draft.passCount = 0;
  draft.playCounts = [0, 0, 0];
  draft.bombCount = 0;
  draft.rocketCount = 0;
  draft.springType = 'none';
  draft.roundDelta = [0, 0, 0];
  draft.settleItems = [];
  draft.winnerSeat = null;
  if (!isRedeal) {
    draft.matchRound += 1;
    draft.redealCount = 0;
    // 步数护栏按「局」计，新一局必须归零。
    // 重发牌（isRedeal=true）刻意不归零：否则「无人叫地主 → 反复重发」
    // 可以无限绕过 MAX_STEPS_PER_ROUND 护栏。
    // 曾经的 bug：漏了这一行，护栏变成整个会话的总预算，
    // 一场 8 局打到第 5 场就会在 Playing 抛 InvariantError（约第 39 局）。
    draft.stepCount = 0;
  }
  draft.phase = isRedeal ? 'Dealing' : 'Bidding';
  events.push({ type: 'dealt', rev: draft.rev, firstSeat: dealt.firstSeat });
}

/** 定地主：进入 `RevealBottom`（底牌此时**还没**并入地主手牌）。 */
function decideLandlord(draft: DdState, events: DdEvent[], seat: DdSeat, callScore: 1 | 2 | 3): void {
  draft.landlord = seat;
  draft.callScore = callScore;
  draft.phase = 'RevealBottom';
  draft.turn = seat;
  events.push({ type: 'landlordDecided', rev: draft.rev, seat, callScore });
}

/** 开始出牌阶段。 */
function beginPlaying(draft: DdState): void {
  const landlord = draft.landlord;
  assertLegal(landlord !== null, '进入出牌阶段时地主为空');
  draft.phase = 'Playing';
  draft.turn = landlord;
  draft.leadMode = 'LEAD';
  draft.lastPlay = null;
  draft.lastPlaySeat = null;
  draft.passCount = 0;
}

/** 结算本局。 */
function settleRound(draft: DdState, events: DdEvent[]): void {
  const landlord = draft.landlord;
  assertLegal(landlord !== null, '结算时地主为空');
  const farmers = farmersOf(landlord);
  const landlordWin = draft.winnerSeat === landlord;
  const springInput = {
    landlordWin,
    landlordPlayCount: draft.playCounts[landlord],
    farmerPlayCounts: [draft.playCounts[farmers[0]], draft.playCounts[farmers[1]]] as [
      number,
      number,
    ],
    enableSpring: draft.config.enableSpring,
  };
  draft.springType = springTypeOf(springInput);
  const springMult = springMultiplier(springInput);
  const mult: [number, number, number] = [
    multiplierOf(draft, 0),
    multiplierOf(draft, 1),
    multiplierOf(draft, 2),
  ];
  const settled = calcSettle({
    landlord,
    landlordWin,
    callScore: draft.callScore === 0 ? 1 : draft.callScore,
    mult,
    bombCount: draft.bombCount,
    rocketCount: draft.rocketCount,
    springMult,
    baseScore: draft.config.baseScore,
    capMultiplier: draft.config.capMultiplier,
  });
  draft.roundDelta = [settled.delta[0], settled.delta[1], settled.delta[2]];
  draft.settleItems = settled.items.map((item) => ({ ...item }));
  draft.matchScores = [...draft.matchScores, settled.delta.slice()];
  draft.phase = 'Settle';
  draft.lastPlay = null;
  draft.leadMode = 'LEAD';
  draft.passCount = 0;
  events.push({
    type: 'roundSettled',
    rev: draft.rev,
    landlord,
    landlordWin,
    delta: [settled.delta[0], settled.delta[1], settled.delta[2]],
    mult,
  });
}

// ---------------------------------------------------------------------------
// 动作校验
// ---------------------------------------------------------------------------

/**
 * 动作合法性校验（引擎内部与 UI 预判共用）。
 *
 * @param state 当前状态
 * @param action 待校验动作
 */
export function validateAction(state: DdState, action: DdAction): DdValidateResult {
  switch (action.type) {
    case 'START_MATCH':
    case 'BACK_TO_IDLE':
      return OK;
    case 'BID': {
      if (state.phase !== 'Bidding' && state.phase !== 'Dealing') {
        return fail('当前不是叫分阶段');
      }
      if (state.bidding.turn !== action.seat) {
        return fail(`现在不该 ${seatLabel(action.seat)} 叫分`);
      }
      if (action.score === 0) {
        return OK;
      }
      if (action.score < 1 || action.score > 3) {
        return fail(`叫分必须是 0/1/2/3，收到 ${action.score}`);
      }
      if (action.score <= state.bidding.highest) {
        return fail(`叫分必须高于当前最高分 ${state.bidding.highest}`);
      }
      return OK;
    }
    case 'REVEAL_BOTTOM': {
      if (state.phase !== 'RevealBottom') {
        return fail('当前不是亮底牌阶段');
      }
      if (state.landlord === null) {
        return fail('还没有地主，无法亮底牌');
      }
      if (action.seat !== state.landlord) {
        return fail(`只有地主能亮底牌，${seatLabel(action.seat)} 不是地主`);
      }
      return OK;
    }
    case 'DOUBLE': {
      if (state.phase !== 'Doubling') {
        return fail('当前不是加倍阶段');
      }
      if (!state.doubling.order.includes(action.seat)) {
        return fail(`${seatLabel(action.seat)} 不在加倍顺序里`);
      }
      if (state.doubling.received[action.seat] !== undefined) {
        return fail(`${seatLabel(action.seat)} 已经选过加倍`);
      }
      if (!DOUBLE_CHOICES.includes(action.choice)) {
        return fail(`加倍只能是 1/2/4，收到 ${action.choice}`);
      }
      return OK;
    }
    case 'DOUBLE_TIMEOUT': {
      if (state.phase !== 'Doubling') {
        return fail('当前不是加倍阶段');
      }
      if (action.seat !== undefined && state.doubling.received[action.seat] !== undefined) {
        return fail(`${seatLabel(action.seat)} 已经选过加倍，超时兜底无效`);
      }
      return OK;
    }
    case 'PLAY': {
      if (state.phase !== 'Playing') {
        return fail('当前不是出牌阶段');
      }
      if (state.turn !== action.seat) {
        return fail(`现在不该 ${seatLabel(action.seat)} 出牌`);
      }
      if (action.cards.length === 0) {
        return fail('必须至少出一张牌');
      }
      if (new Set(action.cards).size !== action.cards.length) {
        return fail('同一张牌不能出两次');
      }
      const hand = state.hands[action.seat] ?? [];
      for (const card of action.cards) {
        if (!hand.includes(card)) {
          return fail(`${seatLabel(action.seat)} 手里没有这张牌：${card}`);
        }
      }
      const pattern = identifyPattern(action.cards);
      if (!pattern) {
        return fail('牌型不合法');
      }
      const prev = state.leadMode === 'LEAD' ? null : (state.lastPlay?.pattern ?? null);
      if (!canBeat(pattern, prev)) {
        return fail(prev ? `压不过上家的 ${prev.type}` : '自由出牌却无法识别牌型');
      }
      return OK;
    }
    case 'PASS': {
      if (state.phase !== 'Playing') {
        return fail('当前不是出牌阶段');
      }
      if (state.turn !== action.seat) {
        return fail(`现在不该 ${seatLabel(action.seat)} 过牌`);
      }
      if (state.leadMode === 'LEAD') {
        return fail('自由出牌时不能过牌');
      }
      return OK;
    }
    case 'SETTLE_DONE':
      return state.phase === 'Settle' ? OK : fail('当前不是结算阶段');
    case 'NEXT_ROUND':
      return state.phase === 'RoundOver' ? OK : fail('当前不是局间，无法开新局');
    default:
      return fail('未知动作');
  }
}

// ---------------------------------------------------------------------------
// 合法动作枚举（AI / UI 共用）
// ---------------------------------------------------------------------------

/**
 * 某座位此刻的合法动作列表。
 *
 * @param state 当前状态
 * @param seat 座位
 */
export function legalActions(state: DdState, seat: DdSeat): DdAction[] {
  const actions: DdAction[] = [];

  switch (state.phase) {
    case 'Bidding':
    case 'Dealing': {
      if (state.bidding.turn !== seat) {
        return actions;
      }
      actions.push({ type: 'BID', seat, score: 0 });
      for (const score of [1, 2, 3] as const) {
        if (score > state.bidding.highest) {
          actions.push({ type: 'BID', seat, score });
        }
      }
      return actions;
    }
    case 'RevealBottom': {
      if (state.landlord === seat) {
        actions.push({ type: 'REVEAL_BOTTOM', seat });
      }
      return actions;
    }
    case 'Doubling': {
      if (state.doubling.order.includes(seat) && state.doubling.received[seat] === undefined) {
        for (const choice of DOUBLE_CHOICES) {
          actions.push({ type: 'DOUBLE', seat, choice });
        }
      }
      return actions;
    }
    case 'Playing': {
      if (state.turn !== seat) {
        return actions;
      }
      const prev = state.leadMode === 'LEAD' ? null : (state.lastPlay?.pattern ?? null);
      for (const cards of findBeats(state.hands[seat] ?? [], prev)) {
        actions.push({ type: 'PLAY', seat, cards });
      }
      if (state.leadMode === 'FOLLOW') {
        actions.push({ type: 'PASS', seat });
      }
      return actions;
    }
    case 'Settle': {
      actions.push({ type: 'SETTLE_DONE', seat: state.winnerSeat ?? seat });
      return actions;
    }
    case 'RoundOver': {
      actions.push({ type: 'NEXT_ROUND' });
      return actions;
    }
    default:
      return actions;
  }
}

// ---------------------------------------------------------------------------
// reducer
// ---------------------------------------------------------------------------

/**
 * 斗地主 reducer（唯一状态迁移入口）。
 *
 * @param state 当前状态（不会被修改）
 * @param action 动作
 */
export function ddReducer(state: DdState, action: DdAction): DdReduceResult {
  const check = validateAction(state, action);
  if (!check.ok) {
    return { state, events: [{ type: 'rejected', rev: state.rev, reason: check.reason }] };
  }

  const draft = cloneState(state);
  draft.rev += 1;
  draft.stepCount += 1;
  if (draft.stepCount > MAX_STEPS_PER_ROUND) {
    throw new InvariantError(
      `单局步数超过护栏 ${MAX_STEPS_PER_ROUND}（第 ${draft.matchRound} 局，phase=${draft.phase}）——疑似死循环`,
    );
  }
  const events: DdEvent[] = [];

  switch (action.type) {
    case 'START_MATCH': {
      const config: DoudizhuConfig = action.config ?? state.config ?? DOUDIZHU_DEFAULT;
      const fresh: DdState = { ...createDdState(config), rev: draft.rev, stepCount: draft.stepCount };
      startRound(fresh, action.seed, events, false);
      return { state: fresh, events };
    }
    case 'NEXT_ROUND': {
      startRound(draft, draft.rngState, events, false);
      return { state: draft, events };
    }
    case 'BACK_TO_IDLE': {
      draft.phase = 'Idle';
      return { state: draft, events };
    }
    case 'BID': {
      if (draft.phase === 'Dealing') {
        // 重发后的第一次叫分顺带把阶段推进到 Bidding（Dealing 只是一个可观测的中间态）
        draft.phase = 'Bidding';
      }
      draft.bidding.acted += 1;
      events.push({ type: 'bid', rev: draft.rev, seat: action.seat, score: action.score });

      if (action.score === 3) {
        decideLandlord(draft, events, action.seat, 3);
        return { state: draft, events };
      }
      if (action.score > draft.bidding.highest) {
        draft.bidding.highest = action.score;
        draft.bidding.highestSeat = action.seat;
      }
      if (draft.bidding.acted >= 3) {
        resolveBidding(draft, events);
        return { state: draft, events };
      }
      draft.bidding.turn = nextSeat(action.seat);
      return { state: draft, events };
    }
    case 'REVEAL_BOTTOM': {
      const landlord = draft.landlord;
      assertLegal(landlord !== null, '亮底牌时地主为空（校验应已拦截）');
      draft.hands[landlord] = sortCards([...draft.hands[landlord], ...draft.bottom]);
      draft.bottomRevealed = true;
      events.push({
        type: 'bottomRevealed',
        rev: draft.rev,
        seat: landlord,
        bottom: draft.bottom.slice(),
      });
      const farmers = farmersOf(landlord);
      draft.doubling = {
        order: [landlord, ...farmers],
        received: {},
        revealed: !draft.config.enableDoubling,
      };
      if (draft.config.enableDoubling) {
        draft.phase = 'Doubling';
        draft.turn = landlord;
      } else {
        beginPlaying(draft);
      }
      return { state: draft, events };
    }
    case 'DOUBLE': {
      draft.doubling.received[action.seat] = action.choice;
      events.push({ type: 'doubleReceived', rev: draft.rev, seat: action.seat });
      finishDoublingIfReady(draft, events);
      return { state: draft, events };
    }
    case 'DOUBLE_TIMEOUT': {
      // 超时兜底：视为「不加倍」（×1）
      const targets = action.seat === undefined ? draft.doubling.order : [action.seat];
      for (const seat of targets) {
        if (draft.doubling.received[seat] === undefined) {
          draft.doubling.received[seat] = 1;
          events.push({ type: 'doubleReceived', rev: draft.rev, seat });
        }
      }
      finishDoublingIfReady(draft, events);
      return { state: draft, events };
    }
    case 'PLAY': {
      const seat = action.seat;
      const pattern = identifyPattern(action.cards);
      assertLegal(pattern !== null, '出牌牌型为空（校验应已拦截）');
      const cards = sortCards(action.cards);
      removeCards(draft.hands[seat], action.cards);
      draft.playCounts[seat] += 1;
      if (pattern.type === 'BOMB') {
        draft.bombCount += 1;
      }
      if (pattern.type === 'ROCKET') {
        draft.rocketCount += 1;
      }
      const record: PlayRecord = { seat, pattern, cards };
      draft.lastPlay = record;
      draft.lastPlaySeat = seat;
      draft.passCount = 0;
      draft.leadMode = 'FOLLOW';
      events.push({
        type: 'played',
        rev: draft.rev,
        seat,
        pattern: pattern.type,
        cards: cards.slice(),
      });

      if (draft.hands[seat].length === 0) {
        draft.winnerSeat = seat;
        settleRound(draft, events);
        return { state: draft, events };
      }
      draft.turn = nextSeat(seat);
      return { state: draft, events };
    }
    case 'PASS': {
      draft.passCount += 1;
      events.push({ type: 'passed', rev: draft.rev, seat: action.seat });
      if (draft.passCount >= 2) {
        // 两家连过 → 清空 lastPlay，回到最后出牌者自由出牌
        draft.turn = draft.lastPlaySeat ?? nextSeat(action.seat);
        draft.lastPlay = null;
        draft.leadMode = 'LEAD';
        draft.passCount = 0;
      } else {
        draft.turn = nextSeat(action.seat);
      }
      return { state: draft, events };
    }
    case 'SETTLE_DONE': {
      draft.phase = 'RoundOver';
      return { state: draft, events };
    }
    default:
      return { state: draft, events };
  }
}

/** 叫分收尾：有人叫过 → 定地主；全员不叫 → 重发或强制首位 1 分。 */
function resolveBidding(draft: DdState, events: DdEvent[]): void {
  if (draft.bidding.highestSeat !== null) {
    const callScore = (draft.bidding.highest === 0 ? 1 : draft.bidding.highest) as 1 | 2 | 3;
    decideLandlord(draft, events, draft.bidding.highestSeat, callScore);
    return;
  }

  draft.redealCount += 1;
  if (draft.redealCount >= Math.max(1, draft.config.maxRedeal)) {
    // 连续全员不叫达到上限 → 当场强制首位叫 1 分（GDD A-F3）
    decideLandlord(draft, events, draft.bidding.firstSeat, 1);
    return;
  }
  // 重发：换一副牌，落到 Dealing（下一次 BID 会把它推进到 Bidding）
  startRound(draft, draft.rngState, events, true);
}

/** 加倍收齐 → 揭示并进入出牌阶段。 */
function finishDoublingIfReady(draft: DdState, events: DdEvent[]): void {
  const ready = draft.doubling.order.every((seat) => draft.doubling.received[seat] !== undefined);
  if (!ready) {
    const nextTurn = draft.doubling.order.find((seat) => draft.doubling.received[seat] === undefined);
    if (nextTurn !== undefined) {
      draft.turn = nextTurn;
    }
    return;
  }
  draft.doubling.revealed = true;
  const mult: [number, number, number] = [
    multiplierOf(draft, 0),
    multiplierOf(draft, 1),
    multiplierOf(draft, 2),
  ];
  events.push({ type: 'doublingRevealed', rev: draft.rev, mult });
  beginPlaying(draft);
}

// ---------------------------------------------------------------------------
// 便捷入口
// ---------------------------------------------------------------------------

/** 开一局（等价于 dispatch START_MATCH）。 */
export function startMatch(seed: number, config: DoudizhuConfig = DOUDIZHU_DEFAULT): DdReduceResult {
  return ddReducer(createDdState(config), { type: 'START_MATCH', seed, config });
}

/**
 * 现在该谁动（自动对局 / AI 驱动器用）。
 *
 * @param state 当前状态
 */
export function nextActor(state: DdState): DdSeat | null {
  switch (state.phase) {
    case 'Bidding':
    case 'Dealing':
      return state.bidding.turn;
    case 'RevealBottom':
      return state.landlord;
    case 'Doubling': {
      const seat = state.doubling.order.find((item) => state.doubling.received[item] === undefined);
      return seat === undefined ? null : seat;
    }
    case 'Playing':
      return state.turn;
    case 'Settle':
      return state.winnerSeat ?? 0;
    default:
      return null;
  }
}

/**
 * 状态 → 玩家视角（唯一投影入口，UI 与 AI 共用）。
 *
 * ⚠️ 加倍未揭示（`revealed === false`）时 `doubling.others` 必须为 `null`，
 * 否则 UI 层可以从视图里读到他家的选择 —— 那是泄漏，不是「方便」。
 *
 * @param state 完整状态
 * @param seat 视角座位
 */
export function toTableView(state: DdState, seat: DdSeat): DdTableView {
  return {
    seat,
    phase: state.phase,
    hand: (state.hands[seat] ?? []).slice(),
    handCounts: [state.hands[0].length, state.hands[1].length, state.hands[2].length],
    landlord: state.landlord,
    callScore: state.callScore,
    bottom: state.bottomRevealed ? state.bottom.slice() : [],
    bottomRevealed: state.bottomRevealed,
    turn: state.turn,
    leadMode: state.leadMode,
    lastPlay: state.lastPlay
      ? {
          seat: state.lastPlay.seat,
          pattern: { ...state.lastPlay.pattern },
          cards: state.lastPlay.cards.slice(),
        }
      : null,
    playCounts: [state.playCounts[0], state.playCounts[1], state.playCounts[2]],
    doubling: {
      myChoice: state.doubling.received[seat] ?? null,
      revealed: state.doubling.revealed,
      others: state.doubling.revealed ? { ...state.doubling.received } : null,
    },
    roundDelta: [state.roundDelta[0], state.roundDelta[1], state.roundDelta[2]],
    settleItems: state.settleItems.map((item) => ({ ...item })),
    winnerSeat: state.winnerSeat,
    springType: state.springType,
    rev: state.rev,
    canAct: legalActions(state, seat).length > 0,
  };
}

/** 阶段顺序（UI 信息条用）。 */
export const DD_PHASE_ORDER: readonly DdPhase[] = [
  'Idle',
  'Dealing',
  'Bidding',
  'RevealBottom',
  'Doubling',
  'Playing',
  'Settle',
  'RoundOver',
];

/** 三家座位（对外复用）。 */
export const DD_SEATS: readonly DdSeat[] = DD_ALL_SEATS;
