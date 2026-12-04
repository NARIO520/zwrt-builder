import {
  cloneSave,
  createDefaultSave,
  normalizeSave,
  zeroStats,
} from './schema';
import type { DdRoundSummary, MahjongRoundSummary, SaveData } from './schema';

/**
 * 存档读写（ARCHITECTURE §7.3 / §9.3）。
 *
 * 硬约束：
 * - 全仓库**只有本文件**访问 localStorage（单 key `shuma_save_v1`）。
 * - 所有读写包 try/catch，失败一律静默回退，绝不向上抛（PRD 3.3.5）。
 * - `applyMahjong` / `applyDoudizhu` 负责金币累加与统计，UI 不自己算。
 *
 * 可测性：`load/save/clearStats` 都接受可选的 `StorageLike`，
 * node 环境（无 localStorage）下传入内存实现即可单测，生产环境用默认探测结果。
 */

/** 存档 key，唯一。 */
export const SAVE_KEY = 'shuma_save_v1';

/** 最小存储接口（与浏览器 `Storage` 结构兼容，便于单测注入）。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 探测全局 localStorage；不存在或不可用（隐私模式/被禁用）时返回 null。 */
export function detectStorage(): StorageLike | null {
  try {
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!candidate) {
      return null;
    }
    // 真机隐私模式下 setItem 可能直接抛错，这里做一次探针。
    const probeKey = '__shuma_probe__';
    candidate.setItem(probeKey, '1');
    candidate.removeItem(probeKey);
    return candidate;
  } catch {
    return null;
  }
}

/**
 * 读取存档。空、脏数据、部分字段缺失、storage 不可用 → 一律返回完整默认存档。
 *
 * @param store 可选存储实现（默认自动探测 localStorage）
 */
export function load(store: StorageLike | null = detectStorage()): SaveData {
  if (!store) {
    return createDefaultSave();
  }
  try {
    const raw = store.getItem(SAVE_KEY);
    if (raw === null) {
      return createDefaultSave();
    }
    return normalizeSave(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultSave();
  }
}

/**
 * 写入存档。
 *
 * @param data 要写入的完整存档
 * @param store 可选存储实现
 * @returns 是否写入成功（失败静默，不抛）
 */
export function save(data: SaveData, store: StorageLike | null = detectStorage()): boolean {
  if (!store) {
    return false;
  }
  try {
    store.setItem(SAVE_KEY, JSON.stringify(normalizeSave(data)));
    return true;
  } catch {
    return false;
  }
}

/**
 * 写入麻将单局结果：金币按 delta 累加，统计局数/胜场/最高番。
 *
 * @param summary 单局摘要（由 T05 从 `RoundResult` 投影）
 * @param store 可选存储实现
 */
export function applyMahjong(
  summary: MahjongRoundSummary,
  store: StorageLike | null = detectStorage(),
): SaveData {
  const current = load(store);
  const next = cloneSave(current);
  next.coins += safeInt(summary.delta);
  next.mahjong.rounds += 1;
  if (summary.won) {
    next.mahjong.wins += 1;
  }
  const fan = safeInt(summary.fan);
  if (fan > next.mahjong.maxFan) {
    next.mahjong.maxFan = fan;
  }
  save(next, store);
  return next;
}

/**
 * 写入斗地主单局结果。
 *
 * @param summary 单局摘要
 * @param store 可选存储实现
 */
export function applyDoudizhu(
  summary: DdRoundSummary,
  store: StorageLike | null = detectStorage(),
): SaveData {
  const current = load(store);
  const next = cloneSave(current);
  next.coins += safeInt(summary.delta);
  next.doudizhu.rounds += 1;
  if (summary.won) {
    next.doudizhu.wins += 1;
  }
  const multiplier = safeInt(summary.multiplier);
  if (multiplier > next.doudizhu.maxMultiplier) {
    next.doudizhu.maxMultiplier = multiplier;
  }
  save(next, store);
  return next;
}

/**
 * 清空战绩：金币与统计归零，**settings 保留**（PRD 3.3.5）。
 *
 * @param store 可选存储实现
 */
export function clearStats(store: StorageLike | null = detectStorage()): SaveData {
  const next = zeroStats(load(store));
  save(next, store);
  return next;
}

/** 只更新设置（其余字段保持不变），返回写入后的存档。 */
export function updateSettings(
  patch: Partial<SaveData['settings']>,
  store: StorageLike | null = detectStorage(),
): SaveData {
  const current = load(store);
  const next = cloneSave(current);
  next.settings = { ...next.settings, ...patch };
  save(next, store);
  return next;
}

/** 取整并兜住 NaN / Infinity，避免脏 delta 把金币写成 NaN。 */
function safeInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.trunc(value);
}
