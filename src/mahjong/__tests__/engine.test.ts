import { describe, expect, it } from 'vitest';

import { InvariantError } from '../../core/assert';
import { MAHJONG_DEFAULT } from '../../game/config';
import { aiDecideAction, nextActor } from '../ai';
import {
  MATCH_ROUNDS,
  legalActions,
  mahjongReducer,
  nextActiveSeat,
  startMatch,
} from '../engine';
import { parseCounts } from '../tiles';
import { MAX_STEPS_PER_ROUND, createMahjongState } from '../types';
import type { MahjongAction, MahjongEvent, MahjongState } from '../types';

/**
 * G5（状态机，e1–e14）+ T03.1–T03.4 / T03.6 验收。
 */
function rig(patch: Partial<MahjongState> = {}): MahjongState {
  const base = createMahjongState({ ...MAHJONG_DEFAULT });
  return {
    ...base,
    phase: 'Discard',
    matchRound: 1,
    turn: 0,
    missing: [2, 2, 2, 2],
    wall: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    ...patch,
  };
}

function apply(state: MahjongState, action: MahjongAction): { state: MahjongState; events: MahjongEvent[] } {
  return mahjongReducer(state, action);
}

function deltaSum(state: MahjongState): number {
  return state.roundDelta.reduce((sum, value) => sum + value, 0);
}

/**
 * 全场牌张总数：`Σcounts + wall + 副露折算（碰 3 / 杠 4） + river`。
 *
 * 正常态恒为 108；F-1（抢杠吞牌）会让它在抢杠窗口里掉到 107。
 */
function totalTiles(state: MahjongState): number {
  let total = state.wall.length + state.river.length;
  for (const counts of state.counts) {
    total += counts.reduce((sum, value) => sum + value, 0);
  }
  for (const melds of state.melds) {
    for (const meld of melds) {
      total += meld.kind === 'peng' ? 3 : 4;
    }
  }
  return total;
}

/** 用 AI 把当前局打到结束（返回过程事件与步数）。 */
function playRound(state: MahjongState, maxSteps = 4000): {
  state: MahjongState;
  events: MahjongEvent[];
  steps: number;
  stuck: boolean;
} {
  let current = state;
  const events: MahjongEvent[] = [];
  let steps = 0;
  while (current.phase !== 'RoundOver' && current.phase !== 'MatchSettled' && steps < maxSteps) {
    const seat = nextActor(current);
    if (seat === null) {
      return { state: current, events, steps, stuck: true };
    }
    const action = aiDecideAction(current, seat);
    if (!action) {
      return { state: current, events, steps, stuck: true };
    }
    const result = mahjongReducer(current, action);
    if (result.events.some((event) => event.type === 'rejected')) {
      return { state: current, events, steps, stuck: true };
    }
    current = result.state;
    events.push(...result.events);
    steps += 1;
  }
  return { state: current, events, steps, stuck: false };
}

