/**
 * 斗地主牌型识别 / 压制判定 / 候选生成（T04.2 / T04.3）。
 *
 * 14 种牌型与识别优先级（**顺序不可调换**）：
 * ```
 * 王炸 > 炸弹 > 飞机系列 > 连对 > 顺子 > 四带二 > 三带 > 三张 > 对子 > 单张
 * ```
 *
 * 三条翅膀约束（v1.0 缺这三条，必然误判）：
 * - **R1** 翅膀不可与三张部分同点
 * - **R2** 翅膀不可同时出现小王 + 大王（不拆双王）
 * - **R3** 连牌主体（顺子/连对/飞机）`rank <= A(14)`，不含 2 与王
 *
 * 比较键：连型取**最大** rank（`34567` → 7），其余取该组 rank。
 * 非法牌型一律返回 `null`（不抛错、不返回部分结果）。
 *
 * 本文件零 DOM、零随机、纯函数。
 */

import { assertLegal } from '../core/assert';
import {
  BIG_JOKER,
  MAX_STRAIGHT_VALUE,
  MAX_VALUE,
  MIN_VALUE,
  SMALL_JOKER,
  VALUE_SLOTS,
  groupCards,
  sortCards,
  toValueCounts,
  valueLabel,
} from './cards';
import { PATTERN_LABEL } from './types';
import type { Pattern, PatternType } from './types';

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function uniqueValues(counts: readonly number[]): number[] {
  const out: number[] = [];
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    if ((counts[value] ?? 0) > 0) {
      out.push(value);
    }
  }
  return out;
}

/** 升序点数组是否严格连续（差恒为 1）。 */
function isConsecutive(values: readonly number[]): boolean {
  if (values.length === 0) {
    return false;
  }
  for (let index = 1; index < values.length; index += 1) {
    if (values[index] !== values[index - 1] + 1) {
      return false;
    }
  }
  return true;
}

/** 点数组中的最大值（空数组返回 0）。 */
function maxOf(values: readonly number[]): number {
  let max = 0;
  for (const value of values) {
    max = Math.max(max, value);
  }
  return max;
}

/** 牌型中文名（UI/结算复用）。 */
export function patternLabel(pattern: Pattern): string {
  return PATTERN_LABEL[pattern.type];
}

/** 是否炸弹类（炸弹或王炸）。 */
export function isBombLike(pattern: Pattern | null): boolean {
  return pattern !== null && (pattern.type === 'BOMB' || pattern.type === 'ROCKET');
}

// ---------------------------------------------------------------------------
// 牌型识别
// ---------------------------------------------------------------------------

/**
 * 飞机系列识别（PLANE / PLANE_SINGLE / PLANE_PAIR）。
 *
 * 做法：找出所有「连续三张段」，按 `k` 从大到小、起点从高到低尝试，
 * 取走 `3k` 张后检查剩余牌是否构成合法翅膀。
 *
 * @param counts 点数计数数组
 * @param size 总张数
 */
function identifyPlane(counts: readonly number[], size: number): Pattern | null {
  const tripleValues: number[] = [];
  for (let value = MIN_VALUE; value <= MAX_STRAIGHT_VALUE; value += 1) {
    if ((counts[value] ?? 0) >= 3) {
      tripleValues.push(value);
    }
  }
  if (tripleValues.length < 2) {
    return null;
  }

  for (let k = tripleValues.length; k >= 2; k -= 1) {
    for (let start = 0; start + k <= tripleValues.length; start += 1) {
      const segment = tripleValues.slice(start, start + k);
      if (!isConsecutive(segment)) {
        continue;
      }
      const restTotal = size - 3 * k;
      if (restTotal < 0) {
        continue;
      }

      const rest = counts.slice();
      for (const value of segment) {
        rest[value] -= 3;
      }
      const restValues = uniqueValues(rest);

      // R1：翅膀不可与三张部分同点
      if (restValues.some((value) => segment.includes(value))) {
        continue;
      }
      // R2：翅膀不可同时出现小王 + 大王
      if (rest[SMALL_JOKER] > 0 && rest[BIG_JOKER] > 0) {
        continue;
      }

      const compareKey = maxOf(segment);
      if (restTotal === 0) {
        return { type: 'PLANE', compareKey, size, length: k };
      }
      if (restTotal === k) {
        return { type: 'PLANE_SINGLE', compareKey, size, length: k };
      }
      if (restTotal === 2 * k && restValues.every((value) => rest[value] === 2)) {
        return { type: 'PLANE_PAIR', compareKey, size, length: k };
      }
    }
  }
  return null;
}

