import { useEffect, useState } from 'react';

import { SPEED_LABEL } from '../../core/types';
import type { Speed } from '../../core/types';
import type { DoudizhuConfig } from '../../game/config';
import { DD_SEAT_NAME, PATTERN_LABEL } from '../../doudizhu/types';
import type { DdSeat, DoubleChoice, PatternType } from '../../doudizhu/types';
import { sortCards } from '../../doudizhu/cards';
import { DdCard } from '../components/DdCard';
import { ErrorDialog } from '../components/ErrorDialog';
import { DdSettleDialog } from '../components/DdSettleDialog';
import { DD_HUMAN_SEAT, useDoudizhuGame } from '../hooks/useDoudizhuGame';

export interface DoudizhuScreenProps {
  config: DoudizhuConfig;
  speed: Speed;
  onExit: () => void;
}

/** 叫分选项。 */
const BID_SCORES: readonly (0 | 1 | 2 | 3)[] = [0, 1, 2, 3];

/** 加倍选项。 */
const DOUBLE_CHOICES: readonly DoubleChoice[] = [1, 2, 4];

/** 座位 → 显示名。 */
function seatName(seat: DdSeat): string {
  return seat === DD_HUMAN_SEAT ? '我' : DD_SEAT_NAME[seat];
}

/**
 * 斗地主桌（T05.2）：三家手牌 + 出牌区 + 叫分/加倍/出牌交互 + 结算弹窗。
 *
 * @param props 配置、牌速、退出回调
 */
