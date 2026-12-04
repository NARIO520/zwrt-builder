import { describe, expect, it } from 'vitest';

import { cardsOf, cardsOfParts } from './testCards';
import { BIG_JOKER, SMALL_JOKER } from '../cards';
import { canBeat, findBeats, handSplits, identifyPattern } from '../rules';
import type { Pattern } from '../types';

/**
 * G6（14 牌型识别，p1–p24）+ G7（压制与候选，b1–b12）。
 *
 * 口径（team-lead 定死）：`Pattern = { type, compareKey, size, length? }`，
 * **非连型不设 `length`**；连型 `compareKey` 取**最大** rank。
 */
function pattern(text: string): Pattern | null {
  return identifyPattern(cardsOf(text));
}

function must(text: string): Pattern {
  const result = pattern(text);
  expect(result, `${text} 应识别为合法牌型`).not.toBeNull();
  return result as Pattern;
}

describe('G6 · 14 种牌型识别（p1–p24）', () => {
  it('p1 单张：{type, compareKey, size}，非连型不设 length', () => {
    const p = must('3');
    expect(p).toEqual({ type: 'SINGLE', compareKey: 3, size: 1 });
    expect('length' in p).toBe(false);
  });

  it('p2 对子 / p3 三张', () => {
    expect(must('77')).toEqual({ type: 'PAIR', compareKey: 7, size: 2 });
    const triple = must('999');
    expect(triple).toEqual({ type: 'TRIPLE', compareKey: 9, size: 3 });
    expect('length' in triple).toBe(false);
  });

  it('p4 三带一（带大王合法，PRD Q12）', () => {
    expect(must('999W')).toEqual({ type: 'TRIPLE_ONE', compareKey: 9, size: 4 });
    expect(must('999w')).toEqual({ type: 'TRIPLE_ONE', compareKey: 9, size: 4 });
  });

  it('p5 三带二', () => {
    expect(must('99944')).toEqual({ type: 'TRIPLE_PAIR', compareKey: 9, size: 5 });
  });

  it('p6 顺子 compareKey 取最大 rank（34567 → 7，不是 3）', () => {
    expect(must('34567')).toEqual({ type: 'STRAIGHT', compareKey: 7, size: 5, length: 5 });
  });

  it('p7 顺子到 A 合法', () => {
    expect(must('TJQKA')).toEqual({ type: 'STRAIGHT', compareKey: 14, size: 5, length: 5 });
  });

  it('p8 顺子至少 5 张 / p9 含 2 非法 / p10 不连续非法', () => {
    expect(pattern('3456')).toBeNull();
    expect(pattern('JQKA2')).toBeNull();
    expect(pattern('34562')).toBeNull();
  });

  it('p11 连对（compareKey = 最大对）/ p12 六张连对 / p13 两组连对非法', () => {
    expect(must('334455')).toEqual({
      type: 'DOUBLE_STRAIGHT',
      compareKey: 5,
      size: 6,
      length: 3,
    });
    expect(must('33445566').compareKey).toBe(6);
    expect(pattern('3344')).toBeNull();
  });

  it('p14/p15 纯飞机（length = 组数）', () => {
    expect(must('333444')).toEqual({ type: 'PLANE', compareKey: 4, size: 6, length: 2 });
    expect(must('333444555')).toEqual({ type: 'PLANE', compareKey: 5, size: 9, length: 3 });
  });

  it('p16/p17 飞机带单翅 / 带对翅（compareKey 只取三张部分最大）', () => {
    expect(must('33344479')).toEqual({
      type: 'PLANE_SINGLE',
      compareKey: 4,
      size: 8,
      length: 2,
    });
    expect(must('3334447799')).toEqual({
      type: 'PLANE_PAIR',
      compareKey: 4,
      size: 10,
      length: 2,
    });
  });

  it('p18 歧义用例 33344455 → 飞机带单翅（不是四带两对）', () => {
    const p = must('33344455');
    expect(p.type).toBe('PLANE_SINGLE');
    expect(p.compareKey).toBe(4);
    expect(p.size).toBe(8);
    expect(p.type).not.toBe('FOUR_TWO_PAIR');
  });

  it('p19 R1：翅膀与三张同点 → null', () => {
    // 牌面写不出 `333444+33`（3 会有 5 张），用 `3333 444 5` 精确触发同一条规则：
    // 取走 333+444 后剩余是 {3:1, 5:1}，3 与三张段同点 → 非法。
    expect(pattern('33334445')).toBeNull();
  });

  it('p20 R2：翅膀拆双王 → null', () => {
    expect(pattern('333444wW')).toBeNull();
  });

  it('p21 四带二（单）不是炸弹', () => {
    const p = must('888835');
    expect(p).toEqual({ type: 'FOUR_TWO_SINGLE', compareKey: 8, size: 6 });
    expect(p.type).not.toBe('BOMB');
    expect('length' in p).toBe(false);
  });

  it('p22 四带两对', () => {
    expect(must('88883355')).toEqual({ type: 'FOUR_TWO_PAIR', compareKey: 8, size: 8 });
  });

  it('p23 炸弹 / 王炸', () => {
    expect(must('8888')).toEqual({ type: 'BOMB', compareKey: 8, size: 4 });
    expect(must('wW')).toEqual({ type: 'ROCKET', compareKey: BIG_JOKER, size: 2 });
    // 单出王按单张
    expect(must('W')).toEqual({ type: 'SINGLE', compareKey: BIG_JOKER, size: 1 });
    expect(must('w')).toEqual({ type: 'SINGLE', compareKey: SMALL_JOKER, size: 1 });
  });

  it('p24 非法 7 张 3334445 → null', () => {
    expect(pattern('3334445')).toBeNull();
  });

  it('补充：14 种牌型名全覆盖（不含重复）', () => {
    const seen = new Set<string>();
    for (const text of [
      '3',
      '33',
      '333',
      '3334',
      '33344',
      '34567',
      '334455',
      '333444',
      '33344479',
      '3334447799',
      '888835',
      '88883355',
      '8888',
      'wW',
    ]) {
      const p = must(text);
      seen.add(p.type);
    }
    expect(seen.size).toBe(14);
  });

  it('同一张牌出现两次 → null（不重复用牌）', () => {
    const card = cardsOf('3')[0];
    expect(identifyPattern([card, card])).toBeNull();
  });
});

