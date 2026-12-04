/**
 * 胡牌内核（ARCHITECTURE §3.1–§3.3，全仓库唯一的成胡判定入口）。
 *
 * 输入统一是 **counts（仅暗手） + meldCount（副露组数）**：
 * 副露不再出现在 counts 里，只用 `meldCount` 扣减需要拆出的面字数。
 *
 * 本文件零 DOM、零随机、无内部状态；`canFormSets` 是唯一的递归内核。
 */

import { TILE_KINDS, rankOf, suitOf } from './tiles';
import type { Counts } from './tiles';

/**
 * 判断 counts 能否恰好拆成 `need` 组面子（刻子 或 同花色顺子）。
 *
 * ⚠️ 递归过程中会临时修改 `counts`，但**每条分支返回前都完整复原**，
 * 对外表现为纯函数。调用方仍需保证传入的是私有副本（`canHu` 内部已 `slice()`）。
 *
 * @param counts 点数数组（会被临时修改并复原）
 * @param need 还需要拆出的面子数
 */
export function canFormSets(counts: Counts, need: number): boolean {
  if (need === 0) {
    for (let tile = 0; tile < TILE_KINDS; tile += 1) {
      if (counts[tile] !== 0) {
        return false;
      }
    }
    return true;
  }

  let first = -1;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (counts[tile] > 0) {
      first = tile;
      break;
    }
  }
  if (first < 0) {
    return false;
  }

  // ① 刻子：先试刻子再试顺子（顺序经用例验证，不要「优化」成先顺子）。
  if (counts[first] >= 3) {
    counts[first] -= 3;
    const ok = canFormSets(counts, need - 1);
    counts[first] += 3;
    if (ok) {
      return true;
    }
  }

  // ② 顺子：必须同花色且起始点数 <= 7（一二三 … 七八九）。
  if (rankOf(first) <= 7 && suitOf(first) === suitOf(first + 2)) {
    if (counts[first + 1] > 0 && counts[first + 2] > 0) {
      counts[first] -= 1;
      counts[first + 1] -= 1;
      counts[first + 2] -= 1;
      const ok = canFormSets(counts, need - 1);
      counts[first] += 1;
      counts[first + 1] += 1;
      counts[first + 2] += 1;
      if (ok) {
        return true;
      }
    }
  }

  return false;
}

/** 暗手应有的张数：`(4 - meldCount) * 3 + 2`。 */
export function expectedHandSize(meldCount: number): number {
  return (4 - meldCount) * 3 + 2;
}

/** 听牌前应有的张数：`(4 - meldCount) * 3 + 1`。 */
export function expectedTenpaiSize(meldCount: number): number {
  return (4 - meldCount) * 3 + 1;
}

/**
 * 标准胡型：4 面子 + 1 将（扣除副露后为 `(4-meldCount)` 面子 + 将）。
 *
 * @param counts 暗手点数数组（不会被修改）
 * @param meldCount 副露组数（碰/杠各算 1 组）
 */
export function canHu(counts: readonly number[], meldCount: number): boolean {
  let total = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    total += counts[tile] ?? 0;
  }
  const need = 4 - meldCount;
  if (need < 0 || total !== expectedHandSize(meldCount)) {
    return false;
  }

  const work = counts.slice();
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] < 2) {
      continue;
    }
    work[tile] -= 2;
    const ok = canFormSets(work, need);
    work[tile] += 2;
    if (ok) {
      return true;
    }
  }
  return false;
}

/** 七对判定结果。 */
export interface SevenPairsResult {
  seven: boolean;
  /** 龙七对：七对中含至少一组 4 张相同。 */
  dragon: boolean;
}

/**
 * 七对 / 龙七对。
 *
 * @param counts 暗手点数数组
 * @param meldCount 副露组数（七对不允许副露）
 */
export function sevenPairs(counts: readonly number[], meldCount: number): SevenPairsResult {
  const none: SevenPairsResult = { seven: false, dragon: false };
  if (meldCount !== 0) {
    return none;
  }
  let total = 0;
  let pairs = 0;
  let quads = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    const count = counts[tile] ?? 0;
    total += count;
    if (count === 0) {
      continue;
    }
    if (count % 2 !== 0) {
      return none;
    }
    if (count === 4) {
      quads += 1;
    }
    pairs += count / 2;
  }
  if (total !== 14 || pairs !== 7) {
    return none;
  }
  return { seven: true, dragon: quads > 0 };
}

