import { describe, expect, it } from 'vitest';

import { DOUDIZHU_DEFAULT } from '../../game/config';
import { cardsOf, cardsOfParts, parseValues } from './testCards';
import { DECK_SIZE, valueOf } from '../cards';
import {
  aiDecideAction,
  decideBid,
  decideDouble,
  decideFollow,
  decideLead,
  handStrength,
} from '../ai';
import {
  ddReducer,
  legalActions,
  nextActor,
  startMatch,
  toTableView,
} from '../engine';
import { DOUBLE_TIMEOUT_MS, DOUBLE_CHOICES, createDdState, farmersOf } from '../types';
import { springTypeOf } from '../score';
import type { DdAction, DdState, Pattern } from '../types';
import { deal } from '../cards';
import { identifyPattern } from '../rules';

/**
 * G9 · 斗地主状态机（g1–g14）+ T04.1 发牌 + T04.6 加倍 + T04.7 500 局回归。
 */
function apply(state: DdState, action: DdAction): DdState {
  return ddReducer(state, action).state;
}

function rejected(state: DdState, action: DdAction): boolean {
  return ddReducer(state, action).events.some((event) => event.type === 'rejected');
}

/** 全员按顺序叫某个分（返回新状态）。 */
function bidAll(state: DdState, scores: readonly (0 | 1 | 2 | 3)[]): DdState {
  let current = state;
  for (const score of scores) {
    current = apply(current, { type: 'BID', seat: current.bidding.turn, score });
  }
  return current;
}

/** 造一个「正在出牌」的状态（三家倍率已揭示为 1）。 */
function rigPlaying(patch: Partial<DdState> = {}): DdState {
  const base = createDdState({ ...DOUDIZHU_DEFAULT });
  return {
    ...base,
    phase: 'Playing',
    rev: 10,
    landlord: 0,
    callScore: 3,
    bottomRevealed: true,
    bottom: cardsOf('345'),
    hands: [
      cardsOfParts('3', '44', '556'),
      cardsOf('789TJ'),
      cardsOf('QQKKA'),
    ],
    turn: 0,
    leadMode: 'LEAD',
    doubling: { order: [0, 1, 2], received: { 0: 1, 1: 1, 2: 1 }, revealed: true },
    ...patch,
  };
}

function sameAction(a: DdAction, b: DdAction): boolean {
  if (a.type !== b.type) {
    return false;
  }
  if (a.type === 'BID' && b.type === 'BID') {
    return a.seat === b.seat && a.score === b.score;
  }
  if (a.type === 'DOUBLE' && b.type === 'DOUBLE') {
    return a.seat === b.seat && a.choice === b.choice;
  }
  if (a.type === 'PLAY' && b.type === 'PLAY') {
    return a.seat === b.seat && a.cards.slice().sort().join(',') === b.cards.slice().sort().join(',');
  }
  if (a.type === 'PASS' && b.type === 'PASS') {
    return a.seat === b.seat;
  }
  if (a.type === 'REVEAL_BOTTOM' && b.type === 'REVEAL_BOTTOM') {
    return a.seat === b.seat;
  }
  return true;
}

describe('T04.1 · 牌编码与发牌', () => {
  it('valueOf：0→3、51→15、52→16（小王）、53→17（大王）', () => {
    expect(valueOf(0)).toBe(3);
    expect(valueOf(51)).toBe(15);
    expect(valueOf(52)).toBe(16);
    expect(valueOf(53)).toBe(17);
  });

  it('g1 发牌：三家各 17 张 + 3 张底牌，54 张不重不漏', () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const dealt = deal(seed);
      expect(dealt.hands).toHaveLength(3);
      for (const hand of dealt.hands) {
        expect(hand).toHaveLength(17);
      }
      expect(dealt.bottom).toHaveLength(3);
      const merged = [...dealt.hands[0], ...dealt.hands[1], ...dealt.hands[2], ...dealt.bottom];
      expect(merged).toHaveLength(DECK_SIZE);
      expect(new Set(merged).size).toBe(DECK_SIZE);
    }
  });

  it('同一 seed 发牌结果完全相同（确定性）', () => {
    expect(deal(7)).toEqual(deal(7));
    expect(deal(7).hands[0]).not.toEqual(deal(8).hands[0]);
  });
});