/** 四带二识别（FOUR_TWO_SINGLE / FOUR_TWO_PAIR）—— **不是炸弹、不翻倍**。 */
function identifyFourTwo(counts: readonly number[], size: number): Pattern | null {
  if (size !== 6 && size !== 8) {
    return null;
  }
  for (let quad = MIN_VALUE; quad <= MAX_VALUE; quad += 1) {
    if ((counts[quad] ?? 0) !== 4) {
      continue;
    }
    const rest = counts.slice();
    rest[quad] -= 4;
    const restValues = uniqueValues(rest);
    // R2：不拆双王
    if (rest[SMALL_JOKER] > 0 && rest[BIG_JOKER] > 0) {
      continue;
    }
    if (size === 6) {
      return { type: 'FOUR_TWO_SINGLE', compareKey: quad, size };
    }
    if (restValues.length === 2 && restValues.every((value) => rest[value] === 2)) {
      return { type: 'FOUR_TWO_PAIR', compareKey: quad, size };
    }
  }
  return null;
}

/**
 * 识别一手牌的牌型。
 *
 * @param cards 牌 id 列表（可乱序；不可重复）
 * @returns 牌型；非法返回 `null`
 */
export function identifyPattern(cards: readonly number[]): Pattern | null {
  const size = cards.length;
  if (size === 0) {
    return null;
  }
  if (new Set(cards).size !== size) {
    return null; // 同一张牌出现两次
  }

  const counts = toValueCounts(cards);
  const values = uniqueValues(counts);
  const maxValue = maxOf(values);

  // ① 王炸（唯一：单出王按单张）
  if (size === 2 && counts[SMALL_JOKER] === 1 && counts[BIG_JOKER] === 1) {
    return { type: 'ROCKET', compareKey: BIG_JOKER, size: 2 };
  }
  // ② 炸弹
  if (size === 4 && values.length === 1) {
    return { type: 'BOMB', compareKey: maxValue, size: 4 };
  }
  // ③ 飞机系列（带翅展开）
  const plane = identifyPlane(counts, size);
  if (plane) {
    return plane;
  }
  // ④ 连对（≥3 组、每组恰好 2 张、连续、不含 2/王）
  if (
    size >= 6 &&
    size % 2 === 0 &&
    values.length === size / 2 &&
    maxValue <= MAX_STRAIGHT_VALUE &&
    isConsecutive(values) &&
    values.every((value) => counts[value] === 2)
  ) {
    return { type: 'DOUBLE_STRAIGHT', compareKey: maxValue, size, length: values.length };
  }
  // ⑤ 顺子（≥5 张、全单张、连续、不含 2/王）
  if (size >= 5 && values.length === size && maxValue <= MAX_STRAIGHT_VALUE && isConsecutive(values)) {
    return { type: 'STRAIGHT', compareKey: maxValue, size, length: size };
  }
  // ⑥ 四带二
  const fourTwo = identifyFourTwo(counts, size);
  if (fourTwo) {
    return fourTwo;
  }
  // ⑦ 三带二
  if (size === 5 && values.length === 2) {
    const triple = values.find((value) => counts[value] === 3);
    const pair = values.find((value) => counts[value] === 2);
    if (triple !== undefined && pair !== undefined) {
      return { type: 'TRIPLE_PAIR', compareKey: triple, size: 5 };
    }
  }
  // ⑧ 三带一（带王合法，PRD Q12）
  if (size === 4 && values.length === 2) {
    const triple = values.find((value) => counts[value] === 3);
    if (triple !== undefined) {
      return { type: 'TRIPLE_ONE', compareKey: triple, size: 4 };
    }
  }
  // ⑨ 三张
  if (size === 3 && values.length === 1) {
    return { type: 'TRIPLE', compareKey: maxValue, size: 3 };
  }
  // ⑩ 对子
  if (size === 2 && values.length === 1) {
    return { type: 'PAIR', compareKey: maxValue, size: 2 };
  }
  // ⑪ 单张
  if (size === 1) {
    return { type: 'SINGLE', compareKey: maxValue, size: 1 };
  }
  return null;
}

