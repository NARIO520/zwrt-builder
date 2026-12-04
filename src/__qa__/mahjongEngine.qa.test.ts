/**
 * QA 独立验证 · 麻将引擎（PRD §3.1.2 缺门限制 / §3.1.3 回合流程 / §3.1.5 血战到底）。
 *
 * 重点攻击：
 * - 非法动作是否被拦住（且返回原 state 引用，不产生半截状态）；
 * - 缺门约束在**所有**入口（打 / 碰 / 杠 / 胡）是否一致；
 * - 杠门槛（牌墙 ≥1 可杠）；
 * - 随机 100 局逐步的牌张守恒（108 张）+ 分数零和。
 */

import { describe, expect, it } from 'vitest';
import { legalActions, mahjongReducer, validateAction } from '../mahjong/engine';
import { parseCounts, tileOf } from '../mahjong/tiles';
import type { MahjongState } from '../mahjong/types';
import { mahjongState, runMahjongRound } from './qaHelpers';

const T1M = tileOf(0, 1); // 一万
const T5S = tileOf(1, 5); // 五条

/** 其余三家的填充手牌（与具体用例无关，只为凑齐 4 家）。 */
const filler = (): number[] => parseCounts('123p 456p 789p 22p').slice();

/** 造一个「座位 0 缺万、手里有四张一万」的待出牌状态。 */
/**
 * 杠类用例的公共牌型。
 *
 * @param wallLength 牌墙张数（测杠门槛用）
 * @param missingSeat0 座位 0 的缺门（默认 0 = 缺万）。
 *   测**门槛**时必须传非万（否则四张一万本身是缺门牌，拒绝理由会变成缺门而不是门槛）；
 *   测**缺门**时用默认值。
 */
function gangFixture(wallLength: number, missingSeat0 = 0): MahjongState {
  return mahjongState({
    phase: 'Discard',
    turn: 0,
    missing: [missingSeat0, 1, 2, 1],
    counts: [
      parseCounts('1111m 234s 567s 99p'),
      filler(),
      filler(),
      filler(),
    ],
    wall: Array.from({ length: wallLength }, (_, index) => index % 27),
  });
}

describe('麻将 · 非法动作一律拒绝（返回原 state，不产生半截状态）', () => {
  it('不在轮次的人出牌 → 拒绝', () => {
    const state = gangFixture(10);
    const result = mahjongReducer(state, { type: 'DISCARD', seat: 2, tile: T1M });
    expect(result.state).toBe(state);
    expect(result.events[0]?.type).toBe('rejected');
  });

  it('已胡玩家再出牌 → 拒绝（血战到底冻结）', () => {
    const state = mahjongState({
      ...gangFixture(10),
      huFlags: [true, false, false, false],
    });
    const check = validateAction(state, { type: 'DISCARD', seat: 0, tile: T1M });
    expect(check.ok).toBe(false);
    expect(check.reason).toContain('已胡');
  });

  it('非出牌阶段（等待申报）出牌 → 拒绝', () => {
    const state = mahjongState({
      ...gangFixture(10),
      phase: 'ClaimWindow',
      claim: { tile: T1M, from: 1, eligible: [0], received: {} },
    });
    expect(validateAction(state, { type: 'DISCARD', seat: 0, tile: T1M }).ok).toBe(false);
  });

  it('没有响应窗口时申报 → 拒绝；不在 eligible 里申报 → 拒绝；重复申报 → 拒绝', () => {
    const noWindow = gangFixture(10);
    expect(validateAction(noWindow, { type: 'CLAIM', seat: 1, kind: 'pass' }).ok).toBe(false);

    const windowed = mahjongState({
      ...gangFixture(10),
      phase: 'ClaimWindow',
      claim: { tile: T1M, from: 1, eligible: [2], received: {} },
    });
    expect(validateAction(windowed, { type: 'CLAIM', seat: 0, kind: 'pass' }).ok).toBe(false);

    const already = mahjongState({
      ...windowed,
      claim: { tile: T1M, from: 1, eligible: [2], received: { 2: { seat: 2, kind: 'pass' } } },
    });
    expect(validateAction(already, { type: 'CLAIM', seat: 2, kind: 'pass' }).ok).toBe(false);
  });

  it('手里没有那张牌却出牌 → 拒绝', () => {
    const state = mahjongState({ ...gangFixture(10), missing: [null, null, null, null] });
    expect(validateAction(state, { type: 'DISCARD', seat: 0, tile: T5S }).ok).toBe(true);
    expect(validateAction(state, { type: 'DISCARD', seat: 0, tile: tileOf(2, 8) }).ok).toBe(
      false,
    ); // 座位 0 手里没有八筒
  });
});

