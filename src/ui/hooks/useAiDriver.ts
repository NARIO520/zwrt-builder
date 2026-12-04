import { useCallback, useEffect, useRef } from 'react';

import type { Seat } from '../../core/types';

/**
 * AI 驱动器（T05.1）：监听状态版本号，按牌速延迟让 AI 走一步。
 *
 * 设计要点：
 * - **依赖 `rev` 而不是 `phase`**：同一阶段内可能出现多次状态迁移（摸牌→出牌），
 *   只盯 phase 会漏掉后续步骤，driver 会卡住。`rev` 每次 reduce +1，是唯一可靠的信号。
 * - 组件卸载 / 状态再变时清掉旧定时器，避免「上一手的 AI 动作打在下一手上」。
 * - 轮到真人且真人**确实有选择**时不动手；只有「仅剩过牌一种选择」才代劳（见 `forceAuto`）。
 */
export interface AiDriverOptions {
  /** 状态版本号（`state.rev`）。 */
  rev: number;
  /** 现在该谁动（`nextActor` 的结果）；`null` = 无人可动，不排程。 */
  actor: Seat | null;
  /** 真人座位：轮到真人时不自动行动（除非 `forceAuto`）。 */
  humanSeat: Seat;
  /** 思考延迟，取 `SPEED_DELAY[speed]`（350 / 700 / 1200ms）。 */
  delay: number;
  /** 暂停（结算弹窗、错误弹窗打开时为 true）。 */
  paused: boolean;
  /** 是否连真人也代劳（真人只剩「过」时用）。 */
  forceAuto: boolean;
  /** 执行一步；实现方必须保证是合法动作。 */
  onAct: (seat: Seat) => void;
}

/**
 * 排一个「AI 思考完就出手」的定时器。
 *
 * @param options 驱动参数
 */
export function useAiDriver(options: AiDriverOptions): void {
  const { rev, actor, humanSeat, delay, paused, forceAuto, onAct } = options;

  // onAct 每次渲染都是新函数，用 ref 兜住，避免定时器被无意义地重建。
  const actRef = useRef(onAct);
  actRef.current = onAct;

  const run = useCallback((seat: Seat) => {
    actRef.current(seat);
  }, []);

  useEffect(() => {
    if (paused || actor === null) {
      return undefined;
    }
    if (actor === humanSeat && !forceAuto) {
      return undefined;
    }
    const timer = setTimeout(() => run(actor), delay);
    return () => clearTimeout(timer);
  }, [rev, actor, humanSeat, delay, paused, forceAuto, run]);
}
