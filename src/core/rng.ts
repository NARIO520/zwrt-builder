/**
 * 确定性随机数（mulberry32）。
 *
 * 为什么不用 `Math.random()`：reducer 必须是纯函数，随机数一律走 `state.rngState`，
 * 由 reducer 显式推进 → 同一种子可重放、bug 可复现、单测可断言精确牌局。
 *
 * 所有函数都是纯函数：不读时间、不读全局状态、不修改入参。
 */

const UINT32_RANGE = 4294967296; // 2^32

/** 一次随机推进的结果：推进后的种子 + [0,1) 的随机值。 */
export interface RngStep {
  readonly state: number;
  readonly value: number;
}

/** 把任意数值归一化成 uint32 种子。 */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return 1;
  }
  return Math.abs(Math.trunc(seed)) >>> 0;
}

/**
 * 推进一步 mulberry32。
 *
 * @param state 当前种子（非负整数，内部会 `>>> 0`）
 * @returns 推进后的种子与 [0,1) 的随机值
 */
export function nextRandom(state: number): RngStep {
  const advanced = (state + 0x6d2b79f5) >>> 0;
  let t = advanced;
  t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
  t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;
  const value = ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
  return { state: advanced, value };
}

/**
 * 取 [0, maxExclusive) 的整数。
 *
 * @param state 当前种子
 * @param maxExclusive 上界（不含），<= 0 时返回 0
 */
export function nextInt(state: number, maxExclusive: number): RngStep {
  const step = nextRandom(state);
  if (maxExclusive <= 1) {
    return { state: step.state, value: 0 };
  }
  return { state: step.state, value: Math.floor(step.value * maxExclusive) };
}

/**
 * Fisher–Yates 洗牌，并把推进后的种子一起返回（引擎据此更新 `state.rngState`）。
 *
 * @param items 原始数组，**不会被修改**
 * @param state 当前种子
 */
export function shuffleWithState<T>(
  items: readonly T[],
  state: number,
): { items: T[]; state: number } {
  const out = items.slice();
  let seed = state >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    const step = nextRandom(seed);
    seed = step.state;
    const j = Math.floor(step.value * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return { items: out, state: seed };
}

/**
 * 洗牌（只要结果，不要新种子）。同一 `state` 两次调用结果逐项相等。
 *
 * @param items 原始数组，**不会被修改**
 * @param state 当前种子
 */
export function shuffle<T>(items: readonly T[], state: number): T[] {
  return shuffleWithState(items, state).items;
}

/**
 * 从若干权重中按权重抽取下标（权重需为非负数，全 0 时退化为等概率）。
 *
 * @param state 当前种子
 * @param weights 权重数组
 */
export function weightedIndex(state: number, weights: readonly number[]): RngStep {
  const total = weights.reduce((sum, w) => sum + (w > 0 ? w : 0), 0);
  const step = nextRandom(state);
  if (total <= 0 || weights.length === 0) {
    return { state: step.state, value: 0 };
  }
  let cursor = step.value * total;
  for (let i = 0; i < weights.length; i += 1) {
    cursor -= weights[i] > 0 ? weights[i] : 0;
    if (cursor < 0) {
      return { state: step.state, value: i };
    }
  }
  return { state: step.state, value: weights.length - 1 };
}