/**
 * 统一「已成胡」入口（标准型 或 七对）。这是全工程唯一的成胡判定。
 *
 * ⚠️ 本函数**不知道缺门**：缺门约束在动作合法性层（见 `canWin`）。
 *
 * @param counts 暗手点数数组
 * @param meldCount 副露组数
 */
export function isCompleteHand(counts: readonly number[], meldCount: number): boolean {
  return canHu(counts, meldCount) || sevenPairs(counts, meldCount).seven;
}

/**
 * 听牌枚举：27 种牌各试一次，返回所有能成胡的牌 id（升序）。
 *
 * @param counts 暗手点数数组（`(4-meldCount)*3+1` 张）
 * @param meldCount 副露组数
 */
export function winningTiles(counts: readonly number[], meldCount: number): number[] {
  let total = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    total += counts[tile] ?? 0;
  }
  if (total !== expectedTenpaiSize(meldCount)) {
    return [];
  }

  const out: number[] = [];
  const work = counts.slice();
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] >= 4) {
      continue; // 四张都在自己手里，不可能再摸到第 5 张
    }
    work[tile] += 1;
    if (isCompleteHand(work, meldCount)) {
      out.push(tile);
    }
    work[tile] -= 1;
  }
  return out;
}

/** 是否听牌（含「已经成胡」也算听）。 */
export function isTenpai(counts: readonly number[], meldCount: number): boolean {
  if (isCompleteHand(counts, meldCount)) {
    return true;
  }
  return winningTiles(counts, meldCount).length > 0;
}

/** 向听上限：拆成 4 面子 + 1 将最差也只需 8 步。 */
const SHANTEN_MAX = 8;

/**
 * 标准型向听数内核（递归枚举面子/搭子，取最优拆法）。
 *
 * `向听 = 8 - 2×面子 - 搭子 - (有将 ? 1 : 0)`，其中面子含副露、面子 + 搭子最多 4 组。
 *
 * ⚠️ 递归会临时修改 `counts`，每条分支返回前都完整复原（对外是纯函数）。
 *
 * @param counts 私有副本（会被临时改写）
 * @param start 从第几张牌开始枚举
 * @param sets 已拆出的面子数（含副露）
 * @param partials 已拆出的搭子数
 * @param hasPair 是否已拿走将
 */
function scanSets(
  counts: Counts,
  start: number,
  sets: number,
  partials: number,
  hasPair: boolean,
): number {
  const cappedSets = Math.min(sets, 4);
  const cappedPartials = Math.min(partials, 4 - cappedSets);
  let best = SHANTEN_MAX - 2 * cappedSets - cappedPartials - (hasPair ? 1 : 0);
  if (cappedSets + cappedPartials >= 4) {
    return best; // 4 组已排满，再拆只会更差
  }

  for (let tile = start; tile < TILE_KINDS; tile += 1) {
    if ((counts[tile] ?? 0) === 0) {
      continue; // 孤张：当作将来的将/浮牌，直接跳过
    }

    // ① 刻子
    if (counts[tile] >= 3) {
      counts[tile] -= 3;
      best = Math.min(best, scanSets(counts, tile, sets + 1, partials, hasPair));
      counts[tile] += 3;
    }

    // ② 顺子
    if (rankOf(tile) <= 7 && suitOf(tile) === suitOf(tile + 2) && counts[tile + 1] > 0 && counts[tile + 2] > 0) {
      counts[tile] -= 1;
      counts[tile + 1] -= 1;
      counts[tile + 2] -= 1;
      best = Math.min(best, scanSets(counts, tile, sets + 1, partials, hasPair));
      counts[tile] += 1;
      counts[tile + 1] += 1;
      counts[tile + 2] += 1;
    }

    // ③ 对子当将
    if (!hasPair && counts[tile] >= 2) {
      counts[tile] -= 2;
      best = Math.min(best, scanSets(counts, tile, sets, partials, true));
      counts[tile] += 2;
    }

    // ④ 对子当搭子（将来升刻子）
    if (counts[tile] >= 2) {
      counts[tile] -= 2;
      best = Math.min(best, scanSets(counts, tile, sets, partials + 1, hasPair));
      counts[tile] += 2;
    }

    // ⑤ 两面/边张搭子
    if (rankOf(tile) <= 8 && suitOf(tile) === suitOf(tile + 1) && counts[tile + 1] > 0) {
      counts[tile] -= 1;
      counts[tile + 1] -= 1;
      best = Math.min(best, scanSets(counts, tile, sets, partials + 1, hasPair));
      counts[tile] += 1;
      counts[tile + 1] += 1;
    }

    // ⑥ 坎张搭子
    if (rankOf(tile) <= 7 && suitOf(tile) === suitOf(tile + 2) && counts[tile + 2] > 0) {
      counts[tile] -= 1;
      counts[tile + 2] -= 1;
      best = Math.min(best, scanSets(counts, tile, sets, partials + 1, hasPair));
      counts[tile] += 1;
      counts[tile + 2] += 1;
    }
  }

  return best;
}

