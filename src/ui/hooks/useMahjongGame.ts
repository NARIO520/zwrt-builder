import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { InvariantError } from '../../core/assert';
import { SPEED_DELAY } from '../../core/types';
import type { Seat, Speed } from '../../core/types';
import type { MahjongConfig } from '../../game/config';
import { aiDecideAction, nextActor } from '../../mahjong/ai';
import { legalActions, mahjongReducer, startMatch } from '../../mahjong/engine';
import type { MahjongAction, MahjongEvent, MahjongState } from '../../mahjong/types';
import type { MahjongRoundSummary } from '../../storage/schema';
import { useAiDriver } from './useAiDriver';

/** 真人在麻将桌的位置（底部）。 */
export const HUMAN_SEAT: Seat = 0;

/** 本局某家的胡牌摘要（结算弹窗用）。 */
export interface RoundHu {
  seat: Seat;
  from: Seat | null;
  tile: number;
  names: string[];
  totalFan: number;
  score: number;
}

/** 护栏抛错后的展示信息。 */
export interface GameError {
  message: string;
  /** 复现上下文：phase / stepCount / seed / 最后一条 action。 */
  context: string;
}

export interface MahjongGameApi {
  state: MahjongState;
  seed: number;
  /** 真人此刻的合法动作（按钮组的唯一数据源）。 */
  legal: MahjongAction[];
  /** 现在该谁动。 */
  actor: Seat | null;
  /** 真人只剩「过」可选时，driver 代为点掉，免得玩家空点。 */
  forceAuto: boolean;
  /** 结算弹窗是否该显示。 */
  settleOpen: boolean;
  /** 整场是否已打完。 */
  matchOver: boolean;
  /** 本局胡牌明细。 */
  roundHu: RoundHu[];
  /** 被拒绝动作的提示（1.6s 后自动消失）。 */
  rejectToast: string | null;
  error: GameError | null;
  act: (action: MahjongAction) => void;
  nextRound: () => void;
  newMatch: () => void;
  dismissError: () => void;
}

export interface UseMahjongGameOptions {
  config: MahjongConfig;
  speed: Speed;
  /** 一局结束时回调一次（写存档用）。 */
  onRoundEnd?: (summary: MahjongRoundSummary) => void;
}

function isHuEvent(
  event: MahjongEvent,
): event is Extract<MahjongEvent, { type: 'hu' }> {
  return event.type === 'hu';
}

/**
 * 麻将一局的 React 外壳（T05.1）：状态机 + AI 驱动 + 护栏兜底。
 *
 * 状态用「ref + state 双写」而不是 `setState(prev => ...)`：
 * reducer 有副作用没法放进 updater（React 18 StrictMode 会双调用 updater，
 * 导致事件被消费两次、`console.error` 打两遍）。
 *
 * @param options 配置、牌速、结算回调
 */
