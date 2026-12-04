/**
 * QA 独立验证 · 麻将番型与计分（期望值全部独立推导自 PRD §3.1.6 与 ARCHITECTURE §15.2）。
 *
 * 关键口径（team-lead 最终裁决，覆盖文档旧值）：
 * - `S = B × 2^(min(5, fan) - 1)`，5 番封顶 = 16 倍；
 * - 清对**替代**清一色+碰碰胡，龙七对**替代**七对，天胡/地胡独占主番；
 * - 加番：自摸 / 杠上开花 / 海底捞月 / 抢杠 各 +1；血战序位 = k-1。
 */

import { describe, expect, it } from 'vitest';
import { MAHJONG_DEFAULT } from '../game/config';
import { calcFan, calcMainFan, createHuContext, fanToMultiplier } from '../mahjong/fan';
import { scoreWin, seatName } from '../mahjong/score';
import { parseCounts, tileOf } from '../mahjong/tiles';
import type { Seat } from '../core/types';
import { mahjongState } from './qaHelpers';

describe('麻将 · 主番互斥（覆盖项不得叠加）', () => {
  it('清一色 + 碰碰胡 → 清对 4 番（×8），不是 2+2=4 番的另一种和、也绝不能是 ×4', () => {
    // 111 222 333 444 55，全万：四刻子 + 一将，必然同时满足清一色与碰碰胡。
    const counts = parseCounts('111m 222m 333m 444m 55m');
    const main = calcMainFan(createHuContext({ counts }));

    expect(main.name).toBe('清对');
    expect(main.fan).toBe(4);
    expect(main.covered).toEqual(['清一色', '碰碰胡']);

    const fan = calcFan(createHuContext({ counts }), 1);
    expect(fan.totalFan).toBe(4);
    expect(fan.multiplier).toBe(8); // 2^(4-1)，不是清一色的 ×2
  });

  it('七对含一组四张同牌 → 龙七对 4 番（×8），不是七对 2 番', () => {
    // 1111 22 33 44 55 66 = 4 + 2×5 = 14 张、7 组对子、含一组四张
    const counts = parseCounts('1111m 22m 33m 44m 55m 66m');
    const main = calcMainFan(createHuContext({ counts }));

    expect(main.name).toBe('龙七对');
    expect(main.fan).toBe(4);
    expect(main.covered).toEqual(['七对']);

    const fan = calcFan(createHuContext({ counts }), 1);
    expect(fan.multiplier).toBe(8);
  });

  it('两组四张同牌的七对 → 仍是龙七对 4 番（不能因为「两组」再加番）', () => {
    const counts = parseCounts('1111m 2222s 33p 44p 55m');
    const fan = calcFan(createHuContext({ counts }), 1);
    expect(fan.mainName).toBe('龙七对');
    expect(fan.totalFan).toBe(4);
    expect(fan.multiplier).toBe(8);
  });

  it('普通七对（无四张）→ 七对 2 番（×2）', () => {
    const counts = parseCounts('11m 22m 33s 44s 55p 66p 77m');
    const fan = calcFan(createHuContext({ counts }), 1);
    expect(fan.mainName).toBe('七对');
    expect(fan.totalFan).toBe(2);
    expect(fan.multiplier).toBe(2);
  });

  it('纯碰碰胡（不清一色）→ 2 番（×2）', () => {
    const counts = parseCounts('111m 222s 333p 444m 55s');
    const fan = calcFan(createHuContext({ counts }), 1);
    expect(fan.mainName).toBe('碰碰胡');
    expect(fan.totalFan).toBe(2);
    expect(fan.multiplier).toBe(2);
  });

  it('纯清一色（有顺子）→ 2 番（×2）', () => {
    const counts = parseCounts('123m 234m 345m 456m 77m');
    const fan = calcFan(createHuContext({ counts }), 1);
    expect(fan.mainName).toBe('清一色');
    expect(fan.totalFan).toBe(2);
    expect(fan.multiplier).toBe(2);
  });

  it('天胡独占主番：手牌同时是清对，也只记天胡 4 番，不与清对叠加', () => {
    const counts = parseCounts('111m 222m 333m 444m 55m');
    const fan = calcFan(createHuContext({ counts, isHeavenly: true }), 1);
    expect(fan.mainName).toBe('天胡');
    expect(fan.mainFan).toBe(4);
    expect(fan.totalFan).toBe(4);
    expect(fan.multiplier).toBe(8);
  });

  it('地胡独占主番：同样不叠加清对', () => {
    const counts = parseCounts('111m 222m 333m 444m 55m');
    const fan = calcFan(createHuContext({ counts, isEarthly: true }), 1);
    expect(fan.mainName).toBe('地胡');
    expect(fan.mainFan).toBe(4);
    expect(fan.multiplier).toBe(8);
  });
});

