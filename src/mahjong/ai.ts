/**
 * 麻将 AI（T03.5）：三档共用一套决策函数，`level` 只调权重与取舍。
 *
 * | 档位 | 策略 |
 * |---|---|
 * | easy | 缺门必打 + 孤张优先（不算进张、不记牌） |
 * | normal | 向听/结构价值贪心（损失最小化）+ 能胡必胡 + 碰杠看结构是否变好 |
 * | hard | normal + 记牌（剩余张数）+ 危险度（中张未现的牌更危险，防守倾向） |
 *
 * 全部是**纯函数**：不读时间、不读 `Math.random`、不修改入参，同输入必同输出（可重放、可单测）。
 * 只读 `PlayerView`（不含他家暗手），从结构上杜绝「AI 偷看」。
 *
 * **隔离规则的唯一例外**：文件末尾的 `aiDecideAction(state, seat)` 吃整个 `MahjongState`。
 * 原因是它必须现算 `legalActions(state, seat)` 才能保证「返回的动作一定合法」，而
 * `legalActions` 的签名就是吃完整状态；它内部**先**用 `toPlayerView` 投影，再交给上面这些
 * 只吃 `PlayerView` 的决策函数。除此之外任何函数都不许接收 `MahjongState`。
 */

import type { AiLevel, Seat } from '../core/types';
import { legalActions } from './engine';
import { isTenpai, shanten, winningTiles } from './hu';
import { TILE_KINDS, rankOf, suitOf } from './tiles';
import type { ClaimKind, MahjongAction, MahjongState, Meld, PlayerView } from './types';

/** 结构价值权重：刻子 > 顺子 > 对子 > 两面搭 > 坎张 > 孤张（0）。 */
const W_TRIPLET = 9;
const W_SEQUENCE = 8;
const W_PAIR = 4;
const W_ADJACENT = 3;
const W_GAP = 2;

/** 直杠相对碰的额外收益（多收 2×B + 多摸一张）折算成的结构分。 */
const W_GANG_BONUS = 6;

/** 缺门牌的「想打出」分数：远低于任何正常牌，保证必打。 */
export const MISSING_TILE_SCORE = -10000;

/** 两张牌是否同一花色（只判花色，不判是否相邻 —— 故不叫 Adjacent）。 */
function sameSuit(a: number, b: number): boolean {
  return suitOf(a) === suitOf(b);
}

/** 该牌的同花色邻牌张数（-2..+2 范围内），用于 easy 档「孤张优先打」。 */
function neighborCount(counts: readonly number[], tile: number): number {
  let total = 0;
  for (const delta of [-2, -1, 1, 2]) {
    const other = tile + delta;
    if (other < 0 || other >= TILE_KINDS || !sameSuit(tile, other)) {
      continue;
    }
    total += counts[other] ?? 0;
  }
  return total;
}

/** 手牌里的对子数量。 */
function pairCount(counts: readonly number[]): number {
  let pairs = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (counts[tile] >= 2) {
      pairs += 1;
    }
  }
  return pairs;
}

/**
 * 结构价值：把暗手拆成「刻子 / 顺子 / 对子 / 搭子」后的加权和（启发式向听近似）。
 *
 * @param counts 暗手点数数组（不会被修改）
 * @param meldCount 副露组数（副露本身已定型，只影响剩余面子数）
 */
export function structureValue(counts: readonly number[], meldCount: number): number {
  const work = counts.slice();
  let value = 0;

  // ① 刻子
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    while (work[tile] >= 3) {
      work[tile] -= 3;
      value += W_TRIPLET;
    }
  }

  // ② 顺子（同花色、起点 1..7）
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    while (
      work[tile] > 0 &&
      rankOf(tile) <= 7 &&
      suitOf(tile) === suitOf(tile + 2) &&
      work[tile + 1] > 0 &&
      work[tile + 2] > 0
    ) {
      work[tile] -= 1;
      work[tile + 1] -= 1;
      work[tile + 2] -= 1;
      value += W_SEQUENCE;
    }
  }

  // ③ 对子
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    while (work[tile] >= 2) {
      work[tile] -= 2;
      value += W_PAIR;
    }
  }

  // ④ 两面/边张搭子
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] === 0) {
      continue;
    }
    if (tile + 1 < TILE_KINDS && suitOf(tile + 1) === suitOf(tile) && work[tile + 1] > 0) {
      work[tile] -= 1;
      work[tile + 1] -= 1;
      value += W_ADJACENT;
    }
  }

  // ⑤ 坎张搭子（隔一张）
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] === 0) {
      continue;
    }
    if (
      tile + 2 < TILE_KINDS &&
      suitOf(tile + 2) === suitOf(tile) &&
      rankOf(tile) <= 7 &&
      work[tile + 2] > 0
    ) {
      work[tile] -= 1;
      work[tile + 2] -= 1;
      value += W_GAP;
    }
  }

  // 副露越多，剩余手牌能形成的结构越少，做一次轻微归一，避免「碰得越多分数越低」的误判
  return value + meldCount * W_TRIPLET;
}

