/**
 * 麻将牌编码与工具（ARCHITECTURE §2.1，全仓库唯一口径）。
 *
 * 编码：**0–26 稠密索引**，不使用 `suit*10+rank` 的稀疏编码。
 * ```
 * 0–8   一万 … 九万   （suit 0）
 * 9–17  一条 … 九条   （suit 1）
 * 18–26 一筒 … 九筒   （suit 2）
 * ```
 * 好处：`counts[27]` 可直接当点数数组用（胡牌判定/听牌枚举的核心结构），
 * `suitOf/rankOf` 两个算术函数补回语义。
 *
 * 本文件零 DOM、零 React、零随机（随机在 `core/rng.ts`）。
 */

/** 牌型种类数（万/条/筒 各 9 种）。 */
export const TILE_KINDS = 27;

/** 每种牌的张数。 */
export const TILES_PER_KIND = 4;

/** 整副牌张数（108）。 */
export const WALL_SIZE = TILE_KINDS * TILES_PER_KIND;

/** 花色：0=万 1=条 2=筒。 */
export const SUIT_WAN = 0;
export const SUIT_TIAO = 1;
export const SUIT_TONG = 2;

/** 花色值列表（遍历/校验用）。 */
export const SUITS: readonly number[] = [SUIT_WAN, SUIT_TIAO, SUIT_TONG];

/** 花色单字（牌面展示：萬/條/筒）。 */
export const SUIT_CHAR: readonly string[] = ['萬', '條', '筒'];

/** 花色简称（日志/调试）。 */
export const SUIT_NAME: readonly string[] = ['万', '条', '筒'];

/** 中文数字 1–9。 */
export const RANK_CN: readonly string[] = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 每位玩家的暗手点数数组：长度 27，每项 0..4。 */
export type Counts = number[];

/** 花色（tile / 9 向下取整）。 */
export function suitOf(tile: number): number {
  return Math.floor(tile / 9);
}

/** 点数（1..9）。 */
export function rankOf(tile: number): number {
  return (tile % 9) + 1;
}

/**
 * 花色 + 点数 → 牌 id。
 *
 * @param suit 0/1/2
 * @param rank 1..9
 */
export function tileOf(suit: number, rank: number): number {
  return suit * 9 + (rank - 1);
}

/** 是否合法牌 id。 */
export function isValidTile(tile: number): boolean {
  return Number.isInteger(tile) && tile >= 0 && tile < TILE_KINDS;
}

/** 是否幺九牌（点数 1 或 9）。 */
export function isTerminal(tile: number): boolean {
  const rank = rankOf(tile);
  return rank === 1 || rank === 9;
}

/** 该花色在 counts 中的下标区间 [start, end]。 */
export function suitRange(suit: number): { start: number; end: number } {
  if (suit < SUIT_WAN || suit > SUIT_TONG) {
    return { start: 0, end: -1 }; // 空区间
  }
  const start = suit * 9;
  return { start, end: start + 8 };
}

/** 新建一个全 0 的 counts。 */
export function emptyCounts(): Counts {
  return new Array<number>(TILE_KINDS).fill(0);
}

/** 牌 id 数组 → counts（非法牌 id 会被忽略并计数到 -1 之外，不做静默容错）。 */
export function countsFromTiles(tiles: readonly number[]): Counts {
  const counts = emptyCounts();
  for (const tile of tiles) {
    if (!isValidTile(tile)) {
      throw new RangeError(`非法牌 id：${tile}`);
    }
    counts[tile] += 1;
  }
  return counts;
}

/** `countsOf` 是 `countsFromTiles` 的别名（命名对齐 GDD 用语）。 */
export function countsOf(tiles: readonly number[]): Counts {
  return countsFromTiles(tiles);
}

/** counts → 升序牌 id 数组。 */
export function tilesFromCounts(counts: readonly number[]): number[] {
  const out: number[] = [];
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    const count = counts[tile] ?? 0;
    for (let i = 0; i < count; i += 1) {
      out.push(tile);
    }
  }
  return out;
}

/** counts 总张数。 */
export function countTotal(counts: readonly number[]): number {
  let total = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    total += counts[tile] ?? 0;
  }
  return total;
}

/**
 * 手牌是否还含某花色的牌（缺门判定用）。
 *
 * @param counts 点数数组
 * @param suit 花色；`null` 表示未定缺，直接返回 false
 */
export function hasSuit(counts: readonly number[], suit: number | null): boolean {
  if (suit === null) {
    return false;
  }
  const { start, end } = suitRange(suit);
  for (let tile = start; tile <= end; tile += 1) {
    if ((counts[tile] ?? 0) > 0) {
      return true;
    }
  }
  return false;
}

/**
 * 牌面文字：`label(0)==='一萬'`、`label(17)==='九條'`、`label(26)==='九筒'`。
 *
 * @param tile 0..26
 */
export function label(tile: number): string {
  if (!isValidTile(tile)) {
    return '??';
  }
  return `${RANK_CN[rankOf(tile) - 1]}${SUIT_CHAR[suitOf(tile)]}`;
}

/** 牌 id 数组 → 可读字符串（`一萬二萬三萬五條五條`），用于测试失败信息与日志。 */
export function describeTiles(tiles: readonly number[]): string {
  return tiles.map(label).join('');
}

/** counts → 可读字符串（按花色分组）。 */
export function describeCounts(counts: readonly number[]): string {
  return describeTiles(tilesFromCounts(counts));
}

const SUIT_LETTER: Readonly<Record<string, number>> = { m: SUIT_WAN, s: SUIT_TIAO, p: SUIT_TONG };

/**
 * 解析测试/调试用的紧凑写法：`'123m 456s 77p'` → 牌 id 数组。
 *
 * 约定与 `TASKS.md §9` 一致：`m`=万 `s`=条 `p`=筒，`1111m` 表示四张一万。
 * 仅用于测试与日志，**不得**出现在引擎逻辑里。
 *
 * @param spec 形如 `'123m 456m 789m 234s 55s'`
 */
export function parseTiles(spec: string): number[] {
  const out: number[] = [];
  const chunks = spec.trim().split(/\s+/).filter((chunk) => chunk.length > 0);
  for (const chunk of chunks) {
    const letter = chunk[chunk.length - 1]?.toLowerCase() ?? '';
    const suit = SUIT_LETTER[letter];
    if (suit === undefined) {
      throw new SyntaxError(`无法解析的牌型片段：${chunk}（末位必须是 m/s/p）`);
    }
    for (let i = 0; i < chunk.length - 1; i += 1) {
      const digit = Number(chunk[i]);
      if (!Number.isInteger(digit) || digit < 1 || digit > 9) {
        throw new SyntaxError(`无法解析的牌数字：${chunk[i]}（在 ${chunk} 中）`);
      }
      out.push(tileOf(suit, digit));
    }
  }
  return out.sort((a, b) => a - b);
}

/** 解析后直接得到 counts（测试最常用的组合）。 */
export function parseCounts(spec: string): Counts {
  return countsFromTiles(parseTiles(spec));
}
