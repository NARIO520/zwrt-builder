/**
 * QA 独立验证用的工具（**不是**测试用例文件，Vitest 不会收集它）。
 *
 * 原则：
 * - 期望值全部从 `docs/PRD.md` / `docs/ARCHITECTURE.md` §15 独立推导，**不参考实现者的测试**；
 * - 只调用被测模块的公开 API，不复制实现里的私有算法（守恒/驱动类除外，那些是测试脚手架）；
 * - 全部确定性（种子驱动），同 seed 必同结果，便于复现缺陷。
 */

import type { Seat } from '../core/types';
import { DOUDIZHU_DEFAULT, MAHJONG_DEFAULT } from '../game/config';
import type { DoudizhuConfig, MahjongConfig } from '../game/config';
import {
  ddReducer,
  legalActions as ddLegalActions,
  nextActor,
  startMatch as ddStartMatch,
} from '../doudizhu/engine';
import { sortCards } from '../doudizhu/cards';
import { DD_ALL_SEATS, createDdState } from '../doudizhu/types';
import type { DdAction, DdSeat, DdState } from '../doudizhu/types';
import { legalActions, mahjongReducer, startMatch } from '../mahjong/engine';
import { suitOf } from '../mahjong/tiles';
import { createMahjongState } from '../mahjong/types';
import type { MahjongAction, MahjongState } from '../mahjong/types';

/** 确定性索引（同 (seed, step, length) 必同结果，且分布不太差）。 */
export function pickIndex(seed: number, step: number, length: number): number {
  if (length <= 0) {
    throw new Error('候选为空，无法选择');
  }
  const a = Math.imul((seed ^ 0x9e3779b1) >>> 0, 0x85ebca6b) >>> 0;
  const b = Math.imul(step + 0x1f123bb5, 0xc2b2ae35) >>> 0;
  return ((a ^ b) >>> 0) % length;
}

// ---------------------------------------------------------------------------
// 麻将
// ---------------------------------------------------------------------------

/** 造一个麻将状态：以干净状态为底，覆盖需要攻击的字段。 */
export function mahjongState(overrides: Partial<MahjongState> = {}): MahjongState {
  return { ...createMahjongState({ ...MAHJONG_DEFAULT }), ...overrides };
}

/**
 * 全场牌张守恒（PRD §3.1.1：整副 108 张）。
 *
 * `Σ(四家暗手) + 牌墙 + 牌河 + Σ(副露折算)`，副露折算：碰 3、杠 4。
 */
export function mahjongTileTotal(state: MahjongState): number {
  let total = state.wall.length + state.river.length;
  for (const counts of state.counts) {
    for (const value of counts) {
      total += value;
    }
  }
  for (const melds of state.melds) {
    for (const meld of melds) {
      total += meld.kind === 'peng' ? 3 : 4;
    }
  }
  return total;
}

/** 某座位手里最少的那门花色（定缺策略，只求确定性不求聪明）。 */
function fewestSuit(state: MahjongState, seat: Seat): number {
  let best = 0;
  let bestCount = Number.POSITIVE_INFINITY;
  for (const suit of [0, 1, 2]) {
    let count = 0;
    const counts = state.counts[seat];
    for (let tile = 0; tile < counts.length; tile += 1) {
      if (suitOf(tile) === suit) {
        count += counts[tile];
      }
    }
    if (count < bestCount) {
      bestCount = count;
      best = suit;
    }
  }
  return best;
}

export interface MahjongRunResult {
  state: MahjongState;
  steps: number;
  /** 每一步 reduce 之前的「全场张数」（用于守恒断言）。 */
  totals: number[];
}

/**
 * 跑完一局麻将（随机合法动作驱动，剧本可复现）。
 *
 * 只做三件事：定缺、出牌/杠、响应窗口表态（能胡就胡，否则过）。
 * 一旦某步被引擎拒绝（返回同一 state 引用）立即抛错，避免「假通过」。
 *
 * @param seed 随机种子
 * @param options.useGang 是否允许随机使用杠（true 覆盖更多分支）
 */
export function runMahjongRound(
  seed: number,
  options: { useGang: boolean } = { useGang: true },
  config: MahjongConfig = { ...MAHJONG_DEFAULT },
): MahjongRunResult {
  let state = startMatch(seed, config).state;
  const totals: number[] = [];
  let steps = 0;

  const dispatch = (action: MahjongAction): MahjongState => {
    const result = mahjongReducer(state, action);
    if (result.state === state) {
      const reason = result.events[0]?.type === 'rejected' ? result.events[0].reason : '未知';
      throw new Error(
        `麻将动作被拒绝（seed=${seed} step=${steps} phase=${state.phase}）：${JSON.stringify(
          action,
        )} → ${reason}`,
      );
    }
    return result.state;
  };

  while (state.phase !== 'RoundOver' && state.phase !== 'MatchSettled') {
    steps += 1;
    if (steps > 4000) {
      throw new Error(`麻将单局步数超限（seed=${seed} phase=${state.phase}）`);
    }
    totals.push(mahjongTileTotal(state));

    if (state.phase === 'DeclaringMissing') {
      const seat = state.missing.findIndex((suit) => suit === null);
      if (seat < 0) {
        throw new Error(`定缺阶段没有待定座位（seed=${seed}）`);
      }
      state = dispatch({
        type: 'CHOOSE_MISSING',
        seat: seat as Seat,
        suit: fewestSuit(state, seat as Seat),
      });
      continue;
    }

    const window = state.robGang ?? state.claim;
    if (window) {
      const seat = window.eligible.find((item) => window.received[item] === undefined);
      if (seat === undefined) {
        throw new Error(`响应窗口已收满却未仲裁（seed=${seed}）`);
      }
      const canHu = legalActions(state, seat).some(
        (action) => action.type === 'CLAIM' && action.kind === 'hu',
      );
      state = dispatch({ type: 'CLAIM', seat, kind: canHu ? 'hu' : 'pass' });
      continue;
    }

    if (state.phase === 'Discard') {
      const actions = legalActions(state, state.turn);
      const playable = options.useGang
        ? actions
        : actions.filter((action) => action.type === 'DISCARD');
      state = dispatch(playable[pickIndex(seed, steps, playable.length)]);
      continue;
    }

    throw new Error(`麻将出现无法驱动的阶段：${state.phase}（seed=${seed} step=${steps}）`);
  }

  totals.push(mahjongTileTotal(state));
  return { state, steps, totals };
}

