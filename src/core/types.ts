/**
 * 全仓库通用的基础类型与常量。
 *
 * 约定（ARCHITECTURE §9.5）：`src/core` 零 DOM、零 React、零 window 引用，
 * 因此本文件只允许出现纯 TS 声明。
 */

/** 座位。麻将用 0–3，斗地主用 0–2（0 = 真人/底部，按 +1 逆时针轮转）。 */
export type Seat = 0 | 1 | 2 | 3;

/** AI 难度档位。 */
export type AiLevel = 'easy' | 'normal' | 'hard';

/** 牌速档位。 */
export type Speed = 'slow' | 'normal' | 'fast';

/** 三档牌速对应的 AI 思考延迟（毫秒）。唯一来源，UI 与 driver 都从这里取。 */
export const SPEED_DELAY: Readonly<Record<Speed, number>> = {
  slow: 1200,
  normal: 700,
  fast: 350,
};

/** 牌速档位的完整列表（设置面板遍历 / 存档校验用）。 */
export const SPEEDS: readonly Speed[] = ['slow', 'normal', 'fast'];

/** AI 档位的完整列表（设置面板遍历 / 存档校验用）。 */
export const AI_LEVELS: readonly AiLevel[] = ['easy', 'normal', 'hard'];

/** 各玩法的座位数。 */
export const SEAT_COUNT = {
  mahjong: 4,
  doudizhu: 3,
} as const;

/** 中文展示名（设置面板、结算页复用，避免文案两处维护）。 */
export const SPEED_LABEL: Readonly<Record<Speed, string>> = {
  slow: '慢',
  normal: '正常',
  fast: '快',
};

export const AI_LEVEL_LABEL: Readonly<Record<AiLevel, string>> = {
  easy: '初级',
  normal: '中级',
  hard: '高级',
};

/** 座位中文名（麻将 4 家）。 */
export const MAHJONG_SEAT_NAME: Readonly<Record<Seat, string>> = {
  0: '我',
  1: '下家',
  2: '对家',
  3: '上家',
};

/**
 * 事件基类：所有玩法事件都带 `type` 与 `rev`。
 * `rev` = 产生该事件时的 `state.rev`，UI 侧据此去重（React 18 双调用）。
 */
export interface GameEventBase {
  readonly type: string;
  readonly rev: number;
}

/** 通用事件别名（具体玩法的联合类型在各自 types.ts 里 `extends GameEventBase`）。 */
export type GameEvent = GameEventBase;

/** `reject` 事件的统一形状：非法动作不抛异常，只回这个事件。 */
export interface RejectedEvent extends GameEventBase {
  readonly type: 'rejected';
  readonly reason: string;
}

/** reducer 的统一返回值：新状态 + 真实发生顺序的事件流。 */
export interface ReduceResult<S, E extends GameEventBase = GameEventBase> {
  readonly state: S;
  readonly events: E[];
}

/** 类型守卫：牌速。 */
export function isSpeed(value: unknown): value is Speed {
  return typeof value === 'string' && (SPEEDS as readonly string[]).includes(value);
}

/** 类型守卫：AI 档位。 */
export function isAiLevel(value: unknown): value is AiLevel {
  return typeof value === 'string' && (AI_LEVELS as readonly string[]).includes(value);
}

/**
 * 座位前进（默认 +1 = 逆时针下一家）。
 *
 * @param seat 当前座位
 * @param seatCount 该玩法的座位数（麻将 4 / 斗地主 3）
 * @param step 步长，可为负
 */
export function advanceSeat(seat: Seat, seatCount: number, step = 1): Seat {
  const mod = ((seat + step) % seatCount + seatCount) % seatCount;
  return mod as Seat;
}

/**
 * 逆时针距离（从 `from` 走到 `to` 需要经过几家，范围 0..seatCount-1）。
 * 用于「同级多家申报时，距打牌者近者优先」。
 */
export function seatDistance(from: Seat, to: Seat, seatCount: number): number {
  return ((to - from) % seatCount + seatCount) % seatCount;
}

/** 生成 [0, n) 的座位数组。 */
export function allSeats(seatCount: number): Seat[] {
  return Array.from({ length: seatCount }, (_, index) => index as Seat);
}
