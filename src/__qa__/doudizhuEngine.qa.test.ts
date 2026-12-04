/**
 * QA 独立验证 · 斗地主引擎（PRD §3.2.2 叫分 / §3.2.3 加倍 / §3.2.4 比较 / §3.2.5 倍数）。
 *
 * 攻击点：叫分边界与强制规则、加倍不可见与超时兜底、炸弹/王炸计数、
 * 两家连过的出牌权回收、非法动作拦截、随机 100 局的牌张守恒（54 张）。
 */

import { describe, expect, it } from 'vitest';
import {
  ddReducer,
  legalActions,
  nextActor,
  startMatch,
  toTableView,
} from '../doudizhu/engine';
import type { DdState } from '../doudizhu/types';
import { DOUDIZHU_DEFAULT } from '../game/config';
import { cardOfValue, cardsOfValue, doudizhuPlayingState, runDoudizhuGame } from './qaHelpers';

const seq = (...values: number[]): number[] => values.map((value) => cardOfValue(value));
const nOf = (value: number, count: number): number[] => cardsOfValue(value, count);

/** 王：点数是 16/17，牌 id 是 52/53。 */
const SMALL_CARD = cardOfValue(16);
const BIG_CARD = cardOfValue(17);

/** 推进到加倍阶段（叫 3 分 → 亮底牌）。 */
function driveToDoubling(seed = 7): DdState {
  const start = startMatch(seed).state;
  const afterBid = ddReducer(start, {
    type: 'BID',
    seat: start.bidding.turn,
    score: 3,
  }).state;
  const landlord = afterBid.landlord;
  expect(landlord).not.toBeNull();
  return ddReducer(afterBid, { type: 'REVEAL_BOTTOM', seat: landlord as 0 | 1 | 2 }).state;
}

describe('斗地主 · 叫分（叫分制，3 分立即定地主）', () => {
  it('叫到 3 分立即成为地主，不必等其他两家表态', () => {
    const start = startMatch(11).state;
    const result = ddReducer(start, { type: 'BID', seat: start.bidding.turn, score: 3 });
    expect(result.state.phase).toBe('RevealBottom');
    expect(result.state.landlord).toBe(start.bidding.turn);
    expect(result.state.callScore).toBe(3);
  });

  it('叫分必须严格高于当前最高分（1 分后再叫 1 分被拒绝）', () => {
    const start = startMatch(11).state;
    const first = ddReducer(start, { type: 'BID', seat: start.bidding.turn, score: 1 }).state;
    const check = ddReducer(first, { type: 'BID', seat: first.bidding.turn, score: 1 });
    expect(check.state).toBe(first); // 原 state 引用不变
    expect(check.events[0]?.type).toBe('rejected');
  });

  it('当前最高 2 分时，合法动作里不再出现 1 分和 2 分', () => {
    const start = startMatch(12).state;
    const first = ddReducer(start, { type: 'BID', seat: start.bidding.turn, score: 2 }).state;
    const actions = legalActions(first, first.bidding.turn).filter(
      (action) => action.type === 'BID',
    );
    const scores = actions.map((action) => (action.type === 'BID' ? action.score : -1));
    expect(scores).toEqual([0, 3]);
  });

  it('一轮全不叫 → 重发（局号不变、重发计数 +1、手牌仍是 17×3+3）', () => {
    let state = startMatch(13).state;
    const round = state.matchRound;
    for (let index = 0; index < 3; index += 1) {
      state = ddReducer(state, { type: 'BID', seat: state.bidding.turn, score: 0 }).state;
    }
    expect(state.landlord).toBeNull();
    expect(state.redealCount).toBe(1);
    expect(state.matchRound).toBe(round); // 重发不算新的一局
    expect(state.hands.map((hand) => hand.length)).toEqual([17, 17, 17]);
    expect(state.bottom.length).toBe(3);
    expect(legalActions(state, state.bidding.turn).length).toBeGreaterThan(0);
  });

  it('第 3 次全不叫 → 当场强制首家 1 分（不进行第 4 次重发）', () => {
    let state = startMatch(14).state;
    let guard = 0;
    while (state.landlord === null && guard < 20) {
      guard += 1;
      state = ddReducer(state, { type: 'BID', seat: state.bidding.turn, score: 0 }).state;
    }
    expect(state.landlord).not.toBeNull();
    expect(state.callScore).toBe(1);
    expect(state.landlord).toBe(state.bidding.firstSeat);
    expect(state.redealCount).toBe(3);
    expect(state.matchRound).toBe(1);
  });
});

