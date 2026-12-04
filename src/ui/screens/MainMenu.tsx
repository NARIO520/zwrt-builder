import { AI_LEVEL_LABEL, SPEED_LABEL } from '../../core/types';
import type { SaveData } from '../../storage/schema';

export interface MainMenuProps {
  save: SaveData;
  onStartMahjong: () => void;
  onOpenSettings: () => void;
}

/**
 * 主菜单（T05.1）：两个玩法入口 + 金币 + 设置。
 *
 * 斗地主按本轮范围先置「即将上线」，功能未完成前不做假入口（PRD 3.3.3：置灰不隐藏）。
 *
 * @param props 存档与导航回调
 */
export function MainMenu(props: MainMenuProps): JSX.Element {
  const { save, onStartMahjong, onOpenSettings } = props;
  const winRate =
    save.mahjong.rounds > 0 ? Math.round((save.mahjong.wins / save.mahjong.rounds) * 100) : 0;

  return (
    <main className="mm-screen" data-testid="main-menu">
      <header className="mm-brand">
        <h1 className="mm-title">蜀麻牌局</h1>
        <p className="mm-subtitle">四川麻将 · 血战到底</p>
      </header>

      <section className="mm-coins" aria-label="金币">
        <span className="mm-coins-label">金币</span>
        <strong className="mm-coins-value">{save.coins}</strong>
      </section>

      <nav className="mm-actions" aria-label="玩法入口">
        <button type="button" className="mm-entry" onClick={onStartMahjong}>
          <span className="mm-entry-name">血战麻将</span>
          <span className="mm-entry-desc">4 人 · 8 局 · 缺门血战</span>
        </button>
        <button type="button" className="mm-entry" disabled aria-disabled="true">
          <span className="mm-entry-name">斗地主</span>
          <span className="mm-entry-desc">即将上线</span>
        </button>
      </nav>

      <section className="mm-stats" aria-label="战绩">
        <div className="mm-stat">
          <span className="mm-stat-value">{save.mahjong.rounds}</span>
          <span className="mm-stat-label">已打局数</span>
        </div>
        <div className="mm-stat">
          <span className="mm-stat-value">{winRate}%</span>
          <span className="mm-stat-label">胡牌率</span>
        </div>
        <div className="mm-stat">
          <span className="mm-stat-value">{save.mahjong.maxFan}</span>
          <span className="mm-stat-label">最高番</span>
        </div>
      </section>

      <footer className="mm-footer">
        <button type="button" className="mm-settings" onClick={onOpenSettings}>
          设置 · {SPEED_LABEL[save.settings.speed]}速 · {AI_LEVEL_LABEL[save.settings.aiLevel]}
        </button>
      </footer>
    </main>
  );
}
