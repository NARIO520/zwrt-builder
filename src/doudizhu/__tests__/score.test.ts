import { describe, expect, it } from 'vitest';

import { InvariantError } from '../../core/assert';
import { assertDeltaZero, calcMultiplier, calcSettle, springMultiplier } from '../score';
import type { DdSettleInput } from '../score';

/**
 * G8 · 倍率与结算（m1–m16）—— **D-11 配对相乘 + 64 倍封顶**。
 *
 * `M_i = 叫分 × mult_地主 × mult_农民i × 2^(炸弹+王炸) × 春天`，`S_i = B × min(64, M_i)`。
 * 封顶卡在**倍率**上，不是金额上。
 */

/** 造一份结算输入（默认：地主 0、农民 1/2、三家 ×1、叫 3、无炸弹、无春天、B=1、封顶 64）。 */
function input(patch: Partial<DdSettleInput> = {}): DdSettleInput {
  return {
    landlord: 0,
    landlordWin: true,
    callScore: 3,
    mult: [1, 1, 1],
    bombCount: 0,
    rocketCount: 0,
    springMult: 1,
    baseScore: 1,
    capMultiplier: 64,
    ...patch,
  };
}

describe('G8 · 战斗结算（配对相乘）', () => {
  it('m1 B=1 叫 3 全×1 地主胜 → M=3 → [+6,-3,-3]', () => {
    expect(calcSettle(input()).delta).toEqual([6, -3, -3]);
  });

  it('m2 地主 ×4 参与：M=2×4×1×2=16 → [+32,-16,-16]（旧口径会是 +8）', () => {
    const result = calcSettle(
      input({ callScore: 2, mult: [4, 1, 1], bombCount: 1 }),
    );
    expect(result.multiplier[1]).toBe(16);
    expect(result.delta).toEqual([32, -16, -16]);
    expect(result.delta[0]).not.toBe(8);
  });

  it('m3 农民胜且两家倍率不同：A=24 / B=12 → [-36,+24,+12]', () => {
    const result = calcSettle(
      input({ landlordWin: false, mult: [2, 2, 1], bombCount: 1 }),
    );
    expect(result.multiplier[1]).toBe(24);
    expect(result.multiplier[2]).toBe(12);
    expect(result.delta).toEqual([-36, 24, 12]);
  });

  it('m4 GDD 原例：B=2 叫3 地主×2 A×2 B×1 1炸 地主胜 → [+72,-48,-24]', () => {
    const result = calcSettle(
      input({ baseScore: 2, mult: [2, 2, 1], bombCount: 1 }),
    );
    expect(result.S[1]).toBe(48);
    expect(result.S[2]).toBe(24);
    expect(result.delta).toEqual([72, -48, -24]);
    // 旧口径（只乘农民倍率）会是 +36/-24/-12
    expect(result.delta).not.toEqual([36, -24, -12]);
  });

  it('m5 同 m4 但农民胜 → [-72,+48,+24]（地主一次付两份）', () => {
    const result = calcSettle(
      input({ baseScore: 2, mult: [2, 2, 1], bombCount: 1, landlordWin: false }),
    );
    expect(result.delta).toEqual([-72, 48, 24]);
  });

  it('m6 地主倍率 1 → 4 结果必须变（D-11 第一护栏）', () => {
    const one = calcSettle(input({ mult: [1, 1, 1] }));
    const four = calcSettle(input({ mult: [4, 1, 1] }));
    expect(one.delta).toEqual([6, -3, -3]);
    expect(four.delta).toEqual([24, -12, -12]);
    expect(four.delta[0]).not.toBe(one.delta[0]);
  });

  it('m7 农民胜按各自倍率分开算：A×4 / B×1 → [-15,+12,+3]（D-11 第二护栏）', () => {
    const result = calcSettle(input({ landlordWin: false, mult: [1, 4, 1] }));
    expect(result.delta).toEqual([-15, 12, 3]);
    expect(result.S[1]).not.toBe(result.S[2]); // 两个农民结果必须不等
  });

  it('m8/m9/m10 倍数指数：1 炸=2、1 王炸=2、2炸+1王炸=8', () => {
    expect(calcMultiplier(input({ callScore: 1, bombCount: 1 }), 1)).toBe(2);
    expect(calcMultiplier(input({ callScore: 1, rocketCount: 1 }), 1)).toBe(2);
    expect(calcMultiplier(input({ callScore: 1, bombCount: 2, rocketCount: 1 }), 1)).toBe(8);
  });

  it('m9b 1 王炸 + 1 炸弹 = 2^(1+1) = 4（两张王只算一个 rocket）', () => {
    expect(calcMultiplier(input({ callScore: 1, bombCount: 1, rocketCount: 1 }), 1)).toBe(4);
  });

  it('m11–m14 春天 / 反春天判定', () => {
    expect(
      springMultiplier({
        landlordWin: true,
        landlordPlayCount: 5,
        farmerPlayCounts: [0, 0],
        enableSpring: true,
      }),
    ).toBe(2);
    expect(
      springMultiplier({
        landlordWin: false,
        landlordPlayCount: 1,
        farmerPlayCounts: [3, 4],
        enableSpring: true,
      }),
    ).toBe(2);
    expect(
      springMultiplier({
        landlordWin: true,
        landlordPlayCount: 5,
        farmerPlayCounts: [1, 0],
        enableSpring: true,
      }),
    ).toBe(1);
    expect(
      springMultiplier({
        landlordWin: false,
        landlordPlayCount: 2,
        farmerPlayCounts: [3, 4],
        enableSpring: true,
      }),
    ).toBe(1);
  });

  it('m15 enableSpring=false → 春天恒为 1，结果与 m1 相同', () => {
    const spring = springMultiplier({
      landlordWin: true,
      landlordPlayCount: 5,
      farmerPlayCounts: [0, 0],
      enableSpring: false,
    });
    expect(spring).toBe(1);
    expect(calcSettle(input({ springMult: spring })).delta).toEqual([6, -3, -3]);
  });

  it('m16 封顶卡在倍率上：raw 768 → 封顶 64 → [-128,+64,+64]；cap=null → [-1536,+768,+768]', () => {
    const base = {
      landlordWin: false,
      callScore: 3 as const,
      mult: [4, 1, 1] as [number, number, number],
      bombCount: 5,
      rocketCount: 0,
      springMult: 2 as const,
      baseScore: 1 as const,
    };
    const capped = calcSettle(input({ ...base, capMultiplier: 64 }));
    expect(capped.delta).toEqual([-128, 64, 64]);
    expect(capped.S[1]).toBe(64); // 不是 B×768
    expect(capped.capped).toBe(true);
    expect(capped.multiplier[1]).toBe(64);

    const uncapped = calcSettle(input({ ...base, capMultiplier: null }));
    expect(uncapped.delta).toEqual([-1536, 768, 768]);
    expect(uncapped.capped).toBe(false);
  });

  it('封顶是「倍率」而不是「金额」：B=5 时仍按 64 倍算（=320）', () => {
    const result = calcSettle(
      input({ baseScore: 5, landlordWin: false, mult: [4, 1, 1], bombCount: 5, springMult: 2 }),
    );
    expect(result.multiplier[1]).toBe(64);
    expect(result.S[1]).toBe(320); // 64 × 5；若错封金额会是 min(64, 3840)=64
    expect(result.delta).toEqual([-640, 320, 320]);
  });

  it('任何结算 delta 都是 3 元组且和为 0（assertDeltaZero 支持任意长度）', () => {
    const result = calcSettle(input({ landlordWin: false, mult: [2, 4, 2], bombCount: 2 }));
    expect(result.delta).toHaveLength(3);
    expect(result.delta.reduce((sum, value) => sum + value, 0)).toBe(0);
    expect(() => assertDeltaZero(result.delta)).not.toThrow();
  });

  it('assertDeltaZero 对 4 元组同样有效（麻将复用），不平则抛错', () => {
    expect(() => assertDeltaZero([1, -1, 2, -2])).not.toThrow();
    expect(() => assertDeltaZero([1, -1, 2, -1])).toThrow(InvariantError);
  });

  it('结算明细里带上「地主加倍 ×N」与「自己 ×M」，UI 不必硬编码', () => {
    const result = calcSettle(input({ mult: [2, 4, 1], bombCount: 1 }));
    const text = result.items.map((item) => item.label).join(' | ');
    expect(text).toContain('地主加倍 ×2');
    expect(text).toContain('自己 ×4');
    expect(text).toContain('2^1');
    expect(text).toContain('地主胜');
  });
});
