/**
 * 番型判定（ARCHITECTURE §15.2 v1.2，权威）。
 *
 * 模型：**主番取 MAX + 加番累加 + 血战序位**，然后 `2^(番-1)`、**5 番封顶 → 16 倍**。
 * ```
 * rawFan   = F_main + F_bonus + (k - 1)
 * totalFan = MIN(fanCap=5, rawFan)
 * mult     = 2^(totalFan - 1)      // 1 / 2 / 4 / 8 / 16
 * ```
 * 11 个番种 = 8 主番 + 4 加番（自摸 / 杠上开花 / 海底捞月 / 抢杠）里，
 * 主番实际参与 MAX 的是 8 个名字、加番 4 个名字。
 *
 * ★ 硬约束：`2 ** (n-1)` **只准出现在 `fanToMultiplier` 里**，别处再写一次就是 bug 入口。
 *
 * 本文件零 DOM、零随机、纯函数。
 */

import { TILE_KINDS, suitOf } from './tiles';
import type { Counts } from './tiles';
import { sevenPairs } from './hu';
import type { Meld } from './types';

/** 番数封顶（5 番 → 16 倍）。 */
export const FAN_CAP = 5;

/** 计分模型：指数（默认，D-1 裁决）或线性（仅对照/应急）。 */
export type ScoringModel = 'exponential' | 'linear';

/** 主番名（取 MAX）。 */
export type MainFanName =
  | '平胡'
  | '碰碰胡'
  | '七对'
  | '清一色'
  | '清对'
  | '龙七对'
  | '天胡'
  | '地胡';

/** 加番名（累加）。 */
export type BonusFanName = '自摸' | '杠上开花' | '海底捞月' | '抢杠';

/** 结算条目里的番项名（含血战序位伪番种）。 */
export type FanItemName = MainFanName | BonusFanName | '血战序位';

/** 番值表（v1.2 §15.2.1，一个数都不许改）。 */
export const FAN_VALUES: Readonly<Record<MainFanName | BonusFanName, number>> = {
  平胡: 1,
  碰碰胡: 2,
  七对: 2,
  清一色: 2,
  清对: 4,
  龙七对: 4,
  天胡: 4,
  地胡: 4,
  自摸: 1,
  杠上开花: 1,
  海底捞月: 1,
  抢杠: 1,
};

/** 番种一句话说明（结算页/「关于」页复用，UI 不许再硬编码文案）。 */
export const FAN_DESC: Readonly<Record<MainFanName | BonusFanName, string>> = {
  平胡: '标准四面子一将，无其他主番时的保底番。',
  碰碰胡: '四组面子全为刻子或杠。',
  七对: '七组对子（不允许副露）。',
  清一色: '全部牌为同一花色。',
  清对: '清一色 + 碰碰胡，覆盖二者不再叠加。',
  龙七对: '七对中含一组四张相同，覆盖七对不再叠加。',
  天胡: '庄家起手 14 张即胡，独占主番。',
  地胡: '闲家首次摸牌即胡，独占主番。',
  自摸: '自己摸到的牌成胡。',
  杠上开花: '杠后补牌即胡。',
  海底捞月: '摸到牌墙最后一张成胡。',
  抢杠: '他人补杠时胡该牌。',
};

/** 番型明细项。 */
export interface FanItem {
  name: FanItemName;
  fan: number;
  kind: 'main' | 'bonus' | 'blood';
}

/** 番型计算结果（T02.5 要求的 10 个字段，一个都不能少）。 */
export interface FanResult {
  /** 逐条明细：加番在前、主番在后、最后血战序位。 */
  items: FanItem[];
  /** F_main。 */
  mainFan: number;
  mainName: MainFanName;
  /** 被覆盖掉的主番（展示用：「清对（含清一色、碰碰胡）」）。 */
  covered?: MainFanName[];
  /** F_bonus。 */
  bonusFan: number;
  /** F_blood = k - 1。 */
  bloodFan: number;
  /** 封顶前总番。 */
  rawFan: number;
  /** 封顶后总番（`min(fanCap, rawFan)`）。 */
  totalFan: number;
  /** 倍数：指数模型 `2^(totalFan-1)`；线性模型等于 `rawFan`。 */
  multiplier: number;
  /** 分数 = `multiplier × B`（由 score 层填；mergeFan 阶段为 0）。 */
  score: number;
}