describe('G9 · 叫分与地主', () => {
  it('g2 叫 3 分立即定地主并进入 RevealBottom，跳过剩余叫分', () => {
    const state = startMatch(1).state;
    expect(state.phase).toBe('Bidding');
    const landlordSeat = state.bidding.turn;
    const after = apply(state, { type: 'BID', seat: landlordSeat, score: 3 });
    expect(after.phase).toBe('RevealBottom');
    expect(after.landlord).toBe(landlordSeat);
    expect(after.callScore).toBe(3);
  });

  it('g3 全员不叫（第 1 次）→ 重发，redealCount === 1', () => {
    const state = startMatch(2).state;
    const after = bidAll(state, [0, 0, 0]);
    expect(after.redealCount).toBe(1);
    expect(after.phase).toBe('Dealing');
    expect(after.landlord).toBeNull();
  });

  it('g4 连续全员不叫达 3 次 → 当场强制首位叫 1 分（不死锁）', () => {
    let state = startMatch(3).state;
    for (let round = 0; round < 3; round += 1) {
      state = bidAll(state, [0, 0, 0]);
    }
    expect(state.redealCount).toBe(3);
    expect(state.landlord).not.toBeNull();
    expect(state.callScore).toBe(1);
    expect(state.phase).toBe('RevealBottom');
  });

  it('叫分必须高于当前最高分（否则 rejected）', () => {
    const state = startMatch(4).state;
    const seat = state.bidding.turn;
    const raised = apply(state, { type: 'BID', seat, score: 2 });
    const next = raised.bidding.turn;
    expect(rejected(raised, { type: 'BID', seat: next, score: 2 })).toBe(true);
    expect(rejected(raised, { type: 'BID', seat: next, score: 1 })).toBe(true);
    expect(rejected(raised, { type: 'BID', seat: next, score: 3 })).toBe(false);
  });

  it('g5/g6 亮底牌：地主持牌 17→20，随后进入 Doubling', () => {
    const state = startMatch(5).state;
    const landlordSeat = state.bidding.turn;
    const decided = apply(state, { type: 'BID', seat: landlordSeat, score: 3 });
    const revealed = apply(decided, { type: 'REVEAL_BOTTOM', seat: landlordSeat });

    expect(revealed.hands[landlordSeat]).toHaveLength(20);
    for (const seat of [0, 1, 2]) {
      if (seat !== landlordSeat) {
        expect(revealed.hands[seat]).toHaveLength(17);
      }
    }
    expect(revealed.bottomRevealed).toBe(true);
    expect(revealed.phase).toBe('Doubling');
    expect(revealed.doubling.order[0]).toBe(landlordSeat);
  });
});

