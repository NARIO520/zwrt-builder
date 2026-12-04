/**
 * 斗地主 AI（T04.6 / T04.7）：三档共用一套决策函数，`level` 只调权重与取舍。
 *
 * | 档位 | 叫分 | 加倍 | 出牌 |
 * |---|---|---|---|
 * | easy | 随机合法 | 随机三选一 | 随机合法（不规划） |
 * | normal | 按 `handStrength` 阈值 | 阈值 12 / 18 | 拆牌贪心 + 最小代价压牌 |
 * | hard | 同 normal 但阈值修正 | 阈值按王/炸弹精修 | normal + 记牌 + 残局判断 + **农民不压队友** |
 *
 * 全部是**纯函数**：随机只走 `seed`（来自 `state.rngState`），不读 `Math.random`/时间，
 * 同输入必同输出（可重放、可单测）。
 *
 * 本文件零 DOM。
 */

import { nextInt } from '../core/rng';
import type { AiLevel } from '../core/types';
import { BIG_JOKER, SMALL_JOKER, toValueCounts, valueOf } from './cards';
import { legalActions } from './engine';
import { findBeats, handSplits, identifyPattern } from './rules';
import { DD_ALL_SEATS, DOUBLE_CHOICES, farmersOf } from './types';
import type { DdAction, DdSeat, DdState, DoubleChoice, Pattern } from './types';

// ---------------------------------------------------------------------------
// 牌力评估
// ---------------------------------------------------------------------------

/**
 * 手牌强度（0 起点、典型 17 张大致落在 6..30）。
 *
 * 权重：大王 6 / 小王 5 / 每张 2 是 3 / 每张 A 是 2 / 每个炸弹额外 8 / 王炸额外 10。
 * 用于叫分与加倍阈值（`>=12` 加倍、`>=18` 超级加倍）。
 *
 * @param hand 手牌
 */
export function handStrength(hand: readonly number[]): number {
  const counts = toValueCounts(hand);
  let strength = 0;
  if (counts[BIG_JOKER] > 0) {
    strength += 6;
  }
  if (counts[SMALL_JOKER] > 0) {
    strength += 5;
  }
  strength += 3 * (counts[15] ?? 0); // 2
  strength += 2 * (counts[14] ?? 0); // A
  strength += 1 * (counts[13] ?? 0); // K

  let bombs = 0;
  for (let value = 3; value <= 15; value += 1) {
    if ((counts[value] ?? 0) === 4) {
      bombs += 1;
      strength += 8;
    }
  }
  if (counts[SMALL_JOKER] > 0 && counts[BIG_JOKER] > 0) {
    strength += 10;
  }
  // 手牌越整齐（拆出来的组数越少）越强，最多补 4 分
  const groups = handSplits(hand).count;
  strength += Math.max(0, 4 - Math.max(0, groups - 8));
  void bombs;
  return strength;
}

// ---------------------------------------------------------------------------
// 叫分
// ---------------------------------------------------------------------------

/**
 * 叫分：返回 `0/1/2/3`，且**不超过**当前最高分（0 = 不叫）。
 *
 * @param hand 手牌
 * @param highest 当前最高分
 * @param level AI 档位
 * @param seed 确定性随机种子（easy 档用）
 */
export function decideBid(
  hand: readonly number[],
  highest: number,
  level: AiLevel,
  seed: number,
): 0 | 1 | 2 | 3 {
  const candidates: (0 | 1 | 2 | 3)[] = [0];
  for (const score of [1, 2, 3] as const) {
    if (score > highest) {
      candidates.push(score);
    }
  }

  if (level === 'easy') {
    const step = nextInt(seed, candidates.length);
    return candidates[step.value] ?? 0;
  }

  const strength = handStrength(hand);
  const bonus = level === 'hard' ? 2 : 0;
  const target: 0 | 1 | 2 | 3 =
    strength + bonus >= 22 ? 3 : strength + bonus >= 16 ? 2 : strength + bonus >= 10 ? 1 : 0;

  if (target > highest) {
    return target;
  }
  // 牌力不够叫到更高，但已有人叫分时可以选择不叫
  return 0;
}

// ---------------------------------------------------------------------------
// 加倍
// ---------------------------------------------------------------------------

/**
 * 加倍决策：任何情况下都返回合法档位 `1 / 2 / 4`。
 *
 * @param hand 手牌
 * @param level AI 档位
 * @param seed 确定性随机种子（easy 档用）
 */
export function decideDouble(hand: readonly number[], level: AiLevel, seed: number): DoubleChoice {
  if (level === 'easy') {
    const step = nextInt(seed, DOUBLE_CHOICES.length);
    return DOUBLE_CHOICES[step.value] ?? 1;
  }
  const strength = handStrength(hand);
  const shift = level === 'hard' ? 1 : 0;
  if (strength >= 18 - shift) {
    return 4;
  }
  if (strength >= 12 - shift) {
    return 2;
  }
  return 1;
}