/**
 * 进张数（听牌时=剩余胡张数，未听时=能提升结构价值的牌张数）。
 *
 * @param counts 暗手
 * @param meldCount 副露组数
 */
export function ukeire(counts: readonly number[], meldCount: number): number {
  if (isTenpai(counts, meldCount)) {
    let total = 0;
    for (const tile of winningTiles(counts, meldCount)) {
      total += Math.max(0, 4 - counts[tile]);
    }
    return total;
  }

  const base = structureValue(counts, meldCount);
  const work = counts.slice();
  let total = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] >= 4) {
      continue;
    }
    work[tile] += 1;
    if (structureValue(work, meldCount) > base) {
      total += 4 - work[tile];
    }
    work[tile] -= 1;
  }
  return total;
}

/**
 * 定缺：取花色张数最少的一门，并列时取花色下标最小（万 > 条 > 筒 的稳定次序）。
 *
 * @param counts 起手暗手
 */
export function decideMissing(counts: readonly number[]): number {
  const sums = [0, 0, 0];
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    sums[suitOf(tile)] += counts[tile] ?? 0;
  }
  let best = 0;
  for (const suit of [1, 2]) {
    if (sums[suit] < sums[best]) {
      best = suit;
    }
  }
  return best;
}

/** 某张牌在全场已出现的次数（记牌：自己暗手 + 牌河 + 自己副露按实际张数）。 */
export function seenCount(view: PlayerView, tile: number): number {
  let seen = view.counts[tile] ?? 0;
  for (const discard of view.river) {
    if (discard.tile === tile) {
      seen += 1;
    }
  }
  // 副露必须按**实际张数**累加：碰 = 3 张、杠 = 4 张。
  // 早先每个副露只记 1 张，导致 `dangerScore` 里「场上已现」被低估、危险度虚高。
  for (const meld of view.melds) {
    if (meld.tile === tile) {
      seen += meld.kind === 'peng' ? 3 : 4;
    }
  }
  return Math.min(4, seen);
}

/**
 * 危险度（0..1）：中张 + 场上没现过 + 对手副露多 ⇒ 更危险。hard 档用它做防守。
 *
 * @param view 玩家视角
 * @param tile 待评估的牌
 */
export function dangerScore(view: PlayerView, tile: number): number {
  const rank = rankOf(tile);
  const centrality = rank >= 4 && rank <= 6 ? 1 : rank === 3 || rank === 7 ? 0.6 : 0.3;
  const remaining = Math.max(0, 4 - seenCount(view, tile)) / 4;
  return centrality * remaining;
}

/**
 * 打某张牌的「意愿分」：**越低越该打**。
 *
 * 分值 = 打出这张牌造成的结构价值损失（缺门牌恒为 `MISSING_TILE_SCORE`）。
 *
 * @param view 玩家视角
 * @param tile 待评估的牌（必须在手里）
 * @param level AI 档位
 */
export function scoreDiscard(view: PlayerView, tile: number, level: AiLevel): number {
  const missing = view.missing;
  if (missing !== null && suitOf(tile) === missing) {
    return MISSING_TILE_SCORE; // 缺门牌必须优先打完
  }

  const counts = view.counts;
  const meldCount = view.melds.length;

  if (level === 'easy') {
    // 新手：只看邻牌，孤张先打（不看整体牌型、不记牌）
    return -neighborCount(counts, tile) - (counts[tile] >= 2 ? 2 : 0);
  }

  const before = structureValue(counts, meldCount);
  counts[tile] -= 1;
  const after = structureValue(counts, meldCount);
  counts[tile] += 1;

  let score = before - after; // 损失越大越不该打

  if (level === 'hard') {
    // 防守倾向：危险的牌（中张、场上少见）稍微抬高分数，倾向先打安全牌
    score += dangerScore(view, tile) * 0.8;
  }
  return score;
}

/**
 * 出牌决策：取意愿分最低者；同分取牌 id 最小（保证确定性）。
 *
 * @param view 玩家视角
 * @param level AI 档位
 */
