/**
 * 斗地主测试用的牌面构造工具（不是测试用例文件，Vitest 不会把它当测试跑）。
 *
 * 输入是人类可读的点数串，输出是互不重复的牌 id（同一副牌里一个点数最多 4 张）。
 */

import { BIG_JOKER, SMALL_JOKER } from '../cards';

/** 点数串里的一个字符 → 点数（3..17）。 */
function charToValue(char: string): number {
  if (char === 'T') {
    return 10;
  }
  if (char === 'J') {
    return 11;
  }
  if (char === 'Q') {
    return 12;
  }
  if (char === 'K') {
    return 13;
  }
  if (char === 'A') {
    return 14;
  }
  if (char === '2') {
    return 15;
  }
  if (char === 'w') {
    return SMALL_JOKER;
  }
  if (char === 'W') {
    return BIG_JOKER;
  }
  const value = Number(char);
  if (!Number.isInteger(value) || value < 3 || value > 9) {
    throw new SyntaxError(`无法解析的牌面字符：${char}`);
  }
  return value;
}

/**
 * 点数串 → 点数数组。空格/逗号/竖线被忽略。
 *
 * 例：`parseValues('34567')`、`parseValues('3 3 4 4 5 5')`。
 */
export function parseValues(text: string): number[] {
  return text
    .replace(/[\s,|]/g, '')
    .split('')
    .map(charToValue);
}

/**
 * 点数数组 → 互不重复的牌 id（同点数按花色递增）。
 *
 * @param values 点数数组（同一张牌最多 4 次）
 */
export function cardsOfValues(values: readonly number[]): number[] {
  const used = new Map<number, number>();
  const out: number[] = [];
  for (const value of values) {
    const usedCount = used.get(value) ?? 0;
    used.set(value, usedCount + 1);
    if (value === SMALL_JOKER) {
      out.push(52);
      continue;
    }
    if (value === BIG_JOKER) {
      out.push(53);
      continue;
    }
    if (usedCount > 3) {
      throw new RangeError(`点数 ${value} 超过 4 张（一副牌只有 4 张）`);
    }
    out.push(value - 3 + usedCount * 13);
  }
  return out;
}

/** 点数串 → 牌 id 数组。 */
export function cardsOf(text: string): number[] {
  return cardsOfValues(parseValues(text));
}

/** 点数串 → 牌 id 数组（两副合并时用，等价于 `[...cardsOf(a), ...cardsOf(b)]` 但共享计数）。 */
export function cardsOfParts(...parts: readonly string[]): number[] {
  const values: number[] = [];
  for (const part of parts) {
    values.push(...parseValues(part));
  }
  return cardsOfValues(values);
}