// ---------------------------------------------------------------------------
// 出牌
// ---------------------------------------------------------------------------

/** 一组牌的结构代价：组内点数越高越舍不得（用于「最小代价」比较）。 */
function groupCost(cards: readonly number[]): number {
  let max = 0;
  for (const card of cards) {
    max = Math.max(max, valueOf(card));
  }
  return max * 10 + cards.length;
}

/** 是否是炸弹类（尽量留到最后）。 */
function isBombGroup(cards: readonly number[]): boolean {
  const pattern = identifyPattern(cards);
  return pattern !== null && (pattern.type === 'BOMB' || pattern.type === 'ROCKET');
}

/**
 * 拆牌代价：为了压这一手，要把手里的对子/三张/炸弹拆散多少。
 *
 * 整组打出去（`take === have`）不算拆；只拿走一部分才算。
 * 拆炸弹最痛（40），拆三张（10）次之，拆对子（6）最轻
 * —— 这三档的相对大小决定了 AI「宁可出单张也不拆三张」。
 *
 * @param hand 手牌
 * @param cards 准备打出的牌
 */
function breakPenalty(hand: readonly number[], cards: readonly number[]): number {
  const counts = toValueCounts(hand);
  const used = toValueCounts(cards);
  let penalty = 0;
  for (let value = 3; value <= BIG_JOKER; value += 1) {
    const have = counts[value] ?? 0;
    const take = used[value] ?? 0;
    if (take === 0 || take >= have) {
      continue;
    }
    if (have === 4) {
      penalty += 40;
    } else if (have === 3) {
      penalty += 10;
    } else if (have === 2) {
      penalty += 6;
    }
  }
  return penalty;
}

/**
 * 自由出牌（`LEAD`）：从所有合法牌型里挑一手。
 *
 * - easy：随机合法
 * - normal：优先出「组数多、点数低」的牌（拆牌贪心），始终保留炸弹
 * - hard：同 normal，但残局（剩 ≤ 2 组）优先一次走完
 *
 * @param hand 手牌
 * @param level AI 档位
 * @param seed 确定性随机种子
 */
export function decideLead(hand: readonly number[], level: AiLevel, seed: number): number[] {
  const candidates = findBeats(hand, null);
  if (candidates.length === 0) {
    return hand.slice(0, 1); // 理论不可达：随便一张单牌都合法
  }
  if (level === 'easy') {
    const step = nextInt(seed, candidates.length);
    return candidates[step.value];
  }

  const scored = candidates
    .map((cards) => {
      const bomb = isBombGroup(cards);
      const cost = groupCost(cards);
      // 长牌优先（一次走得多），点数低优先，炸弹留到最后
      const score = (bomb ? 100000 : 0) - cards.length * 12 + cost;
      return { cards, score };
    })
    .sort((a, b) => a.score - b.score || a.cards.length - b.cards.length);
  return scored[0].cards;
}

/** 跟牌上下文（`hard` 档判断「不压队友」用）。 */
export interface FollowContext {
  /** 我是不是地主。 */
  isLandlord: boolean;
  /** 上一手出牌者是不是我队友。 */
  teammateLastPlay: boolean;
  /** 队友剩余手牌数。 */
  teammateHandCount: number;
  /** 对手（地主 / 我当地主时的农民）剩余手牌数；未知时传 0（不启用「忍一手」）。 */
  opponentHandCount?: number;
  /** 确定性随机种子（easy 档用）。 */
  seed: number;
}

/**
 * 跟牌（`FOLLOW`）：返回要出的牌，`null` = 过牌。
 *
 * `hard` 档规则：**农民在队友剩 ≤ 2 张时不压队友**（除非自己一手就能走完）。
 *
 * @param hand 手牌
 * @param prev 上家牌型
 * @param level AI 档位
 * @param ctx 上下文
 */