describe('G7 · 压制与候选（b1–b12）', () => {
  const straight = must('34567');
  const bomb8 = must('8888');
  const bomb9 = must('9999');
  const rocket = must('wW');
  const fourTwo = must('888835');

  it('b1 炸弹压顺子 / b2 王炸压炸弹 / b3 王炸不可被压', () => {
    expect(canBeat(bomb8, straight)).toBe(true);
    expect(canBeat(rocket, bomb8)).toBe(true);
    expect(canBeat(bomb9, rocket)).toBe(false);
    expect(canBeat(rocket, rocket)).toBe(false);
  });

  it('b4 炸弹之间比点数', () => {
    expect(canBeat(bomb9, bomb8)).toBe(true);
    expect(canBeat(bomb8, bomb9)).toBe(false);
  });

  it('b5 同长度顺子比最大 rank', () => {
    expect(canBeat(must('45678'), must('34567'))).toBe(true);
    expect(canBeat(must('34567'), must('45678'))).toBe(false);
  });

  it('b6 长度不等的顺子不可压', () => {
    expect(canBeat(must('456789'), must('34567'))).toBe(false);
  });

  it('b7/b8 四带二不是炸弹：压不了炸弹，但会被炸弹压', () => {
    expect(canBeat(fourTwo, bomb9)).toBe(false);
    expect(canBeat(bomb9, fourTwo)).toBe(true);
  });

  it('b9 三带一只比三张部分', () => {
    expect(canBeat(must('9993'), must('888A'))).toBe(true);
    expect(canBeat(must('8883'), must('999A'))).toBe(false);
  });

  it('b10 任意牌型 vs null → 自由出牌', () => {
    expect(canBeat(must('3'), null)).toBe(true);
    expect(canBeat(bomb8, null)).toBe(true);
    expect(canBeat(null, straight)).toBe(false);
  });

  it('b11 跨型比较：飞机带单翅 vs 顺子 → false', () => {
    expect(canBeat(must('33344479'), straight)).toBe(false);
  });

  it('b12 findBeats 自校验：每一组都能压过 prev', () => {
    const hand = cardsOfParts('34567', '8899', 'TTJJ', 'QQ', 'K', 'AA', '2', 'wW');
    const prevList: (Pattern | null)[] = [
      null,
      must('4'),
      must('55'),
      must('666'),
      must('45678'),
      must('334455'),
      must('888835'),
      bomb8,
      rocket,
    ];
    for (const prev of prevList) {
      const groups = findBeats(hand, prev);
      for (const group of groups) {
        const p = identifyPattern(group);
        expect(p, `候选 ${group.join(',')} 非法`).not.toBeNull();
        expect(canBeat(p, prev), `候选 ${group.join(',')} 压不过 ${prev?.type ?? 'null'}`).toBe(true);
        // 候选必须是手牌的子集
        for (const card of group) {
          expect(hand).toContain(card);
        }
      }
    }
  });

  it('findBeats(hand, null) 不返回空，且炸弹/王炸排在末尾', () => {
    const hand = cardsOfParts('34567', '8888', 'wW', '99');
    const groups = findBeats(hand, null);
    expect(groups.length).toBeGreaterThan(0);
    const types = groups.map((group) => must2(group).type);
    expect(types[types.length - 1]).toBe('ROCKET');
    expect(types[types.length - 2]).toBe('BOMB');
  });

  it('findBeats 对空手牌返回空数组（不抛错）', () => {
    expect(findBeats([], must('3'))).toEqual([]);
  });
});

function must2(cards: readonly number[]): Pattern {
  const p = identifyPattern(cards);
  expect(p).not.toBeNull();
  return p as Pattern;
}

describe('G9 补充 · handSplits 拆牌不丢牌', () => {
  it('17 张能拆成互不相交的合法组合，且组数 ≤ 手牌数', () => {
    const hand = cardsOfParts('34567', '8899', 'TTJJ', 'QQ', 'K', 'A');
    expect(hand).toHaveLength(17);
    const split = handSplits(hand);
    expect(split.leftover).toEqual([]);
    expect(split.count).toBeLessThanOrEqual(hand.length);
    const merged: number[] = [];
    for (const group of split.groups) {
      expect(identifyPattern(group), `拆出的组合非法：${group.join(',')}`).not.toBeNull();
      merged.push(...group);
    }
    expect(merged.slice().sort((a, b) => a - b)).toEqual(hand.slice().sort((a, b) => a - b));
  });

  it('炸弹 / 王炸会被单独拆出来', () => {
    const hand = cardsOfParts('8888', 'wW', '3', '44');
    const types = handSplits(hand).groups.map((group) => must2(group).type);
    expect(types).toContain('BOMB');
    expect(types).toContain('ROCKET');
  });
});
