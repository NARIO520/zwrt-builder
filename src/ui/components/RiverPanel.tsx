import type { Discard } from '../../mahjong/types';
import { MahjongTile } from './MahjongTile';

export interface RiverPanelProps {
  river: readonly Discard[];
  /** 牌墙剩余张数。 */
  wallCount: number;
  /** 当前阶段中文名。 */
  phaseLabel: string;
}

/**
 * 中央牌河 + 牌墙计数。
 *
 * 只展示「打出来的牌」，按落桌顺序排列；最新一张加金边（玩家最需要看到的就是它）。
 *
 * @param props 牌河与计数
 */
export function RiverPanel(props: RiverPanelProps): JSX.Element {
  const { river, wallCount, phaseLabel } = props;
  const latest = river.length - 1;

  return (
    <div className="mj-river" aria-label="中央牌河">
      <div className="mj-river-meta">
        <span className="mj-river-wall">余 {wallCount} 张</span>
        <span className="mj-river-phase">{phaseLabel}</span>
      </div>
      <div className="mj-river-grid">
        {river.length === 0 ? <span className="mj-river-empty">牌河</span> : null}
        {river.map((discard, index) => (
          <span
            className={`mj-river-cell${index === latest ? ' is-latest' : ''}`}
            key={`${discard.seat}-${discard.tile}-${index}`}
          >
            <MahjongTile
              tile={discard.tile}
              size="river"
              highlight={index === latest}
              title={`座位 ${discard.seat + 1} 打出${discard.afterGang ? '（杠后）' : ''}`}
            />
          </span>
        ))}
      </div>
    </div>
  );
}
