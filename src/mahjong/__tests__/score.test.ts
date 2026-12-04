import { describe, expect, it } from 'vitest';

import { InvariantError } from '../../core/assert';
import { MAHJONG_DEFAULT } from '../../game/config';
import { createHuContext } from '../fan';
import type { HuContext } from '../fan';
import { parseCounts } from '../tiles';
import { activeSeats, createMahjongState } from '../types';
import type { MahjongState } from '../types';
import {
  appendRoundScore,
  assertZeroSum,
  isHuaZhu,
  payGang,
  payHu,
  scoreWin,
  settleDraw,
  totalMatchScores,
} from '../score';

/**
 * G4（计分/收付/流局，s1–s22）：指数模型 `S = B × 2^(min(5,番)-1)`。
 * 每条涉及 score 的断言都配了「不等于线性结果」的反向断言。
 */
const PING_HU = parseCounts('123m 456m 789m 234s 55s'); // 平胡 1 番
const PENG_PENG = parseCounts('111m 333s 555p 777m 99s'); // 碰碰胡 2 番
const TENPAI = parseCounts('123m 456m 789m 234s 5s'); // 13 张听牌（无筒）
// 13 张未听牌，且不含筒（缺筒时不是花猪）
const NOT_TENPAI = parseCounts('123m 456m 789m 147s 1s');
const HUAZHU = parseCounts('123m 456m 789m 234s 5p'); // 13 张，手里剩筒（缺筒即花猪）

function makeState(
  patch: Partial<MahjongState> = {},
  config: Partial<typeof MAHJONG_DEFAULT> = {},
): MahjongState {
  const state = createMahjongState({ ...MAHJONG_DEFAULT, ...config });
  return { ...state, ...patch };
}

function ctx(overrides: Partial<HuContext> & { counts: HuContext['counts'] }): HuContext {
  return createHuContext(overrides);
}

function sum(delta: readonly number[]): number {
  return delta.reduce((total, value) => total + value, 0);
}