export function decideDiscard(view: PlayerView, level: AiLevel): number {
  let bestTile = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if ((view.counts[tile] ?? 0) <= 0) {
      continue;
    }
    const score = scoreDiscard(view, tile, level);
    if (score < bestScore || (score === bestScore && tile < bestTile)) {
      bestScore = score;
      bestTile = tile;
    }
  }
  if (bestTile >= 0) {
    return bestTile;
  }
  // 兜底：手牌为空不应该发生，返回 0 让上层用「非法动作」路径兜住
  return 0;
}

/**
 * 申报决策：能胡必胡；其余按档位判断碰/杠是否划算。
 *
 * @param view 玩家视角
 * @param kinds 可选申报种类（来自 `legalActions`）
 * @param level AI 档位
 */
export function decideClaim(view: PlayerView, kinds: readonly ClaimKind[], level: AiLevel): ClaimKind {
  if (kinds.includes('hu')) {
    return 'hu';
  }
  if (level === 'easy') {
    return 'pass';
  }

  const meldCount = view.melds.length;
  const before = structureValue(view.counts, meldCount);
  const tile = firstClaimTile(view, kinds);

  if (kinds.includes('gangMing') && tile !== null) {
    // 直杠：手上 3 张全出去 + 多收 2×B + 多摸一张；够划算就升格（碰的效果已含在其中）
    const gangScore = estimateMeldValue(view, tile, meldCount, true);
    if (gangScore >= before - 1) {
      return 'gangMing';
    }
  }

  if (kinds.includes('peng') && tile !== null) {
    const pengScore = estimateMeldValue(view, tile, meldCount, false);
    const keepPair = pairCount(view.counts) >= 2;
    // 手里对子充裕 → 碰出去不心疼；否则要求结构不掉
    if (keepPair || pengScore >= before) {
      return 'peng';
    }
  }

  return 'pass';
}

/** 找出本次申报针对的牌（响应窗口里唯一确定，从 view.claim 读）。 */
function firstClaimTile(view: PlayerView, _kinds: readonly ClaimKind[]): number | null {
  return view.claim ? view.claim.tile : null;
}

/**
 * 估算碰/杠之后的结构价值（不修改 view）。
 *
 * @param view 玩家视角
 * @param tile 申报针对的牌（来自响应窗口）
 * @param meldCount 当前副露组数
 * @param isGang `true` = 直杠（手上出 3 张 + `W_GANG_BONUS`）；`false` = 碰（手上出 2 张）
 */
function estimateMeldValue(
  view: PlayerView,
  tile: number,
  meldCount: number,
  isGang: boolean,
): number {
  const work = view.counts.slice();
  work[tile] = Math.max(0, work[tile] - (isGang ? 3 : 2));
  return structureValue(work, meldCount + 1) + (isGang ? W_GANG_BONUS : 0);
}

/**
 * 一手（可能是「持牌张数」，比听牌张数多 1 张）手牌的向听数：多出来的牌逐个试弃，取最优。
 *
 * @param counts 暗手
 * @param meldCount 副露组数
 */
export function bestShanten(counts: readonly number[], meldCount: number): number {
  const tenpaiSize = (4 - meldCount) * 3 + 1;
  let total = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    total += counts[tile] ?? 0;
  }
  if (total <= tenpaiSize) {
    return shanten(counts, meldCount);
  }

  const work = counts.slice();
  let best = shanten(work, meldCount);
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if (work[tile] === 0) {
      continue;
    }
    work[tile] -= 1;
    best = Math.min(best, shanten(work, meldCount));
    work[tile] += 1;
  }
  return best;
}

/**
 * 杠的决策（暗杠 / 补杠）。
 *
 * | 档位 | 策略 |
 * |---|---|
 * | easy | **能杠就杠**（新手鲁莽，不做牌力评估 —— 这是三档差异的一部分） |
 * | normal / hard | 比「杠前 vs 杠后」的**向听数**：变差就不杠，持平或更好就杠 |
 *
 * 向听比对的两个关键细节：
 * - **暗杠**：4 张变成 1 组副露，杠后暗手是听牌张数形状，`meldCount` 要 `+1`；
 * - **补杠**：碰升格为杠，副露组数不变，`meldCount` 保持不变。
 * 两者写反会让向听数的张数校验永远不成立（AI 就再也不杠，或者乱杠）。
 *
 * @param view 玩家视角
 * @param tiles 可杠的牌
 * @param level AI 档位
 */
