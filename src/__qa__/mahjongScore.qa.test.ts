/**
 * QA 独立验证 · 麻将结算层（ARCHITECTURE §15.2.3 支付结构 / §15.2.4 刮风下雨 / §15.2.5 流局）。
 *
 * 只测「钱怎么走」，番数由 `mahjongFan.qa.test.ts` 覆盖。
 * 所有断言都额外校验零和：四家 delta 之和必须为 0（分数不能凭空产生/消失）。
 */

import { describe, expect, it } from 'vitest';
import { InvariantError } from '../core/assert';
import type { Seat } from '../core/types';
import { MAHJONG_DEFAULT } from '../game/config';
import { createHuContext } from '../mahjong/fan';
import {
  assertZeroSum,
  isHuaZhu,
  payGang,
  payHu,
  settleDraw,
} from '../mahjong/score';
import type { HuCandidate } from '../mahjong/score';
import { parseCounts } from '../mahjong/tiles';
import { mahjongState } from './qaHelpers';

const zero = (delta: readonly number[]): number => delta.reduce((sum, value) => sum + value, 0);

describe('麻将 · 刮风下雨（杠分 2 / 2 / 1）', () => {
  it('直杠：放杠者独付 2B（其余两家不动）', () => {
    const state = mahjongState();
    const result = payGang(state, 0, 'gangMing', 2);
    expect(result.delta).toEqual([2, 0, -2, 0]);
    expect(zero(result.delta)).toBe(0);
  });

  it('直杠没有付款方必须炸（否则杠分凭空消失）', () => {
    const state = mahjongState();
    expect(() => payGang(state, 0, 'gangMing', null)).toThrow(InvariantError);
  });

  it('暗杠：其余三家各付 2B（总收 6B），已胡玩家不付', () => {
    const state = mahjongState();
    expect(payGang(state, 0, 'gangAn', null).delta).toEqual([6, -2, -2, -2]);

    const withHu = mahjongState({ huFlags: [false, true, false, false] });
    expect(payGang(withHu, 0, 'gangAn', null).delta).toEqual([4, 0, -2, -2]);
  });

  it('补杠：其余三家各付 1B（总收 3B）—— 梯度 暗杠 6 > 补杠 3 > 直杠 2', () => {
    const state = mahjongState();
    expect(payGang(state, 0, 'gangBu', null).delta).toEqual([3, -1, -1, -1]);
  });

  it('底分 B=2 时杠分同步翻倍', () => {
    const state = mahjongState({ config: { ...MAHJONG_DEFAULT, baseScore: 2 } });
    expect(payGang(state, 1, 'gangMing', 3).delta).toEqual([0, 4, 0, -4]);
  });

  it('关闭刮风下雨：杠仍成立但不产生收付（四家全 0）', () => {
    const state = mahjongState({ config: { ...MAHJONG_DEFAULT, enableKongScore: false } });
    const result = payGang(state, 0, 'gangAn', null);
    expect(result.delta).toEqual([0, 0, 0, 0]);
  });

  it('关闭补杠付费：补杠不付分，但直杠/暗杠照旧', () => {
    const state = mahjongState({ config: { ...MAHJONG_DEFAULT, enableAddedKongPay: false } });
    expect(payGang(state, 0, 'gangBu', null).delta).toEqual([0, 0, 0, 0]);
    expect(payGang(state, 0, 'gangAn', null).delta).toEqual([6, -2, -2, -2]);
  });
});

describe('麻将 · 一炮多响（各家独立按自己的序位结算）', () => {
  const plain = parseCounts('123m 234s 456s 789p 55m'); // 平胡 1 番

  const candidates = (seats: readonly Seat[]): HuCandidate[] =>
    seats.map((seat) => ({ seat, ctx: createHuContext({ counts: plain }) }));

  it('两家同时胡：k = 1、2，点炮者合计付 1 + 2 = 3', () => {
    const state = mahjongState();
    const result = payHu(state, 0, candidates([1, 2]), 1);
    // k=1 → 平胡 1 番 ×1 = 1；k=2 → 1+序位1 = 2 番 ×2 = 2
    expect(result.delta).toEqual([-3, 1, 2, 0]);
    expect(zero(result.delta)).toBe(0);
    expect(result.per.map((item) => item.fan.totalFan)).toEqual([1, 2]);
  });

  it('序位由调用方传入的 baseK 决定（不能自己从 winOrder 反推）', () => {
    const state = mahjongState({ winOrder: [3] }); // 已有 1 人胡过
    const result = payHu(state, 0, candidates([1, 2]), 2);
    // k=2 → 2 番 ×2 = 2；k=3 → 3 番 ×4 = 4
    expect(result.delta).toEqual([-6, 2, 4, 0]);
    expect(zero(result.delta)).toBe(0);
  });

  it('一炮多响后再 push winOrder 不会让 k 整体 +1（重复结算必须抛错）', () => {
    const state = mahjongState();
    const once = payHu(state, 0, candidates([1, 2]), 1);
    // winOrder 里已有该座位 → 必须抛「重复结算」，而不是悄悄按 k=3/4 再算一遍
    expect(() => payHu({ ...state, winOrder: [1, 2] }, 0, candidates([1, 2]), 1)).toThrow(
      InvariantError,
    );
    expect(once.delta[0]).toBe(-3);
  });

  it('自摸不可能多家同时胡（传 2 个候选必须炸）', () => {
    const state = mahjongState();
    expect(() => payHu(state, null, candidates([1, 2]), 1)).toThrow(InvariantError);
  });
});