describe('斗地主 · 加倍阶段（DOUBLING）', () => {
  it('地主亮底牌后进入加倍阶段，底牌并入地主手牌（17 → 20）', () => {
    const state = driveToDoubling();
    expect(state.phase).toBe('Doubling');
    expect(state.bottomRevealed).toBe(true);
    expect(state.hands[state.landlord as 0 | 1 | 2].length).toBe(20);
  });

  it('三家选择在揭示前不可见（toTableView.others 必须为 null）', () => {
    let state = driveToDoubling();
    const me = state.landlord as 0 | 1 | 2;
    state = ddReducer(state, { type: 'DOUBLE', seat: me, choice: 4 }).state;

    const view = (seat: 0 | 1 | 2) => toTableView(state, seat);
    expect(view(me).doubling.myChoice).toBe(4);
    expect(view(me).doubling.others).toBeNull(); // 未揭示 → 看不到别人
    expect(view(1 === me ? 0 : 1).doubling.others).toBeNull();
  });

  it('超时兜底：10 秒未选视为不加倍（×1），且不阻塞进入出牌阶段', () => {
    let state = driveToDoubling();
    state = ddReducer(state, { type: 'DOUBLE_TIMEOUT' }).state;
    expect(state.phase).toBe('Playing');
    expect(state.doubling.revealed).toBe(true);
    expect(state.doubling.received[0]).toBe(1);
    expect(state.doubling.received[1]).toBe(1);
    expect(state.doubling.received[2]).toBe(1);
    expect(state.turn).toBe(state.landlord);
  });

  it('已选择过的座位再超时兜底无效（不能把 ×4 改成 ×1）', () => {
    let state = driveToDoubling();
    const me = state.landlord as 0 | 1 | 2;
    state = ddReducer(state, { type: 'DOUBLE', seat: me, choice: 4 }).state;
    const check = ddReducer(state, { type: 'DOUBLE_TIMEOUT', seat: me });
    expect(check.state).toBe(state);
    expect(check.events[0]?.type).toBe('rejected');
  });

  it('关闭加倍开关 → 亮底牌后直接进入出牌阶段（不进 Doubling）', () => {
    const config = { ...DOUDIZHU_DEFAULT, enableDoubling: false };
    const start = startMatch(21, config).state;
    const afterBid = ddReducer(start, {
      type: 'BID',
      seat: start.bidding.turn,
      score: 3,
    }).state;
    const afterReveal = ddReducer(afterBid, {
      type: 'REVEAL_BOTTOM',
      seat: afterBid.landlord as 0 | 1 | 2,
    }).state;
    expect(afterReveal.phase).toBe('Playing');
    expect(afterReveal.doubling.revealed).toBe(true);
  });
});

describe('斗地主 · 炸弹计数（四带二不算炸弹，王炸只算 1 次）', () => {
  const fixtures = (landlordCards: number[]) =>
    doudizhuPlayingState([landlordCards, seq(5, 6, 7), seq(8, 9, 10)], 0);

  it('四带二不翻倍：出 8888+3+5 后 bombCount 仍为 0', () => {
    const state = fixtures([...nOf(8, 4), ...seq(3, 5), ...seq(11)]);
    const result = ddReducer(state, {
      type: 'PLAY',
      seat: 0,
      cards: [...nOf(8, 4), ...seq(3, 5)],
    });
    expect(result.state.lastPlay?.pattern.type).toBe('FOUR_TWO_SINGLE');
    expect(result.state.bombCount).toBe(0);
    expect(result.state.rocketCount).toBe(0);
  });

  it('纯炸弹 +1，王炸单独 +1（且不重复计入 bombCount）', () => {
    const bombState = fixtures([...nOf(9, 4), ...seq(11)]);
    const afterBomb = ddReducer(bombState, { type: 'PLAY', seat: 0, cards: nOf(9, 4) }).state;
    expect(afterBomb.bombCount).toBe(1);
    expect(afterBomb.rocketCount).toBe(0);

    const rocketState = fixtures([SMALL_CARD, BIG_CARD, ...seq(11)]);
    const afterRocket = ddReducer(rocketState, {
      type: 'PLAY',
      seat: 0,
      cards: [SMALL_CARD, BIG_CARD],
    }).state;
    expect(afterRocket.rocketCount).toBe(1);
    expect(afterRocket.bombCount).toBe(0);
  });

  it('结算倍数用 2^(炸弹+王炸)：1 炸 + 1 王炸 = ×4（叫分 1，不加倍，无春天）', () => {
    // 构造「已经出过 1 个炸弹 + 1 个王炸，地主手里只剩最后一张」的终局
    const state = doudizhuPlayingState(
      [[cardOfValue(14)], seq(5, 6), seq(7, 8)],
      0,
      { callScore: 1, bombCount: 1, rocketCount: 1, playCounts: [3, 1, 0] },
    );
    const final = ddReducer(state, { type: 'PLAY', seat: 0, cards: [cardOfValue(14)] }).state;
    expect(final.phase).toBe('Settle');
    expect(final.bombCount).toBe(1);
    expect(final.rocketCount).toBe(1);
    // 叫分 1 × 2^(1+1) = 4，两农民各付 4，地主收 8（农民出过 1 手 → 不是春天）
    expect(final.springType).toBe('none');
    expect(final.roundDelta).toEqual([8, -4, -4]);
  });
});