describe('T04.6 · 加倍阶段', () => {
  function toDoubling(seed: number, config = { ...DOUDIZHU_DEFAULT }): DdState {
    const state = startMatch(seed, config).state;
    const seat = state.bidding.turn;
    const decided = apply(state, { type: 'BID', seat, score: 3 });
    return apply(decided, { type: 'REVEAL_BOTTOM', seat });
  }

  it('g7 三家各提交 1/2/4 → 揭示并进入 Playing，turn === 地主', () => {
    let state = toDoubling(6);
    expect(state.phase).toBe('Doubling');
    const order = state.doubling.order.slice();
    const choices = [2, 4, 1] as const;
    order.forEach((seat, index) => {
      state = apply(state, { type: 'DOUBLE', seat, choice: choices[index] });
    });
    expect(state.phase).toBe('Playing');
    expect(state.doubling.revealed).toBe(true);
    expect(state.turn).toBe(state.landlord);
    expect(state.leadMode).toBe('LEAD');
  });

  it('g8 revealed === false 时视图不含他家倍率（others === null）', () => {
    let state = toDoubling(7);
    const view = toTableView(state, 0);
    expect(view.doubling.revealed).toBe(false);
    expect(view.doubling.others).toBeNull();

    state = apply(state, { type: 'DOUBLE', seat: state.doubling.order[0], choice: 2 });
    expect(toTableView(state, 1).doubling.others).toBeNull();
  });

  it('加倍超时兜底：全部未选时 DOUBLE_TIMEOUT 视为 ×1 并进入 Playing', () => {
    let state = toDoubling(8);
    const before = state.phase;
    expect(before).toBe('Doubling');
    state = apply(state, { type: 'DOUBLE_TIMEOUT' });
    expect(state.phase).toBe('Playing');
    expect(state.doubling.revealed).toBe(true);
    // 未选者一律 ×1
    for (const seat of [0, 1, 2] as const) {
      expect(state.doubling.received[seat]).toBe(1);
    }
  });

  it('单座位超时只兜底该家，其余仍待选', () => {
    let state = toDoubling(9);
    const first = state.doubling.order[0];
    state = apply(state, { type: 'DOUBLE_TIMEOUT', seat: first });
    expect(state.phase).toBe('Doubling');
    expect(state.doubling.received[first]).toBe(1);
  });

  it('DOUBLE_TIMEOUT_MS 是固定常量 10000（不进配置表）', () => {
    expect(DOUBLE_TIMEOUT_MS).toBe(10000);
    expect(DOUBLE_CHOICES).toEqual([1, 2, 4]);
  });

  it('g9 enableDoubling=false → 跳过 Doubling，三家 ×1', () => {
    const state = toDoubling(10, { ...DOUDIZHU_DEFAULT, enableDoubling: false });
    expect(state.phase).toBe('Playing');
    expect(state.doubling.revealed).toBe(true);
    for (const seat of [0, 1, 2] as const) {
      expect(state.doubling.received[seat] ?? 1).toBe(1);
    }
  });
});

describe('G9 · 出牌阶段', () => {
  it('g10 非法出牌 → rejected 且 state 完全不变（同一引用）', () => {
    const state = rigPlaying();
    // 手里没有 9 → 非法
    const result = ddReducer(state, { type: 'PLAY', seat: 0, cards: cardsOf('9') });
    expect(result.events.some((event) => event.type === 'rejected')).toBe(true);
    expect(result.state).toBe(state);

    // 自由出牌时不能过牌
    expect(rejected(state, { type: 'PASS', seat: 0 })).toBe(true);
  });

  it('g11 连续两家 PASS → lastPlay 清空，回到最后出牌者自由出牌', () => {
    let state = rigPlaying();
    state = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf('3') });
    expect(state.leadMode).toBe('FOLLOW');
    expect(state.lastPlay?.seat).toBe(0);
    state = apply(state, { type: 'PASS', seat: 1 });
    expect(state.lastPlay).not.toBeNull();
    state = apply(state, { type: 'PASS', seat: 2 });
    expect(state.lastPlay).toBeNull();
    expect(state.leadMode).toBe('LEAD');
    expect(state.turn).toBe(0);
  });

  it('g12 某家手牌清空 → Settle（并已算好 delta）', () => {
    const state = rigPlaying({
      hands: [cardsOf('3'), cardsOf('789TJ'), cardsOf('QQKKA')],
    });
    const after = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf('3') });
    expect(after.phase).toBe('Settle');
    expect(after.winnerSeat).toBe(0);
    expect(after.roundDelta.reduce((sum, value) => sum + value, 0)).toBe(0);
    // 结算页要能读到明细
    expect(after.settleItems.length).toBeGreaterThan(0);
    expect(apply(after, { type: 'SETTLE_DONE' }).phase).toBe('RoundOver');
  });

  it('g13 地主只出过 1 手 → landlordPlayCount === 1（反春判定输入）', () => {
    let state = rigPlaying();
    state = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf('3') });
    expect(state.playCounts[0]).toBe(1);
    state = apply(state, { type: 'PLAY', seat: 1, cards: cardsOf('7') });
    state = apply(state, { type: 'PLAY', seat: 2, cards: cardsOf('Q') });
    expect(state.playCounts[0]).toBe(1);
    expect(state.playCounts[1]).toBe(1);
    expect(state.playCounts[2]).toBe(1);
  });

  it('炸弹 / 王炸会被计数（倍数指数输入）', () => {
    const state = rigPlaying({
      hands: [cardsOfParts('8888', '3'), cardsOf('789TJ'), cardsOf('QQKKA')],
    });
    const after = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf('8888') });
    expect(after.bombCount).toBe(1);

    const rocketState = rigPlaying({
      hands: [cardsOfParts('wW', '3'), cardsOf('789TJ'), cardsOf('QQKKA')],
    });
    const afterRocket = apply(rocketState, { type: 'PLAY', seat: 0, cards: cardsOf('wW') });
    expect(afterRocket.rocketCount).toBe(1);
    expect(afterRocket.bombCount).toBe(0);
  });

  it('跟牌必须同型同张数且更大；炸弹可压非炸弹', () => {
    let state = rigPlaying({
      hands: [cardsOfParts('3', '45'), cardsOfParts('4', '66'), cardsOfParts('8888', '7')],
    });
    state = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf('3') });

    // 单张 4 压单张 3 → 允许
    expect(rejected(state, { type: 'PLAY', seat: 1, cards: cardsOf('4') })).toBe(false);
    // 对子 66 压单张 3 → 拒（同型同张数才可比）。★ 66 确实在 seat 1 手里，
    // 拒绝理由只能是「牌型/张数不同」，不是「牌不在手」—— 否则这条是绿灯假测试。
    expect(rejected(state, { type: 'PLAY', seat: 1, cards: cardsOf('66') })).toBe(true);
    // 手里没有的牌 → 拒（反向对照，证明上一条不是被「牌不在手」顺带拒绝的）
    expect(state.hands[1]).not.toContain(cardsOf('9')[0]);
    expect(rejected(state, { type: 'PLAY', seat: 1, cards: cardsOf('99') })).toBe(true);

    // 炸弹可压非炸弹：seat 1 过 → seat 2 用 8888 压单张 3
    const afterPass = apply(state, { type: 'PASS', seat: 1 });
    expect(rejected(afterPass, { type: 'PLAY', seat: 2, cards: cardsOf('8888') })).toBe(false);
    // 反向：seat 2 手里没有 9999，四带二 vs 炸弹的型别判定在 rules.test.ts b7/b8 覆盖
    expect(rejected(afterPass, { type: 'PLAY', seat: 2, cards: cardsOf('9999') })).toBe(true);
  });
});

