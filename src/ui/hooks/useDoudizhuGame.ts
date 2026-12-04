import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { InvariantError } from '../../core/assert';
import { SPEED_DELAY } from '../../core/types';
import type { Speed } from '../../core/types';
import type { DoudizhuConfig } from '../../game/config';
import { aiDecideAction, nextActor } from '../../doudizhu/ai';
import { ddReducer, legalActions, startMatch } from '../../doudizhu/engine';
import type { DdAction, DdEvent, DdState } from '../../doudizhu/types';
import { useAiDriver } from './useAiDriver';

/** 真人在斗地主桌的位置（底部）。 */
export const DD_HUMAN_SEAT: 0 | 1 | 2 = 0;

/** 护栏抛错后的展示信息。 */
export interface GameError {
  message: string;
  context: string;
}

export interface DoudizhuGameApi {
  state: DdState;
  seed: number;
  /** 真人此刻的合法动作。 */
  legal: DdAction[];
  /** 现在该谁动。 */
  actor: 0 | 1 | 2 | null;
  /** 真人只剩「过」可选时，driver 代为点掉。 */
  forceAuto: boolean;
  /** 结算弹窗是否该显示。 */
  settleOpen: boolean;
  /** 整场是否已打完。 */
  matchOver: boolean;
  /** 被拒绝动作的提示。 */
  rejectToast: string | null;
  error: GameError | null;
  act: (action: DdAction) => void;
  nextRound: () => void;
  newMatch: () => void;
  dismissError: () => void;
}

export interface UseDoudizhuGameOptions {
  config: DoudizhuConfig;
  speed: Speed;
}

function isRejectedEvent(
  event: DdEvent,
): event is Extract<DdEvent, { type: 'rejected' }> {
  return event.type === 'rejected';
}

/**
 * 斗地主一局的 React 外壳：状态机 + AI 驱动 + 护栏兜底。
 *
 * 与 useMahjongGame 同构：ref + state 双写，reducer 异常绝不抛给渲染树。
 */
export function useDoudizhuGame(options: UseDoudizhuGameOptions): DoudizhuGameApi {
  const { config, speed } = options;

  const initialSeedRef = useRef<number>(0);
  const initialState = useMemo<DdState>(() => {
    const seed = Math.floor(Date.now() % 2_000_000_000);
    initialSeedRef.current = seed;
    return startMatch(seed, config).state;
  }, [config]);

  const [state, setState] = useState<DdState>(initialState);
  const stateRef = useRef<DdState>(initialState);
  const seedRef = useRef<number>(initialSeedRef.current);
  const lastActionRef = useRef<DdAction | null>(null);

  const [seed, setSeed] = useState<number>(initialSeedRef.current);
  const [rejectToast, setRejectToast] = useState<string | null>(null);
  const [error, setError] = useState<GameError | null>(null);

  const commit = useCallback((action: DdAction) => {
    const current = stateRef.current;
    lastActionRef.current = action;
    try {
      const result = ddReducer(current, action);
      stateRef.current = result.state;
      setState(result.state);

      const rejected = result.events.find(isRejectedEvent);
      if (rejected) {
        setRejectToast(rejected.reason);
        return;
      }
      setRejectToast(null);
    } catch (thrown) {
      const message =
        thrown instanceof InvariantError
          ? thrown.message
          : thrown instanceof Error
            ? thrown.message
            : String(thrown);
      const context =
        `phase=${current.phase} stepCount=${current.stepCount} rev=${current.rev} ` +
        `seed=${seedRef.current} round=${current.matchRound} ` +
        `lastAction=${lastActionRef.current ? JSON.stringify(lastActionRef.current) : 'null'} ` +
        `turn=${current.turn}`;
      // eslint-disable-next-line no-console
      console.error(`[蜀麻牌局] 斗地主引擎不变量失败：${message}`, { context, action, state: current });
      setError({ message, context });
    }
  }, []);

  const act = useCallback((action: DdAction) => {
    commit(action);
  }, [commit]);

  const actAsSeat = useCallback(
    (seat: 0 | 1 | 2 | 3) => {
      const action = aiDecideAction(stateRef.current, seat as 0 | 1 | 2);
      if (action === null) return;
      commit(action);
    },
    [commit],
  );

  const actor = nextActor(state);
  const legal = useMemo(() => legalActions(state, DD_HUMAN_SEAT), [state]);
  const forceAuto = useMemo(() => {
    if (actor !== DD_HUMAN_SEAT) return false;
    return legal.length > 0 && legal.every((a) => a.type === 'PASS');
  }, [actor, legal]);

  useAiDriver({
    rev: state.rev,
    actor,
    humanSeat: DD_HUMAN_SEAT as 0 | 1 | 2 | 3,
    delay: SPEED_DELAY[speed],
    paused: error !== null,
    forceAuto,
    onAct: actAsSeat,
  });

  useEffect(() => {
    if (rejectToast === null) return undefined;
    const timer = setTimeout(() => setRejectToast(null), 1600);
    return () => clearTimeout(timer);
  }, [rejectToast]);

  const settleOpen = state.phase === 'RoundOver';
  // 斗地主无整场概念（无限局），matchOver 恒为 false。
  const matchOver = false;

  const nextRound = useCallback(() => {
    act({ type: 'NEXT_ROUND' });
  }, [act]);

  const newMatch = useCallback(() => {
    const nextSeed = Math.floor(Date.now() % 2_000_000_000);
    seedRef.current = nextSeed;
    setSeed(nextSeed);
    setError(null);
    act({ type: 'START_MATCH', seed: nextSeed, config });
  }, [act, config]);

  const dismissError = useCallback(() => setError(null), []);

  return {
    state,
    seed,
    legal,
    actor,
    forceAuto,
    settleOpen,
    matchOver,
    rejectToast,
    error,
    act,
    nextRound,
    newMatch,
    dismissError,
  };
}
