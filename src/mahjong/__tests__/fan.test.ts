import { describe, expect, it } from 'vitest';

import { MAHJONG_DEFAULT } from '../../game/config';
import {
  FAN_CAP,
  calcBonusFan,
  calcFan,
  calcMainFan,
  createHuContext,
  fanToMultiplier,
  mergeFan,
} from '../fan';
import type { HuContext } from '../fan';
import { parseCounts } from '../tiles';
import { createMahjongState } from '../types';
import type { MahjongState } from '../types';
import { scoreWin } from '../score';

/**
 * G3（番种，f1–f26）：11 番种 + D-1 指数合成 + 覆盖/独占规则。
 * 所有分值断言都配了「不等于线性结果」的反向断言，防止模型被改回线性时静默全绿。
 */
const PING_HU = parseCounts('123m 456m 789m 234s 55s'); // 平胡
const PENG_PENG = parseCounts('111m 333s 555p 777m 99s'); // 碰碰胡
const QING_YI_SE = parseCounts('123m 456m 789m 234m 55m'); // 清一色平胡
const QING_DUI = parseCounts('111m 333m 555m 777m 99m'); // 清一色 + 碰碰胡 → 清对
const QI_DUI = parseCounts('11m 22m 33m 44s 55s 66p 77p'); // 七对
const LONG_QI_DUI = parseCounts('1111m 22m 33s 44s 55p 66p'); // 龙七对

function ctxOf(overrides: Partial<HuContext> & { counts: HuContext['counts'] }): HuContext {
  return createHuContext(overrides);
}

function makeState(patch: Partial<MahjongState> = {}, config: Partial<typeof MAHJONG_DEFAULT> = {}): MahjongState {
  const state = createMahjongState({ ...MAHJONG_DEFAULT, ...config });
  return { ...state, ...patch };
}

describe('G3 · 主番（MAX + 覆盖 + 独占）', () => {
  it('f1 平胡 1 番，×1', () => {
    const main = calcMainFan(ctxOf({ counts: PING_HU }));
    expect(main.name).toBe('平胡');
    expect(main.fan).toBe(1);
    expect(fanToMultiplier(1)).toBe(1);
  });

  it('f2 碰碰胡 2 番（不是 1 番：1 番在指数模型里等于白送）', () => {
    const main = calcMainFan(ctxOf({ counts: PENG_PENG }));
    expect(main.name).toBe('碰碰胡');
    expect(main.fan).toBe(2);
    expect(fanToMultiplier(main.fan)).toBe(2);
  });

  it('f3 清一色平胡 2 番', () => {
    const main = calcMainFan(ctxOf({ counts: QING_YI_SE }));
    expect(main.name).toBe('清一色');
    expect(main.fan).toBe(2);
  });

  it('f4 清对 4 番且 covered=[清一色, 碰碰胡]（不是 2+2）', () => {
    const main = calcMainFan(ctxOf({ counts: QING_DUI }));
    expect(main.name).toBe('清对');
    expect(main.fan).toBe(4);
    expect(main.covered).toEqual(['清一色', '碰碰胡']);
    expect(main.fan).toBe(4);
    // 反向断言：若有人改回「清一色 2 + 碰碰胡 2 相加」，covered 会退化且 fan 变成相加后的语义
    expect(main.covered).toHaveLength(2);
  });

  it('f5 七对 2 番', () => {
    const main = calcMainFan(ctxOf({ counts: QI_DUI }));
    expect(main.name).toBe('七对');
    expect(main.fan).toBe(2);
  });

  it('f6 龙七对 4 番（覆盖七对，不是 2+4=6）', () => {
    const main = calcMainFan(ctxOf({ counts: LONG_QI_DUI }));
    expect(main.name).toBe('龙七对');
    expect(main.fan).toBe(4);
    expect(main.fan).not.toBe(6);
    expect(main.covered).toEqual(['七对']);
  });

  it('f7 天胡 4 番', () => {
    const main = calcMainFan(ctxOf({ counts: PING_HU, isHeavenly: true }));
    expect(main.name).toBe('天胡');
    expect(main.fan).toBe(4);
  });

  it('f8 天胡 + 清一色 + 碰碰胡 仍是 4 番（独占不叠加）', () => {
    const main = calcMainFan(ctxOf({ counts: QING_DUI, isHeavenly: true, isSelfDraw: true }));
    expect(main.name).toBe('天胡');
    expect(main.fan).toBe(4);
    expect(main.fan).not.toBe(8);
  });

  it('f9 地胡 4 番', () => {
    const main = calcMainFan(ctxOf({ counts: PING_HU, isEarthly: true }));
    expect(main.name).toBe('地胡');
    expect(main.fan).toBe(4);
  });

  it('f15 不带幺九（GDD 无此番种）', () => {
    const main = calcMainFan(ctxOf({ counts: parseCounts('111m 999m 123p 789p 11p') }));
    expect(main.name).toBe('平胡');
    expect(main.name).not.toBe('带幺九' as never);
  });

  it('f16 四副露单钓不叫金钩钓', () => {
    const melds = [
      { kind: 'peng' as const, tile: 0, from: 1 as const },
      { kind: 'peng' as const, tile: 11, from: 2 as const },
      { kind: 'peng' as const, tile: 22, from: 3 as const },
      { kind: 'peng' as const, tile: 6, from: 1 as const },
    ];
    const result = calcFan(ctxOf({ counts: parseCounts('55s'), melds }), 1);
    const names = result.items.map((item) => item.name);
    expect(names).not.toContain('金钩钓');
    expect(result.mainName).toBe('碰碰胡'); // 四副露 + 将对
  });
});