export function decideGang(view: PlayerView, tiles: readonly number[], level: AiLevel): number | null {
  if (tiles.length === 0) {
    return null;
  }
  if (level === 'easy') {
    return tiles[0]; // 新手：能杠就杠
  }

  const meldCount = view.melds.length;
  const before = bestShanten(view.counts, meldCount);

  for (const tile of tiles) {
    const work = view.counts.slice();
    const isConcealed = work[tile] >= 4;
    work[tile] -= isConcealed ? 4 : 1;
    const after = shanten(work, isConcealed ? meldCount + 1 : meldCount);
    if (after > before) {
      continue; // 杠完牌力变差（向听退步/听牌丢失）→ 不杠
    }
    return tile;
  }
  return null;
}

/**
 * 状态 → 玩家视角（唯一投影入口，UI 与 AI 共用；不含他家暗手）。
 *
 * @param state 完整状态
 * @param seat 视角座位
 */
export function toPlayerView(state: MahjongState, seat: Seat): PlayerView {
  const claim = state.robGang ?? state.claim;
  return {
    seat,
    phase: state.phase,
    counts: state.counts[seat].slice(),
    melds: state.melds[seat].map((meld: Meld) => ({ ...meld })),
    river: state.river.map((discard) => ({ ...discard })),
    missing: state.missing[seat],
    wallCount: state.wall.length,
    turn: state.turn,
    huFlags: state.huFlags.slice(),
    winOrder: state.winOrder.slice(),
    claim: claim
      ? {
          tile: claim.tile,
          from: claim.from,
          eligible: claim.eligible.slice(),
          received: { ...claim.received },
        }
      : null,
    canAct: legalActions(state, seat).length > 0,
  };
}

/**
 * AI 的「一步」：给定状态与该行动的座位，返回一个**保证合法**的动作。
 *
 * 供 `useAiDriver`（T05）与自动对局测试复用；无合法动作时返回 `null`。
 *
 * ⚠️ 本函数吃整个 `MahjongState`（隔离规则的**唯一例外**，见文件头）：它需要现算
 * `legalActions(state, seat)` 才能保证返回值一定合法；随后立刻投影成 `PlayerView`
 * 再交给决策函数，绝不在决策里直接读他家暗手。
 *
 * @param state 完整状态
 * @param seat 座位
 */
export function aiDecideAction(state: MahjongState, seat: Seat): MahjongAction | null {
  const actions = legalActions(state, seat);
  if (actions.length === 0) {
    return null;
  }
  const level = state.config.aiLevel;
  const view = toPlayerView(state, seat);

  // ① 定缺
  if (actions.some((action) => action.type === 'CHOOSE_MISSING')) {
    return { type: 'CHOOSE_MISSING', seat, suit: decideMissing(view.counts) };
  }

  // ② 杠（暗杠 / 补杠）
  const gangTiles = actions
    .filter((action): action is Extract<MahjongAction, { type: 'GANG' }> => action.type === 'GANG')
    .map((action) => action.tile);
  const gangTile = decideGang(view, gangTiles, level);
  if (gangTile !== null) {
    return { type: 'GANG', seat, tile: gangTile };
  }

  // ③ 出牌
  if (actions.some((action) => action.type === 'DISCARD')) {
    return { type: 'DISCARD', seat, tile: decideDiscard(view, level) };
  }

  // ④ 申报
  const claimKinds = actions
    .filter((action): action is Extract<MahjongAction, { type: 'CLAIM' }> => action.type === 'CLAIM')
    .map((action) => action.kind);
  if (claimKinds.length > 0) {
    return { type: 'CLAIM', seat, kind: decideClaim(view, claimKinds, level) };
  }

  return actions[0];
}

/**
 * 决定「现在该谁动」（自动对局/驱动器用）：定缺阶段取第一个未定缺者，
 * 其余阶段取响应窗口里的下一个未申报者或当前回合者。
 *
 * @param state 完整状态
 */
export function nextActor(state: MahjongState): Seat | null {
  if (state.phase === 'DeclaringMissing') {
    for (let seat = 0; seat < 4; seat += 1) {
      if (state.missing[seat] === null) {
        return seat as Seat;
      }
    }
    return null;
  }
  const window = state.robGang ?? state.claim;
  if (window) {
    for (const seat of window.eligible) {
      if (!window.received[seat]) {
        return seat;
      }
    }
    return null;
  }
  if (state.phase === 'Discard') {
    return state.turn;
  }
  return null;
}