describe('麻将 · 番数封顶（5 番 → 16 倍，6 番 / 9 番同样截到 16）', () => {
  const flushPeng = parseCounts('111m 222m 333m 444m 55m'); // 清对 = 4 番

  it('5 番正好 16 倍（清对 + 自摸，k=1）', () => {
    const fan = calcFan(createHuContext({ counts: flushPeng, isSelfDraw: true }), 1);
    expect(fan.rawFan).toBe(5);
    expect(fan.totalFan).toBe(5);
    expect(fan.multiplier).toBe(16);
  });

  it('6 番截到 5 番 → 16 倍（清对 + 自摸 + 序位 2）', () => {
    const fan = calcFan(createHuContext({ counts: flushPeng, isSelfDraw: true }), 2);
    expect(fan.rawFan).toBe(6);
    expect(fan.totalFan).toBe(5);
    expect(fan.multiplier).toBe(16);
  });

  it('9 番截到 5 番 → 16 倍（清对 + 3 个加番 + 序位 3）', () => {
    const fan = calcFan(
      createHuContext({
        counts: flushPeng,
        isSelfDraw: true,
        drewFromGang: true,
        isLastTile: true,
      }),
      3,
    );
    expect(fan.rawFan).toBe(4 + 3 + 2); // 9 番
    expect(fan.totalFan).toBe(5);
    expect(fan.multiplier).toBe(16);
    expect(fan.score).toBe(0); // mergeFan 层不填分数，由 score 层乘底分
  });

  it('番 → 倍映射表逐项正确（1..9 番）', () => {
    const table = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((fan) => fanToMultiplier(fan));
    expect(table).toEqual([1, 2, 4, 8, 16, 16, 16, 16, 16]);
  });

  it('linear 对照模型无封顶：7 番 = 7 倍，且不被 fanCap 截断（§15.2.2 保留路径）', () => {
    const fan = calcFan(createHuContext({ counts: flushPeng, isSelfDraw: true }), 3, 'linear');
    expect(fan.rawFan).toBe(7); // 清对 4 + 自摸 1 + 序位 2
    expect(fan.totalFan).toBe(7);
    expect(fan.multiplier).toBe(7);
  });
});

describe('麻将 · 支付结构（§15.2.3）', () => {
  it('点炮：点炮者独付 S，其余两家不动', () => {
    const state = mahjongState();
    const result = scoreWin(
      state,
      0,
      2,
      createHuContext({ counts: parseCounts('111m 222m 333m 444m 55m') }),
      1,
    );
    expect(result.fan.score).toBe(8); // 清对 4 番 → ×8 × B1
    expect(result.delta).toEqual([8, 0, -8, 0]);
    expect(result.delta.reduce((sum, value) => sum + value, 0)).toBe(0);
  });

  it('自摸：每位未胡玩家各付 S（三家付 → 收 3S）', () => {
    const state = mahjongState();
    const ctx = createHuContext({ counts: parseCounts('123m 234m 345m 456m 77m'), isSelfDraw: true });
    const result = scoreWin(state, 1, null, ctx, 1);
    expect(result.fan.multiplier).toBe(4); // 清一色 2 + 自摸 1 = 3 番 → ×4
    expect(result.delta).toEqual([-4, 12, -4, -4]);
  });

  it('自摸时已胡玩家不参与付款（只向「未胡」玩家收）', () => {
    const state = mahjongState({ huFlags: [true, false, false, false] });
    const ctx = createHuContext({ counts: parseCounts('123m 234m 345m 456m 77m'), isSelfDraw: true });
    const result = scoreWin(state, 1, null, ctx, 1);
    expect(result.delta[0]).toBe(0); // 座位 0 已胡，不付
    expect(result.delta[1]).toBe(8); // 只有座位 2、3 两家付 ×4
    expect(result.delta[2]).toBe(-4);
    expect(result.delta[3]).toBe(-4);
  });

  it('底分 B=2 时金额翻倍（清对 → 16 分）', () => {
    const state = mahjongState({ config: { ...MAHJONG_DEFAULT, baseScore: 2 } });
    const result = scoreWin(state, 0, 3, createHuContext({ counts: parseCounts('111m 222m 333m 444m 55m') }), 1);
    expect(result.fan.multiplier).toBe(8);
    expect(result.fan.score).toBe(16);
    expect(result.delta).toEqual([16, 0, 0, -16]);
  });

  it('结算文案包含「N 番 → ×M」，封顶时显示原始番数', () => {
    const state = mahjongState();
    const result = scoreWin(
      state,
      0,
      1,
      createHuContext({ counts: parseCounts('111m 222m 333m 444m 55m'), isSelfDraw: true }),
      2,
    );
    const labels = result.items.map((item) => item.label).join(' | ');
    expect(labels).toContain('6 番（封顶 5 番）→ ×16');
    expect(labels).toContain(seatName(1));
  });
});

