/**
 * 斗地主结算（T04.5，D-11 配对相乘 + 64 倍封顶）。
 *
 * 唯一公式（不要回查 GDD 旧口径）：
 * ```
 * M_i = 叫分 × mult_地主 × mult_农民i × 2^(炸弹数 + 王炸数) × 春天倍率
 * M_i = MIN(capMultiplier = 64, M_i)          // ★ 默认 64 倍封顶；null 可关闭
 * S_i = B × M_i                                // B ∈ {1,2,5}
 *
 * 地主胜：农民 i 各付 S_i 给地主      delta[farmer_i] = -S_i, delta[landlord] = +Σ S_i
 * 农民胜：地主付每位农民 S_i          delta[farmer_i] = +S_i, delta[landlord] = -Σ S_i
 * ```
 *
 * 两个最容易写错的点：
 * 1. `delta[landlord]` 是**两家之和**（农民胜时地主一次付两份）。
 * 2. 封顶卡在**倍率**上（`min(cap, M_i)`），不是卡在金额上（`min(cap, S_i)`）——B=5 时差 5 倍。
 *
 * `delta` 是 **3 元组**（斗地主只有三家），断言按 `delta.length` 通用，不写死 4。
 *
 * 本文件零 DOM、零随机、纯函数。
 */

import { InvariantError } from '../core/assert';
import type { BaseScore } from '../game/config';
import { DD_ALL_SEATS, farmersOf, seatLabel } from './types';
import type { DdSeat, DdSettleItem, SpringType } from './types';

/** 默认封顶倍数（D-11）。 */
export const DEFAULT_CAP_MULTIPLIER = 64;

/** 结算输入。 */
export interface DdSettleInput {
  landlord: DdSeat;
  landlordWin: boolean;
  callScore: 1 | 2 | 3;
  /** 三家加倍倍率 1 / 2 / 4（下标 = 座位）。 */
  mult: [number, number, number];
  /** 炸弹数（不含王炸）。 */
  bombCount: number;
  /** 王炸数（两张王 = 一个 rocket，只算 1 次）。 */
  rocketCount: number;
  /** 春天倍率（1 或 2，由 `springMultiplier` 算出）。 */
  springMult: 1 | 2;
  baseScore: BaseScore;
  /** 倍数封顶；`null` = 不封顶。 */
  capMultiplier: number | null;
}

/** 结算结果。 */
export interface DdSettleResult {
  delta: [number, number, number];
  /** 每位农民的应付/应收金额（地主位恒为 0）。 */
  S: [number, number, number];
  /** 每家最终生效的倍率（地主位为 0）。 */
  multiplier: [number, number, number];
  items: DdSettleItem[];
  /** 是否触发了封顶。 */
  capped: boolean;
}

/**
 * 零和不变式：`delta` 各项之和必须为 0（**按数组长度通用**，支持 3 元组）。
 *
 * @param delta 任意长度的分数变化数组
 */
export function assertDeltaZero(delta: readonly number[]): void {
  let sum = 0;
  for (const value of delta) {
    sum += value;
  }
  if (sum !== 0) {
    throw new InvariantError(`结算分数不平：${delta.length} 家之和 = ${sum}（${delta.join(', ')}）`);
  }
}

/**
 * 春天 / 反春天倍率（互斥）。
 *
 * - 春天（×2）：**地主胜** 且 两家农民合计出牌 0 手
 * - 反春天（×2）：**农民胜** 且 地主只出过 1 手
 * - `enableSpring === false` → 恒为 1
 *
 * @param input 判定输入
 */
export function springMultiplier(input: {
  landlordWin: boolean;
  landlordPlayCount: number;
  farmerPlayCounts: readonly [number, number];
  enableSpring: boolean;
}): 1 | 2 {
  if (!input.enableSpring) {
    return 1;
  }
  const farmerTotal = input.farmerPlayCounts[0] + input.farmerPlayCounts[1];
  if (input.landlordWin && farmerTotal === 0) {
    return 2;
  }
  if (!input.landlordWin && input.landlordPlayCount === 1) {
    return 2;
  }
  return 1;
}

