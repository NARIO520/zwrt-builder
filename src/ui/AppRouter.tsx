import { useCallback, useMemo, useState } from 'react';

import type { MahjongConfig } from '../game/config';
import type { MahjongRoundSummary } from '../storage/schema';
import { MainMenu } from './screens/MainMenu';
import { MahjongScreen } from './screens/MahjongScreen';
import { SettingsSheet } from './screens/SettingsSheet';
import { useSave } from './hooks/useSave';

/** 当前屏幕。第二步会加 `'doudizhu'` 与 `'landscape'` 变体。 */
type Screen = 'menu' | 'mahjong';

/**
 * 应用路由（T05.1）：主菜单 ⇄ 麻将桌，外加设置面板。
 *
 * 不引路由库：只有两个屏幕、无 URL 语义，状态机一行 `useState` 就够。
 */
export function AppRouter(): JSX.Element {
  const { save, patchSettings, recordMahjongRound, resetStats } = useSave();
  const [screen, setScreen] = useState<Screen>('menu');
  const [settingsOpen, setSettingsOpen] = useState(false);

  // ⚠️ 必须 useMemo：`useMahjongGame` 以 config 为初始化依赖，
  // 每次渲染新建对象会让整场比赛重置。
  const mahjongConfig = useMemo<MahjongConfig>(
    () => ({ ...save.settings.mahjong, aiLevel: save.settings.aiLevel }),
    [save.settings.mahjong, save.settings.aiLevel],
  );

  const onRoundEnd = useCallback(
    (summary: MahjongRoundSummary) => {
      recordMahjongRound(summary);
    },
    [recordMahjongRound],
  );

  const backToMenu = useCallback(() => setScreen('menu'), []);

  return (
    <>
      {screen === 'menu' ? (
        <MainMenu
          save={save}
          onStartMahjong={() => setScreen('mahjong')}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <MahjongScreen
          config={mahjongConfig}
          speed={save.settings.speed}
          onRoundEnd={onRoundEnd}
          onExit={backToMenu}
        />
      )}

      <SettingsSheet
        open={settingsOpen}
        settings={save.settings}
        onPatch={patchSettings}
        onClearStats={resetStats}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
