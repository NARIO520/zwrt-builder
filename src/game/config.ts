import type { AiLevel } from '../core/types';

/**
 * 玩法配置开关（ARCHITECTURE §15.6，GDD §7.1）。
 *
 * 字段名、默认值必须与文档逐字一致；全部持久化到 `shuma_save_v1.settings`。
 * 本文件由 T01 创建（而不是 T05），因为 T02/T03/T04 的引擎都要读它。
 */

/** 底分档位：只允许 1 / 2 / 5（GDD §7.1 C1）。 */
export type BaseScore = 1 | 2 | 5;

/** 计分模型：指数（默认，D-1 裁决）或线性（仅对照/应急）。 */
export type ScoringModel = 'exponential' | 'linear';

/** 允许的底分档位列表（设置面板遍历 / 校验共用）。 */
export const BASE_SCORES: readonly BaseScore[] = [1, 2, 5];

/** 响应窗口超时默认值（GDD §2.4.3：3000ms，与牌速无关）。 */
export const DEFAULT_CLAIM_TIMEOUT_MS = 3000;

/** 叫分全过重发上限默认值（GDD A-F3：第 3 次当场强制叫 1 分）。 */
export const DEFAULT_MAX_REDEAL = 3;

/** 番数封顶默认值（5 番 → 16 倍，D-1）。 */
export const DEFAULT_FAN_CAP = 5;

/** 斗地主倍数封顶默认值（D-11：配对相乘，封顶 64）。 */
export const DEFAULT_CAP_MULTIPLIER = 64;

/** 麻将配置（C1–C1c + C2–C6 + AI 档位）。 */
export interface MahjongConfig {
  /** C1 底分 B。 */
  baseScore: BaseScore;
  /** C1b 计分模型（默认 exponential；linear 仅对照/应急）。 */
  scoringModel: ScoringModel;
  /** C1c 番数封顶（默认 5 → 16 倍；linear 模型下忽略）。 */
  fanCap: number;
  /** C2 刮风下雨（杠分收付）。 */
  enableKongScore: boolean;
  /** C3 查大叫 / 查花猪（流局罚）。 */
  enableDrawPenalty: boolean;
  /** C4 幸存奖励。 */
  enableSurviveBonus: boolean;
  /** C5 补杠付费（false → 补杠仍补牌但不付分）。 */
  enableAddedKongPay: boolean;
  /** C6 响应窗口超时（毫秒）。 */
  claimTimeoutMs: number;
  /** AI 难度。 */
  aiLevel: AiLevel;
}

/** 斗地主配置（C1–C7 + AI 档位）。 */
export interface DoudizhuConfig {
  /** C1 底分 B。 */
  baseScore: BaseScore;
  /** C2 加倍 / 超级加倍。 */
  enableDoubling: boolean;
  /** C3 春天 / 反春天。 */
  enableSpring: boolean;
  /** C4 AI 难度。 */
  aiLevel: AiLevel;
  /** C5 提示。 */
  enableHint: boolean;
  /** C6 高风险二次确认（默认关）。 */
  confirmHighRisk: boolean;
  /** C7 叫分全过重发上限。 */
  maxRedeal: number;
  /** 倍数封顶；`null` = 不封顶（GDD E-S5，默认）。 */
  capMultiplier: number | null;
}

/** 麻将默认配置（G10 c9）。 */
export const MAHJONG_DEFAULT: Readonly<MahjongConfig> = {
  baseScore: 1,
  scoringModel: 'exponential',
  fanCap: DEFAULT_FAN_CAP,
  enableKongScore: true,
  enableDrawPenalty: true,
  enableSurviveBonus: true,
  enableAddedKongPay: true,
  claimTimeoutMs: DEFAULT_CLAIM_TIMEOUT_MS,
  aiLevel: 'normal',
};

