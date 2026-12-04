import { useState } from 'react';

import { SPEED_DELAY, SPEED_LABEL } from './core/types';
import type { SaveData } from './storage/schema';
import { load } from './storage/saveStore';

/**
 * 应用根（T01 占位骨架）。
 *
 * 当前只负责：加载存档、渲染品牌头 + 两个玩法入口占位按钮。
 * T05.2 会用 `ui/AppRouter.tsx` + `screens/MainMenu.tsx` 替换本文件的渲染内容，
 * 届时 `useSave` hook 接管存档读写；此处不引入任何游戏状态机。
 */
export function App(): JSX.Element {
  const [save] = useState<SaveData>(() => load());
  const stageHint = `牌速：${SPEED_LABEL[save.settings.speed]}（${SPEED_DELAY[save.settings.speed]}ms）`;

  return (
    <main className="app-shell" data-testid="app-shell">
      <header className="app-brand">
        <h1 className="app-title">蜀麻牌局</h1>
        <p className="app-subtitle">四川麻将 · 血战到底 / 斗地主 · 单机</p>
      </header>

      <nav className="app-actions" aria-label="玩法入口">
        <button type="button" className="btn-gold" disabled>
          血战麻将
        </button>
        <button type="button" className="btn-gold" disabled>
          斗地主
        </button>
      </nav>

      <p className="app-hint">工程骨架已就绪，玩法界面开发中（T02–T05）</p>
      <p className="app-hint">
        金币 {save.coins} · {stageHint}
      </p>
    </main>
  );
}

export default App;