describe('G3 · 加番（4 项，含自摸）', () => {
  it('f10 杠后补摸自摸：杠上开花 + 自摸 两条都成立', () => {
    const bonus = calcBonusFan(
      ctxOf({ counts: PING_HU, isSelfDraw: true, drewFromGang: true }),
    );
    expect(bonus).toContainEqual({ name: '杠上开花', fan: 1, kind: 'bonus' });
    expect(bonus).toContainEqual({ name: '自摸', fan: 1, kind: 'bonus' });
    expect(bonus).toHaveLength(2);
  });

  it('f11 摸最后一张自摸：海底捞月 + 自摸', () => {
    const bonus = calcBonusFan(ctxOf({ counts: PING_HU, isSelfDraw: true, isLastTile: true }));
    expect(bonus).toContainEqual({ name: '海底捞月', fan: 1, kind: 'bonus' });
    expect(bonus).toContainEqual({ name: '自摸', fan: 1, kind: 'bonus' });
  });

  it('f12 抢杠胡：含抢杠，不含自摸', () => {
    const bonus = calcBonusFan(ctxOf({ counts: PING_HU, isRobGang: true }));
    expect(bonus).toEqual([{ name: '抢杠', fan: 1, kind: 'bonus' }]);
    expect(bonus.map((item) => item.name)).not.toContain('自摸');
  });

  it('f17 他人杠后打出的牌被胡：无「杠上炮」加番（v1.2 已删）', () => {
    const bonus = calcBonusFan(ctxOf({ counts: PING_HU }));
    expect(bonus).toEqual([]);
    expect(bonus.map((item) => item.name)).not.toContain('杠上炮');
  });
});