describe('麻将 · 流局结算（查花猪 / 查大叫 / 幸存奖励）', () => {
  /**
   * 剧本：
   * - 座位 0 已胡（不参与查叫查花猪，但要付幸存奖励）
   * - 座位 1 缺条且手里有条 → 花猪（向非花猪的座位 2/3 各赔 2B）
   * - 座位 2 缺万、无万、13 张散牌 → 未听牌（向听牌的座位 3 赔 B）
   * - 座位 3 缺万、无万、已听 5 筒
   */
  const script = () =>
    mahjongState({
      huFlags: [true, false, false, false],
      missing: [0, 1, 0, 0],
      counts: [
        parseCounts('123m 456m 789m 234s 55s'),
        parseCounts('1s 2s 3s 4s 5s 6s 7s 8s 9s 1p 2p 3p 4p'), // 含条 → 花猪
        parseCounts('1s 4s 7s 2s 5s 8s 1p 4p 7p 2p 5p 8p 9p'), // 全散张 → 未听
        parseCounts('111p 222p 333p 444p 5p'), // 听 5 筒
      ],
      melds: [[], [], [], []],
    });

  it('三类判定的分类正确', () => {
    const state = script();
    expect(isHuaZhu(state, 1)).toBe(true);
    expect(isHuaZhu(state, 2)).toBe(false);

    const result = settleDraw(state);
    expect(result.huaZhu).toEqual([1]);
    expect(result.notReady).toEqual([2]);
    expect(result.ready).toEqual([3]);
  });

  it('赔付金额：花猪 2B、未听 1B、幸存每对 1B（B=1）', () => {
    const result = settleDraw(script());
    // 1: -2-2（花猪给 2/3） +1（幸存） = -3
    // 2: +2（收花猪） -1（未听赔 3） +1（幸存） = +2
    // 3: +2（收花猪） +1（收未听） +1（幸存） = +4
    // 0: -1-1-1（已胡向 3 位幸存者各付 1B） = -3
    expect(result.delta).toEqual([-3, -3, 2, 4]);
    expect(zero(result.delta)).toBe(0);
  });

  it('花猪同时未听牌时只按花猪罚（不重复收查叫）', () => {
    const state = script();
    const huaZhuButNotReady = mahjongState({
      ...state,
      counts: [
        state.counts[0],
        parseCounts('1s 4s 7s 2s 5s 8s 1p 4p 7p 2p 5p 8p 9p'), // 缺条却有条，且全散张
        state.counts[2],
        state.counts[3],
      ],
    });
    const result = settleDraw(huaZhuButNotReady);
    expect(result.notReady).toEqual([2]); // 座位 1 只进花猪，不进未听
    expect(result.delta).toEqual([-3, -3, 2, 4]);
  });

  it('关闭查罚：流局只结幸存奖励', () => {
    const state = script();
    const result = settleDraw({
      ...state,
      config: { ...state.config, enableDrawPenalty: false },
    });
    expect(result.delta).toEqual([-3, 1, 1, 1]);
  });

  it('幸存奖励「每对一份」：2 已胡 + 2 幸存 → [-2,-2,+2,+2]', () => {
    const state = mahjongState({
      huFlags: [true, true, false, false],
      missing: [0, 0, 0, 0],
      counts: [
        parseCounts('123m 456m 789m 234s 55s'),
        parseCounts('123m 456m 789m 234s 55s'),
        parseCounts('111p 222p 333p 444p 5p'),
        parseCounts('111p 222p 333p 444p 5p'),
      ],
      melds: [[], [], [], []],
      config: { ...MAHJONG_DEFAULT, enableDrawPenalty: false },
    });
    const result = settleDraw(state);
    expect(result.delta).toEqual([-2, -2, 2, 2]);
    expect(zero(result.delta)).toBe(0);
  });

  it('全员听牌 → 查大叫不赔付', () => {
    const state = mahjongState({
      huFlags: [false, false, false, false],
      missing: [0, 0, 0, 0],
      counts: [
        parseCounts('111p 222p 333p 444p 5p'),
        parseCounts('111p 222p 333p 444p 5p'),
        parseCounts('111p 222p 333p 444p 5p'),
        parseCounts('111p 222p 333p 444p 5p'),
      ],
      melds: [[], [], [], []],
      config: { ...MAHJONG_DEFAULT, enableSurviveBonus: false },
    });
    expect(settleDraw(state).delta).toEqual([0, 0, 0, 0]);
  });

  it('零和断言本身可用（不平必须抛错）', () => {
    expect(() => assertZeroSum([1, -1, 0, 0])).not.toThrow();
    expect(() => assertZeroSum([1, -1, 0, 1])).toThrow(InvariantError);
  });
});
