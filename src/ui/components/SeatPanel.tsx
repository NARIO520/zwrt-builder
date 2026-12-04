import type { Seat } from '../../core/types';
import type { Discard, Meld } from '../../mahjong/types';
import { SUIT_NAME } from '../../mahjong/tiles';
import { MahjongTile } from './MahjongTile';
import { MeldGroup } from './MeldGroup';

export interface SeatPanelProps {
  seat: Seat;
  name: string;
  /** 剩余手牌张数（不含副露）。 */
  handCount: number;
  melds: readonly Meld[];
  /** 该家最近一张弃牌（牌河里该家的最后一张）。 */
  lastDiscard: Discard | null;
  /** 是否当前回合者。 */
  isTurn: boolean;
  /** 是否庄家。 */
  isDealer: boolean;
  /** 是否已胡（冻结）。 */
  isFrozen: boolean;
  /** 缺门花色（0/1/2），未定为 null。 */
  missing: number | null;
  /** 摆位：顶部 / 左 / 右。 */
  placement: 'top' | 'left' | 'right';
}

/**
 * AI 座位面板：头像 + 昵称 + 剩余张数 + 缺门 + 副露 + 最近弃牌。
 *
 * @param props 座位信息
 */
export function SeatPanel(props: SeatPanelProps): JSX.Element {
  const {
    seat,
    name,
    handCount,
    melds,
    lastDiscard,
    isTurn,
    isDealer,
    isFrozen,
    missing,
    placement,
  } = props;

  const classes = ['mj-seat', `mj-seat--${placement}`];
  if (isTurn) {
    classes.push('is-turn');
  }
  if (isFrozen) {
    classes.push('is-frozen');
  }

  return (
    <section className={classes.join(' ')} aria-label={`${name}的牌桌信息`} data-seat={seat}>
      <div className="mj-seat-head">
        <span className="mj-avatar" aria-hidden="true">
          {name.slice(0, 1)}
        </span>
        <div className="mj-seat-meta">
          <span className="mj-seat-name">
            {name}
            {isDealer ? <em className="mj-badge-dealer">庄</em> : null}
            {isFrozen ? <em className="mj-badge-hu">胡</em> : null}
          </span>
          <span className="mj-seat-count">{handCount} 张</span>
        </div>
      </div>

      {missing !== null ? (
        <span className="mj-seat-missing">缺{SUIT_NAME[missing] ?? '?'}</span>
      ) : (
        <span className="mj-seat-missing is-pending">未定缺</span>
      )}

      <MeldGroup melds={melds} size="mini" layout={placement === 'top' ? 'row' : 'column'} />

      <div className="mj-seat-last">
        <span className="mj-seat-last-label">最近</span>
        {lastDiscard ? (
          <MahjongTile tile={lastDiscard.tile} size="mini" />
        ) : (
          <span className="mj-seat-last-empty">—</span>
        )}
      </div>
    </section>
  );
}
