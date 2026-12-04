/**
 * 斗地主牌编码 / 洗牌 / 发牌（T04.1）。
 *
 * 编码（54 张，与麻将的 27 种牌无关，独立一套）：
 * ```
 * 0..51  = 4 花色 × 13 点数，value = 3 + (card % 13)  →  3..15（3..2）
 * 52     = 小王（value 16）
 * 53     = 大王（value 17）
 * ```
 * 点数序：`3 < 4 < 5 < 6 < 7 < 8 < 9 < 10(10) < J(11) < Q(12) < K(13) < A(14) < 2(15) < 小王(16) < 大王(17)`
 *
 * 本文件零 DOM、零随机（随机只走 `core/rng.ts` 的种子推进）、纯函数。
 */

import { nextInt, normalizeSeed, shuffleWithState } from '../core/rng';
import { assertLegal } from '../core/assert';
import type { DdSeat } from './types';

/** 一整副牌张数。 */
export const DECK_SIZE = 54;

/** 每家起手张数。 */
export const CARDS_PER_SEAT = 17;

/** 底牌张数。 */
export const BOTTOM_SIZE = 3;

/** 最小点数（3）。 */
export const MIN_VALUE = 3;

/** 最大点数（大王）。 */
export const MAX_VALUE = 17;

/** 小王。 */
export const SMALL_JOKER = 16;

/** 大王。 */
export const BIG_JOKER = 17;

/** 顺子/连对/飞机主体允许的最大点数（A）；2 与王不入连牌。 */
export const MAX_STRAIGHT_VALUE = 14;

/** `toValueCounts` 返回数组的长度（下标 0..17，0/1/2 恒为 0）。 */
export const VALUE_SLOTS = 18;

/** 斗地主座位数。 */
export const DD_SEATS = 3;

/**
 * 牌 id → 点数。
 *
 * @param card 0..53
 */
export function valueOf(card: number): number {
  if (card === 52) {
    return SMALL_JOKER;
  }
  if (card === 53) {
    return BIG_JOKER;
  }
  assertLegal(card >= 0 && card < 52, `非法牌 id：${card}`);
  return MIN_VALUE + (card % 13);
}

/**
 * 牌 id → 花色（0..3）；王返回 -1。
 *
 * @param card 0..53
 */
export function suitOf(card: number): number {
  if (card >= 52) {
    return -1;
  }
  return Math.floor(card / 13);
}

/** 是否王（小王或大王）。 */
export function isJoker(card: number): boolean {
  return card >= 52;
}

/**
 * 点数的中文/字符标签（结算与日志复用，UI 不硬编码）。
 *
 * @param value 3..17
 */
export function valueLabel(value: number): string {
  if (value === SMALL_JOKER) {
    return '小王';
  }
  if (value === BIG_JOKER) {
    return '大王';
  }
  if (value === 11) {
    return 'J';
  }
  if (value === 12) {
    return 'Q';
  }
  if (value === 13) {
    return 'K';
  }
  if (value === 14) {
    return 'A';
  }
  if (value === 15) {
    return '2';
  }
  return String(value);
}

/** 一组牌的标签串（调试/结算用，升序）。 */
export function cardsLabel(cards: readonly number[]): string {
  return sortCards(cards)
    .map((card) => valueLabel(valueOf(card)))
    .join(' ');
}

/** 建一副完整牌（0..53，升序，未洗）。 */
export function buildDeck(): number[] {
  const deck: number[] = [];
  for (let card = 0; card < DECK_SIZE; card += 1) {
    deck.push(card);
  }
  return deck;
}

/**
 * 排序：先按点数升序，同点数按牌 id 升序（保证确定性）。
 *
 * @param cards 原数组（不会被修改）
 */
export function sortCards(cards: readonly number[]): number[] {
  return cards
    .slice()
    .sort((a, b) => valueOf(a) - valueOf(b) || a - b);
}

/**
 * 牌列表 →「点数 → 张数」计数数组（长度 18，下标即点数）。
 *
 * @param cards 牌 id 列表
 */
export function toValueCounts(cards: readonly number[]): number[] {
  const counts = new Array<number>(VALUE_SLOTS).fill(0);
  for (const card of cards) {
    counts[valueOf(card)] += 1;
  }
  return counts;
}

/**
 * 计数数组 → 出现过的点数列表（升序）。
 *
 * @param counts 长度 18 的计数数组
 */
export function valuesOf(counts: readonly number[]): number[] {
  const out: number[] = [];
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    if ((counts[value] ?? 0) > 0) {
      out.push(value);
    }
  }
  return out;
}

/**
 * 计数数组的总张数。
 *
 * @param counts 计数数组
 */
export function countTotal(counts: readonly number[]): number {
  let total = 0;
  for (const value of counts) {
    total += value;
  }
  return total;
}

/**
 * 牌列表 → 按点数分组的牌池（下标 = 点数，值 = 该点数的牌 id 数组，升序）。
 *
 * @param cards 牌 id 列表
 */
export function groupCards(cards: readonly number[]): number[][] {
  const pool: number[][] = Array.from({ length: VALUE_SLOTS }, () => []);
  for (const card of sortCards(cards)) {
    pool[valueOf(card)].push(card);
  }
  return pool;
}

/** 发牌结果。 */
export interface DdDealResult {
  /** 三家手牌（各 17 张，升序）。 */
  hands: number[][];
  /** 三张底牌（升序）。 */
  bottom: number[];
  /** 叫分起始座位（由 `rngState` 决定，同 seed 同结果）。 */
  firstSeat: DdSeat;
  /** 推进后的种子。 */
  rngState: number;
}

/**
 * 洗牌 + 发牌：三家各 17 张 + 3 张底牌，54 张不重不漏。
 *
 * @param seed 随机种子（任意数值，内部归一化为 uint32）
 */
export function deal(seed: number): DdDealResult {
  const base = normalizeSeed(seed);
  const shuffled = shuffleWithState(buildDeck(), base);
  const deck = shuffled.items;
  assertLegal(deck.length === DECK_SIZE, `一副牌应为 ${DECK_SIZE} 张，实际 ${deck.length}`);

  const hands: number[][] = [];
  for (let seat = 0; seat < DD_SEATS; seat += 1) {
    const start = seat * CARDS_PER_SEAT;
    hands.push(sortCards(deck.slice(start, start + CARDS_PER_SEAT)));
  }
  const bottom = sortCards(deck.slice(DD_SEATS * CARDS_PER_SEAT));
  assertLegal(bottom.length === BOTTOM_SIZE, `底牌应为 ${BOTTOM_SIZE} 张，实际 ${bottom.length}`);

  // 发牌守恒：三家 + 底牌 = 54 且无重复
  const merged = [...hands[0], ...hands[1], ...hands[2], ...bottom];
  assertLegal(new Set(merged).size === DECK_SIZE, '发牌后出现重复牌（54 张不重不漏被破坏）');

  const seatStep = nextInt(shuffled.state, DD_SEATS);
  return {
    hands,
    bottom,
    firstSeat: seatStep.value as DdSeat,
    rngState: seatStep.state,
  };
}