/** 春天类型（用于展示与事件）。 */
export function springTypeOf(input: {
  landlordWin: boolean;
  landlordPlayCount: number;
  farmerPlayCounts: readonly [number, number];
  enableSpring: boolean;
}): SpringType {
  const mult = springMultiplier(input);
  if (mult === 1) {
    return 'none';
  }
  return input.landlordWin ? 'spring' : 'antiSpring';
}

/**
 * 单家最终倍率 `M_i`（★ 配对相乘：地主侧 × 该农民侧都乘进去）。
 *
 * @param input 结算输入
 * @param farmer 农民座位
 */
export function calcMultiplier(input: DdSettleInput, farmer: DdSeat): number {
  const raw =
    input.callScore *
    input.mult[input.landlord] *
    input.mult[farmer] *
    2 ** (input.bombCount + input.rocketCount) *
    input.springMult;
  return input.capMultiplier === null ? raw : Math.min(input.capMultiplier, raw);
}

/**
 * 本局结算（三家 `delta` + 每家金额 + 结算明细）。
 *
 * @param input 结算输入
 */
export function calcSettle(input: DdSettleInput): DdSettleResult {
  const delta: [number, number, number] = [0, 0, 0];
  const S: [number, number, number] = [0, 0, 0];
  const multiplier: [number, number, number] = [0, 0, 0];
  const items: DdSettleItem[] = [];
  const farmers = farmersOf(input.landlord);

  let capped = false;
  const rawMultiplier = (farmer: DdSeat): number =>
    input.callScore *
    input.mult[input.landlord] *
    input.mult[farmer] *
    2 ** (input.bombCount + input.rocketCount) *
    input.springMult;

  for (const farmer of farmers) {
    const raw = rawMultiplier(farmer);
    const m = calcMultiplier(input, farmer);
    if (m !== raw) {
      capped = true;
    }
    const s = input.baseScore * m;
    S[farmer] = s;
    multiplier[farmer] = m;
    if (input.landlordWin) {
      delta[farmer] -= s;
      delta[input.landlord] += s;
    } else {
      delta[farmer] += s;
      delta[input.landlord] -= s;
    }
    items.push({
      label:
        `${seatLabel(farmer)}：叫分 ${input.callScore} × 地主加倍 ×${input.mult[input.landlord]}` +
        ` × 自己 ×${input.mult[farmer]}` +
        (input.bombCount + input.rocketCount > 0
          ? ` × 2^${input.bombCount + input.rocketCount}`
          : '') +
        (input.springMult > 1 ? ` × 春天 ${input.springMult}` : '') +
        (m !== raw ? `（封顶 ${input.capMultiplier}）` : '') +
        ` = 倍率 ${m} × 底分 ${input.baseScore} = ${s} 分`,
      value: s,
      delta: input.landlordWin ? -s : s,
    });
  }

  items.push({
    label: input.landlordWin
      ? `地主胜：${seatLabel(input.landlord)} 收 ${S[farmers[0]] + S[farmers[1]]} 分（两家各付各的）`
      : `农民胜：${seatLabel(input.landlord)} 付 ${S[farmers[0]] + S[farmers[1]]} 分（两份）`,
    value: S[farmers[0]] + S[farmers[1]],
    delta: delta[input.landlord],
  });

  assertDeltaZero(delta);
  return { delta, S, multiplier, items, capped };
}

/** 倍率文案（结算页用；封顶时显示原始值）。 */
export function multiplierLabel(raw: number, applied: number, cap: number | null): string {
  if (cap !== null && applied < raw) {
    return `${raw} 倍（封顶 ${cap}）`;
  }
  return `${applied} 倍`;
}

/** 三家座位列表（对外复用，避免各处重复写 `[0,1,2]`）。 */
export const SETTLE_SEATS: readonly DdSeat[] = DD_ALL_SEATS;
