import { useCallback, useState } from 'react';

import { applyMahjong, clearStats, load, updateSettings } from '../../storage/saveStore';
import type { MahjongRoundSummary, SaveData, Settings } from '../../storage/schema';

/**
 * 存档 hook（T05.1）：把 `saveStore` 的命令式 API 包成 React 状态。
 *
 * 硬约束：localStorage 只在 `saveStore.ts` 里被访问，本文件只调用它。
 */
export interface SaveApi {
  save: SaveData;
  /** 合并写入设置（其余字段不动）。 */
  patchSettings: (patch: Partial<Settings>) => void;
  /** 记录一局麻将结果：金币累加 + 统计。 */
  recordMahjongRound: (summary: MahjongRoundSummary) => void;
  /** 清空统计数据（金币保留）。 */
  resetStats: () => void;
}

export function useSave(): SaveApi {
  const [save, setSave] = useState<SaveData>(() => load());

  const patchSettings = useCallback((patch: Partial<Settings>) => {
    setSave(updateSettings(patch));
  }, []);

  const recordMahjongRound = useCallback((summary: MahjongRoundSummary) => {
    setSave(applyMahjong(summary));
  }, []);

  const resetStats = useCallback(() => {
    setSave(clearStats());
  }, []);

  return { save, patchSettings, recordMahjongRound, resetStats };
}