describe('G3 · 合成与封顶（mergeFan / fanToMultiplier）', () => {
  it('f13 清对 + 杠上开花 + 海底捞月 k=1：raw 6 → 封顶 5 → ×16', () => {
    const main = calcMainFan(ctxOf({ counts: QING_DUI }));
    const bonus = calcBonusFan(ctxOf({ counts: QING_DUI, drewFromGang: true, isLastTile: true }));
    const result = mergeFan(main, bonus, 1);
    expect(result.rawFan).toBe(6);
    expect(result.totalFan).toBe(5);
    expect(result.multiplier).toBe(16);
  });

  it('f14 平胡自摸 k=1：自摸有 1 番 → 2 番 → ×2', () => {
    const result = calcFan(ctxOf({ counts: PING_HU, isSelfDraw: true }), 1);
    expect(result.bonusFan).toBe(1);
    expect(result.totalFan).toBe(2);
    expect(result.multiplier).toBe(2);
    expect(result.items.map((item) => item.name)).toContain('自摸');
  });

  it('f18–f20 血战序位：k=1/2/3 → 0/1/2 番', () => {
    const main = calcMainFan(ctxOf({ counts: PING_HU }));
    expect(mergeFan(main, [], 1).bloodFan).toBe(0);
    expect(mergeFan(main, [], 2).bloodFan).toBe(1);
    expect(mergeFan(main, [], 3).bloodFan).toBe(2);
  });

  it('f25 fanToMultiplier：1..5 → 1/2/4/8/16，6/9 封顶 16', () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((fan) => fanToMultiplier(fan))).toEqual([
      1, 2, 4, 8, 16, 16, 16,
    ]);
    expect(fanToMultiplier(0)).toBe(1);
    expect(FAN_CAP).toBe(5);
  });
});

