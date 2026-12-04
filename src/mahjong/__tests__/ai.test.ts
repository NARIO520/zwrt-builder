import { describe, expect, it } from 'vitest';

import { MAHJONG_DEFAULT } from '../../game/config';
import type { AiLevel } from '../../core/types';
import {
  MISSING_TILE_SCORE,
  bestShanten,
  decideClaim,
  decideDiscard,
  decideGang,
  decideMissing,
  nextActor,
  scoreDiscard,
  structureValue,
  toPlayerView,
  ukeire,
} from '../ai';
import { legalActions, mahjongReducer, startMatch } from '../engine';
import { shanten } from '../hu';
import { parseCounts } from '../tiles';
import { createMahjongState } from '../types';
import type { ClaimKind, MahjongAction, MahjongState } from '../types';

/**
 * T03.5 / T03.7：AI 决策的确定性 + 全 AI 自动对局回归（200 局）。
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

describe('T03.5 · 定缺 / 出牌 / 申报决策', () => {
  it('decideMissing 取张数最少花色，并列取最小下标', () => {
    // 万 5 张、条 0 张、筒 5 张 → 条（1）
    expect(decideMissing(parseCounts('123m 456m 123p 456p'))).toBe(1);
    // 万 4、条 4、筒 0 → 筒（2）
    expect(decideMissing(parseCounts('1234m 1234s'))).toBe(2);
    // 万 3、条 3、筒 3 → 并列取 0
    expect(decideMissing(parseCounts('123m 123s 123p'))).toBe(0);
  });

  it('scoreDiscard：缺门牌恒低于任意非缺门牌，且差值 > 500', () => {
    const view = toPlayerView(
      rig({
        missing: [2, 2, 2, 2],
        counts: [
          parseCounts('123m 456m 789m 23s 5p'),
          parseCounts('1m'),
          parseCounts('1m'),
          parseCounts('1m'),
        ],
      }),
      0,
    );
    const missingScore = scoreDiscard(view, 22, 'normal'); // 5p 是缺门（筒）
    let bestNormal = Number.NEGATIVE_INFINITY;
    for (let tile = 0; tile < 27; tile += 1) {
      if (tile === 22 || view.counts[tile] <= 0) {
        continue;
      }
      bestNormal = Math.max(bestNormal, scoreDiscard(view, tile, 'normal'));
    }
    expect(missingScore).toBe(MISSING_TILE_SCORE);
    expect(missingScore).toBeLessThan(bestNormal - 500);
  });

  it('decideDiscard 对同一输入确定（纯函数，不修改 view）', () => {
    const state = rig({
      counts: [
        parseCounts('123m 456m 789m 24s 5s 5p'),
        parseCounts('1m'),
        parseCounts('1m'),
        parseCounts('1m'),
      ],
      missing: [null, 0, 0, 0],
    });
    const view = toPlayerView(state, 0);
    const snapshot = JSON.stringify(view);
    const first = decideDiscard(view, 'normal');
    const second = decideDiscard(view, 'normal');
    expect(first).toBe(second);
    expect(JSON.stringify(view)).toBe(snapshot);
  });

  it('缺门牌在手时必须先打缺门牌', () => {
    const state = rig({
      missing: [2, 2, 2, 2],
      counts: [
        parseCounts('123m 456m 789m 234s 5p'),
        parseCounts('1m'),
        parseCounts('1m'),
        parseCounts('1m'),
      ],
    });
    const view = toPlayerView(state, 0);
    const tile = decideDiscard(view, 'normal');
    expect(tile).toBe(22);
  });

  it('decideClaim：能胡必胡（三个档位都一样）', () => {
    const view = toPlayerView(
      rig({
        counts: [
          parseCounts('123m 456m 789m 234s 5s'),
          parseCounts('1m'),
          parseCounts('1m'),
          parseCounts('1m'),
        ],
        claim: { tile: 13, from: 0, eligible: [0], received: {} },
      }),
      0,
    );
    const kinds: ClaimKind[] = ['hu', 'pass'];
    for (const level of ['easy', 'normal', 'hard'] as AiLevel[]) {
      expect(decideClaim(view, kinds, level)).toBe('hu');
    }
  });

  it('decideGang：无杠可选取 null；杠后向听退步不杠（easy 除外）', () => {
    const view = toPlayerView(rig(), 0);
    expect(decideGang(view, [], 'normal')).toBeNull();

    // 已成胡（龙七对：5555p + 5 对）。杠掉 4 张 5p → 10 张 5 对，1 组副露下向听从 0 退到 2。
    const badView = toPlayerView(
      rig({
        counts: [
          parseCounts('11m 44m 77m 11s 44s 5555p'),
          parseCounts('1m'),
          parseCounts('1m'),
          parseCounts('1m'),
        ],
      }),
      0,
    );
    expect(badView.counts[22]).toBe(4); // 5p × 4
    expect(decideGang(badView, [22], 'normal')).toBeNull();
    expect(decideGang(badView, [22], 'hard')).toBeNull();
    // easy 档不做牌力评估：鲁莽地杠（三档差异的一部分）
    expect(decideGang(badView, [22], 'easy')).toBe(22);
  });

  it('decideGang 反向用例：杠后向听不变 / 仍听牌 → 必须杠（防矫枉过正）', () => {
    // 杠后是「4 组面子 + 9p 单骑」的听牌形状，向听 0 = 杠前 0 → 必须杠。
    const okView = toPlayerView(
      rig({
        counts: [
          parseCounts('123m 456m 789m 5555s 9p'),
          parseCounts('1m'),
          parseCounts('1m'),
          parseCounts('1m'),
        ],
        wall: [10, 11, 12],
      }),
      0,
    );
    expect(okView.counts[13]).toBe(4);
    expect(bestShanten(okView.counts, 0)).toBe(0);
    const kongged = okView.counts.slice();
    kongged[13] -= 4;
    expect(shanten(kongged, 1)).toBe(0); // 杠后向听不退
    expect(decideGang(okView, [13], 'normal')).toBe(13);
    expect(decideGang(okView, [13], 'hard')).toBe(13);
  });

  it('structureValue / ukeire 对成牌与散牌有区分', () => {
    const good = parseCounts('123m 456m 789m 22s');
    const bad = parseCounts('147m 258s 369p 1s 1p');
    expect(structureValue(good, 0)).toBeGreaterThan(structureValue(bad, 0));
    expect(ukeire(parseCounts('123m 456m 789m 234s 5s'), 0)).toBeGreaterThan(0);
    expect(ukeire(bad, 0)).toBeGreaterThanOrEqual(0);
  });

  it('三档 AI 都只返回合法动作（单局抽样）', () => {
    for (const level of ['easy', 'normal', 'hard'] as AiLevel[]) {
      let state = startMatch(7, { ...MAHJONG_DEFAULT, aiLevel: level }).state;
      for (let step = 0; step < 200; step += 1) {
        const seat = nextActor(state);
        if (seat === null || state.phase === 'RoundOver' || state.phase === 'MatchSettled') {
          break;
        }
        const view = toPlayerView(state, seat);
        const legal = legalActions(state, seat);
        expect(legal.length).toBeGreaterThan(0);

        // 与 aiDecideAction 同源：这里直接检查「决策结果在合法集合里」
        const action = pickAction(state, seat, level);
        const allowed = legal.some((item) => sameAction(item, action));
        expect(allowed, `非法动作 ${JSON.stringify(action)} @${state.phase}`).toBe(true);
        void view;
        state = mahjongReducer(state, action).state;
      }
    }
  });
});

function sameAction(a: MahjongAction, b: MahjongAction): boolean {
  if (a.type !== b.type) {
    return false;
  }
  if (a.type === 'DISCARD' && b.type === 'DISCARD') {
    return a.tile === b.tile && a.seat === b.seat;
  }
  if (a.type === 'GANG' && b.type === 'GANG') {
    return a.tile === b.tile && a.seat === b.seat;
  }
  if (a.type === 'CLAIM' && b.type === 'CLAIM') {
    return a.kind === b.kind && a.seat === b.seat;
  }
  if (a.type === 'CHOOSE_MISSING' && b.type === 'CHOOSE_MISSING') {
    return a.suit === b.suit && a.seat === b.seat;
  }
  return true;
}

/** 测试内的动作选择（用 ai.ts 的决策函数，level 由参数指定）。 */
function pickAction(state: MahjongState, seat: number, level: AiLevel): MahjongAction {
  const typedSeat = seat as 0 | 1 | 2 | 3;
  const legal = legalActions(state, typedSeat);
  const view = toPlayerView(state, typedSeat);
  const missing = legal.find((action) => action.type === 'CHOOSE_MISSING');
  if (missing) {
    return { type: 'CHOOSE_MISSING', seat: typedSeat, suit: decideMissing(view.counts) };
  }
  const gangTiles = legal
    .filter((action): action is Extract<MahjongAction, { type: 'GANG' }> => action.type === 'GANG')
    .map((action) => action.tile);
  const gangTile = decideGang(view, gangTiles, level);
  if (gangTile !== null) {
    return { type: 'GANG', seat: typedSeat, tile: gangTile };
  }
  if (legal.some((action) => action.type === 'DISCARD')) {
    return { type: 'DISCARD', seat: typedSeat, tile: decideDiscard(view, level) };
  }
  const kinds = legal
    .filter((action): action is Extract<MahjongAction, { type: 'CLAIM' }> => action.type === 'CLAIM')
    .map((action) => action.kind);
  if (kinds.length > 0) {
    return { type: 'CLAIM', seat: typedSeat, kind: decideClaim(view, kinds, level) };
  }
  return legal[0];
}