/** 胡牌上下文（番型判定的唯一输入，可脱离状态单测）。 */
export interface HuContext {
  /** 暗手点数数组（含待胡的那张）。 */
  counts: Counts;
  /** 该玩家的副露。 */
  melds: Meld[];
  /** 自摸。 */
  isSelfDraw: boolean;
  /** 天胡（庄家起手胡）。 */
  isHeavenly: boolean;
  /** 地胡（闲家首摸胡）。 */
  isEarthly: boolean;
  /** 杠后补摸成胡。 */
  drewFromGang: boolean;
  /** 摸到牌墙最后一张。 */
  isLastTile: boolean;
  /** 抢杠胡。 */
  isRobGang: boolean;
}

/** 主番判定结果。 */
export interface MainFanResult {
  name: MainFanName;
  fan: number;
  covered?: MainFanName[];
}

/**
 * 四组面子是否全为刻子/杠（碰碰胡判定）。
 *
 * 副露一定是刻子型（碰/杠），所以只需检查暗手能否拆成「刻子 + 一对将」。
 *
 * @param counts 暗手点数数组
 * @param melds 副露（此处不参与判定，只为签名对齐）
 */
export function allTriplets(counts: readonly number[], melds: readonly Meld[]): boolean {
  if (melds.some((meld) => meld.kind !== 'peng' && meld.kind !== 'gangMing' && meld.kind !== 'gangAn' && meld.kind !== 'gangBu')) {
    return false;
  }
  let pairs = 0;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    const count = counts[tile] ?? 0;
    if (count === 0) {
      continue;
    }
    const remainder = count % 3;
    if (remainder === 2) {
      pairs += 1;
    } else if (remainder !== 0) {
      return false;
    }
  }
  return pairs === 1;
}

/** 是否清一色（暗手 + 副露全部同花色）。 */
export function isFlush(counts: readonly number[], melds: readonly Meld[]): boolean {
  let suit = -1;
  for (let tile = 0; tile < TILE_KINDS; tile += 1) {
    if ((counts[tile] ?? 0) === 0) {
      continue;
    }
    const current = suitOf(tile);
    if (suit === -1) {
      suit = current;
    } else if (suit !== current) {
      return false;
    }
  }
  for (const meld of melds) {
    const current = suitOf(meld.tile);
    if (suit === -1) {
      suit = current;
    } else if (suit !== current) {
      return false;
    }
  }
  return suit !== -1;
}

/**
 * 主番取 MAX（天地胡独占、清对/龙七对是覆盖项）。
 *
 * @param ctx 胡牌上下文
 */
export function calcMainFan(ctx: HuContext): MainFanResult {
  if (ctx.isHeavenly) {
    return { name: '天胡', fan: FAN_VALUES.天胡 };
  }
  if (ctx.isEarthly) {
    return { name: '地胡', fan: FAN_VALUES.地胡 };
  }

  const sp = sevenPairs(ctx.counts, ctx.melds.length);
  const peng = allTriplets(ctx.counts, ctx.melds);
  const flush = isFlush(ctx.counts, ctx.melds);

  const candidates: MainFanResult[] = [];
  if (sp.seven && sp.dragon) {
    candidates.push({ name: '龙七对', fan: FAN_VALUES.龙七对, covered: ['七对'] });
  } else if (sp.seven) {
    candidates.push({ name: '七对', fan: FAN_VALUES.七对 });
  }
  if (flush && peng && !sp.seven) {
    candidates.push({ name: '清对', fan: FAN_VALUES.清对, covered: ['清一色', '碰碰胡'] });
  }
  if (peng && !sp.seven) {
    candidates.push({ name: '碰碰胡', fan: FAN_VALUES.碰碰胡 });
  }
  if (flush) {
    candidates.push({ name: '清一色', fan: FAN_VALUES.清一色 });
  }
  candidates.push({ name: '平胡', fan: FAN_VALUES.平胡 });

  return candidates.reduce((best, item) => (item.fan > best.fan ? item : best));
}