// ---------------------------------------------------------------------------
// 压制
// ---------------------------------------------------------------------------

/**
 * `next` 能否压过 `prev`。
 *
 * - `prev === null` → 自由出牌，任何合法牌型都可以（`next` 自身必须合法）
 * - 王炸压一切且不可被压
 * - 炸弹压一切非炸弹；炸弹之间比点数
 * - 其余要求「同牌型 + 同张数 + compareKey 更大」
 *
 * @param next 待出的牌型
 * @param prev 上家牌型（`null` = 自由出牌）
 */
export function canBeat(next: Pattern | null, prev: Pattern | null): boolean {
  if (!next) {
    return false;
  }
  if (!prev) {
    return true;
  }
  if (prev.type === 'ROCKET') {
    return false; // 王炸不可被压（含另一个王炸）
  }
  if (next.type === 'ROCKET') {
    return true;
  }
  if (next.type === 'BOMB' && prev.type !== 'BOMB') {
    return true;
  }
  if (prev.type === 'BOMB' && next.type !== 'BOMB') {
    return false;
  }
  return next.type === prev.type && next.size === prev.size && next.compareKey > prev.compareKey;
}

// ---------------------------------------------------------------------------
// 候选生成
// ---------------------------------------------------------------------------

/** 从非段内点数里挑 `k` 组、每组 `perKind` 张的翅膀（升序优先、不拆双王）。 */
function collectKickers(
  pool: readonly number[][],
  segment: readonly number[],
  k: number,
  perKind: number,
): number[] | null {
  const kinds: number[] = [];
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    if (segment.includes(value)) {
      continue;
    }
    if (pool[value].length < perKind) {
      continue;
    }
    kinds.push(value);
  }

  const chosen: number[] = [];
  for (const value of kinds) {
    if (chosen.length >= k) {
      break;
    }
    // R2：翅膀里不可同时出现小王 + 大王
    if (value === BIG_JOKER && chosen.includes(SMALL_JOKER)) {
      continue;
    }
    chosen.push(value);
  }
  if (chosen.length < k) {
    return null;
  }

  const cards: number[] = [];
  for (const value of chosen) {
    cards.push(...pool[value].slice(0, perKind));
  }
  return cards;
}

/**
 * 列出手里所有能压过 `prev` 的出牌组合（`prev === null` 时列出所有合法牌型）。
 *
 * 返回的每一组都**已通过** `identifyPattern` + `canBeat` 自校验；
 * 排序：普通牌型（compareKey 升序）在前，炸弹居中，王炸最后。
 *
 * @param hand 手牌
 * @param prev 上家牌型（`null` = 自由出牌）
 */
