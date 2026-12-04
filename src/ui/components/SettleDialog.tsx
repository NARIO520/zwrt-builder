import { MAHJONG_SEAT_NAME } from '../../core/types';
import type { Seat } from '../../core/types';
import type { MahjongState } from '../../mahjong/types';
import type { RoundHu } from '../hooks/useMahjongGame';

export interface SettleDialogProps {
  open: boolean;
  state: MahjongState;
  roundHu: readonly RoundHu[];
  /** 整场是否已打完（8 局）。 */
  matchOver: boolean;
  onNextRound: () => void;
  onExit: () => void;
}

/** 带符号分数（正数加 +）。 */
function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

/**
 * 结算弹窗：每家本局分数变化 + 番型明细 + 累计总分。
 *
 * 胡牌明细来自事件流（`roundHu`），不重算番型 —— UI 与引擎只允许有一个算番的地方。
 *
 * @param props 结算数据与回调
 */
export function SettleDialog(props: SettleDialogProps): JSX.Element | null {
  const { open, state, roundHu, matchOver, onNextRound, onExit } = props;
  if (!open) {
    return null;
  }

  const seats: Seat[] = [0, 1, 2, 3];
  const total = (seat: Seat): number =>
    state.matchScores.reduce((sum, row) => sum + (row[seat] ?? 0), 0);
  const isDraw = state.winOrder.length === 0;

  return (
    <div className="mj-modal" role="dialog" aria-modal="true" aria-label="本局结算">
      <div className="mj-modal-card">
        <header className="mj-modal-head">
          <h2 className="mj-modal-title">
            {matchOver ? '本场结束' : `第 ${state.matchRound} 局结算`}
          </h2>
          <p className="mj-modal-sub">
            {matchOver
              ? `共 ${state.matchScores.length} 局 · 累计见下方`
              : isDraw
                ? '流局：牌墙摸空，按听牌查叫'
                : `胡牌顺序：${state.winOrder.map((seat) => MAHJONG_SEAT_NAME[seat]).join(' → ')}`}
          </p>
        </header>

        <ul className="mj-settle-list">
          {seats.map((seat) => {
            const delta = state.roundDelta[seat] ?? 0;
            const hus = roundHu.filter((item) => item.seat === seat);
            const fanText =
              hus.length === 0
                ? isDraw
                  ? '未胡'
                  : '未胡'
                : hus
                    .map((item) => `${item.names.join('、')}（${item.totalFan} 番 → ${item.score} 分）`)
                    .join(' / ');
            return (
              <li className="mj-settle-row" key={`settle-${seat}`}>
                <span className="mj-settle-name">{MAHJONG_SEAT_NAME[seat]}</span>
                <span className={`mj-settle-delta${delta > 0 ? ' is-plus' : ''}${delta < 0 ? ' is-minus' : ''}`}>
                  {signed(delta)}
                </span>
                <span className="mj-settle-fan">{fanText}</span>
                <span className="mj-settle-total">总 {signed(total(seat))}</span>
              </li>
            );
          })}
        </ul>

        <div className="mj-modal-actions">
          {matchOver ? (
            <button type="button" className="mj-btn mj-btn--primary" onClick={onExit}>
              返回主菜单
            </button>
          ) : (
            <>
              <button type="button" className="mj-btn mj-btn--primary" onClick={onNextRound}>
                下一局
              </button>
              <button type="button" className="mj-btn mj-btn--ghost" onClick={onExit}>
                返回主菜单
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