export function useMahjongGame(options: UseMahjongGameOptions): MahjongGameApi {
  const { config, speed, onRoundEnd } = options;

  const initialSeedRef = useRef<number>(0);
  const initialState = useMemo<MahjongState>(() => {
    const seed = Math.floor(Date.now() % 2_000_000_000);
    initialSeedRef.current = seed;
    return startMatch(seed, config).state;
  }, [config]);

  const [state, setState] = useState<MahjongState>(initialState);
  const stateRef = useRef<MahjongState>(initialState);
  const seedRef = useRef<number>(initialSeedRef.current);
  const lastActionRef = useRef<MahjongAction | null>(null);
  const recordedRoundRef = useRef<number>(0);

  const [seed, setSeed] = useState<number>(initialSeedRef.current);
  const [roundHu, setRoundHu] = useState<RoundHu[]>([]);
  const [rejectToast, setRejectToast] = useState<string | null>(null);
  const [error, setError] = useState<GameError | null>(null);

  /** 统一提交：捕获 InvariantError，绝不把异常抛给 React 渲染树。 */
  const commit = useCallback(
    (action: MahjongAction) => {
      const current = stateRef.current;
      lastActionRef.current = action;
      try {
        const result = mahjongReducer(current, action);
        stateRef.current = result.state;
        setState(result.state);

        const rejected = result.events.find((event) => event.type === 'rejected');
        if (rejected && rejected.type === 'rejected') {
          setRejectToast(rejected.reason);
          return;
        }
        setRejectToast(null);

        if (result.events.some((event) => event.type === 'dealt')) {
          setRoundHu([]);
        }
        const hus = result.events.filter(isHuEvent);
        if (hus.length > 0) {
          setRoundHu((previous) => [
            ...previous,
            ...hus.map((event) => ({
              seat: event.seat,
              from: event.from,
              tile: event.tile,
              names: event.fan.names,
              totalFan: event.fan.totalFan,
              score: event.fan.score,
            })),
          ]);
        }
      } catch (thrown) {
        // ★ 护栏兜底：不变量失败属于代码缺陷，静默流局会掩盖 bug，
        // 所以这里只保证「玩家不白屏」，同时把复现所需的上下文打全。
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
          `wall=${current.wall.length} turn=${current.turn}`;
        // eslint-disable-next-line no-console
        console.error(`[蜀麻牌局] 引擎不变量失败：${message}`, { context, action, state: current });
        setError({ message, context });
      }
    },
    [],
  );

  const act = useCallback(
    (action: MahjongAction) => {
      commit(action);
    },
    [commit],
  );

  /** AI（或代劳的真人）走一步。 */
  const actAsSeat = useCallback(
    (seat: Seat) => {
      const action = aiDecideAction(stateRef.current, seat);
      if (action === null) {
        return;
      }
      commit(action);
    },
    [commit],
  );

  const actor = nextActor(state);
  const legal = useMemo(() => legalActions(state, HUMAN_SEAT), [state]);
  const forceAuto = useMemo(() => {
    if (actor !== HUMAN_SEAT) {
      return false;
    }
    // 只有「过」可选 → 没有决策空间，交给 driver 代点
    return legal.length > 0 && legal.every((action) => action.type === 'CLAIM' && action.kind === 'pass');
  }, [actor, legal]);

  useAiDriver({
    rev: state.rev,
    actor,
    humanSeat: HUMAN_SEAT,
    delay: SPEED_DELAY[speed],
    paused: error !== null,
    forceAuto,
    onAct: actAsSeat,
  });

  // 被拒提示自动消失
  useEffect(() => {
    if (rejectToast === null) {
      return undefined;
    }
    const timer = setTimeout(() => setRejectToast(null), 1600);
    return () => clearTimeout(timer);
  }, [rejectToast]);

  const settleOpen = state.phase === 'RoundOver';
  const matchOver = state.phase === 'MatchSettled';

  // 一局结束：写一次存档（按 matchRound 去重，StrictMode 双执行也只会记一次）。
  // ⚠️ 第 8 局打完引擎直接进 `MatchSettled`（不经过 `RoundOver`），两处都要接。
  useEffect(() => {
    const roundEnded = state.phase === 'RoundOver' || state.phase === 'MatchSettled';
    if (!roundEnded || !onRoundEnd) {
      return;
    }
    if (recordedRoundRef.current === state.matchRound) {
      return;
    }
    recordedRoundRef.current = state.matchRound;
    const humanHu = roundHu.filter((item) => item.seat === HUMAN_SEAT);
    const fan = humanHu.reduce((best, item) => Math.max(best, item.totalFan), 0);
    onRoundEnd({ won: state.huFlags[HUMAN_SEAT] === true, fan, delta: state.roundDelta[HUMAN_SEAT] ?? 0 });
  }, [state.phase, state.matchRound, state.huFlags, state.roundDelta, roundHu, onRoundEnd]);

  const nextRound = useCallback(() => {
    act({ type: 'NEXT_ROUND' });
  }, [act]);

  const newMatch = useCallback(() => {
    const nextSeed = Math.floor(Date.now() % 2_000_000_000);
    seedRef.current = nextSeed;
    setSeed(nextSeed);
    recordedRoundRef.current = 0;
    setRoundHu([]);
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
    roundHu,
    rejectToast,
    error,
    act,
    nextRound,
    newMatch,
    dismissError,
  };
}
