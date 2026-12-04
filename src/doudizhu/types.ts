/**
 * 斗地主类型与状态定义（T04.1 / T04.6）。
 *
 * 口径约定（team-lead 明确纠正过，别照抄 TASKS 里的笔误）：
 * - **农民一律称「甲 / 乙」，`B` 只表示底分。**
 * - `Pattern` 形状固定 `{ type, compareKey, size, length? }`：`size` = 总张数，
 *   `length` = 连牌节数，**非连型不设 `length`**（不是 `length: 1`）。
 * - 比较键是**最大 rank**。
 * - `delta` 是 **3 元组**（斗地主只有三家），不要写死 4。
 *
 * ⚠️ 斗地主座位用 `DdSeat = 0|1|2`（不是 core 的 `Seat = 0..3`）：
 * 三家数组是定长 3 元组，用 `Seat` 索引会触发「元组没有下标 3」的类型错误。
 *
 * 本文件零 DOM、零随机、零 React。
 */

import type { DoudizhuConfig } from '../game/config';
import type { GameEventBase } from '../core/types';

/** 斗地主座位：只有三家。 */
export type DdSeat = 0 | 1 | 2;

/** 三家座位列表。 */
export const DD_ALL_SEATS: readonly DdSeat[] = [0, 1, 2];

/** 斗地主座位数。 */
export const DD_SEAT_COUNT = 3;

/** 14 种牌型（枚举名与 ARCHITECTURE §15.3.1 一致）。 */
export type PatternType =
  | 'SINGLE'
  | 'PAIR'
  | 'TRIPLE'
  | 'TRIPLE_ONE'
  | 'TRIPLE_PAIR'
  | 'STRAIGHT'
  | 'DOUBLE_STRAIGHT'
  | 'PLANE'
  | 'PLANE_SINGLE'
  | 'PLANE_PAIR'
  | 'FOUR_TWO_SINGLE'
  | 'FOUR_TWO_PAIR'
  | 'BOMB'
  | 'ROCKET';

/**
 * 牌型。
 *
 * - `size`：整手总张数（所有牌型都有）
 * - `length`：连牌节数，**只有** STRAIGHT / DOUBLE_STRAIGHT / PLANE / PLANE_SINGLE / PLANE_PAIR 才有
 * - `compareKey`：比较键，连型取**最大** rank
 */
export interface Pattern {
  type: PatternType;
  compareKey: number;
  size: number;
  length?: number;
}

/** 牌型中文名（结算/提示文案复用，UI 不硬编码）。 */
export const PATTERN_LABEL: Readonly<Record<PatternType, string>> = {
  SINGLE: '单张',
  PAIR: '对子',
  TRIPLE: '三张',
  TRIPLE_ONE: '三带一',
  TRIPLE_PAIR: '三带二',
  STRAIGHT: '顺子',
  DOUBLE_STRAIGHT: '连对',
  PLANE: '飞机',
  PLANE_SINGLE: '飞机带单翅',
  PLANE_PAIR: '飞机带对翅',
  FOUR_TWO_SINGLE: '四带二',
  FOUR_TWO_PAIR: '四带两对',
  BOMB: '炸弹',
  ROCKET: '王炸',
};

/** 阶段（GDD §2.1 指定名）。 */
export type DdPhase =
  | 'Idle'
  | 'Dealing'
  | 'Bidding'
  | 'RevealBottom'
  | 'Doubling'
  | 'Playing'
  | 'Settle'
  | 'RoundOver';

/** 阶段中文名（信息条用）。 */
export const DD_PHASE_LABEL: Readonly<Record<DdPhase, string>> = {
  Idle: '待开局',
  Dealing: '发牌',
  Bidding: '叫分',
  RevealBottom: '亮底牌',
  Doubling: '加倍',
  Playing: '出牌',
  Settle: '结算',
  RoundOver: '本局结束',
};

/** 加倍选项：不加倍 / 加倍 / 超级加倍。 */
export type DoubleChoice = 1 | 2 | 4;

/** 三家可选的加倍档位。 */
export const DOUBLE_CHOICES: readonly DoubleChoice[] = [1, 2, 4];

/**
 * 加倍阶段超时兜底（毫秒）。
 *
 * **固定常量，不进配置表**：真人 10 秒不选 → 视为不加倍（`mult = 1`）。
 * 没有这条兜底，真人局会永久停在 `Doubling`（AI 早就选完了，界面却等一个不存在的输入）。
 */
