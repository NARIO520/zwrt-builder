import { SUIT_NAME } from '../../mahjong/tiles';

export interface MissingPickerProps {
  /** 三门的张数（自己手牌），用于给玩家一个「哪门最少」的提示。 */
  suitCounts: readonly [number, number, number];
  onPick: (suit: number) => void;
}

/**
 * 定缺面板：整局必须先打完该花色，不参与碰/杠。
 *
 * 只给「张数」提示，不替玩家选（这是本作唯一的策略性开局决策）。
 *
 * @param props 三门张数与回调
 */
export function MissingPicker(props: MissingPickerProps): JSX.Element {
  const { suitCounts, onPick } = props;
  const fewest = suitCounts.indexOf(Math.min(...suitCounts));

  return (
    <div className="mj-missing-panel" role="dialog" aria-label="定缺">
      <h2 className="mj-missing-title">定缺</h2>
      <p className="mj-missing-tip">选定一门花色，整局必须先打完它；该花色不能碰、不能杠。</p>
      <div className="mj-missing-options">
        {[0, 1, 2].map((suit) => (
          <button
            key={`missing-${suit}`}
            type="button"
            className={`mj-btn mj-btn--missing${suit === fewest ? ' is-suggest' : ''}`}
            onClick={() => onPick(suit)}
          >
            <span className="mj-missing-suit">{SUIT_NAME[suit]}</span>
            <span className="mj-missing-count">{suitCounts[suit]} 张</span>
          </button>
        ))}
      </div>
      <p className="mj-missing-hint">金色描边 = 手里最少的一门</p>
    </div>
  );
}