describe('G4 · 胡牌收付（scoreWin / payHu）', () => {
  it('s1 座位 1 点炮给座位 0（碰碰胡 + 抢杠 = 3 番 → 4 分）', () => {
    const state = makeState();
    const result = scoreWin(state, 0, 1, ctx({ counts: PENG_PENG, isRobGang: true }), 1);
    expect(result.fan.score).toBe(4);
    expect(result.delta).toEqual([4, -4, 0, 0]);
    expect(sum(result.delta)).toBe(0);
  });

  it('s2 自摸平胡（2 番，每家 2 分 → +6），点炮同牌型只收 1 分', () => {
    const state = makeState();
    const selfDraw = scoreWin(state, 0, null, ctx({ counts: PING_HU, isSelfDraw: true }), 1);
    expect(selfDraw.delta).toEqual([6, -2, -2, -2]);

    const ron = scoreWin(state, 0, 1, ctx({ counts: PING_HU }), 1);
    expect(ron.delta).toEqual([1, -1, 0, 0]);
    expect(ron.delta[0]).not.toBe(selfDraw.delta[0] / 3); // 自摸 6 : 点炮 1，不是 2 : 1 的线性关系
  });

  it('s3 自摸时已胡玩家不付（座位 2 已胡 → +4/-2/0/-2）', () => {
    const state = makeState({ huFlags: [false, false, true, false] });
    const result = scoreWin(state, 0, null, ctx({ counts: PING_HU, isSelfDraw: true }), 1);
    expect(result.delta).toEqual([4, -2, 0, -2]);
  });

  it('s4 一炮双响：0 收 4、2 收 2，点炮者 1 合计 -6', () => {
    const state = makeState();
    const result = payHu(state, 1, [
      { seat: 0, ctx: ctx({ counts: PENG_PENG, isRobGang: true }) }, // k=1 → 3 番 → 4
      { seat: 2, ctx: ctx({ counts: PING_HU }) }, // k=2 → 2 番 → 2
    ]);
    expect(result.delta).toEqual([4, -6, 2, 0]);
    expect(sum(result.delta)).toBe(0);
  });

  it('s5 一炮三响：三家按各自序位独立算分，点炮者合计付清', () => {
    const state = makeState();
    const result = payHu(state, 1, [
      { seat: 0, ctx: ctx({ counts: PING_HU }) }, // k=1 → 1 番 → 1
      { seat: 2, ctx: ctx({ counts: PING_HU }) }, // k=2 → 2 番 → 2
      { seat: 3, ctx: ctx({ counts: PING_HU }) }, // k=3 → 3 番 → 4
    ]);
    expect(result.delta).toEqual([1, -7, 2, 4]);
    expect(sum(result.delta)).toBe(0);
    expect(result.per).toHaveLength(3);
    expect(result.per.map((item) => item.fan.totalFan)).toEqual([1, 2, 3]);
  });

  it('s5b 序位由显式 baseK 决定：先 push winOrder 再结算会被断言挡住（防金额翻倍）', () => {
    const state = makeState();
    // baseK 显式 = 1 → 与 s4 同额；若调用方靠 winOrder.length 推，会得到 2,3 而金额翻倍。
    const explicit = payHu(
      state,
      1,
      [
        { seat: 0, ctx: ctx({ counts: PING_HU }) },
        { seat: 2, ctx: ctx({ counts: PING_HU }) },
      ],
      1,
    );
    expect(explicit.delta).toEqual([1, -3, 2, 0]);

    // 已在本批 winOrder 里的座位再结算 → 抛错（顺序写反的兜底）
    expect(() =>
      payHu(
        makeState({ winOrder: [0] }),
        1,
        [{ seat: 0, ctx: ctx({ counts: PING_HU }) }],
        1,
      ),
    ).toThrow(InvariantError);
  });

  it('s5c 自摸不可能多家同胡：from=null + 多候选 → 抛 InvariantError', () => {
    expect(() =>
      payHu(makeState(), null, [
        { seat: 0, ctx: ctx({ counts: PING_HU, isSelfDraw: true }) },
        { seat: 2, ctx: ctx({ counts: PING_HU, isSelfDraw: true }) },
      ]),
    ).toThrow(InvariantError);
  });

  it('s21 底分线性缩放、番数指数增长，且不等于「番 × 底分」', () => {
    const stateB1 = makeState({}, { baseScore: 1 });
    const stateB5 = makeState({}, { baseScore: 5 });
    const qingYiSe = ctx({ counts: parseCounts('123m 456m 789m 234m 55m') }); // 清一色 2 番

    const b1 = scoreWin(stateB1, 0, 1, qingYiSe, 1);
    const b5 = scoreWin(stateB5, 0, 1, qingYiSe, 1);
    expect(b1.fan.score).toBe(2);
    expect(b5.fan.score).toBe(b1.fan.score * 5);

    const fan3 = scoreWin(stateB1, 0, 1, ctx({ counts: PENG_PENG, isRobGang: true }), 1);
    const fan4 = scoreWin(stateB1, 0, 1, ctx({ counts: PENG_PENG }), 3);
    expect(fan3.fan.totalFan).toBe(3);
    expect(fan4.fan.totalFan).toBe(4);
    expect(fan4.fan.score).toBe(fan3.fan.score * 2); // 番是翻倍
    expect(fan3.fan.score).not.toBe(fan3.fan.totalFan * 1); // 线性模型才会等于「番 × 底分」
  });

  it('s22 连打 8 局：本场总分 === 8 局 roundDelta 之和', () => {
    const rounds = [
      [4, -4, 0, 0],
      [6, -2, -2, -2],
      [0, -2, 2, 0],
      [-1, 0, 0, 1],
      [2, -1, -1, 0],
      [0, 0, 3, -3],
      [8, -8, 0, 0],
      [-2, 2, 0, 0],
    ];
    let scores: number[][] = [];
    for (const round of rounds) {
      scores = appendRoundScore(scores, round);
    }
    expect(scores).toHaveLength(8);
    const expected = [0, 1, 2, 3].map((seat) => rounds.reduce((total, round) => total + round[seat], 0));
    expect(totalMatchScores(scores)).toEqual(expected);
    expect(sum(totalMatchScores(scores))).toBe(0);
  });
});