// ---------------------------------------------------------------------------
// 斗地主
// ---------------------------------------------------------------------------

/** 点数 → 第 `copy` 张该点数的牌 id（3..15 → 0..51，16/17 = 王）。 */
export function cardOfValue(value: number, copy = 0): number {
  if (value === 16) {
    return 52;
  }
  if (value === 17) {
    return 53;
  }
  if (value < 3 || value > 15 || copy < 0 || copy > 3) {
    throw new RangeError(`非法点数/重复号：${value}/${copy}`);
  }
  return value - 3 + copy * 13;
}

/** 取 `n` 张同点数的牌（n ≤ 4）。 */
export function cardsOfValue(value: number, n: number): number[] {
  if (value >= 16) {
    return [cardOfValue(value)];
  }
  return Array.from({ length: n }, (_, index) => cardOfValue(value, index));
}

/** 造一个「已在出牌阶段」的斗地主状态（合成状态，不走发牌）。 */
export function doudizhuPlayingState(
  hands: readonly (readonly number[])[],
  landlord: DdSeat,
  overrides: Partial<DdState> = {},
): DdState {
  const base = createDdState({ ...DOUDIZHU_DEFAULT });
  return {
    ...base,
    phase: 'Playing',
    hands: hands.map((hand) => sortCards(hand)),
    landlord,
    callScore: 3,
    bottomRevealed: true,
    turn: landlord,
    leadMode: 'LEAD',
    ...overrides,
  };
}

/** 全场牌张守恒：`Σ手牌 + 已出牌数 + (未亮时的底牌) === 54`。 */
export function doudizhuTileTotal(state: DdState, playedCount: number): number {
  let total = playedCount;
  for (const hand of state.hands) {
    total += hand.length;
  }
  if (!state.bottomRevealed) {
    total += state.bottom.length;
  }
  return total;
}

export interface DoudizhuRunResult {
  state: DdState;
  steps: number;
  totals: number[];
  playedCount: number;
}

/**
 * 跑完一局斗地主（随机合法动作驱动）。
 *
 * 出牌张数从 `played` 事件累计，因此守恒断言不依赖引擎内部记账。
 */
export function runDoudizhuGame(
  seed: number,
  config: DoudizhuConfig = { ...DOUDIZHU_DEFAULT },
): DoudizhuRunResult {
  let state = ddStartMatch(seed, config).state;
  let playedCount = 0;
  const totals: number[] = [];
  let steps = 0;

  const dispatch = (action: DdAction): DdState => {
    const result = ddReducer(state, action);
    if (result.state === state) {
      const reason = result.events[0]?.type === 'rejected' ? result.events[0].reason : '未知';
      throw new Error(
        `斗地主动作被拒绝（seed=${seed} step=${steps} phase=${state.phase}）：${JSON.stringify(
          action,
        )} → ${reason}`,
      );
    }
    for (const event of result.events) {
      if (event.type === 'played') {
        playedCount += event.cards.length;
      }
    }
    return result.state;
  };

  while (state.phase !== 'RoundOver' && state.phase !== 'Idle') {
    steps += 1;
    if (steps > 3000) {
      throw new Error(`斗地主单局步数超限（seed=${seed} phase=${state.phase}）`);
    }
    totals.push(doudizhuTileTotal(state, playedCount));

    if (state.phase === 'Settle') {
      state = dispatch({ type: 'SETTLE_DONE' });
      continue;
    }
    const actor = nextActor(state);
    if (actor === null) {
      throw new Error(`斗地主没有可行动者（seed=${seed} phase=${state.phase}）`);
    }
    const actions = ddLegalActions(state, actor);
    if (actions.length === 0) {
      throw new Error(`斗地主无合法动作（seed=${seed} phase=${state.phase} seat=${actor}）`);
    }
    state = dispatch(actions[pickIndex(seed, steps, actions.length)]);
  }

  totals.push(doudizhuTileTotal(state, playedCount));
  return { state, steps, totals, playedCount };
}

/** 三家座位（3 人局）。 */
export const THREE_SEATS: readonly DdSeat[] = DD_ALL_SEATS;