/** 加番累加（自摸 / 杠上开花 / 海底捞月 / 抢杠，各 1 番）。 */
export function calcBonusFan(ctx: HuContext): FanItem[] {
  const out: FanItem[] = [];
  if (ctx.isSelfDraw) {
    out.push({ name: '自摸', fan: FAN_VALUES.自摸, kind: 'bonus' });
  }
  if (ctx.drewFromGang) {
    out.push({ name: '杠上开花', fan: FAN_VALUES.杠上开花, kind: 'bonus' });
  }
  if (ctx.isLastTile) {
    out.push({ name: '海底捞月', fan: FAN_VALUES.海底捞月, kind: 'bonus' });
  }
  if (ctx.isRobGang) {
    out.push({ name: '抢杠', fan: FAN_VALUES.抢杠, kind: 'bonus' });
  }
  return out;
}

/**
 * 番 → 倍（★ D-1 核心，全仓库唯一一处 2 的幂）。
 *
 * @param totalFan 番数（内部保底 1 番，指数模型下封顶 `cap`）
 * @param model 计分模型
 * @param cap 番数封顶，默认 5 → 16 倍
 */
export function fanToMultiplier(
  totalFan: number,
  model: ScoringModel = 'exponential',
  cap: number = FAN_CAP,
): number {
  const fan = Math.max(1, Math.floor(totalFan) || 0);
  if (model === 'linear') {
    return fan;
  }
  return 2 ** (Math.min(cap, fan) - 1);
}

/**
 * 汇总主番 + 加番 + 序位，得到完整 `FanResult`（`score` 仍为 0，由 score 层乘底分）。
 *
 * @param main 主番结果
 * @param bonus 加番明细
 * @param k 胡牌序位（1..3）
 * @param model 计分模型
 * @param cap 番数封顶
 */
export function mergeFan(
  main: MainFanResult,
  bonus: readonly FanItem[],
  k: number,
  model: ScoringModel = 'exponential',
  cap: number = FAN_CAP,
): FanResult {
  const bonusFan = bonus.reduce((sum, item) => sum + item.fan, 0);
  const bloodFan = Math.max(0, k - 1);
  const rawFan = main.fan + bonusFan + bloodFan;
  const totalFan = model === 'linear' ? Math.max(1, rawFan) : Math.min(cap, Math.max(1, rawFan));
  const multiplier = fanToMultiplier(totalFan, model, cap);

  const items: FanItem[] = [
    ...bonus,
    { name: main.name, fan: main.fan, kind: 'main' },
    ...(bloodFan > 0
      ? [{ name: '血战序位' as FanItemName, fan: bloodFan, kind: 'blood' as const }]
      : []),
  ];

  return {
    items,
    mainFan: main.fan,
    mainName: main.name,
    covered: main.covered,
    bonusFan,
    bloodFan,
    rawFan,
    totalFan,
    multiplier,
    score: 0,
  };
}

/**
 * 一站式番型计算（引擎最常用入口）。
 *
 * @param ctx 胡牌上下文
 * @param k 胡牌序位
 * @param model 计分模型
 * @param cap 番数封顶
 */
export function calcFan(
  ctx: HuContext,
  k: number,
  model: ScoringModel = 'exponential',
  cap: number = FAN_CAP,
): FanResult {
  return mergeFan(calcMainFan(ctx), calcBonusFan(ctx), k, model, cap);
}

/** 空上下文工厂（测试/引擎构造用，字段全给默认值）。 */
export function createHuContext(overrides: Partial<HuContext> & { counts: Counts }): HuContext {
  return {
    melds: [],
    isSelfDraw: false,
    isHeavenly: false,
    isEarthly: false,
    drewFromGang: false,
    isLastTile: false,
    isRobGang: false,
    ...overrides,
  };
}

/** 副露牌 id 列表（缺门判定/AI 复用）。 */
export function meldTiles(melds: readonly Meld[]): number[] {
  return melds.map((meld) => meld.tile);
}
