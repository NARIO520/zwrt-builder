/**
 * QA 独立验证 · 斗地主牌型识别 / 压制 / 提示候选（PRD §3.2.4，ARCHITECTURE §15.3.1–§15.3.3）。
 *
 * 只信文档：14 种牌型、比较键 = **最大 rank**、识别优先级
 * `王炸 > 炸弹 > 飞机(带翅) > 连对 > 顺子 > 四带二 > 三带 > 三张 > 对子 > 单张`、
 * 翅膀三条排除规则（R1 不同点 / R2 不拆双王 / R3 连牌不含 2 和王）。
 */

import { describe, expect, it } from 'vitest';
import { canBeat, findBeats, identifyPattern } from '../doudizhu/rules';
import type { PatternType } from '../doudizhu/types';
import { cardOfValue, cardsOfValue } from './qaHelpers';

/** 点数串 → 牌 id 数组（每个点数独立花色，保证不重复）。 */
const seq = (...values: number[]): number[] => values.map((value) => cardOfValue(value));
const nOf = (value: number, count: number): number[] => cardsOfValue(value, count);

/** 王是「点数 16/17」，牌 id 是 52/53 —— 这里统一用牌 id，别拿点数当 id。 */
const SMALL_CARD = cardOfValue(16);
const BIG_CARD = cardOfValue(17);

const typeOf = (cards: readonly number[]): PatternType | null => {
  const pattern = identifyPattern(cards);
  return pattern === null ? null : pattern.type;
};

describe('斗地主 · 14 种牌型识别（每种都要认得）', () => {
  const table: [string, number[], PatternType][] = [
    ['单张', seq(5), 'SINGLE'],
    ['对子', nOf(7, 2), 'PAIR'],
    ['三张', nOf(9, 3), 'TRIPLE'],
    ['三带一', [...nOf(9, 3), ...seq(4)], 'TRIPLE_ONE'],
    ['三带二', [...nOf(9, 3), ...nOf(4, 2)], 'TRIPLE_PAIR'],
    ['顺子', seq(3, 4, 5, 6, 7), 'STRAIGHT'],
    ['连对', [...nOf(3, 2), ...nOf(4, 2), ...nOf(5, 2)], 'DOUBLE_STRAIGHT'],
    ['飞机（纯）', [...nOf(3, 3), ...nOf(4, 3)], 'PLANE'],
    ['飞机带单翅', [...nOf(3, 3), ...nOf(4, 3), ...seq(7, 9)], 'PLANE_SINGLE'],
    [
      '飞机带对翅',
      [...nOf(3, 3), ...nOf(4, 3), ...nOf(7, 2), ...nOf(9, 2)],
      'PLANE_PAIR',
    ],
    ['四带二（单）', [...nOf(8, 4), ...seq(3, 5)], 'FOUR_TWO_SINGLE'],
    ['四带两对', [...nOf(8, 4), ...nOf(3, 2), ...nOf(5, 2)], 'FOUR_TWO_PAIR'],
    ['炸弹', nOf(8, 4), 'BOMB'],
    ['王炸', [SMALL_CARD, BIG_CARD], 'ROCKET'],
  ];

  for (const [name, cards, expected] of table) {
    it(`${name} 识别为 ${expected}`, () => {
      expect(typeOf(cards), `${name}（${cards.length} 张）`).toBe(expected);
    });
  }
});