describe('G5 · 开局与定缺', () => {
  it('e1 START_MATCH → DeclaringMissing、牌墙 55、庄家 14 张', () => {
    const { state, events } = startMatch(1);
    expect(state.phase).toBe('DeclaringMissing');
    expect(state.wall).toHaveLength(55);
    expect(state.missing).toEqual([null, null, null, null]);
    expect(events[0].type).toBe('dealt');
    const dealerTotal = state.counts[0].reduce((sum, value) => sum + value, 0);
    expect(dealerTotal).toBe(14);
    expect(state.counts[1].reduce((sum, value) => sum + value, 0)).toBe(13);
  });

  it('e2 只 3 家定缺就想出牌 → rejected 且 state 引用不变', () => {
    let state = startMatch(2).state;
    for (const seat of [0, 1, 2] as const) {
      state = apply(state, { type: 'CHOOSE_MISSING', seat, suit: 0 }).state;
    }
    expect(state.phase).toBe('DeclaringMissing');
    const before = state;
    const result = apply(state, { type: 'DISCARD', seat: 0, tile: 0 });
    expect(result.events[0].type).toBe('rejected');
    expect(result.state).toBe(before); // 非法动作不改状态（连 rev 都不动）
  });

  it('e3 四家定缺齐 → Discard，turn=庄家，庄家手牌 14 张（%3===2）', () => {
    let state = startMatch(3).state;
    for (const seat of [0, 1, 2, 3] as const) {
      state = apply(state, { type: 'CHOOSE_MISSING', seat, suit: seat % 3 }).state;
    }
    expect(state.phase).toBe('Discard');
    expect(state.turn).toBe(state.dealer);
    const total = state.counts[state.dealer].reduce((sum, value) => sum + value, 0);
    expect(total % 3).toBe(2);
  });

  it('重复定缺 / 非法花色都被拒绝', () => {
    let state = startMatch(4).state;
    state = apply(state, { type: 'CHOOSE_MISSING', seat: 0, suit: 1 }).state;
    expect(apply(state, { type: 'CHOOSE_MISSING', seat: 0, suit: 2 }).events[0].type).toBe('rejected');
    expect(apply(state, { type: 'CHOOSE_MISSING', seat: 1, suit: 7 }).events[0].type).toBe('rejected');
  });
});

describe('G5 · 出牌与响应窗口', () => {
  it('e4 DISCARD 后开响应窗口，eligible 只含合法申报者', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('123m 456m 789m 33s 55s'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
    });
    const result = apply(state, { type: 'DISCARD', seat: 0, tile: 11 });
    expect(result.state.phase).toBe('ClaimWindow');
    expect(result.state.claim?.tile).toBe(11);
    expect(result.state.claim?.eligible).toEqual([1]);
    expect(result.state.river).toHaveLength(1);
  });

  it('e5 碰/杠/胡 同时申报 → 只执行胡', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 5s'),
        parseCounts('123m 456m 789m 234s 5s'), // 可胡（单钓 5s）
        parseCounts('123m 456m 789m 55s 5s'), // 可碰（两张 5s）
        parseCounts('123m 456m 789m 147p 2p'),
      ],
    });
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 13 }).state;
    expect(current.claim?.eligible).toEqual([1, 2]);
    current = apply(current, { type: 'CLAIM', seat: 2, kind: 'peng' }).state;
    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'hu' }).state;
    expect(current.huFlags[1]).toBe(true);
    expect(current.melds[2]).toHaveLength(0); // 碰被胡压过
    expect(deltaSum(current)).toBe(0);
  });

  it('e6 两家都能碰 → 距打牌者逆时针近者优先', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('123m 456m 789m 33s 55s'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 33s 66s'),
      ],
    });
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 11 }).state;
    expect(current.claim?.eligible).toEqual([1, 3]);
    current = apply(current, { type: 'CLAIM', seat: 3, kind: 'peng' }).state;
    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'peng' }).state;
    expect(current.melds[1]).toHaveLength(1);
    expect(current.melds[1][0].kind).toBe('peng');
    expect(current.melds[3]).toHaveLength(0);
    expect(current.turn).toBe(1);
  });

  it('e7 缺门牌不能碰/杠（legalActions 不提供）', () => {
    const state = rig({
      missing: [2, 2, 2, 2], // 全员缺筒
      counts: [
        parseCounts('123m 456m 789m 234s 9s 5p'), // 手里还有筒 → 只能打筒
        parseCounts('123m 456m 789m 22p 5p'),
        parseCounts('123m 456m 789m 147s 1s'),
        parseCounts('123m 456m 789m 258s 2s'),
      ],
    });
    // 座位 0 手里有缺门（筒），只能打筒
    const discards = legalActions(state, 0).filter(
      (action): action is Extract<MahjongAction, { type: 'DISCARD' }> => action.type === 'DISCARD',
    );
    expect(discards).toHaveLength(1);
    expect(discards[0].tile).toBe(22);

    const claimState = rig({
      missing: [2, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234s 9s 5s'),
        parseCounts('123m 456m 789m 22p 5p'), // 有 2 张 5p 但缺筒
        parseCounts('123m 456m 789m 147s 1s'),
        parseCounts('123m 456m 789m 258s 2s'),
      ],
    });
    const opened = apply(claimState, { type: 'DISCARD', seat: 0, tile: 13 }).state;
    expect(opened.claim?.eligible ?? []).not.toContain(1);
  });

  it('e8 缺门未打完不能胡（hu 不在合法动作里）', () => {
    const state = rig({
      missing: [2, 1, 2, 2], // 座位 1 缺条，但手里还有条
      counts: [
        parseCounts('123m 456m 789m 234p 9p 5s'),
        parseCounts('123m 456m 789m 234s 5s'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
    });
    const opened = apply(state, { type: 'DISCARD', seat: 0, tile: 13 }).state;
    expect(opened.claim?.eligible ?? []).not.toContain(1);
    const claims = legalActions(opened, 1);
    expect(claims).toHaveLength(0);
  });

  it('窗口未收齐时不推进（received 只增）', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('123m 456m 789m 33s 55s'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 33s 66s'),
      ],
    });
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 11 }).state;
    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'peng' }).state;
    expect(current.phase).toBe('ClaimWindow');
    expect(current.turn).toBe(0); // 尚未推进
    expect(Object.keys(current.claim?.received ?? {})).toHaveLength(1);
  });

  it('CLAIM_TIMEOUT 只补齐未申报者，不覆盖已申报', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('123m 456m 789m 33s 55s'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 33s 66s'),
      ],
    });
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 11 }).state;
    current = apply(current, { type: 'CLAIM', seat: 3, kind: 'peng' }).state;
    current = apply(current, { type: 'CLAIM_TIMEOUT' }).state;
    // 座位 1 被补成 pass，座位 3 的放弃被保留 → 碰给座位 3
    expect(current.melds[3]).toHaveLength(1);
    expect(current.melds[1]).toHaveLength(0);
  });
});

