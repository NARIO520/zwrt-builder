import { useCallback, useMemo, useState } from 'react';

import type { DoudizhuConfig, MahjongConfig } from '../game/config';
import { MainMenu } from './screens/MainMenu';
import { MahjongScreen } from './screens/MahjongScreen';
import { DoudizhuScreen } from './screens/DoudizhuScreen';
import { SettingsSheet } from './screens/SettingsSheet';
import { useSave } from './hooks/useSave';

/** 当前屏幕。 */
type Screen = 'menu' | 'mahjong' | 'doudizhu';

/**
 * 应用路由：主菜单 ⇄ 麻将桌 / 斗地主桌，外加设置面板。
 *
 * 不引路由库：三个屏幕、无 URL 语义，状态机一行 useState 就够。
 */
export function AppRouter(): JSX.Element {
  const { save, patchSettings, recordMahjongRound, resetStats } = useSave();
  const [screen, setScreen] = useState<Screen>('menu');
  const [settingsOpen, setSettingsOpen] = useState(false);

  // ⚠️ 必须 useMemo：useMahjongGame / useDoudizhuGame 以 config 为初始化依赖
  const mahjongConfig = useMemo<MahjongConfig>(
    () => ({ ...save.settings.mahjong, aiLevel: save.settings.aiLevel }),
    [save.settings.mahjong, save.settings.aiLevel],
  );
  const doudizhuConfig = useMemo<DoudizhuConfig>(
    () => ({ ...save.settings.doudizhu, aiLevel: save.settings.aiLevel }),
    [save.settings.doudizhu, save.settings.aiLevel],
  );

  const onRoundEnd = useCallback(
    (summary: Parameters<typeof recordMahjongRound>[0]) => {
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
          onStartDoudizhu={() => setScreen('doudizhu')}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : screen === 'mahjong' ? (
        <MahjongScreen
          config={mahjongConfig}
          speed={save.settings.speed}
          onRoundEnd={onRoundEnd}
          onExit={backToMenu}
        />
      ) : (
        <DoudizhuScreen
          config={doudizhuConfig}
          speed={save.settings.speed}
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