describe('斗地主 · 牌型边界（歧义与非法组合）', () => {
  it('33344455 → 飞机带单翅（8 张，not 连对）', () => {
    const cards = [...nOf(3, 3), ...nOf(4, 3), ...nOf(5, 2)];
    const pattern = identifyPattern(cards);
    expect(pattern?.type).toBe('PLANE_SINGLE');
    expect(pattern?.compareKey).toBe(4); // 三张部分的最大 rank
    expect(pattern?.size).toBe(8);
  });

  it('8888 + 3 + 5 → 四带二（单），**不是炸弹**', () => {
    const cards = [...nOf(8, 4), ...seq(3, 5)];
    const pattern = identifyPattern(cards);
    expect(pattern?.type).toBe('FOUR_TWO_SINGLE');
    expect(pattern?.compareKey).toBe(8);
  });

  it('3334445（残飞机）→ 非法', () => {
    expect(identifyPattern([...nOf(3, 3), ...nOf(4, 3), ...seq(5)])).toBeNull();
  });

  it('3334445556（9+1）→ 非法（翅膀既不是 0 也不是 k 张）', () => {
    expect(
      identifyPattern([...nOf(3, 3), ...nOf(4, 3), ...nOf(5, 3), ...seq(6)]),
    ).toBeNull();
  });

  it('双王拆开当单张：小王 16、大王 17，大王能压小王', () => {
    const small = identifyPattern([SMALL_CARD]);
    const big = identifyPattern([BIG_CARD]);
    expect(small?.type).toBe('SINGLE');
    expect(big?.type).toBe('SINGLE');
    expect(big?.compareKey).toBe(17);
    expect(small?.compareKey).toBe(16);
    expect(canBeat(big, small)).toBe(true);
    expect(canBeat(small, big)).toBe(false);
  });

  it('四带二带单王合法（Q12），但同时带大小王非法（R2 不拆双王）', () => {
    expect(typeOf([...nOf(8, 4), SMALL_CARD, ...seq(3)])).toBe('FOUR_TWO_SINGLE');
    expect(identifyPattern([...nOf(8, 4), SMALL_CARD, BIG_CARD])).toBeNull();
  });

  it('飞机翅膀不能与三张部分同点（R1）', () => {
    // 333444 + 3 + 9：翅膀里的 3 与三张部分同点 → 非法
    expect(identifyPattern([...nOf(3, 3), ...nOf(4, 3), cardOfValue(3, 3), ...seq(9)])).toBeNull();
  });

  it('飞机翅膀不能同时拆双王（R2）', () => {
    expect(
      identifyPattern([...nOf(3, 3), ...nOf(4, 3), SMALL_CARD, BIG_CARD]),
    ).toBeNull();
  });

  it('顺子不含 2 与王：10JQKA 合法，10JQKA2 非法，JQKA2 非法', () => {
    expect(typeOf(seq(10, 11, 12, 13, 14))).toBe('STRAIGHT');
    expect(identifyPattern(seq(10, 11, 12, 13, 14, 15))).toBeNull();
    expect(identifyPattern(seq(11, 12, 13, 14, 15))).toBeNull();
    expect(identifyPattern([...seq(14, 15), SMALL_CARD, BIG_CARD])).toBeNull();
  });

  it('连对同样不含 2：KKAA22 非法', () => {
    expect(
      identifyPattern([...nOf(13, 2), ...nOf(14, 2), ...nOf(15, 2)]),
    ).toBeNull();
  });

  it('顺子最短 5 张：3456（4 张）非法', () => {
    expect(identifyPattern(seq(3, 4, 5, 6))).toBeNull();
  });

  it('连对最短 3 组：3344（2 组）非法', () => {
    expect(identifyPattern([...nOf(3, 2), ...nOf(4, 2)])).toBeNull();
  });

  it('比较键是最大 rank：34567 → 7，45678 → 8', () => {
    expect(identifyPattern(seq(3, 4, 5, 6, 7))?.compareKey).toBe(7);
    expect(identifyPattern(seq(4, 5, 6, 7, 8))?.compareKey).toBe(8);
  });

  it('空数组 / 重复牌 → 非法', () => {
    expect(identifyPattern([])).toBeNull();
    const card = cardOfValue(5);
    expect(identifyPattern([card, card])).toBeNull();
  });
});

describe('斗地主 · canBeat 压制矩阵', () => {
  const single = identifyPattern(seq(5));
  const pair = identifyPattern(nOf(7, 2));
  const straight5 = identifyPattern(seq(3, 4, 5, 6, 7));
  const straight6 = identifyPattern(seq(3, 4, 5, 6, 7, 8));
  const fourTwo = identifyPattern([...nOf(6, 4), ...seq(3, 4)]);
  const bomb8 = identifyPattern(nOf(8, 4));
  const bombK = identifyPattern(nOf(13, 4));
  const rocket = identifyPattern([SMALL_CARD, BIG_CARD]);

  it('炸弹压任意非炸弹（单张/对子/顺子/四带二）', () => {
    for (const prev of [single, pair, straight5, fourTwo]) {
      expect(canBeat(bomb8, prev), `炸弹 vs ${prev?.type}`).toBe(true);
      expect(canBeat(prev, bomb8), `${prev?.type} vs 炸弹`).toBe(false);
    }
  });

  it('炸弹之间比点数（K 压 8）', () => {
    expect(canBeat(bombK, bomb8)).toBe(true);
    expect(canBeat(bomb8, bombK)).toBe(false);
    expect(canBeat(bomb8, bomb8)).toBe(false);
  });

  it('王炸压一切，且不可被压（含另一个王炸）', () => {
    expect(canBeat(rocket, bombK)).toBe(true);
    expect(canBeat(bombK, rocket)).toBe(false);
    expect(canBeat(rocket, rocket)).toBe(false);
    expect(canBeat(rocket, single)).toBe(true);
  });

  it('同型比最大 rank；异型不能互压', () => {
    expect(canBeat(identifyPattern(seq(6)), single)).toBe(true);
    expect(canBeat(single, identifyPattern(seq(6)))).toBe(false);
    expect(canBeat(pair, single)).toBe(false);
    expect(canBeat(straight5, pair)).toBe(false);
  });

  it('长度不同的顺子不能互压（34567 与 345678 张数不同）', () => {
    expect(canBeat(straight6, straight5)).toBe(false);
    expect(canBeat(straight5, straight6)).toBe(false);
  });

  it('四带二 ≠ 炸弹：同型比四张点数，且压不过炸弹', () => {
    const higher = identifyPattern([...nOf(9, 4), ...seq(3, 4)]);
    expect(canBeat(higher, fourTwo)).toBe(true);
    expect(canBeat(fourTwo, bomb8)).toBe(false);
  });

  it('prev 为 null（自由出牌）任意合法牌型都可以；next 为 null 一律不行', () => {
    expect(canBeat(single, null)).toBe(true);
    expect(canBeat(null, single)).toBe(false);
    expect(canBeat(null, null)).toBe(false);
  });
});