describe('G4 · 杠分（刮风下雨）', () => {
  it('s6 直杠：点杠者独付 2×B', () => {
    const result = payGang(makeState(), 3, 'gangMing', 1);
    expect(result.delta).toEqual([0, -2, 0, 2]);
  });

  it('s7 暗杠：其余各家各付 2×B（暗杠须贵于补杠）', () => {
    const result = payGang(makeState(), 2, 'gangAn', null);
    expect(result.delta).toEqual([-2, -2, 6, -2]);
  });

  it('s8 补杠：其余各家各付 1×B', () => {
    const result = payGang(makeState(), 0, 'gangBu', null);
    expect(result.delta).toEqual([3, -1, -1, -1]);
  });

  it('s8b 直杠缺付款方 → 抛 InvariantError（不许静默零收付）', () => {
    // from=null 时旧实现会得到 payers=[]，四家全 0 且 assertZeroSum 通过 —— 分数凭空消失。
    expect(() => payGang(makeState(), 0, 'gangMing', null)).toThrow(InvariantError);
    // 正常直杠：点杠者独付 2×B
    expect(payGang(makeState(), 0, 'gangMing', 2).delta).toEqual([2, 0, -2, 0]);
  });

  it('s9 关闭刮风下雨：杠成立但不产生收付', () => {
    const state = makeState({}, { enableKongScore: false });
    const result = payGang(state, 0, 'gangBu', null);
    expect(result.delta).toEqual([0, 0, 0, 0]);
  });

  it('s10 已胡玩家不参与新的杠分', () => {
    const state = makeState({ huFlags: [false, false, true, false] });
    const result = payGang(state, 0, 'gangAn', null);
    expect(result.delta[2]).toBe(0);
    expect(result.delta).toEqual([4, -2, 0, -2]);
  });

  it('B=2 时杠分按底分缩放', () => {
    const state = makeState({}, { baseScore: 2 });
    expect(payGang(state, 3, 'gangMing', 1).delta).toEqual([0, -4, 0, 4]);
    expect(payGang(state, 0, 'gangBu', null).delta).toEqual([6, -2, -2, -2]);
  });
});

