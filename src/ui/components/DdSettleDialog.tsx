import { DD_SEAT_NAME } from '../../doudizhu/types';
import type { DdState } from '../../doudizhu/types';
import { SPRING_LABEL } from '../../doudizhu/types';

export interface DdSettleDialogProps {
  open: boolean;
  state: DdState;
  matchOver: boolean;
  onNextRound: () => void;
  onExit: () => void;
  onSettleDone: () => void;
}

/** 带符号分数。 */
function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

/**
 * 斗地主结算弹窗：每家本局分数变化 + 倍数明细 + 累计总分。
 *
 * @param props 结算数据与回调
 */
export function DdSettleDialog(props: DdSettleDialogProps): JSX.Element | null {
  const { open, state, matchOver, onNextRound, onExit, onSettleDone } = props;
  if (!open) return null;

  const allSeats: readonly (0 | 1 | 2)[] = [0, 1, 2];
  const total = (seat: 0 | 1 | 2): number =>
    state.matchScores.reduce((sum, row) => sum + (row[seat] ?? 0), 0);
  const landlord = state.landlord;
  const landlordWin = state.winnerSeat === landlord;

  return (
    <div className="dd-modal" role="dialog" aria-modal="true" aria-label="本局结算">
      <div className="dd-modal-card">
        <header className="dd-modal-head">
          <h2 className="dd-modal-title">
            {matchOver ? '本场结束' : `第 ${state.matchRound} 局结算`}
          </h2>
          <p className="dd-modal-sub">
            {landlord !== null
              ? `${DD_SEAT_NAME[landlord]}（${landlordWin ? '地主胜' : '农民胜'}）`
              : '未定地主'}
            {state.springType !== 'none' ? ` · ${SPRING_LABEL[state.springType]}` : ''}
          </p>
        </header>

        {state.settleItems.length > 0 ? (
          <ul className="dd-settle-list">
            {state.settleItems.map((item, i) => (
              <li key={`settle-${i}`} className="dd-settle-row">
                <span className="dd-settle-name">{item.label}</span>
                <span className="dd-settle-value">{item.value}</span>
                <span className="dd-settle-delta">{signed(item.delta)}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <ul className="dd-settle-seats">
          {allSeats.map((seat) => {
            const delta = state.roundDelta[seat] ?? 0;
            const isLandlord = seat === landlord;
            return (
              <li key={`seat-${seat}`} className={`dd-settle-seat${delta > 0 ? ' is-plus' : ''}${delta < 0 ? ' is-minus' : ''}`}>
                <span className="dd-settle-seat-name">
                  {DD_SEAT_NAME[seat]}
                  {isLandlord ? <em className="dd-badge-landlord">地主</em> : null}
                </span>
                <span className="dd-settle-seat-delta">{signed(delta)}</span>
                <span className="dd-settle-seat-total">总 {signed(total(seat))}</span>
              </li>
            );
          })}
        </ul>

        <div className="dd-modal-actions">
          {!matchOver ? (
            <>
              <button type="button" className="dd-btn dd-btn--primary" onClick={onSettleDone}>
                确认
              </button>
              <button type="button" className="dd-btn dd-btn--ghost" onClick={onNextRound}>
                下一局
              </button>
            </>
          ) : (
            <button type="button" className="dd-btn dd-btn--primary" onClick={onExit}>
              返回主菜单
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