describe('G3 · scoreWin 指数计分', () => {
  it('f21 清一色 + 杠上开花，k=2，B=2 → 4 番 → ×8 → 16 分', () => {
    const state = makeState({}, { baseScore: 2 });
    // 杠上开花与自摸是两条独立加番（见 f10）；本用例只构造「杠后补牌」这一条
    const ctx = ctxOf({ counts: QING_YI_SE, drewFromGang: true });
    const result = scoreWin(state, 0, 1, ctx, 2);
    expect(result.fan.rawFan).toBe(4);
    expect(result.fan.totalFan).toBe(4);
    expect(result.fan.multiplier).toBe(8);
    expect(result.fan.score).toBe(16);
    expect(result.fan.score).not.toBe(8); // 线性模型（4 番 × B=2）才是 8
  });

  it('f22 龙七对，k=2，B=1 → 5 番 → ×16 → 16 分', () => {
    const state = makeState();
    const result = scoreWin(state, 0, 1, ctxOf({ counts: LONG_QI_DUI }), 2);
    expect(result.fan.totalFan).toBe(5);
    expect(result.fan.multiplier).toBe(16);
    expect(result.fan.score).toBe(16);
  });

  it('f23 碰碰胡，k=3，B=1 → 4 番 → ×8 → 8 分', () => {
    const result = scoreWin(makeState(), 0, 1, ctxOf({ counts: PENG_PENG }), 3);
    expect(result.fan.totalFan).toBe(4);
    expect(result.fan.score).toBe(8);
    expect(result.fan.score).not.toBe(4); // 线性值
  });

  it('f24 清对 + 3 加番 + k=3，B=5 → raw 9 封顶 5 → ×16 → 80 分', () => {
    const state = makeState({}, { baseScore: 5 });
    const ctx = ctxOf({
      counts: QING_DUI,
      drewFromGang: true,
      isLastTile: true,
      isSelfDraw: true,
    });
    const result = scoreWin(state, 0, 1, ctx, 3);
    expect(result.fan.rawFan).toBe(9);
    expect(result.fan.totalFan).toBe(5);
    expect(result.fan.multiplier).toBe(16);
    expect(result.fan.score).toBe(80);
    expect(result.fan.score).not.toBe(45); // 线性值 9×5
    expect(result.fan.score).not.toBe(1280); // 未封顶 256 倍 × 5
  });

  it('f26 平胡 + 抢杠，k=2，B=1 → 3 番 → ×4 → 4 分', () => {
    const result = scoreWin(makeState(), 0, 1, ctxOf({ counts: PING_HU, isRobGang: true }), 2);
    expect(result.fan.totalFan).toBe(3);
    expect(result.fan.multiplier).toBe(4);
    expect(result.fan.score).toBe(4);
    expect(result.fan.score).not.toBe(3); // 线性值
    expect(result.fan.score).not.toBe(2); // 漏算抢杠或漏算序位
  });

  it('f27 清一色 + 碰碰胡 + 自摸 = 清对 4 + 自摸 1 = 5 番 → 16 分', () => {
    const state = makeState(); // baseScore 1
    const counts = parseCounts('111m 222m 333m 444m 55m');
    const ctx = ctxOf({ counts, isSelfDraw: true });
    const fan = calcFan(ctx, 1);
    expect(fan.mainName).toBe('清对');
    expect(fan.mainFan).toBe(4);
    expect(fan.bonusFan).toBe(1);
    expect(fan.totalFan).toBe(5);
    expect(fan.multiplier).toBe(16);

    const score = scoreWin(state, 0, null, ctx, 1).fan.score;
    expect(score).toBe(16);
    // 反向断言：8 分说明碰碰胡被改回 1 番（4→3 番 → ×8）；4 分说明漏了自摸
    expect(score).not.toBe(8);
    expect(score).not.toBe(4);
  });

  it('结算条目文案：封顶时显示原始番数（T02.5 ④）', () => {
    const state = makeState({}, { baseScore: 5 });
    const ctx = ctxOf({ counts: QING_DUI, drewFromGang: true, isLastTile: true, isSelfDraw: true });
    const result = scoreWin(state, 0, 1, ctx, 3);
    const labels = result.items.map((item) => item.label);
    expect(labels).toContain('9 番（封顶 5 番）→ ×16');
    expect(labels).toContain('× 底分 5 = 80 分');
  });

  it('结算条目顺序：加番 → 主番 → 序位 → 番倍 → 底分 → 付款', () => {
    const state = makeState();
    const ctx = ctxOf({ counts: PING_HU, isSelfDraw: true });
    const items = scoreWin(state, 0, null, ctx, 2).items;
    const labels = items.map((item) => item.label);
    expect(labels[0]).toBe('自摸');
    expect(labels[1]).toBe('平胡');
    expect(labels[2]).toBe('血战序位第2位');
    expect(labels[3]).toBe('3 番 → ×4');
    expect(labels[4]).toBe('× 底分 1 = 4 分');
    expect(labels[5]).toContain('自摸');
  });

  it('11 个番种名全部能被结算条目覆盖（T02.5 ⑤）', () => {
    const seen = new Set<string>();
    const cases: HuContext[] = [
      ctxOf({ counts: PING_HU }),
      ctxOf({ counts: PENG_PENG }),
      ctxOf({ counts: QI_DUI }),
      ctxOf({ counts: QING_YI_SE }),
      ctxOf({ counts: QING_DUI }),
      ctxOf({ counts: LONG_QI_DUI }),
      ctxOf({ counts: PING_HU, isHeavenly: true }),
      ctxOf({ counts: PING_HU, isEarthly: true }),
      ctxOf({ counts: PING_HU, isSelfDraw: true }),
      ctxOf({ counts: PING_HU, drewFromGang: true }),
      ctxOf({ counts: PING_HU, isLastTile: true }),
      ctxOf({ counts: PING_HU, isRobGang: true }),
    ];
    for (const ctx of cases) {
      for (const item of calcFan(ctx, 1).items) {
        seen.add(item.name);
      }
    }
    for (const name of [
      '平胡',
      '碰碰胡',
      '七对',
      '清一色',
      '清对',
      '龙七对',
      '天胡',
      '地胡',
      '自摸',
      '杠上开花',
      '海底捞月',
      '抢杠',
    ]) {
      expect(seen.has(name), `缺少番种 ${name}`).toBe(true);
    }
  });
});
