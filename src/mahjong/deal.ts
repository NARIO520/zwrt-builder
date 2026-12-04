/**
 * 建墙与发牌（ARCHITECTURE §2.1 / §7.4）。
 *
 * 约定：
 * - 牌墙 108 张 = 27 种牌 × 4。
 * - `wall` 组织为「**末尾 = 下一张正常摸牌**」：正常摸用 `pop()`，杠后补摸用 `shift()`。
 * - 发牌 13×4 + 庄家 1 张 = 53 张，剩余 55 张。
 * - 全部走种子随机（`core/rng.ts`），同 seed 必然同牌局（可重放）。
 */

import { nextRandom, shuffleWithState, normalizeSeed } from '../core/rng';
import type { Seat } from '../core/types';
import { assertLegal } from '../core/assert';
import { TILE_KINDS, TILES_PER_KIND, WALL_SIZE, countsFromTiles } from './tiles';
import type { Counts } from './tiles';
import { DEFAULT_DEALER } from './types';

/** 每局发牌结果。 */
export interface DealResult {
  /** 四家手牌（升序牌 id；庄家 14 张，其余 13 张）。 */
  hands: number[][];
  /** 四家点数数组。 */
  counts: Counts[];
  /** 剩余牌墙（末尾为下一张正常摸牌）。 */
  wall: number[];
  /** 推进后的种子。 */
  rngState: number;
  dealer: Seat;
}

/** 建一副完整牌墙（27 × 4，升序，未洗）。 */
export function buildWall(): number[] {
  const wall: number[] = [];
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    for (let copy = 0; copy < TILES_PER_KIND; copy += 1) {
      wall.push(tile);
    }
  }
  return wall;
}

/**
 * 洗牌 + 发牌。
 *
 * @param seed 随机种子（任意数值，内部归一化为 uint32）
 * @param dealer 庄家座位，默认 0
 */
export function deal(seed: number, dealer: Seat = DEFAULT_DEALER): DealResult {
  const base = normalizeSeed(seed);
  const shuffled = shuffleWithState(buildWall(), base);
  const wall = shuffled.items;
  assertLegal(wall.length === WALL_SIZE, `牌墙应为 ${WALL_SIZE} 张，实际 ${wall.length}`);

  const hands: number[][] = [[], [], [], []];
  // 依次给四家各发 13 张（等价于常规抓牌，牌序不影响概率）。
  for (let round = 0; round < 13; round += 1) {
    for (let seat = 0; seat < 4; seat += 1) {
      const tile = wall.pop();
      assertLegal(tile !== undefined, '发牌时牌墙耗尽');
      hands[seat].push(tile);
    }
  }
  // 庄家摸第 14 张。
  const dealerTile = wall.pop();
  assertLegal(dealerTile !== undefined, '庄家起手摸牌时牌墙耗尽');
  hands[dealer].push(dealerTile);

  for (const hand of hands) {
    hand.sort((a, b) => a - b);
  }

  return {
    hands,
    counts: hands.map((hand) => countsFromTiles(hand)),
    wall,
    rngState: shuffled.state,
    dealer,
  };
}

/** 正常摸牌（从牌墙末尾取）。 */
export interface DrawResult {
  tile: number | null;
  wall: number[];
}

/**
 * 正常摸牌：从 `wall` 末尾弹出一张。
 *
 * @param wall 原牌墙（不会被修改）
 */
export function drawFromWall(wall: readonly number[]): DrawResult {
  if (wall.length === 0) {
    return { tile: null, wall: wall.slice() };
  }
  const next = wall.slice();
  const tile = next.pop();
  return { tile: tile === undefined ? null : tile, wall: next };
}

/**
 * 杠后补摸：从牌墙**头部**取一张（与正常摸牌方向相反，ARCHITECTURE §2.1 最终决策）。
 *
 * 命名对齐行为：从头部取 → `drawFromFront`。旧名 `drawFromTail` 与实现相反，
 * 调用方极易写反（T03 的杠后补摸就差点踩坑），故改名。
 *
 * @param wall 原牌墙（不会被修改）
 */
export function drawFromFront(wall: readonly number[]): DrawResult {
  if (wall.length === 0) {
    return { tile: null, wall: wall.slice() };
  }
  const next = wall.slice();
  const tile = next.shift();
  return { tile: tile === undefined ? null : tile, wall: next };
}

/** 掷骰/随机整数（保留给「定庄」等场景），纯函数。 */
export function rollDie(seed: number, faces: number): { value: number; state: number } {
  const step = nextRandom(seed);
  return { value: Math.floor(step.value * faces) + 1, state: step.state };
}