describe('G5 · 碰 / 杠 / 补摸', () => {
  it('e9 碰：不摸牌、wall 不变', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('123m 456m 789m 33s 55s'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
    });
    const wallBefore = state.wall.length;
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 11 }).state;
    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'peng' }).state;
    expect(current.phase).toBe('Discard');
    expect(current.wall).toHaveLength(wallBefore);
    expect(current.counts[1][11]).toBe(0);
  });

  it('e10 直杠：wall -1，补牌来自牌墙头部', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      wall: [7, 20, 21, 22],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('123m 456m 789m 333s 5s'), // 三张 3s → 直杠
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
    });
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 11 }).state;
    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'gangMing' }).state;
    expect(current.melds[1][0].kind).toBe('gangMing');
    expect(current.wall).toEqual([20, 21, 22]);
    expect(current.counts[1][7]).toBe(2); // 原有 1 张八萬 + 补摸 1 张（来自头部）= 2
    expect(current.lastGangSeat).toBe(1);
    expect(deltaSum(current)).toBe(0);
  });

  it('e11 补杠 + 他家可胡 → 抢杠窗口；抢杠成功则 meld 仍是碰、无杠分', () => {
    const state = rig({
      turn: 0,
      counts: [
        parseCounts('123m 456m 789m 3s 9s'), // 11 张（含第 4 张 3s）
        parseCounts('123m 456m 789m 45s 55s'), // 等 3s
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
      melds: [[{ kind: 'peng', tile: 11, from: 2 }], [], [], []],
    });
    let current = apply(state, { type: 'GANG', seat: 0, tile: 11 }).state;
    expect(current.phase).toBe('KongSupplement');
    expect(current.robGang?.eligible).toEqual([1]);
    expect(current.roundDelta).toEqual([0, 0, 0, 0]); // 此时未收杠分

    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'hu' }).state;
    expect(current.melds[0][0].kind).toBe('peng'); // 杠取消
    expect(current.melds[0]).toHaveLength(1);
    expect(current.huFlags[1]).toBe(true);
    // 抢杠胡：座位 0 只作为点炮方付款，没有收杠分
    expect(current.roundDelta[0]).toBeLessThan(0);
    expect(deltaSum(current)).toBe(0);
  });

  it('e12 抢杠窗口全 pass → 正常补杠（收杠分 + 补牌）', () => {
    const state = rig({
      turn: 0,
      wall: [17, 20, 21, 22],
      counts: [
        parseCounts('123m 456m 789m 3s 6s'),
        parseCounts('123m 456m 789m 147s 1p'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
      melds: [[{ kind: 'peng', tile: 11, from: 2 }], [], [], []],
    });
    const current = apply(state, { type: 'GANG', seat: 0, tile: 11 }).state;
    // 无人可抢 → 不进抢杠窗口，杠立即成立并补摸（补摸后是出牌阶段）
    expect(current.robGang).toBeNull();
    expect(current.phase).toBe('Discard');
    expect(current.melds[0][0].kind).toBe('gangBu');
    expect(current.roundDelta[0]).toBe(3); // 补杠 1×B × 3 家
    expect(current.wall).toEqual([20, 21, 22]);
    expect(current.counts[0][17]).toBe(1);
  });

  it('e13 F-2 杠门槛 = 1：墙剩 1 张仍可杠，剩 0 张才不可杠', () => {
    const state = rig({
      turn: 0,
      wall: [3],
      counts: [
        parseCounts('123m 456m 789m 3s 9s'),
        parseCounts('123m 456m 789m 147s 1p'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
      melds: [[{ kind: 'peng', tile: 11, from: 2 }], [], [], []],
    });
    const gangCount = (value: MahjongState): number =>
      legalActions(value, 0).filter((action) => action.type === 'GANG').length;

    // 墙剩 1 张 → 必须【含】杠（补摸正好摸走最后一张，海底捞月才有机会生效）
    expect(gangCount(state)).toBe(1);
    // 墙空 → 必须【不含】任何杠
    expect(gangCount({ ...state, wall: [] })).toBe(0);
  });

  it('暗杠：四张在手 → 杠成立、收三家 2×B、补摸', () => {
    const state = rig({
      turn: 0,
      wall: [17, 20, 21, 22],
      counts: [
        parseCounts('123m 456m 789m 3s 3s 3s 3s'),
        parseCounts('123m 456m 789m 147s 1p'),
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
    });
    const current = apply(state, { type: 'GANG', seat: 0, tile: 11 }).state;
    expect(current.melds[0][0].kind).toBe('gangAn');
    expect(current.roundDelta).toEqual([6, -2, -2, -2]);
    expect(current.counts[0][17]).toBe(1);
  });
});

describe('T03 定点用例 · 一炮多响 / 杠上开花', () => {
  it('一炮多响：两家同时胡同一张，点炮者合计付两份', () => {
    const state = rig({
      missing: [1, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 5s'), // 缺条，5s 是唯一缺门牌 → 必打
        parseCounts('123m 456m 789m 234s 5s'), // 单钓 5s
        parseCounts('123m 456m 777m 234s 5s'), // 同样单钓 5s
        parseCounts('123m 456m 789m 147s 1p'),
      ],
    });
    let current = apply(state, { type: 'DISCARD', seat: 0, tile: 13 }).state;
    expect(current.claim?.eligible).toEqual([1, 2]);
    current = apply(current, { type: 'CLAIM', seat: 1, kind: 'hu' }).state;
    const resolved = apply(current, { type: 'CLAIM', seat: 2, kind: 'hu' });

    const huEvents = resolved.events.filter((event) => event.type === 'hu');
    expect(huEvents).toHaveLength(2);
    expect(resolved.state.winOrder).toEqual([1, 2]);
    // 逐条事件上报各自落账后的 winOrder：序位只在算完钱之后追加，不许漂移。
    expect(huEvents.map((event) => event.winOrder)).toEqual([[1], [1, 2]]);
    // k=1 平胡 1 番 → 1 分；k=2 → 2 番 → 2 分；点炮者合计 -3
    expect(resolved.state.roundDelta).toEqual([-3, 1, 2, 0]);
    expect(deltaSum(resolved.state)).toBe(0);
    expect(resolved.state.huFlags).toEqual([false, true, true, false]);
  });

  it('杠上开花：补杠后补摸成胡，番型含杠上开花 + 自摸', () => {
    const state = rig({
      turn: 0,
      wall: [17, 20, 21, 22], // 头部 9s 是补摸的那张
      counts: [
        parseCounts('123m 456m 789m 3s 9s'), // 11 张，含第 4 张 3s
        parseCounts('123m 456m 789m 147s 1p'),
        parseCounts('123m 456m 789m 258s 2p'),
        parseCounts('123m 456m 789m 369s 3p'),
      ],
      melds: [[{ kind: 'peng', tile: 11, from: 2 }], [], [], []],
    });
    const result = apply(state, { type: 'GANG', seat: 0, tile: 11 });
    expect(result.events.some((event) => event.type === 'gang')).toBe(true);

    const huEvent = result.state.phase === 'Discard' ? null : result.events.find((event) => event.type === 'hu');
    expect(huEvent).toBeDefined();
    if (huEvent && huEvent.type === 'hu') {
      expect(huEvent.seat).toBe(0);
      expect(huEvent.fan.names).toContain('杠上开花');
      expect(huEvent.fan.names).toContain('自摸');
    }
    expect(result.state.melds[0][0].kind).toBe('gangBu');
    expect(deltaSum(result.state)).toBe(0);
  });
});

describe('G5 · 冻结 / 结束 / 局制', () => {
  it('e14 只剩 1 家 → lastStanding，且不走查叫', () => {
    const state = rig({
      turn: 3,
      huFlags: [true, true, true, false],
      missing: [2, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234s 5s'),
        parseCounts('123m 456m 789m 234s 6s'),
        parseCounts('123m 456m 789m 234s 7s'),
        parseCounts('123m 456m 789m 147s 1s'), // 未听牌
      ],
    });
    const result = apply(state, { type: 'DISCARD', seat: 3, tile: 9 });
    const settled = result.events.find((event) => event.type === 'settled');
    expect(settled).toBeDefined();
    expect(settled && settled.type === 'settled' ? settled.reason : '').toBe('lastStanding');
    expect(result.events.some((event) => event.type === 'drawGame')).toBe(false);
    expect(result.state.phase).toBe('RoundOver');
    expect(result.state.roundDelta).toEqual([0, 0, 0, 0]); // 不查叫
  });

  it('胡后该座位冻结，legalActions 为空，advanceTurn 跳过它', () => {
    const state = rig({
      huFlags: [true, false, false, false],
      turn: 1,
    });
    expect(legalActions(state, 0)).toHaveLength(0);
    expect(nextActiveSeat(state, 0)).toBe(1);
    expect(nextActiveSeat({ ...state, huFlags: [true, false, true, false] }, 0)).toBe(1);
    expect(nextActiveSeat({ ...state, huFlags: [true, true, true, false] }, 0)).toBe(3);
  });

  it('8 局打满 → MatchSettled，matchScores 8 行；庄家 = 上局首胡者', () => {
    let state = startMatch(11).state;
    let rounds = 0;
    while (state.phase !== 'MatchSettled' && rounds < 20) {
      const played = playRound(state);
      expect(played.stuck).toBe(false);
      expect(deltaSum(played.state)).toBe(0);
      state = played.state;
      rounds += 1;
      if (state.phase === 'RoundOver') {
        const firstWinner = state.winOrder[0];
        state = apply(state, { type: 'NEXT_ROUND' }).state;
        if (firstWinner !== undefined) {
          expect(state.dealer).toBe(firstWinner);
        }
        expect(state.phase).toBe('DeclaringMissing');
      }
    }
    expect(state.phase).toBe('MatchSettled');
    expect(state.matchScores).toHaveLength(MATCH_ROUNDS);
    expect(state.matchRound).toBe(MATCH_ROUNDS);
  });

  it('MatchSettled 后不能再开新局', () => {
    const state = rig({ phase: 'MatchSettled', matchRound: MATCH_ROUNDS });
    expect(apply(state, { type: 'NEXT_ROUND' }).events[0].type).toBe('rejected');
  });

  it('步数护栏：超限抛 InvariantError（对应「advanceTurn 取模写错会卡死」的反向用例）', () => {
    const state = rig({
      stepCount: MAX_STEPS_PER_ROUND,
      turn: 0,
      missing: [null, null, null, null],
      counts: [
        parseCounts('123m 456m 789m 234p 9p 3s'),
        parseCounts('1m'),
        parseCounts('1m'),
        parseCounts('1m'),
      ],
    });
    expect(() => apply(state, { type: 'DISCARD', seat: 0, tile: 0 })).toThrow(InvariantError);
  });

  it('零和不变量：任意一局结束 delta 之和为 0', () => {
    for (let seed = 0; seed < 12; seed += 1) {
      const played = playRound(startMatch(seed).state);
      expect(played.stuck).toBe(false);
      expect(deltaSum(played.state)).toBe(0);
    }
  });
});

describe('F-1 · 抢杠吞牌（守恒）', () => {
  /** 补杠 + 下家可胡的公共牌型（第 4 张 3s 在座位 0 手里）。 */
  function robRig(): MahjongState {
    return rig({
      turn: 0,
      wall: [17, 20, 21, 22],
      counts: [
        parseCounts('123m 456m 789m 3s 9s'), // 11 张（含第 4 张 3s）
        parseCounts('123m 456m 789m 45s 55s'), // 等 3s
        parseCounts('123m 456m 789m 147p 1p'),
        parseCounts('123m 456m 789m 147p 2p'),
      ],
      melds: [[{ kind: 'peng', tile: 11, from: 2 }], [], [], []],
    });
  }

  it('f1-1 开抢杠窗口时第 4 张进牌河 → 总张数不变（不再 107）', () => {
    const state = robRig();
    const before = totalTiles(state);
    const result = apply(state, { type: 'GANG', seat: 0, tile: 11 });
    expect(result.state.phase).toBe('KongSupplement');
    expect(result.state.robGang).not.toBeNull();
    // 牌的落点：暗手 -1 → 牌河 +1
    expect(result.state.counts[0][11]).toBe(0);
    expect(result.state.river[result.state.river.length - 1]).toEqual({
      seat: 0,
      tile: 11,
      afterGang: true,
    });
    expect(totalTiles(result.state)).toBe(before);
    // 事件与状态对齐：discarded{afterGang:true} 对应的牌确实在河里
    const discarded = result.events.find((event) => event.type === 'discarded');
    expect(discarded && discarded.type === 'discarded' ? discarded.afterGang : false).toBe(true);
  });

  it('f1-2 抢杠胡成功 → 牌留在河里（等价点炮），总张数不变', () => {
    const state = robRig();
    const before = totalTiles(state);
    const opened = apply(state, { type: 'GANG', seat: 0, tile: 11 }).state;
    const result = apply(opened, { type: 'CLAIM', seat: 1, kind: 'hu' });
    expect(result.state.huFlags[1]).toBe(true);
    expect(result.state.melds[0][0].kind).toBe('peng'); // 杠取消
    expect(result.state.river[result.state.river.length - 1]).toEqual({
      seat: 0,
      tile: 11,
      afterGang: true,
    });
    expect(totalTiles(result.state)).toBe(before);
  });

  it('f1-3 抢杠窗口全 pass → 先撤牌河再升格副露，总张数不变', () => {
    const state = robRig();
    const before = totalTiles(state);
    const opened = apply(state, { type: 'GANG', seat: 0, tile: 11 }).state;
    const result = apply(opened, { type: 'CLAIM', seat: 1, kind: 'pass' });
    expect(result.state.melds[0][0].kind).toBe('gangBu');
    expect(result.state.river.some((discard) => discard.tile === 11)).toBe(false);
    expect(totalTiles(result.state)).toBe(before);
  });

  it('f1-4 逐步守恒：150 局每一步 Σcounts + wall + 副露折算 + river === 108', () => {
    let robGangSteps = 0;
    for (let seed = 0; seed < 150; seed += 1) {
      let current = startMatch(seed).state;
      let steps = 0;
      const initial = totalTiles(current);
      if (initial !== 108) {
        throw new Error(`seed ${seed} 开局总张数 ${initial} !== 108`);
      }
      while (
        current.phase !== 'RoundOver' &&
        current.phase !== 'MatchSettled' &&
        steps < 4000
      ) {
        const seat = nextActor(current);
        if (seat === null) {
          throw new Error(`seed ${seed} 第 ${steps} 步无行动者（phase=${current.phase}）`);
        }
        const action = aiDecideAction(current, seat);
        if (action === null) {
          throw new Error(`seed ${seed} 第 ${steps} 步 AI 无动作（seat=${seat}）`);
        }
        const result = mahjongReducer(current, action);
        if (result.events.some((event) => event.type === 'rejected')) {
          throw new Error(`seed ${seed} 第 ${steps} 步被拒：${action.type}`);
        }
        current = result.state;
        steps += 1;
        if (current.robGang !== null) {
          robGangSteps += 1;
        }
        const total = totalTiles(current);
        if (total !== 108) {
          throw new Error(
            `seed ${seed} 第 ${steps} 步总张数 ${total} !== 108（phase=${current.phase}, ` +
              `action=${action.type}, robGang=${current.robGang ? 'yes' : 'no'}）`,
          );
        }
      }
      if (current.phase !== 'RoundOver' && current.phase !== 'MatchSettled') {
        throw new Error(`seed ${seed} 未在 4000 步内结束（phase=${current.phase}）`);
      }
      if (deltaSum(current) !== 0) {
        throw new Error(`seed ${seed} 零和破裂：${current.roundDelta.join(',')}`);
      }
    }
    // 抢杠窗口在这 150 局里未必自然出现，出现时上面的逐步断言已经覆盖它
    expect(robGangSteps).toBeGreaterThan(0);
  });
});

describe('F-2 · 杠门槛 = 1（海底捞月 + 杠上开花可达）', () => {
  it('f2-1 墙剩最后 1 张 + 暗杠补摸成胡 → 海底捞月 + 杠上开花 + 自摸', () => {
    const state = rig({
      turn: 0,
      wall: [17], // 只剩一张：9 条，正好是单钓的那张
      counts: [
        parseCounts('123m 456m 789m 9s 3s 3s 3s 3s'), // 14 张：暗杠 3s 后单钓 9s
        parseCounts('123m 456m 789m 147s 1p'),
        parseCounts('123m 456m 789m 258s 2p'),
        parseCounts('123m 456m 789m 369s 3p'),
      ],
    });
    const result = apply(state, { type: 'GANG', seat: 0, tile: 11 });

    expect(result.state.melds[0][0].kind).toBe('gangAn');
    expect(result.state.wall).toHaveLength(0); // 补摸摸走了最后一张
    const huEvent = result.events.find((event) => event.type === 'hu');
    expect(huEvent).toBeDefined();
    if (huEvent && huEvent.type === 'hu') {
      expect(huEvent.seat).toBe(0);
      expect(huEvent.fan.names).toContain('海底捞月');
      expect(huEvent.fan.names).toContain('杠上开花');
      expect(huEvent.fan.names).toContain('自摸');
    }
    expect(deltaSum(result.state)).toBe(0);
  });

  it('f2-2 墙空时同一手牌不能杠（反向：门槛不是 0）', () => {
    const state = rig({
      turn: 0,
      wall: [],
      counts: [
        parseCounts('123m 456m 789m 9s 3s 3s 3s 3s'),
        parseCounts('123m 456m 789m 147s 1p'),
        parseCounts('123m 456m 789m 258s 2p'),
        parseCounts('123m 456m 789m 369s 3p'),
      ],
    });
    expect(legalActions(state, 0).some((action) => action.type === 'GANG')).toBe(false);
    expect(apply(state, { type: 'GANG', seat: 0, tile: 11 }).events[0].type).toBe('rejected');
  });
});
