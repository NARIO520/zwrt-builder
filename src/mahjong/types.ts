/**
 * 麻将数据模型（ARCHITECTURE §5 类图 + §15.2 v1.2 字段增补）。
 *
 * 硬约束：本文件零 DOM、零 React、零 localStorage、零 Date.now、零 Math.random。
 * 类型之外只保留「状态工厂」，避免 T02/T03 各自造状态导致字段漂移。
 */

import type { GameEventBase, Seat } from '../core/types';
import type { MahjongConfig } from '../game/config';
import { SUIT_TIAO, SUIT_TONG, SUIT_WAN, emptyCounts } from './tiles';
import type { Counts } from './tiles';

/** 副露种类：碰 / 直杠（明杠，他家打出）/ 暗杠（自摸四张）/ 补杠（碰后补第四张）。 */
export type MeldKind = 'peng' | 'gangMing' | 'gangAn' | 'gangBu';

/** 是否杠（三种杠）。 */
export function isGangKind(kind: MeldKind): boolean {
  return kind === 'gangMing' || kind === 'gangAn' || kind === 'gangBu';
}

/** 一组副露。 */
export interface Meld {
  kind: MeldKind;
  /** 牌 id（杠/碰的是同一牌型）。 */
  tile: number;
  /** 来源座位；暗杠为 `null`。 */
  from: Seat | null;
}

/** 牌河中的一张弃牌。 */
export interface Discard {
  seat: Seat;
  tile: number;
  /** 是否杠后打出的牌（v1.2 无「杠上炮」番，仅用于日志/事件）。 */
  afterGang: boolean;
}

/** 响应申报种类。 */
export type ClaimKind = 'hu' | 'gangMing' | 'peng' | 'pass';

/** 一家对弃牌的申报。 */
export interface Claim {
  seat: Seat;
  kind: ClaimKind;
}

/** 响应窗口（碰/杠/胡 的收集期）。 */
export interface ClaimWindow {
  tile: number;
  /** 打牌者。 */
  from: Seat;
  /** 有资格申报的座位（已按规则预筛）。 */
  eligible: Seat[];
  /** 已收到的申报，键为座位。 */
  received: Partial<Record<Seat, Claim>>;
}

/** 麻将阶段（v1.2 = GDD §2.1 指定名，见 ARCHITECTURE §15.2.8）。 */
export type MahjongPhase =
  | 'Idle'
  | 'Dealing'
  | 'DeclaringMissing'
  | 'Draw'
  | 'Discard'
  | 'ClaimWindow'
  | 'KongSupplement'
  | 'Settle'
  | 'CheckRemainAlive'
  | 'NextTurn'
  | 'FlowEnd'
  | 'RoundOver'
  /** 8 局打满，整场结束（T03.4）。 */
  | 'MatchSettled';

/** 麻将动作。 */
export type MahjongAction =
  | { type: 'START_MATCH'; seed: number; config?: MahjongConfig }
  | { type: 'START_ROUND' }
  | { type: 'CHOOSE_MISSING'; seat: Seat; suit: number }
  | { type: 'DISCARD'; seat: Seat; tile: number }
  /** 暗杠（手里四张）或补杠（碰 + 第四张）。 */
  | { type: 'GANG'; seat: Seat; tile: number }
  | { type: 'CLAIM'; seat: Seat; kind: ClaimKind }
  | { type: 'CLAIM_TIMEOUT' }
  | { type: 'NEXT_ROUND' }
  | { type: 'BACK_TO_IDLE' };

/** 胡牌事件里携带的番型摘要（不直接引用 FanResult，避免 types ↔ fan 循环）。 */
export interface HuEventSummary {
  names: string[];
  totalFan: number;
  multiplier: number;
  score: number;
}

/** 麻将事件（ARCHITECTURE §9.2）。 */
export type MahjongEvent =
  | (GameEventBase & { type: 'dealt'; dealer: Seat })
  | (GameEventBase & { type: 'missingChosen'; seat: Seat; suit: number })
  | (GameEventBase & { type: 'drawn'; seat: Seat; tile: number | null; fromTail: boolean })
  | (GameEventBase & { type: 'discarded'; seat: Seat; tile: number; afterGang: boolean })
  | (GameEventBase & { type: 'peng'; seat: Seat; tile: number; from: Seat })
  | (GameEventBase & {
      type: 'gang';
      seat: Seat;
      kind: MeldKind;
      tile: number;
      from: Seat | null;
      delta: number[];
    })
  | (GameEventBase & {
      type: 'hu';
      seat: Seat;
      from: Seat | null;
      tile: number;
      fan: HuEventSummary;
      delta: number[];
      /** 该事件落账后的胡牌顺序（一炮多响时逐条上报，便于验证序位不漂移）。 */
      winOrder?: Seat[];
    })
  | (GameEventBase & { type: 'drawGame'; reason: DrawReason; delta: number[] })
  | (GameEventBase & {
      type: 'settled';
      reason: 'allHu' | 'lastStanding' | 'draw';
      roundDelta: number[];
      matchScores: number[][];
    })
  | (GameEventBase & { type: 'rejected'; reason: string });