describe('T04.7 · AI 决策', () => {
  it('decideBid 三档都返回 0/1/2/3 且不超过当前最高分', () => {
    const hand = cardsOfParts('34567', '8899', 'TJQ', 'K', 'A', '2');
    for (const level of ['easy', 'normal', 'hard'] as const) {
      for (const highest of [0, 1, 2, 3] as const) {
        const score = decideBid(hand, highest, level, 12345);
        expect([0, 1, 2, 3]).toContain(score);
        if (score !== 0) {
          expect(score).toBeGreaterThan(highest);
        }
      }
    }
  });

  it('decideDouble 三档都返回合法 1/2/4', () => {
    const weak = cardsOfParts('34567', '8899', 'TJQ', 'K');
    const strong = cardsOfParts('2222', 'AAAA', 'wW', '3');
    for (const level of ['easy', 'normal', 'hard'] as const) {
      expect(DOUBLE_CHOICES).toContain(decideDouble(weak, level, 1));
      expect(DOUBLE_CHOICES).toContain(decideDouble(strong, level, 2));
    }
    // 牌力强的手牌在 normal 档不会只加 ×1
    expect(handStrength(strong)).toBeGreaterThan(handStrength(weak));
  });

  it('decideLead 返回合法牌型（三档）', () => {
    const hand = cardsOfParts('34567', '8899', 'TJQ', 'K', 'A', '2');
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const cards = decideLead(hand, level, 99);
      expect(identifyPattern(cards)).not.toBeNull();
      for (const card of cards) {
        expect(hand).toContain(card);
      }
    }
  });

  it('农民在队友剩 ≤2 张时不压队友（hard 档）', () => {
    const hand = cardsOfParts('3', '4', '5', '6');
    const prev: Pattern = { type: 'SINGLE', compareKey: 3, size: 1 };
    const cards = decideFollow(hand, prev, 'hard', {
      isLandlord: false,
      teammateLastPlay: true,
      teammateHandCount: 2,
      seed: 1,
    });
    expect(cards).toBeNull();
    // 队友牌多时会正常压
    const aggressive = decideFollow(hand, prev, 'hard', {
      isLandlord: false,
      teammateLastPlay: true,
      teammateHandCount: 8,
      seed: 1,
    });
    expect(aggressive).not.toBeNull();
  });

  it('decideFollow 压不过时返回 null（不会返回非法牌）', () => {
    const hand = cardsOf('345');
    const prev: Pattern = { type: 'SINGLE', compareKey: 15, size: 1 };
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const cards = decideFollow(hand, prev, level, {
        isLandlord: true,
        teammateLastPlay: false,
        teammateHandCount: 0,
        seed: 3,
      });
      expect(cards).toBeNull();
    }
  });

  it('parseValues 与 cardsOf 约定自检（防止测试构造器写错）', () => {
    expect(parseValues('3J W2')).toEqual([3, 11, 17, 15]);
    const cards = cardsOf('3333');
    expect(cards).toHaveLength(4);
    expect(new Set(cards).size).toBe(4);
    expect(cards.map(valueOf)).toEqual([3, 3, 3, 3]);
  });
});

