/**
 * QA 独立验证 · 斗地主结算（PRD §3.2.5 v1.2 配对相乘 + P0-24 三条 GWT，ARCHITECTURE §15.3.5）。
 *
 * 唯一公式：`M_i = 叫分 × mult_地主 × mult_农民i × 2^(炸弹+王炸) × 春天`，
 * `M_i = min(cap=64, M_i)`，`S_i = B × M_i`；封顶卡在**倍率**上，不是金额上。
 */

import { describe, expect, it } from 'vitest';
import { InvariantError } from '../core/assert';
import {
  assertDeltaZero,
  calcMultiplier,
  calcSettle,
  multiplierLabel,
  springMultiplier,
  springTypeOf,
} from '../doudizhu/score';
import type { DdSettleInput } from '../doudizhu/score';
import type { DdSeat } from '../doudizhu/types';

const base = (overrides: Partial<DdSettleInput> = {}): DdSettleInput => ({
  landlord: 0,
  landlordWin: true,
  callScore: 3,
  mult: [1, 1, 1],
  bombCount: 0,
  rocketCount: 0,
  springMult: 1,
  baseScore: 1,
  capMultiplier: 64,
  ...overrides,
});

describe('斗地主 · 基础结算（三家零和）', () => {
  it('叫分 3、三家不加倍、无炸弹：地主 +6，两农民各 -3', () => {
    const result = calcSettle(base());
    expect(result.S).toEqual([0, 3, 3]);
    expect(result.delta).toEqual([6, -3, -3]);
    expect(result.delta.reduce((sum, value) => sum + value, 0)).toBe(0);
  });

  it('地主倍率必须参与（地主 ×4 → 12 倍，而不是 3 倍）', () => {
    const result = calcSettle(base({ mult: [4, 1, 1] }));
    expect(result.multiplier[1]).toBe(12);
    expect(result.delta).toEqual([24, -12, -12]);
  });

  it('农民胜时地主一次付两份，两个农民各按自己的倍率收（结果可以不等）', () => {
    const result = calcSettle(
      base({ landlordWin: false, mult: [1, 4, 1], callScore: 3 }),
    );
    expect(result.S).toEqual([0, 12, 3]);
    expect(result.delta).toEqual([-15, 12, 3]);
    expect(result.delta.reduce((sum, value) => sum + value, 0)).toBe(0);
  });

  it('地主在座位 1 时 map 不能错位', () => {
    const result = calcSettle(base({ landlord: 1 as DdSeat }));
    expect(result.S).toEqual([3, 0, 3]);
    expect(result.delta).toEqual([-3, 6, -3]);
  });

  it('炸弹与王炸都计指数：2 炸 + 1 王炸 → ×2^3', () => {
    const result = calcSettle(base({ bombCount: 2, rocketCount: 1 }));
    expect(result.multiplier[1]).toBe(24);
    expect(result.delta).toEqual([48, -24, -24]);
  });

  it('零和断言按 3 元组通用（不平要炸）', () => {
    expect(() => assertDeltaZero([6, -3, -3])).not.toThrow();
    expect(() => assertDeltaZero([6, -3, -2])).toThrow(InvariantError);
  });
});

describe('斗地主 · P0-24 GWT ①：配对相乘（未封顶）', () => {
  const input = base({
    capMultiplier: null,
    baseScore: 2,
    callScore: 3,
    mult: [2, 2, 1],
    bombCount: 1,
  });

  it('S_A = 48、S_B = 24（v1.1 旧口径 24/12 已作废）', () => {
    const result = calcSettle(input);
    expect(result.S).toEqual([0, 48, 24]);
    expect(result.capped).toBe(false);
  });

  it('地主胜：地主 +72（收 A48 + B24）', () => {
    expect(calcSettle({ ...input, landlordWin: true }).delta).toEqual([72, -48, -24]);
  });

  it('农民胜：地主 -72（付 A48 + B24）', () => {
    expect(calcSettle({ ...input, landlordWin: false }).delta).toEqual([-72, 48, 24]);
  });

  it('反向断言（防回退）：绝不能出现 24 / 12 / 收 36 / 付 48', () => {
    const win = calcSettle({ ...input, landlordWin: true });
    expect(win.S[1]).not.toBe(24);
    expect(win.S[2]).not.toBe(12);
    expect(win.delta[0]).not.toBe(36);
    const lose = calcSettle({ ...input, landlordWin: false });
    expect(lose.delta[0]).not.toBe(-48);
  });
});

