import { isAiLevel, isSpeed } from '../core/types';
import type { AiLevel, Speed } from '../core/types';
import {
  DOUDIZHU_DEFAULT,
  MAHJONG_DEFAULT,
  normalizeDoudizhuConfig,
  normalizeMahjongConfig,
} from '../game/config';
import type { DoudizhuConfig, MahjongConfig } from '../game/config';

/**
 * 存档数据模型（ARCHITECTURE §7.3 / §9.3 / §15.6）。
 *
 * 硬约束：
 * - 单 key：`localStorage['shuma_save_v1']`，只允许 `saveStore.ts` 触达 localStorage。
 * - 任何字段缺失/类型不符都只回退该字段，**绝不抛异常**（PRD 3.3.5）。
 * - `settings` 里含两玩法的配置开关（§15.6：全部持久化到 settings）。
 */

/** 存档结构版本，用于未来迁移。 */
export const SAVE_VERSION = 1;

/** 麻将统计。 */
export interface MahjongStat {
  /** 已完成局数。 */
  rounds: number;
  /** 胡牌局数（胜率 = wins / rounds）。 */
  wins: number;
  /** 历史最高总番数。 */
  maxFan: number;
}

/** 斗地主统计。 */
export interface DdStat {
  /** 已完成局数。 */
  rounds: number;
  /** 获胜局数（含农民阵营胜）。 */
  wins: number;
  /** 历史最高倍数。 */
  maxMultiplier: number;
}

/** 设置项。 */
export interface Settings {
  /** 音效开关。 */
  sound: boolean;
  /** 震动开关。 */
  vibrate: boolean;
  /** 牌速。 */
  speed: Speed;
  /** 全局 AI 档位（两玩法默认值）。 */
  aiLevel: AiLevel;
  /** 麻将配置开关（C1–C6）。 */
  mahjong: MahjongConfig;
  /** 斗地主配置开关（C1–C7）。 */
  doudizhu: DoudizhuConfig;
}

/** 完整存档。 */
export interface SaveData {
  version: number;
  coins: number;
  mahjong: MahjongStat;
  doudizhu: DdStat;
  settings: Settings;
}

/**
 * 麻将单局结果摘要（存档层只需要这两个量，不依赖 `mahjong/types.ts`，
 * 避免 core → mahjong 的反向依赖）。T05 的 `useSave` 从 `RoundResult` 投影出来即可。
 */
export interface MahjongRoundSummary {
  /** 真人是否胡牌。 */
  won: boolean;
  /** 本局总番（用于统计最高番）。 */
  fan: number;
  /** 真人本局金币变化。 */
  delta: number;
}

/** 斗地主单局结果摘要。 */
export interface DdRoundSummary {
  /** 真人所在阵营是否获胜。 */
  won: boolean;
  /** 本局倍数（用于统计最高倍数）。 */
  multiplier: number;
  /** 真人本局金币变化。 */
  delta: number;
}

/** 生成一份全新的默认设置（每次返回独立对象，可安全修改）。 */
export function createDefaultSettings(): Settings {
  return {
    sound: true,
    vibrate: true,
    speed: 'normal',
    aiLevel: 'normal',
    mahjong: normalizeMahjongConfig(MAHJONG_DEFAULT),
    doudizhu: normalizeDoudizhuConfig(DOUDIZHU_DEFAULT),
  };
}

/** 生成一份全新的默认存档（每次返回独立对象）。 */
export function createDefaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    coins: 0,
    mahjong: { rounds: 0, wins: 0, maxFan: 0 },
    doudizhu: { rounds: 0, wins: 0, maxMultiplier: 0 },
    settings: createDefaultSettings(),
  };
}

/**
 * 默认存档常量。
 *
 * ⚠️ 只读使用；需要可变副本请调用 `createDefaultSave()`。
 */
export const DEFAULT_SAVE: SaveData = createDefaultSave();

