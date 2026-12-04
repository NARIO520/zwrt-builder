import { useEffect, useMemo, useState } from 'react';

import { SPEED_DELAY } from '../../core/types';
import type { Speed } from '../../core/types';
import type { MahjongConfig } from '../../game/config';
import { PHASE_LABEL, playerName, seatListen } from '../../mahjong/engine';
import { suitOf, tilesFromCounts } from '../../mahjong/tiles';
import type { ClaimKind } from '../../mahjong/types';
import type { MahjongRoundSummary } from '../../storage/schema';
import { ActionBar } from '../components/ActionBar';
import { ErrorDialog } from '../components/ErrorDialog';
import { MahjongTile } from '../components/MahjongTile';
import { MeldGroup } from '../components/MeldGroup';
import { MissingPicker } from '../components/MissingPicker';
import { RiverPanel } from '../components/RiverPanel';
import { SeatPanel } from '../components/SeatPanel';
import { SettleDialog } from '../components/SettleDialog';
import { HUMAN_SEAT, useMahjongGame } from '../hooks/useMahjongGame';

export interface MahjongScreenProps {
  config: MahjongConfig;
  speed: Speed;
  onRoundEnd: (summary: MahjongRoundSummary) => void;
  onExit: () => void;
}

/**
 * 麻将桌（竖屏 T05.1）：底部自己手牌 + 三家 AI + 中央牌河 + 按钮组 + 结算弹窗。
 *
 * 交互约定：点牌上滑选中，再点一次（或按「出牌」）打出。
 *
 * @param props 配置、牌速、结算回调、退出回调
 */