describe('斗地主 · 出牌轮转（两家连过回到最后出牌者）', () => {
  const table = () =>
    doudizhuPlayingState(
      [
        [cardOfValue(13), cardOfValue(14, 0)],
        [cardOfValue(5), cardOfValue(6)],
        [cardOfValue(14, 1), cardOfValue(15)],
      ],
      0,
      { turn: 0, leadMode: 'LEAD' },
    );

  it('两家连过 → 清空 lastPlay，出牌权回到最后出牌者且可自由出牌', () => {
    let state = ddReducer(table(), { type: 'PLAY', seat: 0, cards: [cardOfValue(13)] }).state;
    expect(state.leadMode).toBe('FOLLOW');
    expect(state.turn).toBe(1);

    state = ddReducer(state, { type: 'PASS', seat: 1 }).state;
    expect(state.turn).toBe(2);
    expect(state.lastPlay).not.toBeNull();

    state = ddReducer(state, { type: 'PASS', seat: 2 }).state;
    expect(state.lastPlay).toBeNull();
    expect(state.leadMode).toBe('LEAD');
    expect(state.turn).toBe(0);
  });

  it('自由出牌时不能过牌', () => {
    const state = table();
    const result = ddReducer(state, { type: 'PASS', seat: 0 });
    expect(result.state).toBe(state);
    expect(result.events[0]?.type).toBe('rejected');
  });

  it('压不过上家 / 不在轮次 / 出不属于自己的牌 → 全部拒绝', () => {
    const state = ddReducer(table(), { type: 'PLAY', seat: 0, cards: [cardOfValue(13)] }).state;
    expect(state.turn).toBe(1);

    // 座位 1 手里只有 5、6，压不过 K
    const tooSmall = ddReducer(state, { type: 'PLAY', seat: 1, cards: [cardOfValue(5)] });
    expect(tooSmall.state).toBe(state);
    expect(tooSmall.events[0]?.type).toBe('rejected');

    // 座位 2 手里的 A 能压 K，但现在不该他出牌
    const wrongSeat = ddReducer(state, { type: 'PLAY', seat: 2, cards: [cardOfValue(14, 1)] });
    expect(wrongSeat.state).toBe(state);
    expect(wrongSeat.events[0]?.type).toBe('rejected');

    // 座位 1 想出手里没有的 A
    const notMine = ddReducer(state, { type: 'PLAY', seat: 1, cards: [cardOfValue(14, 1)] });
    expect(notMine.state).toBe(state);
    expect(notMine.events[0]?.type).toBe('rejected');
  });

  it('长度不同的顺子不能压（上家 5 张，手里 6 张顺子只能不要）', () => {
    const state = doudizhuPlayingState(
      [
        [...seq(3, 4, 5, 6, 7), cardOfValue(14)],
        seq(4, 5, 6, 7, 8, 9),
        seq(10, 11, 12),
      ],
      0,
      { turn: 0 },
    );
    const after = ddReducer(state, { type: 'PLAY', seat: 0, cards: seq(3, 4, 5, 6, 7) }).state;
    const attempt = ddReducer(after, {
      type: 'PLAY',
      seat: 1,
      cards: seq(4, 5, 6, 7, 8, 9),
    });
    expect(attempt.state).toBe(after);
    const actions = legalActions(after, 1);
    expect(actions.some((action) => action.type === 'PASS')).toBe(true);
  });
});

describe('斗地主 · 随机 100 局：牌张守恒 54 + 分数零和', () => {
  it('每一步 Σ手牌 + 已出牌 + (未亮底牌) === 54', () => {
    const violations: string[] = [];
    let finished = 0;

    for (let seed = 1; seed <= 100; seed += 1) {
      const run = runDoudizhuGame(seed);
      for (let index = 0; index < run.totals.length; index += 1) {
        if (run.totals[index] !== 54) {
          violations.push(`seed=${seed} step=${index} total=${run.totals[index]}`);
          break;
        }
      }
      const sum = run.state.roundDelta.reduce((acc, value) => acc + value, 0);
      if (sum !== 0) {
        violations.push(`seed=${seed} 非零和：${run.state.roundDelta.join(',')}`);
      }
      if (run.state.phase === 'RoundOver') {
        finished += 1;
      }
    }

    expect(violations.slice(0, 5)).toEqual([]);
    expect(finished, `100 局中只有 ${finished} 局自然打完`).toBe(100);
  });

  it('随机局一定能走到结算（不会卡在 Bidding / Doubling）', () => {
    for (let seed = 101; seed <= 130; seed += 1) {
      const run = runDoudizhuGame(seed);
      expect(['Settle', 'RoundOver'], `seed=${seed} 停在 ${run.state.phase}`).toContain(
        run.state.phase,
      );
      // 已经打完（RoundOver）时 nextActor 允许为 null；未打完必须有可行动者
      if (run.state.phase !== 'RoundOver') {
        expect(nextActor(run.state)).not.toBeNull();
      }
    }
  });
});