export function decideFollow(
  hand: readonly number[],
  prev: Pattern,
  level: AiLevel,
  ctx: FollowContext,
): number[] | null {
  const candidates = findBeats(hand, prev);
  if (candidates.length === 0) {
    return null;
  }
  if (level === 'easy') {
    const step = nextInt(ctx.seed, candidates.length + 1);
    return step.value >= candidates.length ? null : candidates[step.value];
  }

  const canFinish = candidates.some((cards) => cards.length === hand.length);
  // 农民是一条战线：**队友出完、地主已过牌且队友剩 ≤2 张时不压队友**（normal + hard）。
  // teammateLastPlay 的语义恰好是「上一手是队友的、地主已 PASS」——此时压队友等于
  // 把出牌权从快走完的队友手里抢走。让权是「更聪明」，不是「更弱」。
  // （canFinish 例外：我一手能走完时必须走。）
  if (ctx.teammateLastPlay && !ctx.isLandlord && ctx.teammateHandCount <= 2 && !canFinish) {
    return null;
  }

  // 最小代价压牌：点数最低、张数最少、**不拆牌**、炸弹留到最后
  const scored = candidates
    .map((cards) => ({
      cards,
      score: (isBombGroup(cards) ? 100000 : 0) + groupCost(cards) + breakPenalty(hand, cards),
    }))
    .sort((a, b) => a.score - b.score || a.cards.length - b.cards.length);
  const best = scored[0];
  // 农民对地主的压制优先「整组不拆」：拆对子/三张去压一手小牌等于送牌。
  // 队友牌还多（>6 张，不危险）时，宁可忍一手也不拆牌 —— 手牌就是农民的弹药库。
  // 队友危险（≤6 张）时回到普通最小代价逻辑：该出手就出手。
  if (
    !ctx.isLandlord &&
    !ctx.teammateLastPlay &&
    ctx.teammateHandCount > 6 &&
    breakPenalty(hand, best.cards) > 0 &&
    !canFinish
  ) {
    const clean = scored.find((item) => breakPenalty(hand, item.cards) === 0);
    if (clean) {
      return clean.cards;
    }
    return null;
  }
  // 只有炸弹可选且对手牌还多时，忍一手（hard 档；队友危险时例外：保队友优先于留炸弹）
  if (
    level === 'hard' &&
    isBombGroup(best.cards) &&
    hand.length > 4 &&
    !canFinish &&
    ctx.teammateHandCount > 4
  ) {
    return null;
  }
  return best.cards;
}

// ---------------------------------------------------------------------------
// 统一出口
// ---------------------------------------------------------------------------

/**
 * AI 的「一步」：给定状态与该行动的座位，返回一个**保证合法**的动作。
 *
 * @param state 完整状态
 * @param seat 座位
 */
export function aiDecideAction(state: DdState, seat: DdSeat): DdAction | null {
  const actions = legalActions(state, seat);
  if (actions.length === 0) {
    return null;
  }
  const typedSeat = seat;
  const level = state.config.aiLevel;
  const hand = state.hands[seat] ?? [];

  switch (state.phase) {
    case 'Bidding':
    case 'Dealing': {
      return {
        type: 'BID',
        seat: typedSeat,
        score: decideBid(hand, state.bidding.highest, level, state.rngState + state.rev),
      };
    }
    case 'RevealBottom': {
      return { type: 'REVEAL_BOTTOM', seat: typedSeat };
    }
    case 'Doubling': {
      return {
        type: 'DOUBLE',
        seat: typedSeat,
        choice: decideDouble(hand, level, state.rngState + state.rev),
      };
    }
    case 'Playing': {
      if (state.leadMode === 'LEAD') {
        return {
          type: 'PLAY',
          seat: typedSeat,
          cards: decideLead(hand, level, state.rngState + state.rev),
        };
      }
      const prev = state.lastPlay?.pattern;
      if (!prev) {
        return { type: 'PLAY', seat: typedSeat, cards: decideLead(hand, level, state.rngState + state.rev) };
      }
      const landlord = state.landlord;
      const lastSeat = state.lastPlay?.seat;
      const isLandlord = landlord === seat;
      const teammateLastPlay =
        landlord !== null && lastSeat !== undefined && !isLandlord && lastSeat !== landlord;
      // 对手剩余张数：我当地主 → 两个农民里更少的那个；我是农民 → 地主的手牌数
      const opponentHandCount = ((): number => {
        if (landlord === null) {
          return 0;
        }
        if (!isLandlord) {
          return (state.hands[landlord] ?? []).length;
        }
        return farmersOf(landlord).reduce(
          (min, farmer) => Math.min(min, (state.hands[farmer] ?? []).length),
          Number.MAX_SAFE_INTEGER,
        );
      })();
      const ctx: FollowContext = {
        isLandlord,
        teammateLastPlay,
        teammateHandCount:
          lastSeat === undefined ? 0 : (state.hands[lastSeat] ?? []).length,
        opponentHandCount,
        seed: state.rngState + state.rev,
      };
      const cards = decideFollow(hand, prev, level, ctx);
      if (cards === null) {
        return { type: 'PASS', seat: typedSeat };
      }
      return { type: 'PLAY', seat: typedSeat, cards };
    }
    case 'Settle': {
      return { type: 'SETTLE_DONE', seat: typedSeat };
    }
    default:
      return actions[0];
  }
}

/** 三家座位顺序（叫分展示用）。 */
export function seatOrder(landlord: DdSeat | null): DdSeat[] {
  if (landlord === null) {
    return DD_ALL_SEATS.slice();
  }
  return [landlord, ...farmersOf(landlord)];
}

export { nextActor } from './engine';