export function MahjongScreen(props: MahjongScreenProps): JSX.Element {
  const { config, speed, onRoundEnd, onExit } = props;
  const game = useMahjongGame({ config, speed, onRoundEnd });
  const { state, legal } = game;

  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const handTiles = useMemo(() => tilesFromCounts(state.counts[HUMAN_SEAT]), [state.counts]);
  const selectedTile = selectedIndex !== null ? (handTiles[selectedIndex] ?? null) : null;

  // 每次状态推进都清空选中（摸牌后下标会整体位移，留着会打错牌）。
  useEffect(() => {
    setSelectedIndex(null);
  }, [state.rev]);

  const canDiscardNow = state.phase === 'Discard' && state.turn === HUMAN_SEAT;
  const declaringMissing = state.phase === 'DeclaringMissing' && state.missing[HUMAN_SEAT] === null;

  const suitCounts: [number, number, number] = [0, 0, 0];
  for (const tile of handTiles) {
    const suit = suitOf(tile);
    suitCounts[suit] += 1;
  }

  const lastDiscardOf = useMemo(() => {
    const map: Record<number, (typeof state.river)[number] | null> = { 0: null, 1: null, 2: null, 3: null };
    for (const discard of state.river) {
      map[discard.seat] = discard;
    }
    return map;
  }, [state.river]);

  const onTileTap = (index: number): void => {
    if (!canDiscardNow) {
      return;
    }
    if (selectedIndex === index) {
      game.act({ type: 'DISCARD', seat: HUMAN_SEAT, tile: handTiles[index] });
      return;
    }
    setSelectedIndex(index);
  };

  const onDiscard = (): void => {
    if (selectedTile === null) {
      return;
    }
    game.act({ type: 'DISCARD', seat: HUMAN_SEAT, tile: selectedTile });
  };

  const onGang = (tile: number): void => {
    game.act({ type: 'GANG', seat: HUMAN_SEAT, tile });
  };

  const onClaim = (kind: ClaimKind): void => {
    game.act({ type: 'CLAIM', seat: HUMAN_SEAT, kind });
  };

  const waiting = seatListen(state, HUMAN_SEAT);

  return (
    <div className="mj-screen" data-testid="mahjong-screen">
      <header className="mj-topbar">
        <button type="button" className="mj-topbar-back" onClick={onExit}>
          ‹ 菜单
        </button>
        <span className="mj-topbar-info">
          第 {state.matchRound} 局 · 庄{playerName(state.dealer)}
        </span>
        <span className="mj-topbar-speed">{SPEED_DELAY[speed]}ms</span>
      </header>

      <div className="mj-table">
        <SeatPanel
          seat={2}
          placement="top"
          name={playerName(2)}
          handCount={state.counts[2].reduce((sum, value) => sum + value, 0)}
          melds={state.melds[2]}
          lastDiscard={lastDiscardOf[2] ?? null}
          isTurn={state.turn === 2 && state.phase === 'Discard'}
          isDealer={state.dealer === 2}
          isFrozen={state.huFlags[2]}
          missing={state.missing[2]}
        />
        <SeatPanel
          seat={3}
          placement="left"
          name={playerName(3)}
          handCount={state.counts[3].reduce((sum, value) => sum + value, 0)}
          melds={state.melds[3]}
          lastDiscard={lastDiscardOf[3] ?? null}
          isTurn={state.turn === 3 && state.phase === 'Discard'}
          isDealer={state.dealer === 3}
          isFrozen={state.huFlags[3]}
          missing={state.missing[3]}
        />
        <SeatPanel
          seat={1}
          placement="right"
          name={playerName(1)}
          handCount={state.counts[1].reduce((sum, value) => sum + value, 0)}
          melds={state.melds[1]}
          lastDiscard={lastDiscardOf[1] ?? null}
          isTurn={state.turn === 1 && state.phase === 'Discard'}
          isDealer={state.dealer === 1}
          isFrozen={state.huFlags[1]}
          missing={state.missing[1]}
        />

        <RiverPanel
          river={state.river}
          wallCount={state.wall.length}
          phaseLabel={PHASE_LABEL[state.phase]}
        />
      </div>

      <section className="mj-me" aria-label="我的手牌">
        <div className="mj-me-head">
          <span className="mj-me-name">
            我
            {state.dealer === HUMAN_SEAT ? <em className="mj-badge-dealer">庄</em> : null}
            {state.huFlags[HUMAN_SEAT] ? <em className="mj-badge-hu">胡</em> : null}
            {waiting && !state.huFlags[HUMAN_SEAT] ? <em className="mj-badge-ting">听</em> : null}
          </span>
          <span className="mj-me-missing">
            {state.missing[HUMAN_SEAT] !== null ? `缺${['万', '条', '筒'][state.missing[HUMAN_SEAT] as number]}` : '待定缺'}
          </span>
        </div>

        <MeldGroup melds={state.melds[HUMAN_SEAT]} size="small" layout="row" />

        <div className={`mj-hand${canDiscardNow ? ' is-active' : ''}`}>
          {handTiles.map((tile, index) => (
            <MahjongTile
              key={`hand-${tile}-${index}`}
              tile={tile}
              size="hand"
              selected={selectedIndex === index}
              onClick={canDiscardNow ? () => onTileTap(index) : undefined}
            />
          ))}
          {handTiles.length === 0 ? <span className="mj-hand-empty">（本局已结束）</span> : null}
        </div>
      </section>

      {declaringMissing ? (
        <MissingPicker
          suitCounts={suitCounts}
          onPick={(suit) => game.act({ type: 'CHOOSE_MISSING', seat: HUMAN_SEAT, suit })}
        />
      ) : (
        <ActionBar
          legal={legal}
          selectedTile={selectedTile}
          onDiscard={onDiscard}
          onGang={onGang}
          onClaim={onClaim}
        />
      )}

      {game.rejectToast ? <div className="mj-toast">{game.rejectToast}</div> : null}

      <SettleDialog
        open={game.settleOpen || game.matchOver}
        state={state}
        roundHu={game.roundHu}
        matchOver={game.matchOver}
        onNextRound={game.nextRound}
        onExit={onExit}
      />

      <ErrorDialog error={game.error} onExit={onExit} />
    </div>
  );
}