describe('麻将 · 缺门约束（PRD §3.1.2「缺门牌可以打出，不能碰、不能杠，未打完不能胡」）', () => {
  it('手里还有缺门牌时只能打缺门牌', () => {
    const state = gangFixture(10); // 缺万，手里有一万
    expect(validateAction(state, { type: 'DISCARD', seat: 0, tile: tileOf(1, 2) }).ok).toBe(false);
    expect(validateAction(state, { type: 'DISCARD', seat: 0, tile: T1M }).ok).toBe(true);

    const actions = legalActions(state, 0);
    const discards = actions.filter((action) => action.type === 'DISCARD');
    expect(discards.length).toBe(1); // 只剩「打一万」这一种（动作按牌型去重，不按张数）
    expect(discards.every((action) => action.type === 'DISCARD' && action.tile === T1M)).toBe(true);
  });

  it('缺门牌不能碰（响应窗口路径）', () => {
    const state = mahjongState({
      ...gangFixture(10),
      phase: 'ClaimWindow',
      claim: { tile: T1M, from: 1, eligible: [0], received: {} },
    });
    const check = validateAction(state, { type: 'CLAIM', seat: 0, kind: 'peng' });
    expect(check.ok).toBe(false);
    expect(check.reason).toContain('缺门');
  });

  it('缺门牌不能直杠（响应窗口路径）', () => {
    const state = mahjongState({
      ...gangFixture(10),
      phase: 'ClaimWindow',
      claim: { tile: T1M, from: 1, eligible: [0], received: {} },
    });
    expect(validateAction(state, { type: 'CLAIM', seat: 0, kind: 'gangMing' }).ok).toBe(false);
  });

  it('缺门牌不能暗杠（自摸四张路径）—— 与碰/直杠同一口径', () => {
    const state = gangFixture(10);
    const check = validateAction(state, { type: 'GANG', seat: 0, tile: T1M });
    expect(check.ok, '座位 0 缺万，手里四张一万属缺门牌，PRD §3.1.2 明确「缺门牌不能杠」').toBe(
      false,
    );
  });

  it('缺门牌不能补杠（碰后补第四张路径）', () => {
    // 座位 0 缺万，已经碰了一万（副露），手里再摸到第四张一万
    const state = mahjongState({
      ...gangFixture(10),
      melds: [
        [{ kind: 'peng', tile: T1M, from: 2 }],
        [],
        [],
        [],
      ],
      counts: [parseCounts('1m 234s 567s 99p'), filler(), filler(), filler()],
    });
    const check = validateAction(state, { type: 'GANG', seat: 0, tile: T1M });
    expect(check.ok, '缺门牌既不能碰也不能补杠，副露状态不该成为豁免').toBe(false);
  });

  it('缺门牌不能放进合法动作列表（UI 不能点亮「杠」按钮）', () => {
    const actions = legalActions(gangFixture(10), 0);
    expect(actions.some((action) => action.type === 'GANG' && action.tile === T1M)).toBe(false);
  });
});

describe('麻将 · 杠门槛（牌墙 ≥ 1 张即可杠，= 0 不可杠）', () => {
  it('牌墙剩 1 张 → 允许暗杠', () => {
    expect(validateAction(gangFixture(1, 2), { type: 'GANG', seat: 0, tile: T1M }).ok).toBe(true);
  });

  it('牌墙剩 0 张 → 不允许杠（否则补摸必然摸空）', () => {
    expect(validateAction(gangFixture(0, 2), { type: 'GANG', seat: 0, tile: T1M }).ok).toBe(false);
  });

  it('直杠同样受牌墙门槛约束', () => {
    const state = mahjongState({
      ...gangFixture(0),
      phase: 'ClaimWindow',
      claim: { tile: T5S, from: 1, eligible: [0], received: {} },
      counts: [parseCounts('555s 99p'), filler(), filler(), filler()],
      missing: [0, 2, 2, 2],
    });
    expect(validateAction(state, { type: 'CLAIM', seat: 0, kind: 'gangMing' }).ok).toBe(false);
  });
});

describe('麻将 · 血战到底（已胡玩家冻结，不再参与响应）', () => {
  it('已胡玩家不能被别人的弃牌唤醒（弃牌只该轮到未胡的下一家摸）', () => {
    const state = mahjongState({
      phase: 'Discard',
      turn: 0,
      huFlags: [false, true, false, false],
      missing: [null, null, null, null],
      counts: [
        parseCounts('55s 123m 456m 789m 11p'),
        parseCounts('55s 123p 456p 789p 11m'), // 本可碰 5s，但已胡
        parseCounts('123m 456m 789m 234p 5p'),
        parseCounts('111s 222s 333s 444s 9s'),
      ],
      wall: [tileOf(0, 9)],
    });
    const result = mahjongReducer(state, { type: 'DISCARD', seat: 0, tile: T5S });
    expect(result.events.some((event) => event.type === 'rejected')).toBe(false);
    expect(result.state.claim).toBeNull();
    expect(result.state.turn).toBe(2); // 跳过已胡的座位 1
  });
});

describe('麻将 · 随机 100 局：牌张守恒 108 + 分数零和', () => {
  it('每一手之后 Σ手牌 + 牌墙 + 牌河 + 副露折算 === 108', () => {
    const violations: string[] = [];
    let maxSteps = 0;
    let finished = 0;

    for (let seed = 1; seed <= 100; seed += 1) {
      const run = runMahjongRound(seed, { useGang: true });
      maxSteps = Math.max(maxSteps, run.steps);
      for (let index = 0; index < run.totals.length; index += 1) {
        if (run.totals[index] !== 108) {
          violations.push(`seed=${seed} step=${index} total=${run.totals[index]}`);
          break;
        }
      }
      const sum = run.state.roundDelta.reduce((acc, value) => acc + value, 0);
      if (sum !== 0) {
        violations.push(`seed=${seed} 非零和：${run.state.roundDelta.join(',')}`);
      }
      if (run.state.phase === 'RoundOver' || run.state.phase === 'MatchSettled') {
        finished += 1;
      }
    }

    expect(violations.slice(0, 5)).toEqual([]);
    expect(finished, `100 局中只有 ${finished} 局自然打完，其余卡死`).toBe(100);
    expect(maxSteps, '单局步数异常（可能死循环）').toBeGreaterThan(10);
  });

  it('随机局里不会出现负数手牌/负牌墙（引擎自洽）', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const run = runMahjongRound(seed, { useGang: false });
      for (const counts of run.state.counts) {
        for (const value of counts) {
          expect(value).toBeGreaterThanOrEqual(0);
        }
      }
      expect(run.state.wall.length).toBeGreaterThanOrEqual(0);
    }
  });
});
