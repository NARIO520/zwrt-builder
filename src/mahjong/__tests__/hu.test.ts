import { describe, expect, it } from 'vitest';

import { buildWall, deal, drawFromFront, drawFromWall } from '../deal';
import {
  canFormSets,
  canHu,
  canWin,
  canWinWith,
  isCompleteHand,
  isTenpai,
  sevenPairs,
  shanten,
  winningTiles,
} from '../hu';
import {
  TILE_KINDS,
  TILES_PER_KIND,
  WALL_SIZE,
  countTotal,
  emptyCounts,
  label,
  parseCounts,
  parseTiles,
  rankOf,
  suitOf,
  tileOf,
  tilesFromCounts,
} from '../tiles';
import { allTriplets } from '../fan';

/**
 * G1（发牌/编码，d1–d8）+ G2（胡牌/听牌，h1–h24）+ TASKS §3.1 A 组补充用例。
 */
describe('G1 · 发牌与编码', () => {
  it('d1 suitOf/rankOf/tileOf 一致（tileOf(2,9)===26）', () => {
    expect(tileOf(2, 9)).toBe(26);
    expect(suitOf(26)).toBe(2);
    expect(rankOf(26)).toBe(9);
    expect(tileOf(0, 1)).toBe(0);
    expect(suitOf(17)).toBe(1);
  });

  it('d2 buildWall 108 张且每种牌恰好 4 张', () => {
    const wall = buildWall();
    expect(wall).toHaveLength(WALL_SIZE);
    const counts = emptyCounts();
    for (const tile of wall) {
      counts[tile] += 1;
    }
    expect(counts).toHaveLength(TILE_KINDS);
    for (const count of counts) {
      expect(count).toBe(TILES_PER_KIND);
    }
  });

  it('d3/d4/d5 发牌张数 14/13/13/13、牌墙 55、总量守恒', () => {
    const result = deal(1);
    expect(result.hands.map((hand) => hand.length)).toEqual([14, 13, 13, 13]);
    expect(result.wall).toHaveLength(55);
    const handTotal = result.hands.reduce((sum, hand) => sum + hand.length, 0);
    expect(handTotal + result.wall.length).toBe(108);
    expect(countTotal(result.counts[0])).toBe(14);
  });

  it('d6 同 seed 发牌完全一致（可重放）', () => {
    const a = deal(42);
    const b = deal(42);
    expect(a.hands).toEqual(b.hands);
    expect(a.wall).toEqual(b.wall);
    expect(a.rngState).toBe(b.rngState);
  });

  it('d7 不同 seed 发牌不同', () => {
    expect(deal(1).hands).not.toEqual(deal(2).hands);
  });

  it('d8 label 输出传统字（萬/條/筒）', () => {
    expect(label(0)).toBe('一萬');
    expect(label(8)).toBe('九萬');
    expect(label(9)).toBe('一條');
    expect(label(17)).toBe('九條');
    expect(label(18)).toBe('一筒');
    expect(label(26)).toBe('九筒');
  });

  it('摸牌/补摸方向相反（末尾 pop / 头部 shift）且不修改入参', () => {
    const wall = [1, 2, 3, 4];
    expect(drawFromWall(wall).tile).toBe(4);
    expect(drawFromFront(wall).tile).toBe(1);
    expect(wall).toEqual([1, 2, 3, 4]);
    expect(drawFromWall([]).tile).toBeNull();
  });

  it('parseTiles 支持紧凑写法（测试基建）', () => {
    expect(parseTiles('123m 55s')).toEqual([0, 1, 2, 13, 13]);
    expect(parseTiles('1111m')).toEqual([0, 0, 0, 0]);
    expect(() => parseTiles('12x')).toThrow(SyntaxError);
  });
});