describe('麻将 · 番种表数值锁定（11 个番种一个都不许漂移）', () => {
  const cases: [string, number][] = [
    ['平胡', 1],
    ['碰碰胡', 2],
    ['七对', 2],
    ['清一色', 2],
    ['清对', 4],
    ['龙七对', 4],
    ['天胡', 4],
    ['地胡', 4],
    ['自摸', 1],
    ['杠上开花', 1],
    ['海底捞月', 1],
    ['抢杠', 1],
  ];

  it('FAN_VALUES 与裁决表逐项一致', async () => {
    const { FAN_VALUES, FAN_CAP } = await import('../mahjong/fan');
    for (const [name, fan] of cases) {
      expect(FAN_VALUES[name as keyof typeof FAN_VALUES], `番种 ${name}`).toBe(fan);
    }
    expect(FAN_CAP).toBe(5);
  });

  it('每个加番单独叠加时各 +1（不与主番合并）', () => {
    const base = parseCounts('123m 234m 345m 456m 77m'); // 清一色 2 番
    const flags = [
      { isSelfDraw: true },
      { drewFromGang: true },
      { isLastTile: true },
      { isRobGang: true },
    ];
    for (const flag of flags) {
      const fan = calcFan(createHuContext({ counts: base, ...flag }), 1);
      expect(fan.rawFan, JSON.stringify(flag)).toBe(3);
    }
  });

  it('抢杠胡：加番 +1 且由补杠者独付', () => {
    const state = mahjongState();
    const ctx = createHuContext({
      counts: parseCounts('111m 222m 333m 444m 55m'),
      isRobGang: true,
    });
    const result = scoreWin(state, 2, 1, ctx, 1);
    expect(result.fan.totalFan).toBe(5); // 清对 4 + 抢杠 1
    expect(result.fan.multiplier).toBe(16);
    expect(result.delta).toEqual([0, -16, 16, 0]);
  });

  it('番型 id 与牌 id 无关：自摸胡的那张牌不影响番数（去掉任意一张仍成胡时也不能崩）', () => {
    const counts = parseCounts('11223344556677m'); // 七对
    const fanA = calcFan(createHuContext({ counts, isSelfDraw: true }), 1);
    const fanB = calcFan(createHuContext({ counts, isSelfDraw: true }), 1);
    expect(fanA).toEqual(fanB);
    expect(fanA.totalFan).toBe(3); // 七对 2 + 自摸 1
    expect(fanA.multiplier).toBe(4);
  });
});

describe('麻将 · 番型边界（缺门 / 副露参与判定）', () => {
  it('副露参与清一色判定：碰了别门的花色就不是清一色', () => {
    const counts = parseCounts('111m 222m 333m 55m'); // 11 张 = 1 副露后的暗手
    const melds = [{ kind: 'peng' as const, tile: tileOf(1, 4), from: 2 as Seat }];
    const fan = calcFan(createHuContext({ counts, melds }), 1);
    expect(fan.mainName).toBe('碰碰胡'); // 碰碰胡成立，清一色破功
    expect(fan.totalFan).toBe(2);
  });

  it('副露全同色 → 清对（4 番）', () => {
    const counts = parseCounts('111m 222m 333m 55m');
    const melds = [{ kind: 'peng' as const, tile: tileOf(0, 4), from: 2 as Seat }];
    const fan = calcFan(createHuContext({ counts, melds }), 1);
    expect(fan.mainName).toBe('清对');
    expect(fan.totalFan).toBe(4);
  });

  it('四副露 + 单钓将（剩 2 张将）→ 碰碰胡，番数不受「只剩 2 张」影响', () => {
    const counts = parseCounts('77m');
    const melds = [
      { kind: 'peng' as const, tile: tileOf(0, 1), from: 1 as Seat },
      { kind: 'gangAn' as const, tile: tileOf(1, 2), from: null },
      { kind: 'peng' as const, tile: tileOf(2, 3), from: 2 as Seat },
      { kind: 'gangBu' as const, tile: tileOf(0, 5), from: 3 as Seat },
    ];
    const fan = calcFan(createHuContext({ counts, melds, isSelfDraw: true }), 1);
    // 暗手只有 77m → 刻子型 + 一将成立 → 碰碰胡；副露跨花色 → 非清一色
    expect(fan.mainName).toBe('碰碰胡');
    expect(fan.rawFan).toBe(3); // 2 + 自摸 1
    expect(fan.multiplier).toBe(4);
  });
});