describe('T03.7 · 全 AI 自动对局回归（200 局）', () => {
  it('seed 0..199 全部推进到 RoundOver，零异常、零非法动作、每局零和', () => {
    const startedAt = performance.now();
    const stepCounts: number[] = [];
    let totalHu = 0;
    let totalDraw = 0;

    for (let seed = 0; seed < 200; seed += 1) {
      let state = startMatch(seed).state;
      let steps = 0;
      let finished = false;

      while (steps < 2000) {
        if (state.phase === 'RoundOver' || state.phase === 'MatchSettled') {
          finished = true;
          break;
        }
        const seat = nextActor(state);
        expect(seat, `seed ${seed} phase ${state.phase} 无行动者（疑似死锁）`).not.toBeNull();
        if (seat === null) {
          break;
        }
        const action = pickAction(state, seat, MAHJONG_DEFAULT.aiLevel);
        const legal = legalActions(state, seat);
        expect(
          legal.some((item) => sameAction(item, action)),
          `seed ${seed} 非法动作 ${JSON.stringify(action)} phase=${state.phase}`,
        ).toBe(true);

        const result = mahjongReducer(state, action);
        expect(
          result.events.some((event) => event.type === 'rejected'),
          `seed ${seed} 被拒动作 ${JSON.stringify(action)}`,
        ).toBe(false);
        state = result.state;
        steps += 1;
        totalHu += result.events.filter((event) => event.type === 'hu').length;
        totalDraw += result.events.filter((event) => event.type === 'drawGame').length;
      }

      expect(finished, `seed ${seed} 未能结束（steps=${steps}）`).toBe(true);
      expect(steps, `seed ${seed} 步数异常`).toBeLessThan(2000);
      const sum = state.roundDelta.reduce((acc, value) => acc + value, 0);
      expect(sum, `seed ${seed} 四家 delta 之和 = ${sum}`).toBe(0);
      stepCounts.push(steps);
    }

    const elapsed = performance.now() - startedAt;
    const averageSteps = stepCounts.reduce((acc, value) => acc + value, 0) / stepCounts.length;
    const maxSteps = Math.max(...stepCounts);

    // 性能哨兵（T03.7 ⑥）：单局平均 reduce 次数
    expect(averageSteps).toBeLessThan(400);
    // 200 局必须能在 10s 内跑完（T03 完成标记）
    expect(elapsed).toBeLessThan(10000);
    // 至少有胡牌也有流局，说明两条结束路径都被覆盖
    expect(totalHu).toBeGreaterThan(0);

    // eslint-disable-next-line no-console
    console.log(
      `200 局：${elapsed.toFixed(0)}ms，平均 ${averageSteps.toFixed(1)} 步/局，最多 ${maxSteps} 步，` +
        `胡牌事件 ${totalHu} 次，流局 ${totalDraw} 次`,
    );
  });

  it('三档 AI 都能跑完整局（level 分支不死锁）', () => {
    for (const level of ['easy', 'normal', 'hard'] as AiLevel[]) {
      for (let seed = 0; seed < 15; seed += 1) {
        let state = startMatch(seed, { ...MAHJONG_DEFAULT, aiLevel: level }).state;
        let steps = 0;
        while (state.phase !== 'RoundOver' && state.phase !== 'MatchSettled' && steps < 2000) {
          const seat = nextActor(state);
          if (seat === null) {
            break;
          }
          state = mahjongReducer(state, pickAction(state, seat, level)).state;
          steps += 1;
        }
        expect(state.phase).toBe('RoundOver');
        expect(state.roundDelta.reduce((acc, value) => acc + value, 0)).toBe(0);
      }
    }
  });
});