/** 流局原因。 */
export type DrawReason = 'wallEmpty';

/** 单局是否已定缺完成。 */
export function allMissingChosen(missing: readonly (number | null)[]): boolean {
  return missing.every((suit) => suit === SUIT_WAN || suit === SUIT_TIAO || suit === SUIT_TONG);
}

/** 麻将完整状态。 */
export interface MahjongState {
  /** 每次 reduce +1（`useAiDriver` 的 effect 依赖它）。 */
  rev: number;
  phase: MahjongPhase;
  /** 种子随机状态，reducer 内唯一随机来源。 */
  rngState: number;
  /** 牌墙：**末尾 = 下一张正常摸牌**（`pop()`）；杠后补摸从头部 `shift()`。 */
  wall: number[];
  /** 四家暗手点数数组（不含副露）。 */
  counts: Counts[];
  /** 四家副露。 */
  melds: Meld[][];
  /** 四家缺门（0/1/2），未定为 `null`。 */
  missing: (number | null)[];
  /** 牌河（按打出顺序）。 */
  river: Discard[];
  /** 当前该谁行动。 */
  turn: Seat;
  /** 当前响应窗口。 */
  claim: ClaimWindow | null;
  /** 抢杠窗口（补杠前），非空表示正在等抢杠申报。 */
  robGang: ClaimWindow | null;
  /** 四家是否已胡（冻结）。 */
  huFlags: boolean[];
  /** 胡牌顺序（`k = winOrder.length + 1`）。 */
  winOrder: Seat[];
  /** 最近一次杠的座位（杠上花判定）。 */
  lastGangSeat: Seat | null;
  /** 待处理的杠牌（补杠/抢杠用）。 */
  pendingGangTile: number | null;
  /** 本局四家分数变化。 */
  roundDelta: number[];
  /** 8 局总分表（每局一行）。 */
  matchScores: number[][];
  /** 当前局号（从 1 开始）。 */
  matchRound: number;
  /** 庄家。 */
  dealer: Seat;
  /** 步数护栏。 */
  stepCount: number;
  /** 全局摸牌次数（统计用）。 */
  drawCount: number;
  /** 每家摸牌次数（地胡判定：闲家首次摸牌成胡）。 */
  drawCounts: number[];
  config: MahjongConfig;
}

/** 玩家视角（AI 与 UI 共用的只读投影，杜绝拿到他家暗手）。 */
export interface PlayerView {
  seat: Seat;
  phase: MahjongPhase;
  /** 自己暗手。 */
  counts: Counts;
  melds: Meld[];
  river: Discard[];
  missing: number | null;
  wallCount: number;
  turn: Seat;
  huFlags: boolean[];
  winOrder: Seat[];
  claim: ClaimWindow | null;
  /** 自己此刻是否有合法动作。 */
  canAct: boolean;
}

/** 未胡座位（自摸的付款方来源）。 */
export function activeSeats(huFlags: readonly boolean[]): Seat[] {
  const out: Seat[] = [];
  for (let seat = 0; seat < huFlags.length; seat += 1) {
    if (!huFlags[seat]) {
      out.push(seat as Seat);
    }
  }
  return out;
}

/** 四家 counts 初始化。 */
export function emptyCounts4(): Counts[] {
  return [emptyCounts(), emptyCounts(), emptyCounts(), emptyCounts()];
}

/** 本局庄家默认 0。 */
export const DEFAULT_DEALER: Seat = 0;

/** 一局的最大步数（护栏，防死循环）。 */
export const MAX_STEPS_PER_ROUND = 2000;

/**
 * 状态工厂：构造一局开始前的干净状态（发牌由 `deal.ts` 填入）。
 *
 * @param config 麻将配置
 * @param dealer 庄家
 */
export function createMahjongState(config: MahjongConfig, dealer: Seat = DEFAULT_DEALER): MahjongState {
  return {
    rev: 0,
    phase: 'Idle',
    rngState: 1,
    wall: [],
    counts: emptyCounts4(),
    melds: [[], [], [], []],
    missing: [null, null, null, null],
    river: [],
    turn: dealer,
    claim: null,
    robGang: null,
    huFlags: [false, false, false, false],
    winOrder: [],
    lastGangSeat: null,
    pendingGangTile: null,
    roundDelta: [0, 0, 0, 0],
    matchScores: [],
    matchRound: 0,
    dealer,
    stepCount: 0,
    drawCount: 0,
    drawCounts: [0, 0, 0, 0],
    config,
  };
}

/** 四家之和（零和不变式断言用）。 */
export function sumArray(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}