export function findBeats(hand: readonly number[], prev: Pattern | null): number[][] {
  const pool = groupCards(hand);
  const found: { cards: number[]; pattern: Pattern }[] = [];
  const seen = new Set<string>();

  const add = (cards: readonly number[]): void => {
    if (cards.length === 0) {
      return;
    }
    const sorted = sortCards(cards);
    const key = sorted.join(',');
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    const pattern = identifyPattern(sorted);
    if (!pattern || !canBeat(pattern, prev)) {
      return;
    }
    found.push({ cards: sorted, pattern });
  };

  const need: PatternType | null = prev ? prev.type : null;
  const all = need === null;

  // 单张
  if (all || need === 'SINGLE') {
    for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
      if (pool[value].length > 0) {
        add([pool[value][0]]);
      }
    }
  }
  // 对子
  if (all || need === 'PAIR') {
    for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
      if (pool[value].length >= 2) {
        add(pool[value].slice(0, 2));
      }
    }
  }
  // 三张 / 三带一 / 三带二
  if (all || need === 'TRIPLE' || need === 'TRIPLE_ONE' || need === 'TRIPLE_PAIR') {
    for (let triple = MIN_VALUE; triple <= MAX_VALUE; triple += 1) {
      if (pool[triple].length < 3) {
        continue;
      }
      const base = pool[triple].slice(0, 3);
      if (all || need === 'TRIPLE') {
        add(base);
      }
      if (all || need === 'TRIPLE_ONE') {
        for (let other = MIN_VALUE; other <= MAX_VALUE; other += 1) {
          if (other === triple || pool[other].length === 0) {
            continue;
          }
          add([...base, pool[other][0]]);
        }
      }
      if (all || need === 'TRIPLE_PAIR') {
        for (let other = MIN_VALUE; other <= MAX_VALUE; other += 1) {
          if (other === triple || pool[other].length < 2) {
            continue;
          }
          add([...base, ...pool[other].slice(0, 2)]);
        }
      }
    }
  }
  // 顺子（从 start 起逐张向右延伸，长度 ≥5 每加一张就多一个候选）
  if (all || need === 'STRAIGHT') {
    for (let start = MIN_VALUE; start + 4 <= MAX_STRAIGHT_VALUE; start += 1) {
      const cards: number[] = [];
      for (let value = start; value <= MAX_STRAIGHT_VALUE; value += 1) {
        if (pool[value].length === 0) {
          break;
        }
        cards.push(pool[value][0]);
        if (cards.length >= 5) {
          add(cards);
        }
      }
    }
  }
  // 连对（同理，长度 ≥3 对 = 6 张）
  if (all || need === 'DOUBLE_STRAIGHT') {
    for (let start = MIN_VALUE; start + 2 <= MAX_STRAIGHT_VALUE; start += 1) {
      const cards: number[] = [];
      for (let value = start; value <= MAX_STRAIGHT_VALUE; value += 1) {
        if (pool[value].length < 2) {
          break;
        }
        cards.push(...pool[value].slice(0, 2));
        if (cards.length >= 6) {
          add(cards);
        }
      }
    }
  }
  // 飞机系列（连续三张 ≥2 组；同样从 start 起逐组向右延伸）
  if (all || need === 'PLANE' || need === 'PLANE_SINGLE' || need === 'PLANE_PAIR') {
    for (let start = MIN_VALUE; start + 1 <= MAX_STRAIGHT_VALUE; start += 1) {
      const segment: number[] = [];
      const base: number[] = [];
      for (let value = start; value <= MAX_STRAIGHT_VALUE; value += 1) {
        if (pool[value].length < 3) {
          break;
        }
        segment.push(value);
        base.push(...pool[value].slice(0, 3));
        if (segment.length < 2) {
          continue;
        }
        if (all || need === 'PLANE') {
          add(base);
        }
        if (all || need === 'PLANE_SINGLE') {
          const kickers = collectKickers(pool, segment, segment.length, 1);
          if (kickers) {
            add([...base, ...kickers]);
          }
        }
        if (all || need === 'PLANE_PAIR') {
          const kickers = collectKickers(pool, segment, segment.length, 2);
          if (kickers) {
            add([...base, ...kickers]);
          }
        }
      }
    }
  }
  // 四带二
  if (all || need === 'FOUR_TWO_SINGLE' || need === 'FOUR_TWO_PAIR') {
    for (let quad = MIN_VALUE; quad <= MAX_VALUE; quad += 1) {
      if (pool[quad].length !== 4) {
        continue;
      }
      const base = pool[quad].slice(0, 4);
      if (all || need === 'FOUR_TWO_SINGLE') {
        const rest: number[] = [];
        for (let other = MIN_VALUE; other <= MAX_VALUE && rest.length < 2; other += 1) {
          if (other === quad) {
            continue;
          }
          for (const card of pool[other]) {
            if (rest.length < 2) {
              rest.push(card);
            }
          }
        }
        if (rest.length === 2) {
          add([...base, ...rest]);
        }
      }
      if (all || need === 'FOUR_TWO_PAIR') {
        const kickers = collectKickers(pool, [quad], 2, 2);
        if (kickers) {
          add([...base, ...kickers]);
        }
      }
    }
  }
  // 炸弹 / 王炸：任何时候都是候选（`canBeat` 会过滤掉压不住的情形）
  for (let quad = MIN_VALUE; quad <= MAX_VALUE; quad += 1) {
    if (pool[quad].length === 4) {
      add(pool[quad].slice(0, 4));
    }
  }
  if (pool[SMALL_JOKER].length > 0 && pool[BIG_JOKER].length > 0) {
    add([pool[SMALL_JOKER][0], pool[BIG_JOKER][0]]);
  }

  const weightOf = (pattern: Pattern): number =>
    pattern.type === 'ROCKET' ? 2 : pattern.type === 'BOMB' ? 1 : 0;
  found.sort(
    (a, b) =>
      weightOf(a.pattern) - weightOf(b.pattern) ||
      a.pattern.compareKey - b.pattern.compareKey ||
      a.pattern.size - b.pattern.size ||
      a.cards[0] - b.cards[0],
  );
  return found.map((item) => item.cards);
}