describe('G2 · 胡牌判定（canHu）', () => {
  it('h1 标准四顺子一将', () => {
    expect(canHu(parseCounts('123m 456m 789m 234s 55s'), 0)).toBe(true);
  });

  it('h2 四刻子一将', () => {
    expect(canHu(parseCounts('111m 333s 555p 777m 99s'), 0)).toBe(true);
  });

  it('h3 张数不符（13 张）返回 false', () => {
    expect(canHu(parseCounts('123m 456m 789m 234s 5s'), 0)).toBe(false);
  });

  it('h4/h5 副露后只拆剩余面子（meld 1 / meld 2）', () => {
    expect(canHu(parseCounts('111m 333s 555p 55s'), 1)).toBe(true);
    expect(canHu(parseCounts('111m 333s 55s'), 2)).toBe(true);
  });

  it('h16 顺子不跨花色', () => {
    expect(canHu(parseCounts('12m 3s 456m 789m 99s 234p'), 0)).toBe(false);
  });

  it('h17 四张同牌不能「刻子 + 单张」用', () => {
    expect(canHu(parseCounts('1111m 234s 567s 789p 9p'), 0)).toBe(false);
  });

  it('h20 3n+1 张（未摸牌的手牌）返回 false', () => {
    expect(canHu(parseCounts('123m 456m 789m 234s'), 0)).toBe(false);
  });

  it('h21 将牌错位返回 false', () => {
    expect(canHu(parseCounts('123m 456m 789m 123s 45s'), 0)).toBe(false);
  });

  it('h22/h23 清一色平胡与混色胡都能成立', () => {
    expect(canHu(parseCounts('123m 456m 789m 234m 55m'), 0)).toBe(true);
    expect(canHu(parseCounts('111m 999m 123p 789p 11p'), 0)).toBe(true);
  });

  it('A3 无将不可胡', () => {
    expect(canHu(parseCounts('111m 222s 333p 456s 7p'), 0)).toBe(false);
  });

  it('canFormSets 只拆面子（need=0 时须清空）', () => {
    expect(canFormSets(parseCounts('123m 456m'), 2)).toBe(true);
    expect(canFormSets(parseCounts('123m 456m'), 1)).toBe(false);
    expect(canFormSets(emptyCounts(), 0)).toBe(true);
  });
});

describe('G2 · 七对 / 龙七对', () => {
  it('h6/A5 普通七对', () => {
    expect(sevenPairs(parseCounts('11m 22m 33m 44s 55s 66p 77p'), 0)).toEqual({
      seven: true,
      dragon: false,
    });
  });

  it('h7/A6 龙七对（含 4 张同牌）', () => {
    expect(sevenPairs(parseCounts('1111m 22m 33s 44s 55p 66p'), 0)).toEqual({
      seven: true,
      dragon: true,
    });
  });

  it('h8 有副露时七对不成立', () => {
    expect(sevenPairs(parseCounts('11m 22m 33m 44s 55s 66p 77p'), 1)).toEqual({
      seven: false,
      dragon: false,
    });
  });

  it('h18 双龙七对仍判龙七对', () => {
    expect(sevenPairs(parseCounts('1111m 2222m 33s 44s 55p'), 0)).toEqual({
      seven: true,
      dragon: true,
    });
  });

  it('isCompleteHand 同时接受标准型与七对', () => {
    expect(isCompleteHand(parseCounts('11m 22m 33m 44s 55s 66p 77p'), 0)).toBe(true);
    expect(isCompleteHand(parseCounts('123m 456m 789m 234s 55s'), 0)).toBe(true);
  });
});

describe('G2 · 听牌枚举（winningTiles / isTenpai）', () => {
  it('h11/A8 两门听：[條2, 條5]', () => {
    expect(winningTiles(parseCounts('123m 456m 789m 234s 5s'), 0)).toEqual([10, 13]);
  });

  it('h12 两面听：[二萬, 五萬]', () => {
    expect(winningTiles(parseCounts('123m 456m 789m 34m 55s'), 0)).toEqual([1, 4]);
  });

  it('h13 自己握 4 张的牌不算听张', () => {
    const tiles = winningTiles(parseCounts('5555s 123m 456m 789m'), 0);
    expect(tiles).not.toContain(13);
  });

  it('A9 副露后听两面（meld=1）不漏张', () => {
    const tiles = winningTiles(parseCounts('123m 456m 34m 55s'), 1);
    expect(tiles).toContain(1);
    expect(tiles).toContain(4);
  });

  it('A10 张数不符时返回空数组', () => {
    expect(winningTiles(parseCounts('123m 456m 789m 234s 55s'), 0)).toEqual([]);
  });

  it('h14/h15 isTenpai 区分未听与听牌', () => {
    expect(isTenpai(parseCounts('123m 456m 789m 234s 5s'), 0)).toBe(true);
    // 四张互不相连的散牌（147s + 1p），任何一张都无法凑成「一组面子 + 一对将」
    expect(isTenpai(parseCounts('123m 456m 789m 147s 1p'), 0)).toBe(false);
  });

  it('h24 性能：1000 次 winningTiles 的 p99 < 5ms', () => {
    const counts = parseCounts('123m 456m 789m 234s 5s');
    const durations: number[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const started = performance.now();
      winningTiles(counts, 0);
      durations.push(performance.now() - started);
    }
    durations.sort((a, b) => a - b);
    const p99 = durations[Math.floor(durations.length * 0.99)];
    expect(p99).toBeLessThan(5);
  });
});

