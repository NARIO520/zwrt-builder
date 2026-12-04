/**
 * QA 独立验证 · 胡牌内核与听牌枚举（PRD §3.1.4 / §3.1.2，ARCHITECTURE §3.1–§3.3）。
 *
 * 攻击点：多门听是否枚举完整、四副露后的残缺手牌、缺门约束（含副露）、七对与标准型的边界。
 */

import { describe, expect, it } from 'vitest';
import {
  canHu,
  canWin,
  canWinWith,
  isCompleteHand,
  isTenpai,
  respectsMissingSuit,
  sevenPairs,
  winningTiles,
} from '../mahjong/hu';
import { parseCounts, parseTiles, tileOf } from '../mahjong/tiles';

describe('麻将 · 标准胡型判定', () => {
  it('四副 + 一将成立', () => {
    expect(canHu(parseCounts('123m 456m 789m 234s 55s'), 0)).toBe(true);
  });

  it('张数不对一律不胡（13 张 / 15 张）', () => {
    expect(canHu(parseCounts('123m 456m 789m 234s 5s'), 0)).toBe(false);
    expect(canHu(parseCounts('11m 123m 456m 789m 234s 55s'), 0)).toBe(false);
  });

  it('四副露只剩 2 张：将牌成立才胡，非对子不胡', () => {
    expect(canHu(parseCounts('77m'), 4)).toBe(true);
    expect(canHu(parseCounts('78m'), 4)).toBe(false);
  });

  it('三副露后只剩 5 张：一将 + 一面成立才胡', () => {
    expect(canHu(parseCounts('234m 55m'), 3)).toBe(true);
    expect(canHu(parseCounts('245m 55m'), 3)).toBe(false); // 2/4/5 拆不出一面
  });

  it('十三张全对子 + 摸成七对（14 张）→ isCompleteHand 成立', () => {
    const counts = parseCounts('1122334455667m 7m');
    expect(sevenPairs(counts, 0).seven).toBe(true);
    expect(isCompleteHand(counts, 0)).toBe(true);
  });

  it('九莲式同花连张：1112345678999 + 5 同花 → 胡（清一色纯正九莲）', () => {
    const counts = parseCounts('11123456789995m');
    expect(isCompleteHand(counts, 0)).toBe(true);
  });

  it('七对不允许副露', () => {
    expect(sevenPairs(parseCounts('11223344556677m'), 1).seven).toBe(false);
  });

  it('同一手有多种拆法时（222333444 可拆三刻也可拆三顺）至少要认一种', () => {
    expect(canHu(parseCounts('222333444m 55m 678m'), 0)).toBe(true);
  });
});

describe('麻将 · 缺门约束（§3.1.2：缺门牌不能碰、不能杠、不能胡）', () => {
  const handToWin = parseCounts('123m 456m 789m 234s 55s'); // 两种花色

  it('手里还有缺门牌时不能胡（牌型成立也不行）', () => {
    expect(isCompleteHand(handToWin, 0)).toBe(true);
    expect(canWin(handToWin, 0, { missingSuit: 0 })).toBe(false); // 缺万，手里全是万
    expect(canWin(handToWin, 0, { missingSuit: 1 })).toBe(false); // 缺条，手里有条
    expect(canWin(handToWin, 0, { missingSuit: 2 })).toBe(true); // 缺筒，手里没筒 → 可胡
  });

  it('缺门判定要覆盖副露：碰了缺门花色同样不能胡', () => {
    const counts = parseCounts('123m 456m 789m 55m');
    expect(respectsMissingSuit(counts, { missingSuit: 2 })).toBe(true);
    expect(
      respectsMissingSuit(counts, { missingSuit: 2, meldTiles: [tileOf(2, 5)] }),
    ).toBe(false);
  });

  it('点炮/自摸统一入口：canWinWith 也遵守缺门', () => {
    // 听 5 筒，但自己缺筒 → 不能胡
    const counts = parseCounts('123m 456m 789m 234s 5s');
    expect(canWinWith(counts, tileOf(1, 5), 0, { missingSuit: 2 })).toBe(true);
    expect(canWinWith(counts, tileOf(2, 5), 0, { missingSuit: 2 })).toBe(false);
  });

  it('未定缺（missing = null）时不限制', () => {
    expect(canWin(handToWin, 0, { missingSuit: null })).toBe(true);
  });
});

