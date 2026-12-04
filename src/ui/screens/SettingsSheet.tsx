import { AI_LEVEL_LABEL, AI_LEVELS, SPEEDS, SPEED_LABEL } from '../../core/types';
import type { AiLevel, Speed } from '../../core/types';
import type { Settings } from '../../storage/schema';

export interface SettingsSheetProps {
  open: boolean;
  settings: Settings;
  onPatch: (patch: Partial<Settings>) => void;
  onClearStats: () => void;
  onClose: () => void;
}

/**
 * 设置面板（轻量版 T05.1）：牌速、AI 档位、音效/震动开关、清空战绩。
 *
 * 深水区（横屏、音效音量、规则开关全展开）留到 T05 第二步。
 *
 * @param props 设置项与回调
 */
export function SettingsSheet(props: SettingsSheetProps): JSX.Element | null {
  const { open, settings, onPatch, onClearStats, onClose } = props;
  if (!open) {
    return null;
  }

  return (
    <div className="mj-modal" role="dialog" aria-modal="true" aria-label="设置">
      <div className="mj-modal-card">
        <header className="mj-modal-head">
          <h2 className="mj-modal-title">设置</h2>
          <p className="mj-modal-sub">牌速同时决定 AI 思考延迟（350 / 700 / 1200ms）</p>
        </header>

        <div className="st-group">
          <span className="st-label">牌速</span>
          <div className="st-segmented">
            {SPEEDS.map((speed: Speed) => (
              <button
                key={`speed-${speed}`}
                type="button"
                className={`st-seg${settings.speed === speed ? ' is-on' : ''}`}
                onClick={() => onPatch({ speed })}
              >
                {SPEED_LABEL[speed]}
              </button>
            ))}
          </div>
        </div>

        <div className="st-group">
          <span className="st-label">AI 档位</span>
          <div className="st-segmented">
            {AI_LEVELS.map((level: AiLevel) => (
              <button
                key={`level-${level}`}
                type="button"
                className={`st-seg${settings.aiLevel === level ? ' is-on' : ''}`}
                onClick={() => onPatch({ aiLevel: level })}
              >
                {AI_LEVEL_LABEL[level]}
              </button>
            ))}
          </div>
        </div>

        <label className="st-switch">
          <input
            type="checkbox"
            checked={settings.sound}
            onChange={(event) => onPatch({ sound: event.target.checked })}
          />
          <span>音效</span>
        </label>
        <label className="st-switch">
          <input
            type="checkbox"
            checked={settings.vibrate}
            onChange={(event) => onPatch({ vibrate: event.target.checked })}
          />
          <span>震动</span>
        </label>

        <div className="mj-modal-actions">
          <button type="button" className="mj-btn mj-btn--ghost" onClick={onClearStats}>
            清空战绩
          </button>
          <button type="button" className="mj-btn mj-btn--primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