describe('G2 · 缺门分层（isCompleteHand 不知道缺门，canWin 才知道）', () => {
  it('h9/A7 缺门未打完不能胡（牌型仍成立）', () => {
    const counts = parseCounts('123m 456m 789m 234s 55s');
    expect(isCompleteHand(counts, 0)).toBe(true);
    expect(canWin(counts, 0, { missingSuit: 1 })).toBe(false);
  });

  it('h10 缺门已打完则允许胡', () => {
    const counts = parseCounts('123m 456m 789m 234s 55s');
    expect(canWin(counts, 0, { missingSuit: 2 })).toBe(true);
  });

  it('canWinWith 用于点炮/抢杠/自摸统一入口', () => {
    const hand = parseCounts('123m 456m 789m 234s 5s');
    expect(canWinWith(hand, 13, 0, { missingSuit: 2 })).toBe(true);
    expect(canWinWith(hand, 13, 0, { missingSuit: 1 })).toBe(false);
  });

  it('副露含缺门花色也不能胡', () => {
    const counts = parseCounts('111m 333s 55s'); // 8 张 = (4-2)*3+2
    // 缺筒（2），手里没有筒 → 允许胡
    expect(canWin(counts, 2, { missingSuit: 2 })).toBe(true);
    // 缺条（1），暗手本身就有 333s → 不允许
    expect(canWin(counts, 2, { missingSuit: 1 })).toBe(false);
    // 缺筒但副露里出现了筒 → 同样不允许
    expect(canWin(counts, 2, { missingSuit: 2, meldTiles: [22] })).toBe(false);
  });
});

describe('G2 · allTriplets（碰碰胡前置）', () => {
  it('h19 全是对子时不是碰碰胡', () => {
    expect(allTriplets(parseCounts('44m 55m 66m 77m 88m 99m 11m'), [])).toBe(false);
  });

  it('四刻子一将成立', () => {
    expect(allTriplets(parseCounts('111m 333s 555p 777m 99s'), [])).toBe(true);
  });

  it('tilesFromCounts 与 parseTiles 互逆', () => {
    const tiles = parseTiles('123m 55s');
    expect(tilesFromCounts(parseCounts('123m 55s'))).toEqual(tiles);
  });
});

describe('G6 · 向听数（shanten，杠牌决策用）', () => {
  it('shanten：已胡 = -1、听牌 = 0、差一步 = 1', () => {
    // 14 张成胡
    expect(shanten(parseCounts('123m 456m 789m 234s 55s'), 0)).toBe(-1);
    // 13 张听牌（4 组面子 + 单骑）
    expect(shanten(parseCounts('123m 456m 789m 234s 5s'), 0)).toBe(0);
    // 13 张：3 组面子 + 1 搭子 + 2 浮牌 → 差一步
    expect(shanten(parseCounts('123m 456m 789m 23s 1p 9p'), 0)).toBe(1);
    // 全散牌
    expect(shanten(parseCounts('147m 258s 369p 1m 5s 9p 3p'), 0)).toBeGreaterThan(1);
  });

  it('shanten 与 isTenpai 在听牌张数上完全一致（0 ⇔ 听牌）', () => {
    const samples = [
      '123m 456m 789m 234s 5s',
      '123m 456m 789m 147s 1s',
      '11m 44m 77m 11s 44s 555p',
      '123m 456m 789m 234m 5m',
      '19m 19s 19p 123m 456m 1m',
    ];
    for (const text of samples) {
      const counts = parseCounts(text);
      expect(counts.reduce((sum, value) => sum + value, 0)).toBe(13);
      expect(shanten(counts, 0) === 0, `${text} shanten=${shanten(counts, 0)}`).toBe(isTenpai(counts, 0));
    }
  });

  it('shanten：副露折成面子（1 组副露时 10 张即听牌形状）', () => {
    // 1 组副露 + 123m 456m 789m 9p → 4 组面子 + 单骑 → 听牌
    expect(shanten(parseCounts('123m 456m 789m 9p'), 1)).toBe(0);
    // 1 组副露 + 123m 456m 78m 1p 9p → 3 组面子 + 1 搭子 → 差一步
    expect(shanten(parseCounts('123m 456m 78m 1p 9p'), 1)).toBe(1);
  });

  it('shanten：七对单独计算（副露后不成立）', () => {
    // 6 对 + 1 张 → 七对听牌
    expect(shanten(parseCounts('11m 44m 77m 11s 44s 55p 6p'), 0)).toBe(0);
    // 5 对 + 3 张散牌 → 差一步（标准型更差，取七对）
    expect(shanten(parseCounts('11m 44m 77m 11s 55p 3p 6p 9p'), 0)).toBe(1);
    // 7 对 → 已胡
    expect(shanten(parseCounts('11m 44m 77m 11s 44s 55p 66p'), 0)).toBe(-1);
    // 有副露时七对路径关闭，只剩标准型
    expect(shanten(parseCounts('11m 44m 77m 11s 44s'), 1)).toBeGreaterThan(0);
  });
});