describe('麻将 · 听牌枚举（缺一张即胡的牌必须枚举完整）', () => {
  it('单钓将：四副已成只等将牌时，只报这一门', () => {
    // 111m 999m 111p 999p 已经是四副，单张 5s 只能靠摸成对子成胡
    const counts = parseCounts('111m 999m 111p 999p 5s');
    expect(winningTiles(counts, 0).map((tile) => tile)).toEqual([tileOf(1, 5)]);
    expect(isTenpai(counts, 0)).toBe(true);
  });

  it('四副成型的连张手牌本来就是多面听（111222333444 + 5 可听 2/3/4/5/6）', () => {
    // 这条是「不能想当然」的反例：摸 2m 后 111 + 234 + 234 + 345 + 22 成立
    const waits = winningTiles(parseCounts('111m 222m 333m 444m 5m'), 0);
    expect(waits).toContain(tileOf(0, 2));
    expect(waits).toContain(tileOf(0, 5));
  });

  it('两面/多门听：2-5-8 三面听必须全部列出（少一门就是漏听）', () => {
    // 11m 234m 567m 789m 34m，13 张：摸 2m / 5m / 8m 都能成胡
    const counts = parseCounts('11m 234m 567m 789m 34m');
    const waits = winningTiles(counts, 0);
    expect(waits).toContain(tileOf(0, 2));
    expect(waits).toContain(tileOf(0, 5));
    expect(waits).toContain(tileOf(0, 8));
  });

  it('嵌张听：13m 等 2m 必须报出来', () => {
    const counts = parseCounts('13m 456m 456m 789m 11m');
    expect(winningTiles(counts, 0)).toContain(tileOf(0, 2));
  });

  it('边张听：12m 等 3m，摸 2m 不成胡（1m 落单）', () => {
    const counts = parseCounts('12m 456m 456m 789m 99p');
    const waits = winningTiles(counts, 0);
    expect(waits).toContain(tileOf(0, 3));
    expect(waits).not.toContain(tileOf(0, 2));
  });

  it('四面听：四张同牌全在手里时不再报该门（不可能摸到第 5 张）', () => {
    // 1111m 作将 + 2 个刻子 + 单张，等形式；这里用七对视角：
    // 1122334455667m（13 张）听 7m，但 7m 只有 1 张在手里 → 报出来
    const counts = parseCounts('11m 22m 33m 44m 55m 66m 7m');
    expect(winningTiles(counts, 0)).toContain(tileOf(0, 7));
    // 1111222233334m（13 张）：听 1/2/3/4？只校验「已四张的点数不再报」
    const quads = parseCounts('1111m 2222m 3333m 4m');
    const waits = winningTiles(quads, 0);
    expect(waits).not.toContain(tileOf(0, 1));
    expect(waits).not.toContain(tileOf(0, 2));
    expect(waits).not.toContain(tileOf(0, 3));
  });

  it('四副露后只剩 1 张手牌：听牌枚举不崩，且只认能成将的那门', () => {
    const counts = parseCounts('7m');
    // 已碰了 4 组（此处只关心 1 张手牌 + meldCount=4）
    expect(winningTiles(counts, 4)).toContain(tileOf(0, 7));
    expect(winningTiles(counts, 4)).not.toContain(tileOf(0, 8));
  });

  it('张数不符时返回空数组（不能抛异常，UI 会直接调用）', () => {
    expect(winningTiles(parseCounts('123m'), 0)).toEqual([]);
    expect(winningTiles(parseCounts('123m 456m 789m 234s 55s'), 0)).toEqual([]);
  });

  it('已成胡的手牌也算听牌（isTenpai 口径）', () => {
    expect(isTenpai(parseCounts('123m 456m 789m 234s 55s'), 0)).toBe(true);
  });
});

describe('麻将 · 牌张解析工具（测试脚手架的正确性自检）', () => {
  it('parseTiles 升序且张数与写法一致', () => {
    expect(parseTiles('987m')).toEqual([tileOf(0, 7), tileOf(0, 8), tileOf(0, 9)]);
    expect(parseTiles('1111m').length).toBe(4);
  });

  it('tileOf 与 suitOf/rankOf 自洽', () => {
    expect(tileOf(0, 1)).toBe(0);
    expect(tileOf(1, 1)).toBe(9);
    expect(tileOf(2, 9)).toBe(26);
  });
});