export function DoudizhuScreen(props: DoudizhuScreenProps): JSX.Element {
  const { config, speed, onExit } = props;
  const game = useDoudizhuGame({ config, speed });
  const { state } = game;

  const [selectedCards, setSelectedCards] = useState<Set<number>>(new Set());

  // 状态推进清空选中
  useEffect(() => {
    setSelectedCards(new Set());
  }, [state.rev]);

  const hand = state.hands[DD_HUMAN_SEAT] ?? [];
  const landlord = state.landlord;

  const isHumanTurn = state.turn === DD_HUMAN_SEAT && state.phase === 'Playing';
  const canLead = isHumanTurn && state.leadMode === 'LEAD';
  const canFollow = isHumanTurn && state.leadMode === 'FOLLOW';

  const onCardTap = (card: number): void => {
    if (!canLead && !canFollow) return;
    const next = new Set(selectedCards);
    if (next.has(card)) {
      next.delete(card);
    } else {
      next.add(card);
    }
    setSelectedCards(next);
  };

  const onPlay = (): void => {
    const cards = sortCards(Array.from(selectedCards));
    if (cards.length === 0) return;
    game.act({ type: 'PLAY', seat: DD_HUMAN_SEAT, cards });
  };

  const onPass = (): void => {
    game.act({ type: 'PASS', seat: DD_HUMAN_SEAT });
  };

  const onBid = (score: 0 | 1 | 2 | 3): void => {
    game.act({ type: 'BID', seat: DD_HUMAN_SEAT, score });
  };

  const onDouble = (choice: DoubleChoice): void => {
    game.act({ type: 'DOUBLE', seat: DD_HUMAN_SEAT, choice });
  };

  const onRevealBottom = (): void => {
    game.act({ type: 'REVEAL_BOTTOM', seat: DD_HUMAN_SEAT });
  };

  const onSettleDone = (): void => {
    game.act({ type: 'SETTLE_DONE' });
  };

  const lastPlay = state.lastPlay;

  return (
    <div className="dd-screen" data-testid="doudizhu-screen">
      <header className="dd-topbar">
        <button type="button" className="dd-topbar-back" onClick={onExit}>‹ 菜单</button>
        <span className="dd-topbar-info">
          {state.matchRound > 0 ? `第 ${state.matchRound} 局` : '待开局'}
          {landlord !== null ? ` · ${seatName(landlord)}叫${state.callScore}` : ''}
        </span>
        <span className="dd-topbar-speed">{SPEED_LABEL[speed]}速</span>
      </header>

      <div className="dd-table">
        {/* 左家 */}
        <div className={`dd-seat dd-seat--left${state.turn === 2 && state.phase === 'Playing' ? ' is-turn' : ''}`}>
          <div className="dd-seat-head">
            <span className="dd-avatar">{seatName(2).slice(0, 1)}</span>
            <div className="dd-seat-meta">
              <span className="dd-seat-name">
                {seatName(2)}
                {landlord === 2 ? <em className="dd-badge-landlord">地主</em> : null}
              </span>
              <span className="dd-seat-count">{state.hands[2].length} 张</span>
            </div>
          </div>
          {landlord === 2 ? <DdCard card={state.hands[2][0] ?? 0} faceDown={false} /> : <div className="dd-seat-cards" />}
        </div>

        {/* 中央出牌区 */}
        <div className="dd-river" aria-label="出牌区">
          {lastPlay ? (
            <div className="dd-played">
              <span className="dd-played-label">{seatName(lastPlay.seat)} 出</span>
              <div className="dd-played-cards">
                {lastPlay.cards.map((card, i) => (
                  <DdCard key={`lp-${card}-${i}`} card={card} index={i} />
                ))}
              </div>
              <span className="dd-played-pattern">{PATTERN_LABEL[lastPlay.pattern.type as PatternType]}</span>
            </div>
          ) : (
            <span className="dd-river-empty">出牌区</span>
          )}
          <div className="dd-river-meta">
            <span>炸弹 {state.bombCount} · 王炸 {state.rocketCount}</span>
            {state.springType !== 'none' ? <span> · {state.springType === 'spring' ? '春天' : '反春天'}</span> : null}
          </div>
        </div>

        {/* 右家 */}
        <div className={`dd-seat dd-seat--right${state.turn === 1 && state.phase === 'Playing' ? ' is-turn' : ''}`}>
          <div className="dd-seat-head">
            <span className="dd-avatar">{seatName(1).slice(0, 1)}</span>
            <div className="dd-seat-meta">
              <span className="dd-seat-name">
                {seatName(1)}
                {landlord === 1 ? <em className="dd-badge-landlord">地主</em> : null}
              </span>
              <span className="dd-seat-count">{state.hands[1].length} 张</span>
            </div>
          </div>
          {landlord === 1 ? <DdCard card={state.hands[1][0] ?? 0} faceDown={false} /> : <div className="dd-seat-cards" />}
        </div>
      </div>

      {/* 底牌区（地主确定后展示） */}
      {state.bottomRevealed && state.bottom.length > 0 ? (
        <div className="dd-bottom" aria-label="底牌">
          <span className="dd-bottom-label">底牌</span>
          <div className="dd-bottom-cards">
            {state.bottom.map((card, i) => (
              <DdCard key={`bottom-${card}-${i}`} card={card} />
            ))}
          </div>
        </div>
      ) : null}

      {/* 我的手牌 */}
      <section className="dd-me" aria-label="我的手牌">
        <div className="dd-me-head">
          <span className="dd-me-name">
            我
            {landlord === DD_HUMAN_SEAT ? <em className="dd-badge-landlord">地主</em> : null}
            {landlord !== null && landlord !== DD_HUMAN_SEAT ? <em className="dd-badge-farmer">农民</em> : null}
          </span>
          <span className="dd-me-count">{hand.length} 张</span>
        </div>

        <div className={`dd-hand${isHumanTurn ? ' is-active' : ''}`}>
          {hand.map((card, index) => (
            <DdCard
              key={`hand-${card}-${index}`}
              card={card}
              index={index}
              selected={selectedCards.has(card)}
              onClick={isHumanTurn ? () => onCardTap(card) : undefined}
            />
          ))}
          {hand.length === 0 ? <span className="dd-hand-empty">（已出完）</span> : null}
        </div>
      </section>

      {/* 操作区 */}
      {state.phase === 'Bidding' && state.bidding.turn === DD_HUMAN_SEAT ? (
        <div className="dd-actions dd-bid" role="toolbar" aria-label="叫分">
          <span className="dd-bid-hint">叫分（当前最高 {state.bidding.highest}）</span>
          {BID_SCORES.map((score) => (
            <button
              key={`bid-${score}`}
              type="button"
              className={`dd-btn${score > state.bidding.highest ? ' dd-btn--primary' : ''}`}
              onClick={() => onBid(score)}
            >
              {score === 0 ? '不叫' : `${score} 分`}
            </button>
          ))}
        </div>
      ) : null}

      {state.phase === 'RevealBottom' && state.turn === DD_HUMAN_SEAT ? (
        <div className="dd-actions">
          <button type="button" className="dd-btn dd-btn--primary" onClick={onRevealBottom}>
            亮底牌
          </button>
        </div>
      ) : null}

      {state.phase === 'Doubling' && state.doubling.received[DD_HUMAN_SEAT] === undefined ? (
        <div className="dd-actions dd-double" role="toolbar" aria-label="加倍">
          <span className="dd-double-hint">加倍选择</span>
          {DOUBLE_CHOICES.map((choice) => (
            <button
              key={`double-${choice}`}
              type="button"
              className="dd-btn"
              onClick={() => onDouble(choice)}
            >
              {choice === 1 ? '不加倍' : choice === 2 ? '加倍' : '超级加倍'}
            </button>
          ))}
        </div>
      ) : null}

      {state.phase === 'Playing' && isHumanTurn ? (
        <div className="dd-actions dd-play" role="toolbar" aria-label="出牌">
          {state.leadMode === 'LEAD' ? (
            <button
              type="button"
              className="dd-btn dd-btn--primary"
              onClick={onPlay}
              disabled={selectedCards.size === 0}
            >
              出牌
            </button>
          ) : (
            <button
              type="button"
              className="dd-btn dd-btn--primary"
              onClick={onPlay}
              disabled={selectedCards.size === 0}
            >
              出牌
            </button>
          )}
          {state.leadMode === 'FOLLOW' ? (
            <button type="button" className="dd-btn dd-btn--ghost" onClick={onPass}>
              不要
            </button>
          ) : null}
        </div>
      ) : null}

      {game.rejectToast ? <div className="dd-toast">{game.rejectToast}</div> : null}

      <DdSettleDialog
        open={game.settleOpen || game.matchOver}
        state={state}
        matchOver={game.matchOver}
        onNextRound={game.nextRound}
        onExit={onExit}
        onSettleDone={onSettleDone}
      />

      <ErrorDialog error={game.error} onExit={onExit} />
    </div>
  );
}