export const DOUBLE_TIMEOUT_MS = 10000;

/** 加倍阶段状态。 */
export interface DoublingState {
  /** 决策顺序：地主先，然后农民按座序。 */
  order: DdSeat[];
  /** 已收到的选择：**只记录、不公开**。 */
  received: Partial<Record<DdSeat, DoubleChoice>>;
  /** 是否已统一揭示（结算时置 true，UI 才允许显示 AI 的选择）。 */
  revealed: boolean;
}

/** 一次出牌记录。 */
export interface PlayRecord {
  seat: DdSeat;
  pattern: Pattern;
  cards: number[];
}

/** 春天类型（互斥）。 */
export type SpringType = 'none' | 'spring' | 'antiSpring';

/** 春天中文名。 */
export const SPRING_LABEL: Readonly<Record<SpringType, string>> = {
  none: '无',
  spring: '春天',
  antiSpring: '反春天',
};

/** 叫分阶段状态。 */
export interface BiddingState {
  /** 轮到谁叫分。 */
  turn: DdSeat;
  /** 当前最高分（0 表示还没人叫）。 */
  highest: 0 | 1 | 2 | 3;
  /** 当前最高分的座位。 */
  highestSeat: DdSeat | null;
  /** 本次叫分已表态的人数（0..3）。 */
  acted: number;
  /** 本次发牌的起始叫分座位。 */
  firstSeat: DdSeat;
}

/** 结算条目（UI 只读这里，不硬编码倍数/文案）。 */
export interface DdSettleItem {
  label: string;
  value: number;
  delta: number;
}

/** 斗地主状态。 */
export interface DdState {
  phase: DdPhase;
  rev: number;
  /** 步数护栏（防死循环）。 */
  stepCount: number;
  rngState: number;
  config: DoudizhuConfig;
  /** 三家手牌（升序）。 */
  hands: number[][];
  /** 三张底牌。 */
  bottom: number[];
  /** 底牌是否已亮（地主确定后为 true）。 */
  bottomRevealed: boolean;
  landlord: DdSeat | null;
  /** 定约分（1..3）；未定地主时为 0。 */
  callScore: 0 | 1 | 2 | 3;
  bidding: BiddingState;
  /** 连续「全员不叫」的次数（达到 maxRedeal 时强制首位叫 1 分）。 */
  redealCount: number;
  doubling: DoublingState;
  turn: DdSeat;
  /** 出牌模式：自由出牌 / 跟牌。 */
  leadMode: 'LEAD' | 'FOLLOW';
  lastPlay: PlayRecord | null;
  /** 最近一次出牌者（`lastPlay` 被清空后仍然记得该谁自由出牌）。 */
  lastPlaySeat: DdSeat | null;
  /** 连续过牌数（到 2 清空 `lastPlay`）。 */
  passCount: number;
  /** 各家出牌手数（春天/反春天判定输入）。 */
  playCounts: [number, number, number];
  /** 炸弹数（不含王炸）。 */
  bombCount: number;
  /** 王炸数（两张王 = **一个** rocket，只算 1 次）。 */
  rocketCount: number;
  springType: SpringType;
  /** 本局三家 delta（**3 元组**）。 */
  roundDelta: [number, number, number];
  /** 本局结算明细。 */
  settleItems: DdSettleItem[];
  /** 胜者座位。 */
  winnerSeat: DdSeat | null;
  /** 本局序号（从 1 开始）。 */
  matchRound: number;
  /** 历史各局 delta。 */
  matchScores: number[][];
}

/** 斗地主动作。 */
export type DdAction =
  | { type: 'START_MATCH'; seed: number; config?: DoudizhuConfig }
  | { type: 'BID'; seat: DdSeat; score: 0 | 1 | 2 | 3 }
  | { type: 'REVEAL_BOTTOM'; seat: DdSeat }
  | { type: 'DOUBLE'; seat: DdSeat; choice: DoubleChoice }
  | { type: 'DOUBLE_TIMEOUT'; seat?: DdSeat }
  | { type: 'PLAY'; seat: DdSeat; cards: number[] }
  | { type: 'PASS'; seat: DdSeat }
  | { type: 'SETTLE_DONE'; seat?: DdSeat }
  | { type: 'NEXT_ROUND' }
  | { type: 'BACK_TO_IDLE' };