describe('G4 · 流局（settleDraw）', () => {
  it('s11 花猪向 3 家各赔 2×B', () => {
    const state = makeState({
      counts: [TENPAI, HUAZHU, TENPAI, TENPAI],
      missing: [2, 2, 2, 2], // 缺筒：HUAZHU 手里还有 5p
    });
    const result = settleDraw(state);
    expect(result.huaZhu).toEqual([1]);
    expect(result.delta).toEqual([2, -6, 2, 2]);
    expect(sum(result.delta)).toBe(0);
  });

  it('s12 两只花猪互不赔，只赔非花猪', () => {
    const state = makeState({
      counts: [TENPAI, HUAZHU, HUAZHU, TENPAI],
      missing: [2, 2, 2, 2],
    });
    const result = settleDraw(state);
    expect(result.huaZhu).toEqual([1, 2]);
    expect(result.delta).toEqual([4, -4, -4, 4]);
  });

  it('s13 查大叫：未听牌者向每位听牌者赔 1×B（已胡不参与）', () => {
    const state = makeState(
      {
        counts: [TENPAI, TENPAI, TENPAI, NOT_TENPAI],
        missing: [2, 2, 2, 2],
        huFlags: [false, true, true, false],
      },
      // 单独验证查大叫，关掉幸存奖励（否则已胡者还要付幸存奖励，见 s16）
      { enableSurviveBonus: false },
    );
    const result = settleDraw(state);
    expect(result.delta).toEqual([1, 0, 0, -1]);
  });

  it('s14 全员听牌：查大叫无赔付', () => {
    const state = makeState({
      counts: [TENPAI, TENPAI, TENPAI, TENPAI],
      missing: [2, 2, 2, 2],
    });
    expect(settleDraw(state).delta).toEqual([0, 0, 0, 0]);
  });

  it('s15 花猪且未听牌：只按花猪罚，不重复收查叫', () => {
    const state = makeState({
      counts: [TENPAI, HUAZHU, TENPAI, TENPAI],
      missing: [2, 2, 2, 2],
    });
    const result = settleDraw(state);
    expect(result.notReady).toEqual([]); // 花猪不进入查叫池
    expect(result.delta[1]).toBe(-6); // 只扣 2×B × 3 家
  });

  it('s16 幸存奖励：每位已胡玩家向每位幸存者各付 1×B', () => {
    const state = makeState({
      counts: [TENPAI, TENPAI, TENPAI, TENPAI],
      missing: [2, 2, 2, 2],
      huFlags: [true, true, false, false],
    });
    const result = settleDraw(state);
    expect(result.delta).toEqual([-2, -2, 2, 2]);
    expect(sum(result.delta)).toBe(0);
  });

  it('s16b 只剩 1 位幸存者时他收到「已胡人数 × B」', () => {
    const state = makeState({
      counts: [TENPAI, TENPAI, TENPAI, TENPAI],
      missing: [2, 2, 2, 2],
      huFlags: [true, true, true, false],
    });
    expect(settleDraw(state).delta).toEqual([-1, -1, -1, 3]);
  });

  it('s17 关闭幸存奖励：无此收付', () => {
    const state = makeState(
      {
        counts: [TENPAI, TENPAI, TENPAI, TENPAI],
        missing: [2, 2, 2, 2],
        huFlags: [true, true, false, false],
      },
      { enableSurviveBonus: false },
    );
    expect(settleDraw(state).delta).toEqual([0, 0, 0, 0]);
  });

  it('s18 关闭查罚：流局不罚', () => {
    const state = makeState(
      {
        counts: [TENPAI, HUAZHU, NOT_TENPAI, TENPAI],
        missing: [2, 2, 2, 2],
      },
      { enableDrawPenalty: false, enableSurviveBonus: false },
    );
    expect(settleDraw(state).delta).toEqual([0, 0, 0, 0]);
  });

  it('isHuaZhu 只对未胡且仍有缺门牌的玩家成立', () => {
    const state = makeState({
      counts: [TENPAI, HUAZHU, TENPAI, TENPAI],
      missing: [2, 2, 2, 2],
      huFlags: [false, true, false, false],
    });
    expect(isHuaZhu(state, 1)).toBe(false); // 已胡，不算花猪
    expect(isHuaZhu(state, 0)).toBe(false);
  });
});

describe('G4 · 零和不变式', () => {
  it('s19 任意单局累计 delta 之和 === 0', () => {
    const state = makeState();
    const win = scoreWin(state, 0, null, ctx({ counts: PING_HU, isSelfDraw: true }), 1);
    const gang = payGang(state, 2, 'gangAn', null);
    const combined = win.delta.map((value, index) => value + gang.delta[index]);
    expect(sum(combined)).toBe(0);
    expect(() => assertZeroSum(combined)).not.toThrow();
  });

  it('s20 杠分 + 查罚 + 幸存奖励同时发生时仍 === 0', () => {
    const state = makeState({
      counts: [TENPAI, HUAZHU, NOT_TENPAI, TENPAI],
      missing: [2, 2, 2, 2],
      huFlags: [true, false, false, false],
    });
    const gang = payGang(state, 3, 'gangBu', null);
    const draw = settleDraw(state);
    const combined = gang.delta.map((value, index) => value + draw.delta[index]);
    expect(sum(combined)).toBe(0);
  });

  it('assertZeroSum 对不平的数组抛 InvariantError', () => {
    expect(() => assertZeroSum([1, 0, 0, 0])).toThrow(InvariantError);
  });

  it('activeSeats 只返回未胡座位', () => {
    expect(activeSeats([true, false, false, true])).toEqual([1, 2]);
  });
});