describe('斗地主 · 提示候选 findBeats（P0-26：必须提示「最小可压制组合」）', () => {
  it('自由出牌时手里有 34567，必须能提示出这手顺子', () => {
    const hand = seq(3, 4, 5, 6, 7);
    const beats = findBeats(hand, null);
    expect(
      beats.some((cards) => cards.length === 5),
      `findBeats 没给出 5 张顺子，候选只有：${JSON.stringify(beats)}`,
    ).toBe(true);
  });

  it('自由出牌时手里有 334455，必须能提示出连对', () => {
    const hand = [...nOf(3, 2), ...nOf(4, 2), ...nOf(5, 2)];
    const beats = findBeats(hand, null);
    expect(
      beats.some((cards) => cards.length === 6),
      `findBeats 没给出 6 张连对，候选只有：${JSON.stringify(beats)}`,
    ).toBe(true);
  });

  it('自由出牌时手里有 333444 + 7 + 9，必须能提示飞机带单翅', () => {
    const hand = [...nOf(3, 3), ...nOf(4, 3), ...seq(7, 9)];
    const beats = findBeats(hand, null);
    const hasPlaneWithWings = beats.some(
      (cards) => identifyPattern(cards)?.type === 'PLANE_SINGLE',
    );
    expect(
      hasPlaneWithWings,
      `findBeats 没给出飞机带单翅，候选只有：${JSON.stringify(beats)}`,
    ).toBe(true);
  });

  it('跟顺子：上家出 34567，手里 45678 必须能提示压过', () => {
    const prev = identifyPattern(seq(3, 4, 5, 6, 7));
    expect(prev).not.toBeNull();
    const beats = findBeats(seq(4, 5, 6, 7, 8), prev);
    expect(
      beats.some((cards) => cards.length === 5),
      `能压过上家顺子却提示「要不起」，候选：${JSON.stringify(beats)}`,
    ).toBe(true);
  });

  it('跟连对：上家出 334455，手里 445566 必须能提示压过', () => {
    const prev = identifyPattern([...nOf(3, 2), ...nOf(4, 2), ...nOf(5, 2)]);
    const hand = [...nOf(4, 2), ...nOf(5, 2), ...nOf(6, 2)];
    const beats = findBeats(hand, prev);
    expect(
      beats.some((cards) => cards.length === 6),
      `能压过上家连对却提示「要不起」，候选：${JSON.stringify(beats)}`,
    ).toBe(true);
  });

  it('跟牌：炸弹/王炸必须始终在候选里（能压任何非炸弹）', () => {
    const prev = identifyPattern(seq(3, 4, 5, 6, 7));
    const hand = [...nOf(9, 4), SMALL_CARD, BIG_CARD];
    const beats = findBeats(hand, prev);
    expect(beats.some((cards) => identifyPattern(cards)?.type === 'BOMB')).toBe(true);
    expect(beats.some((cards) => identifyPattern(cards)?.type === 'ROCKET')).toBe(true);
  });

  it('候选全部必须自洽：既能识别为合法牌型，也真的能压过 prev', () => {
    const prev = identifyPattern(nOf(7, 2));
    const hand = [...nOf(7, 2), ...nOf(8, 2), ...nOf(9, 3), ...seq(3, 4, 5, 6, 11)];
    for (const cards of findBeats(hand, prev)) {
      const pattern = identifyPattern(cards);
      expect(pattern, `候选 ${JSON.stringify(cards)} 不是合法牌型`).not.toBeNull();
      expect(canBeat(pattern, prev), `候选 ${JSON.stringify(cards)} 其实压不过`).toBe(true);
    }
  });
});