describe('斗地主 · P0-24 GWT ②：输赢对称性', () => {
  it('同一组倍率下，地主与每个农民之间流转的金额在胜/负两种结果下完全相等', () => {
    const input = base({ callScore: 2, mult: [2, 4, 1], bombCount: 1, capMultiplier: null });
    const win = calcSettle({ ...input, landlordWin: true });
    const lose = calcSettle({ ...input, landlordWin: false });

    expect(win.S).toEqual(lose.S); // 每家的金额与胜负无关
    expect(Math.abs(win.delta[1])).toBe(Math.abs(lose.delta[1]));
    expect(Math.abs(win.delta[2])).toBe(Math.abs(lose.delta[2]));
    expect(Math.abs(win.delta[0])).toBe(Math.abs(lose.delta[0]));
    // 方向相反
    expect(win.delta.map((value) => -value)).toEqual(lose.delta);
  });

  it('农民加倍在「赢」和「输」两个方向都生效（对称性正是 v1.2 修正的原因）', () => {
    const input = base({ landlordWin: false, callScore: 3, mult: [1, 4, 1] });
    const lose = calcSettle({ ...input, landlordWin: true });
    // 农民 A 加倍 ×4：赢时收 12，输时付 12（不是「只在赢时放大」）
    expect(calcSettle(input).delta[1]).toBe(12);
    expect(lose.delta[1]).toBe(-12);
  });
});

describe('斗地主 · P0-24 GWT ③：封顶截断（卡倍率，不卡金额）', () => {
  const input = base({
    callScore: 3,
    mult: [4, 4, 4],
    bombCount: 3,
    springMult: 2,
  });

  it('raw = 3×4×4×2^3×2 = 768 → min(768, 64) = 64，每家 S = 64（不是 768）', () => {
    const result = calcSettle(input);
    expect(result.capped).toBe(true);
    expect(result.multiplier[1]).toBe(64);
    expect(result.S).toEqual([0, 64, 64]);
    expect(result.delta).toEqual([128, -64, -64]);
    expect(result.S[1]).not.toBe(768);
  });

  it('关闭封顶（capMultiplier = null）时同参应得 768（开关真实生效）', () => {
    const result = calcSettle({ ...input, capMultiplier: null });
    expect(result.S).toEqual([0, 768, 768]);
    expect(result.delta).toEqual([1536, -768, -768]);
    expect(result.capped).toBe(false);
  });

  it('封顶卡在倍率上：B=5 时 S = 5 × 64 = 320（不是 min(64, 金额) = 64）', () => {
    const result = calcSettle({ ...input, baseScore: 5 });
    expect(result.multiplier[1]).toBe(64);
    expect(result.S).toEqual([0, 320, 320]);
    expect(result.S[1]).not.toBe(64);
  });

  it('未触发封顶时 capped = false', () => {
    expect(calcSettle(base({ bombCount: 1 })).capped).toBe(false);
  });

  it('calcMultiplier 与 calcSettle 口径一致（单家可独立调用）', () => {
    const input2 = base({ mult: [2, 4, 1], bombCount: 1 });
    expect(calcMultiplier(input2, 1)).toBe(3 * 2 * 4 * 2);
    expect(calcMultiplier(input2, 2)).toBe(3 * 2 * 1 * 2);
  });
});

describe('斗地主 · 春天 / 反春天', () => {
  const spring = (over: Partial<Parameters<typeof springMultiplier>[0]>) =>
    springMultiplier({
      landlordWin: true,
      landlordPlayCount: 3,
      farmerPlayCounts: [0, 0],
      enableSpring: true,
      ...over,
    });

  it('春天：地主胜且两农民合计 0 手 → ×2', () => {
    expect(spring({ farmerPlayCounts: [0, 0] })).toBe(2);
    expect(springTypeOf({
      landlordWin: true,
      landlordPlayCount: 3,
      farmerPlayCounts: [0, 0],
      enableSpring: true,
    })).toBe('spring');
  });

  it('只要有一个农民出过牌就不是春天', () => {
    expect(spring({ farmerPlayCounts: [1, 0] })).toBe(1);
  });

  it('反春天：农民胜且地主只出过 1 手 → ×2', () => {
    expect(spring({ landlordWin: false, landlordPlayCount: 1 })).toBe(2);
    expect(spring({ landlordWin: false, landlordPlayCount: 2 })).toBe(1);
  });

  it('关闭春天开关 → 恒为 1', () => {
    expect(spring({ enableSpring: false })).toBe(1);
    expect(spring({ landlordWin: false, landlordPlayCount: 1, enableSpring: false })).toBe(1);
  });

  it('春天与反春天互斥（不会同时 ×4）', () => {
    const both = spring({ landlordWin: true, farmerPlayCounts: [0, 0], landlordPlayCount: 1 });
    expect(both).toBe(2); // 只乘一次
  });
});

describe('斗地主 · 结算文案（GDD 支柱 4「决策可见」）', () => {
  it('每个农民一行，且同时出现「地主加倍」与「自己加倍」', () => {
    const result = calcSettle(base({ mult: [2, 4, 1], bombCount: 1 }));
    const text = result.items.map((item) => item.label).join(' | ');
    expect(text).toContain('地主加倍 ×2');
    expect(text).toContain('自己 ×4');
    expect(text).toContain('自己 ×1');
  });

  it('封顶时文案标注封顶值', () => {
    const result = calcSettle(
      base({ callScore: 3, mult: [4, 4, 4], bombCount: 3, springMult: 2 }),
    );
    const text = result.items.map((item) => item.label).join(' | ');
    expect(text).toContain('封顶 64');
    expect(multiplierLabel(768, 64, 64)).toContain('768');
    expect(multiplierLabel(12, 12, 64)).toBe('12 倍');
  });
});