/**
 * 向听数：离听牌还差几次有效换牌。`0` = 听牌，`-1` = 已胡，越大越差。
 *
 * 输入**听牌张数**的手牌（`(4-meldCount)*3+1` 张）；标准型与七对取更小者。
 *
 * ⚠️ 已知局限：只看牌型不看剩余张数（4 张都在自己手里的「死听」仍算 0 向听），
 * 用作 AI 的**相对**比较（杠前 vs 杠后）足够，不要拿它做绝对听牌判定 —— 那用 `isTenpai`。
 *
 * @param counts 暗手点数数组（不会被修改）
 * @param meldCount 副露组数
 */
export function shanten(counts: readonly number[], meldCount: number): number {
  const work = counts.slice();
  if (isCompleteHand(work, meldCount)) {
    return -1;
  }

  let best = scanSets(work, 0, meldCount, 0, false);
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] < 2) {
      continue;
    }
    work[tile] -= 2;
    best = Math.min(best, scanSets(work, 0, meldCount, 0, true));
    work[tile] += 2;
  }

  if (meldCount === 0) {
    let pairs = 0;
    for (let tile = 0; tile < TILE_KINDS; tile += 1) {
      pairs += Math.floor((work[tile] ?? 0) / 2);
    }
    best = Math.min(best, 6 - Math.min(7, pairs));
  }

  return best;
}

/** 缺门判定用的最小信息（避免 hu.ts 依赖 types.ts 的完整状态）。 */
export interface MissingSuitInfo {
  /** 缺门花色 0/1/2；`null` 表示未定缺（不限制）。 */
  missingSuit: number | null;
  /** 副露牌 id 列表（缺门花色不能有副露）。 */
  meldTiles?: readonly number[];
}

/**
 * 缺门约束：手牌（与副露）里不能再有缺门花色的牌。
 *
 * @param counts 点数数组
 * @param info 缺门信息
 */
export function respectsMissingSuit(counts: readonly number[], info: MissingSuitInfo): boolean {
  if (info.missingSuit === null) {
    return true;
  }
  const suit = info.missingSuit;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (suitOf(tile) !== suit) {
      continue;
    }
    if ((counts[tile] ?? 0) > 0) {
      return false;
    }
  }
  const meldTiles = info.meldTiles ?? [];
  for (const tile of meldTiles) {
    if (suitOf(tile) === suit) {
      return false;
    }
  }
  return true;
}

/**
 * 本局规则下的「能不能胡」：牌型成立 **且** 缺门已打完。
 *
 * @param counts 暗手（**含**待胡的那张牌）
 * @param meldCount 副露组数
 * @param info 缺门信息
 */
export function canWin(
  counts: readonly number[],
  meldCount: number,
  info: MissingSuitInfo,
): boolean {
  if (!isCompleteHand(counts, meldCount)) {
    return false;
  }
  return respectsMissingSuit(counts, info);
}

/**
 * 能否用 `tile` 成胡（点炮/抢杠/自摸都用它）。
 *
 * @param counts 暗手（不含 `tile`）
 * @param tile 待胡的牌
 * @param meldCount 副露组数
 * @param info 缺门信息
 */
export function canWinWith(
  counts: readonly number[],
  tile: number,
  meldCount: number,
  info: MissingSuitInfo,
): boolean {
  const work = counts.slice();
  work[tile] += 1;
  return canWin(work, meldCount, info);
}