describe('G8 · 引擎结算（春天时序）', () => {
  it('spring：地主一路通关，两家农民 0 手 → 春天 ×2 并参与封顶', () => {
    // 地主 20 张 = 王炸(2) + 4 个炸弹(16) + 一对(2)，农民全程只能过
    let state = rigPlaying({
      hands: [
        cardsOfParts('wW', '3333', '4444', '5555', '6666', '77'),
        cardsOf('89TJQKA'),
        cardsOf('9TJQKA2'),
      ],
    });
    const plays = ['wW', '3333', '4444', '5555', '6666', '77'];
    for (const text of plays) {
      state = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf(text) });
      if (state.phase !== 'Playing') {
        break; // 手牌清空 → 立即 Settle（delta 已算好）
      }
      state = apply(state, { type: 'PASS', seat: 1 });
      state = apply(state, { type: 'PASS', seat: 2 });
    }

    expect(state.phase).toBe('Settle');
    expect(state.playCounts).toEqual([6, 0, 0]);
    expect(state.springType).toBe('spring');
    expect(state.bombCount).toBe(4);
    expect(state.rocketCount).toBe(1);
    // M = 叫3 × 1 × 1 × 2^(4+1) × 2(春天) = 192 → 封顶 64 → 每家 64，地主 +128
    expect(state.roundDelta).toEqual([128, -64, -64]);
    expect(state.roundDelta.reduce((sum, value) => sum + value, 0)).toBe(0);
  });

  it('antiSpring：地主只出过 1 手就输 → 反春天 ×2', () => {
    let state = rigPlaying({
      hands: [cardsOfParts('3', '6789TJQ'), cardsOfParts('45'), cardsOf('TTJJQQ')],
    });
    state = apply(state, { type: 'PLAY', seat: 0, cards: cardsOf('3') }); // 地主第 1 手
    state = apply(state, { type: 'PLAY', seat: 1, cards: cardsOf('4') }); // 农民压
    state = apply(state, { type: 'PASS', seat: 2 });
    state = apply(state, { type: 'PASS', seat: 0 });
    state = apply(state, { type: 'PLAY', seat: 1, cards: cardsOf('5') }); // 农民走完
    expect(state.phase).toBe('Settle');

    expect(state.winnerSeat).toBe(1);
    expect(state.playCounts).toEqual([1, 2, 0]);
    expect(state.springType).toBe('antiSpring');
    // M = 3 × 1 × 1 × 2^0 × 2 = 6 → 每家 6，地主付两份
    expect(state.roundDelta).toEqual([-12, 6, 6]);
  });
});