/** 手牌拆分结果。 */
export interface HandSplit {
  /** 互不相交的合法组合（并集 = 整手牌）。 */
  groups: number[][];
  /** 拆出来的组数。 */
  count: number;
  /** 组合之外不应有剩余（恒为空，留字段便于调试）。 */
  leftover: number[];
}

/**
 * 把手牌贪心拆成互不相交的合法组合（AI 出牌规划 / 提示用）。
 *
 * 顺序：王炸 → 炸弹 → 飞机 → 连对 → 顺子 → 三张 → 对子 → 单张。
 *
 * @param hand 手牌
 */
export function handSplits(hand: readonly number[]): HandSplit {
  const pool = groupCards(hand);
  const cursor = new Array<number>(VALUE_SLOTS).fill(0);
  const remain = (value: number): number => pool[value].length - cursor[value];
  const take = (value: number, n: number): number[] => {
    const cards = pool[value].slice(cursor[value], cursor[value] + n);
    cursor[value] += n;
    return cards;
  };

  const groups: number[][] = [];

  // ① 王炸
  if (remain(SMALL_JOKER) > 0 && remain(BIG_JOKER) > 0) {
    groups.push([...take(SMALL_JOKER, 1), ...take(BIG_JOKER, 1)]);
  }
  // ② 炸弹
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    while (remain(value) === 4) {
      groups.push(take(value, 4));
    }
  }
  // ③ 飞机（纯）
  for (let start = MIN_VALUE; start + 1 <= MAX_STRAIGHT_VALUE; start += 1) {
    let length = 0;
    while (start + length <= MAX_STRAIGHT_VALUE && remain(start + length) >= 3) {
      length += 1;
    }
    for (let k = length; k >= 2; k -= 1) {
      const cards: number[] = [];
      for (let index = 0; index < k; index += 1) {
        cards.push(...take(start + index, 3));
      }
      groups.push(cards);
      start += k - 1;
      break;
    }
  }
  // ④ 连对
  for (let start = MIN_VALUE; start + 2 <= MAX_STRAIGHT_VALUE; start += 1) {
    let length = 0;
    while (start + length <= MAX_STRAIGHT_VALUE && remain(start + length) >= 2) {
      length += 1;
    }
    if (length >= 3) {
      const cards: number[] = [];
      for (let index = 0; index < length; index += 1) {
        cards.push(...take(start + index, 2));
      }
      groups.push(cards);
      start += length - 1;
    }
  }
  // ⑤ 顺子
  for (let start = MIN_VALUE; start + 4 <= MAX_STRAIGHT_VALUE; start += 1) {
    let length = 0;
    while (start + length <= MAX_STRAIGHT_VALUE && remain(start + length) >= 1) {
      length += 1;
    }
    if (length >= 5) {
      const cards: number[] = [];
      for (let index = 0; index < length; index += 1) {
        cards.push(...take(start + index, 1));
      }
      groups.push(cards);
      start += length - 1;
    }
  }
  // ⑥ 三张
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    while (remain(value) >= 3) {
      groups.push(take(value, 3));
    }
  }
  // ⑦ 对子
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    while (remain(value) >= 2) {
      groups.push(take(value, 2));
    }
  }
  // ⑧ 单张
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    while (remain(value) >= 1) {
      groups.push(take(value, 1));
    }
  }

  const leftover: number[] = [];
  for (let value = MIN_VALUE; value <= MAX_VALUE; value += 1) {
    leftover.push(...pool[value].slice(cursor[value]));
  }
  assertLegal(leftover.length === 0, `手牌拆分后仍有剩余：${leftover.join(',')}`);

  return { groups, count: groups.length, leftover };
}

/** 一手牌的点数序列（日志/提示用）。 */
export function valuesLabel(cards: readonly number[]): string {
  return sortCards(cards)
    .map((card) => valueLabel(card >= 52 ? (card === 52 ? SMALL_JOKER : BIG_JOKER) : MIN_VALUE + (card % 13)))
    .join(' ');
}