/** 斗地主事件。 */
export type DdEvent =
  | (GameEventBase & { type: 'dealt'; firstSeat: DdSeat })
  | (GameEventBase & { type: 'bid'; seat: DdSeat; score: 0 | 1 | 2 | 3 })
  | (GameEventBase & { type: 'landlordDecided'; seat: DdSeat; callScore: 1 | 2 | 3 })
  | (GameEventBase & { type: 'bottomRevealed'; seat: DdSeat; bottom: number[] })
  | (GameEventBase & { type: 'doubleReceived'; seat: DdSeat })
  | (GameEventBase & { type: 'doublingRevealed'; mult: [number, number, number] })
  | (GameEventBase & { type: 'played'; seat: DdSeat; pattern: PatternType; cards: number[] })
  | (GameEventBase & { type: 'passed'; seat: DdSeat })
  | (GameEventBase & {
      type: 'roundSettled';
      landlord: DdSeat;
      landlordWin: boolean;
      delta: [number, number, number];
      mult: [number, number, number];
    })
  | (GameEventBase & { type: 'rejected'; reason: string });

/** 座位中文名（斗地主 3 家）。 */
export const DD_SEAT_NAME: Readonly<Record<DdSeat, string>> = {
  0: '我',
  1: '右家',
  2: '左家',
};

/** 座位名（带兜底，避免越界 index 变成 undefined）。 */
export function seatLabel(seat: DdSeat): string {
  return DD_SEAT_NAME[seat] ?? `座位${seat}`;
}

/** 座位前进（3 人局，+1 = 右手下一家）。 */
export function nextSeat(seat: DdSeat): DdSeat {
  return ((seat + 1) % DD_SEAT_COUNT) as DdSeat;
}

/** 座位后退（3 人局，-1 = 左手上一家）。 */
export function prevSeat(seat: DdSeat): DdSeat {
  return ((seat + DD_SEAT_COUNT - 1) % DD_SEAT_COUNT) as DdSeat;
}

/** 两家农民座位（按座序）。 */
export function farmersOf(landlord: DdSeat): DdSeat[] {
  return DD_ALL_SEATS.filter((seat) => seat !== landlord);
}

/** 某座位是否为农民。 */
export function isFarmer(landlord: DdSeat | null, seat: DdSeat): boolean {
  return landlord !== null && seat !== landlord;
}

/** 步数护栏：单局超过这个 reduce 次数必然有死循环。 */
export const MAX_STEPS_PER_ROUND = 2000;

/** 建初始状态（`Idle`，未发牌）。 */
export function createDdState(config: DoudizhuConfig): DdState {
  return {
    phase: 'Idle',
    rev: 0,
    stepCount: 0,
    rngState: 1,
    config: { ...config },
    hands: [[], [], []],
    bottom: [],
    bottomRevealed: false,
    landlord: null,
    callScore: 0,
    bidding: { turn: 0, highest: 0, highestSeat: null, acted: 0, firstSeat: 0 },
    redealCount: 0,
    doubling: { order: [0, 1, 2], received: {}, revealed: false },
    turn: 0,
    leadMode: 'LEAD',
    lastPlay: null,
    lastPlaySeat: null,
    passCount: 0,
    playCounts: [0, 0, 0],
    bombCount: 0,
    rocketCount: 0,
    springType: 'none',
    roundDelta: [0, 0, 0],
    settleItems: [],
    winnerSeat: null,
    matchRound: 0,
    matchScores: [],
  };
}

/** 玩家视角（不含他家暗手；加倍未揭示时不含他家倍率）。 */
export interface DdTableView {
  seat: DdSeat;
  phase: DdPhase;
  /** 自己的手牌。 */
  hand: number[];
  /** 三家余牌数。 */
  handCounts: [number, number, number];
  landlord: DdSeat | null;
  callScore: 0 | 1 | 2 | 3;
  /** 底牌（`bottomRevealed` 之前为空数组）。 */
  bottom: number[];
  bottomRevealed: boolean;
  turn: DdSeat;
  leadMode: 'LEAD' | 'FOLLOW';
  lastPlay: PlayRecord | null;
  playCounts: [number, number, number];
  doubling: {
    /** 我自己的选择（未选为 null）。 */
    myChoice: DoubleChoice | null;
    revealed: boolean;
    /** 他家选择：**未揭示时恒为 null**（UI 拿不到就不会泄漏）。 */
    others: Partial<Record<DdSeat, DoubleChoice>> | null;
  };
  roundDelta: [number, number, number];
  settleItems: DdSettleItem[];
  winnerSeat: DdSeat | null;
  springType: SpringType;
  rev: number;
  canAct: boolean;
}