/** 斗地主默认配置（G10 c10；capMultiplier 默认 64，见 D-11）。 */
export const DOUDIZHU_DEFAULT: Readonly<DoudizhuConfig> = {
  baseScore: 1,
  enableDoubling: true,
  enableSpring: true,
  aiLevel: 'normal',
  enableHint: true,
  confirmHighRisk: false,
  maxRedeal: DEFAULT_MAX_REDEAL,
  capMultiplier: DEFAULT_CAP_MULTIPLIER,
};

/** 底分校验：非法值（含 3、0、'2'）一律回退 1（G10 c11）。 */
export function normalizeBaseScore(value: unknown): BaseScore {
  if (value === 1 || value === 2 || value === 5) {
    return value;
  }
  return 1;
}

/** 计分模型校验：只接受 'exponential' | 'linear'。 */
export function normalizeScoringModel(value: unknown): ScoringModel {
  return value === 'linear' ? 'linear' : 'exponential';
}

/** 麻将配置归一化：任一字段非法只回退该字段，其余保留。 */
export function normalizeMahjongConfig(raw: unknown): MahjongConfig {
  const source = asRecord(raw);
  return {
    baseScore: normalizeBaseScore(source ? source.baseScore : undefined),
    scoringModel: normalizeScoringModel(source ? source.scoringModel : undefined),
    fanCap: pickPositiveInt(source, 'fanCap', MAHJONG_DEFAULT.fanCap),
    enableKongScore: pickBool(source, 'enableKongScore', MAHJONG_DEFAULT.enableKongScore),
    enableDrawPenalty: pickBool(source, 'enableDrawPenalty', MAHJONG_DEFAULT.enableDrawPenalty),
    enableSurviveBonus: pickBool(source, 'enableSurviveBonus', MAHJONG_DEFAULT.enableSurviveBonus),
    enableAddedKongPay: pickBool(source, 'enableAddedKongPay', MAHJONG_DEFAULT.enableAddedKongPay),
    claimTimeoutMs: pickPositiveInt(
      source,
      'claimTimeoutMs',
      MAHJONG_DEFAULT.claimTimeoutMs,
    ),
    aiLevel: pickAiLevel(source, 'aiLevel', MAHJONG_DEFAULT.aiLevel),
  };
}

/** 斗地主配置归一化。 */
export function normalizeDoudizhuConfig(raw: unknown): DoudizhuConfig {
  const source = asRecord(raw);
  return {
    baseScore: normalizeBaseScore(source ? source.baseScore : undefined),
    enableDoubling: pickBool(source, 'enableDoubling', DOUDIZHU_DEFAULT.enableDoubling),
    enableSpring: pickBool(source, 'enableSpring', DOUDIZHU_DEFAULT.enableSpring),
    aiLevel: pickAiLevel(source, 'aiLevel', DOUDIZHU_DEFAULT.aiLevel),
    enableHint: pickBool(source, 'enableHint', DOUDIZHU_DEFAULT.enableHint),
    confirmHighRisk: pickBool(source, 'confirmHighRisk', DOUDIZHU_DEFAULT.confirmHighRisk),
    maxRedeal: pickPositiveInt(source, 'maxRedeal', DOUDIZHU_DEFAULT.maxRedeal),
    capMultiplier: pickPositiveIntOrNull(source, 'capMultiplier', DOUDIZHU_DEFAULT.capMultiplier),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function pickBool(
  source: Record<string, unknown> | null,
  key: string,
  fallback: boolean,
): boolean {
  const value = source ? source[key] : undefined;
  return typeof value === 'boolean' ? value : fallback;
}

function pickPositiveInt(
  source: Record<string, unknown> | null,
  key: string,
  fallback: number,
): number {
  const value = source ? source[key] : undefined;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return fallback;
}

function pickPositiveIntOrNull(
  source: Record<string, unknown> | null,
  key: string,
  fallback: number | null,
): number | null {
  const value = source ? source[key] : undefined;
  if (value === null) {
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return fallback;
}

function pickAiLevel(
  source: Record<string, unknown> | null,
  key: string,
  fallback: AiLevel,
): AiLevel {
  const value = source ? source[key] : undefined;
  return value === 'easy' || value === 'normal' || value === 'hard' ? value : fallback;
}