/**
 * 把任意未知输入归一化成合法存档。
 *
 * 覆盖四种脏数据：非对象（`"garbage"` / `[]` / `null`）、空对象 `{}`、
 * 部分字段缺失、字段类型或枚举非法。任何一种都只做局部回退。
 *
 * @param raw 从 localStorage 解析出来的任意值
 */
export function normalizeSave(raw: unknown): SaveData {
  const fallback = createDefaultSave();
  const source = asRecord(raw);
  if (!source) {
    return fallback;
  }

  const mahjong = asRecord(source.mahjong);
  const doudizhu = asRecord(source.doudizhu);
  const settings = asRecord(source.settings);

  return {
    version: pickInt(source, 'version', fallback.version, 0, Number.MAX_SAFE_INTEGER),
    coins: pickInt(source, 'coins', fallback.coins, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    mahjong: {
      rounds: pickInt(mahjong, 'rounds', 0, 0, Number.MAX_SAFE_INTEGER),
      wins: pickInt(mahjong, 'wins', 0, 0, Number.MAX_SAFE_INTEGER),
      maxFan: pickInt(mahjong, 'maxFan', 0, 0, Number.MAX_SAFE_INTEGER),
    },
    doudizhu: {
      rounds: pickInt(doudizhu, 'rounds', 0, 0, Number.MAX_SAFE_INTEGER),
      wins: pickInt(doudizhu, 'wins', 0, 0, Number.MAX_SAFE_INTEGER),
      maxMultiplier: pickInt(doudizhu, 'maxMultiplier', 0, 0, Number.MAX_SAFE_INTEGER),
    },
    settings: {
      sound: pickBool(settings, 'sound', fallback.settings.sound),
      vibrate: pickBool(settings, 'vibrate', fallback.settings.vibrate),
      speed: pickSpeed(settings, 'speed', fallback.settings.speed),
      aiLevel: pickAiLevel(settings, 'aiLevel', fallback.settings.aiLevel),
      mahjong: normalizeMahjongConfig(settings ? settings.mahjong : undefined),
      doudizhu: normalizeDoudizhuConfig(settings ? settings.doudizhu : undefined),
    },
  };
}

/** 统计清零（保留 settings 与 version）。 */
export function zeroStats(data: SaveData): SaveData {
  return {
    version: data.version,
    coins: 0,
    mahjong: { rounds: 0, wins: 0, maxFan: 0 },
    doudizhu: { rounds: 0, wins: 0, maxMultiplier: 0 },
    settings: {
      ...data.settings,
      mahjong: { ...data.settings.mahjong },
      doudizhu: { ...data.settings.doudizhu },
    },
  };
}

/** 深拷贝存档（避免 UI 拿到引用后原地改）。 */
export function cloneSave(data: SaveData): SaveData {
  return {
    version: data.version,
    coins: data.coins,
    mahjong: { ...data.mahjong },
    doudizhu: { ...data.doudizhu },
    settings: {
      ...data.settings,
      mahjong: { ...data.settings.mahjong },
      doudizhu: { ...data.settings.doudizhu },
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function pickInt(
  source: Record<string, unknown> | null,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = source ? source[key] : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const truncated = Math.trunc(value);
  if (truncated < min) {
    return min;
  }
  if (truncated > max) {
    return max;
  }
  return truncated;
}

function pickBool(
  source: Record<string, unknown> | null,
  key: string,
  fallback: boolean,
): boolean {
  const value = source ? source[key] : undefined;
  return typeof value === 'boolean' ? value : fallback;
}

function pickSpeed(
  source: Record<string, unknown> | null,
  key: string,
  fallback: Speed,
): Speed {
  const value = source ? source[key] : undefined;
  return isSpeed(value) ? value : fallback;
}

function pickAiLevel(
  source: Record<string, unknown> | null,
  key: string,
  fallback: AiLevel,
): AiLevel {
  const value = source ? source[key] : undefined;
  return isAiLevel(value) ? value : fallback;
}