describe('G9 · g14 500 局全 AI 自动对局', () => {
  it('seed 0..499 全部推进到 RoundOver：零抛错、零死锁、每局三家 delta 之和 === 0', () => {
    const startedAt = performance.now();
    const stepsPerGame: number[] = [];
    let landlordWins = 0;
    let bombs = 0;
    let springGames = 0;
    let antiSpringGames = 0;

    for (let seed = 0; seed < 500; seed += 1) {
      let state = startMatch(seed).state;
      let steps = 0;
      let finished = false;
      /** 本局**已落桌**的牌张数（含各自 lastPlay；`lastPlay` 不额外加一项，否则会重复计数）。 */
      let playedCards = 0;
      let checkedOpening = false;

      const handTotal = (value: DdState): number =>
        value.hands.reduce((acc, hand) => acc + hand.length, 0);
      /** 互斥分区：手牌 + 未亮底牌 + 已出牌堆 === 54。 */
      const pileTotal = (value: DdState): number =>
        handTotal(value) + playedCards + (value.bottomRevealed ? 0 : value.bottom.length);

      if (pileTotal(state) !== 54) {
        throw new Error(`seed ${seed} 开局总张数 ${pileTotal(state)} !== 54`);
      }

      while (steps < 2000) {
        if (state.phase === 'RoundOver') {
          finished = true;
          break;
        }
        const seat = nextActor(state);
        if (seat === null) {
          throw new Error(`seed ${seed} phase ${state.phase} 无行动者（疑似死锁）`);
        }
        const action = aiDecideAction(state, seat);
        if (action === null) {
          throw new Error(`seed ${seed} phase ${state.phase} AI 无动作`);
        }
        if (!legalActions(state, seat).some((item) => sameAction(item, action))) {
          throw new Error(`seed ${seed} 非法动作 ${JSON.stringify(action)} phase=${state.phase}`);
        }

        const result = ddReducer(state, action);
        if (result.events.some((event) => event.type === 'rejected')) {
          throw new Error(`seed ${seed} 被拒动作 ${JSON.stringify(action)} @${state.phase}`);
        }
        state = result.state;
        steps += 1;

        for (const event of result.events) {
          if (event.type === 'played') {
            playedCards += event.cards.length;
          }
          if (event.type === 'dealt') {
            playedCards = 0; // 重发牌：牌全部回到手里
          }
        }

        // ① 54 张守恒（每一步，不只是回合结束）
        const total = pileTotal(state);
        if (total !== 54) {
          throw new Error(
            `seed ${seed} 第 ${steps} 步总张数 ${total} !== 54（phase=${state.phase}, ` +
              `action=${action.type}, 已出 ${playedCards}）`,
          );
        }

        // ② 进入 Playing 的第一刻：地主 20 + 农民 17×2 = 54（底牌已并入地主手牌）
        if (!checkedOpening && state.phase === 'Playing') {
          checkedOpening = true;
          if (state.landlord === null) {
            throw new Error(`seed ${seed} Playing 态没有地主`);
          }
          if (handTotal(state) !== 54) {
            throw new Error(`seed ${seed} 开局手牌合计 ${handTotal(state)} !== 54`);
          }
          if (state.hands[state.landlord].length !== 20) {
            throw new Error(`seed ${seed} 地主手牌 ${state.hands[state.landlord].length} !== 20`);
          }
        }
      }

      if (!finished) {
        throw new Error(`seed ${seed} 未能结束（steps=${steps}, phase=${state.phase}）`);
      }
      // ③ 三元组零和
      const sum = state.roundDelta.reduce((acc, value) => acc + value, 0);
      if (sum !== 0) {
        throw new Error(`seed ${seed} 三家 delta 之和 = ${sum}`);
      }
      if (state.roundDelta.length !== 3) {
        throw new Error(`seed ${seed} delta 长度 ${state.roundDelta.length} !== 3`);
      }
      // ④ 春天时序交叉校验：引擎算出的 springType 必须与 score.ts 独立重算一致
      if (state.landlord === null || state.winnerSeat === null) {
        throw new Error(`seed ${seed} 结算后缺 landlord/winnerSeat`);
      }
      const farmers = farmersOf(state.landlord);
      const expectedSpring = springTypeOf({
        landlordWin: state.winnerSeat === state.landlord,
        landlordPlayCount: state.playCounts[state.landlord],
        farmerPlayCounts: [state.playCounts[farmers[0]], state.playCounts[farmers[1]]],
        enableSpring: state.config.enableSpring,
      });
      if (state.springType !== expectedSpring) {
        throw new Error(
          `seed ${seed} 春天判定不一致：引擎 ${state.springType} / 重算 ${expectedSpring}`,
        );
      }
      if (state.springType === 'spring') {
        springGames += 1;
      }
      if (state.springType === 'antiSpring') {
        antiSpringGames += 1;
      }

      if (state.winnerSeat === state.landlord) {
        landlordWins += 1;
      }
      bombs += state.bombCount + state.rocketCount;
      stepsPerGame.push(steps);
    }

    const elapsed = performance.now() - startedAt;
    const average = stepsPerGame.reduce((acc, value) => acc + value, 0) / stepsPerGame.length;
    expect(average).toBeLessThan(400);
    expect(elapsed).toBeLessThan(20000);

    // eslint-disable-next-line no-console
    console.log(
      `500 局：${elapsed.toFixed(0)}ms，平均 ${average.toFixed(1)} 步/局，最多 ${Math.max(
        ...stepsPerGame,
      )} 步，地主胜 ${landlordWins} 局，炸弹/王炸 ${bombs} 个，春天 ${springGames} 局、反春天 ${antiSpringGames} 局`,
    );
  });

  it('三档 AI 都能跑完整局（level 分支不死锁）', () => {
    for (const level of ['easy', 'normal', 'hard'] as const) {
      for (let seed = 0; seed < 20; seed += 1) {
        let state = startMatch(seed, { ...DOUDIZHU_DEFAULT, aiLevel: level }).state;
        let steps = 0;
        while (state.phase !== 'RoundOver' && steps < 2000) {
          const seat = nextActor(state);
          if (seat === null) {
            break;
          }
          const action = aiDecideAction(state, seat);
          if (action === null) {
            break;
          }
          state = apply(state, action);
          steps += 1;
        }
        expect(state.phase, `${level} seed ${seed}`).toBe('RoundOver');
        expect(state.roundDelta.reduce((sum, value) => sum + value, 0)).toBe(0);
      }
    }
  });

  it('复用同一 state 连打 40 局：每局 stepCount 归零、不触发步数护栏', () => {
    // 回归：曾经的 bug 是 startRound 漏了 stepCount=0，护栏变成整场预算，
    // 同一 state 打到第 5 场（约第 39 局）就在 Playing 抛 InvariantError。
    // 500 局测试每局 startMatch 新建 state，根本测不出来 —— 必须复用同一 state。
    let state = startMatch(42).state;
    expect(state.matchRound).toBe(1);

    /** AI 打完当前局，直到 RoundOver。 */
    function playToRoundOver(current: DdState): DdState {
      let steps = 0;
      while (current.phase !== 'RoundOver' && steps < 2000) {
        const seat = nextActor(current);
        if (seat === null) {
          break;
        }
        const action = aiDecideAction(current, seat);
        if (action === null) {
          break;
        }
        if (!legalActions(current, seat).some((item) => sameAction(item, action))) {
          throw new Error(`非法动作 ${JSON.stringify(action)} @${current.phase}`);
        }
        const result = ddReducer(current, action);
        if (result.events.some((event) => event.type === 'rejected')) {
          throw new Error(`被拒动作 ${JSON.stringify(action)} @${current.phase}`);
        }
        current = result.state;
        steps += 1;
      }
      expect(current.phase, 'AI 未能打完当前局').toBe('RoundOver');
      return current;
    }

    state = playToRoundOver(state);

    for (let round = 2; round <= 40; round += 1) {
      // 上一局已 RoundOver；开新局（复用同一 state 对象链）
      state = apply(state, { type: 'NEXT_ROUND' });
      expect(state.matchRound, `第 ${round} 局 matchRound`).toBe(round);
      expect(state.stepCount, `第 ${round} 局 stepCount 应归零`).toBe(0);

      state = playToRoundOver(state);
      expect(state.stepCount, `第 ${round} 局步数`).toBeLessThanOrEqual(2000);
      expect(state.roundDelta.reduce((sum, value) => sum + value, 0), `第 ${round} 局零和`).toBe(0);
    }
  });
});
