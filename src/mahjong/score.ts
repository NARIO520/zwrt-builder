/**
 * 结算层（ARCHITECTURE §15.2.3 支付结构 / §15.2.4 刮风下雨 / §15.2.5 流局）。
 *
 * 三条铁律：
 * 1. 分数只在这里算，UI 不自己算。
 * 2. **任何单局四家 `delta` 之和必须为 0**（`assertZeroSum` 兜底）。
 * 3. 已胡离场玩家：不参与后续胡牌付款、杠分、查叫/查花猪，但**要付幸存奖励**。
 *
 * 本文件零 DOM、零随机、纯函数。
 */

import { InvariantError } from '../core/assert';
import type { Seat } from '../core/types';
import { MAHJONG_SEAT_NAME } from '../core/types';
import { isTenpai } from './hu';
import { hasSuit } from './tiles';
import { activeSeats } from './types';
import type { MahjongState, MeldKind } from './types';
import { calcFan } from './fan';
import type { FanResult, HuContext, ScoringModel } from './fan';

/** 结算条目（ADR-001：UI 不许硬编码番种/赔率文案）。 */
export interface SettleItem {
  label: string;
  value: number;
  delta: number;
}

/** 胡牌结算结果。 */
export interface ScoreResult {
  items: SettleItem[];
  delta: number[];
  fan: FanResult;
}

/** 杠分结果。 */
export interface GangResult {
  items: SettleItem[];
  delta: number[];
}

/** 流局结算结果。 */
export interface DrawSettleResult {
  items: SettleItem[];
  delta: number[];
  /** 花猪座位（未打完缺门花色）。 */
  huaZhu: Seat[];
  /** 未听牌座位（不含花猪）。 */
  notReady: Seat[];
  /** 听牌座位。 */
  ready: Seat[];
}

/** 结算参数覆盖（测试/换配置时用，默认全取 `state.config`）。 */
export interface ScoringOptions {
  baseScore: number;
  model: ScoringModel;
  fanCap: number;
}

/** 杠中文名（结算文案）。 */
const GANG_LABEL: Readonly<Record<MeldKind, string>> = {
  peng: '碰',
  gangMing: '直杠（刮风）',
  gangAn: '暗杠（下雨）',
  gangBu: '补杠（下雨）',
};

/** 座位名。 */
export function seatName(seat: Seat): string {
  return MAHJONG_SEAT_NAME[seat] ?? `座位${seat}`;
}

/** 取实际生效的结算参数。 */
export function resolveScoringOptions(
  state: MahjongState,
  overrides?: Partial<ScoringOptions>,
): ScoringOptions {
  return {
    baseScore: overrides?.baseScore ?? state.config.baseScore,
    model: overrides?.model ?? state.config.scoringModel,
    fanCap: overrides?.fanCap ?? state.config.fanCap,
  };
}

/** 零和不变式：四家 `delta` 之和必须为 0。 */
export function assertZeroSum(delta: readonly number[]): void {
  let sum = 0;
  for (const value of delta) {
    sum += value;
  }
  if (sum !== 0) {
    throw new InvariantError(`结算分数不平：四家之和 = ${sum}（${delta.join(', ')}）`);
  }
}

/** 番 → 倍的展示文案（封顶时必须显示原始番数，见 T02.5 ④）。 */
export function fanMultiplierLabel(fan: FanResult): string {
  if (fan.rawFan > fan.totalFan) {
    return `${fan.rawFan} 番（封顶 ${fan.totalFan} 番）→ ×${fan.multiplier}`;
  }
  return `${fan.totalFan} 番 → ×${fan.multiplier}`;
}

/** 番型明细 → 结算条目（加番 → 主番 → 序位）。 */
function fanItemsToSettleItems(fan: FanResult): SettleItem[] {
  return fan.items.map((item) => {
    if (item.kind === 'main' && fan.covered && fan.covered.length > 0) {
      return { label: `${item.name}（含${fan.covered.join('、')}）`, value: item.fan, delta: 0 };
    }
    if (item.kind === 'blood') {
      return { label: `血战序位第${fan.bloodFan + 1}位`, value: item.fan, delta: 0 };
    }
    return { label: item.name, value: item.fan, delta: 0 };
  });
}

/**
 * 单家胡牌结算。
 *
 * @param state 当前状态（读 `huFlags` / `config`）
 * @param winner 胡牌者
 * @param from 点炮者；`null` = 自摸
 * @param ctx 番型上下文
 * @param k 胡牌序位（1..3），调用方在 push 进 `winOrder` **之前**算
 * @param overrides 结算参数覆盖
 */
export function scoreWin(
  state: MahjongState,
  winner: Seat,
  from: Seat | null,
  ctx: HuContext,
  k: number,
  overrides?: Partial<ScoringOptions>,
): ScoreResult {
  const opts = resolveScoringOptions(state, overrides);
  // ⚠️ 不要就地修改 `calcFan()` 的返回值：那份 `FanResult` 可能被别的调用方直接读到，
  // 就地写 `.score` 会让他们拿到被失败结算污染的对象。这里派生一个新对象。
  const computed = calcFan(ctx, k, opts.model, opts.fanCap);
  const score = computed.multiplier * opts.baseScore;
  const fan: FanResult = { ...computed, score };

  const delta = [0, 0, 0, 0];
  const payers: Seat[] =
    from === null ? activeSeats(state.huFlags).filter((seat) => seat !== winner) : [from];
  for (const payer of payers) {
    delta[payer] -= score;
    delta[winner] += score;
  }

  const items: SettleItem[] = [
    ...fanItemsToSettleItems(fan),
    { label: fanMultiplierLabel(fan), value: fan.multiplier, delta: 0 },
    { label: `× 底分 ${opts.baseScore} = ${score} 分`, value: score, delta: 0 },
    {
      label:
        from === null
          ? `自摸（${payers.length} 家各付 ${score}）`
          : `点炮（${seatName(from)}独付 ${score}）`,
      value: score,
      delta: from === null ? score * payers.length : score,
    },
  ];

  return { items, delta, fan };
}

/** 一位胡牌候选（一炮多响时按数组顺序等于胡牌序位）。 */
export interface HuCandidate {
  seat: Seat;
  ctx: HuContext;
}

/** 一炮多响结算结果：`per` 保留每家的独立明细，供事件逐家上报。 */
export interface MultiHuResult extends ScoreResult {
  /** 每家独立结算（顺序 = 胡牌序位）。 */
  per: ScoreResult[];
}

/**
 * 一炮多响统一结算：每位胡家**独立**按自己的 `k` 与番型赔付，点炮者合计付。
 *
 * ★ 序位 `k` 必须由调用方**显式**给出（`baseK`），不许从 `state.winOrder.length` 推。
 * 曾经用 `state.winOrder.length + index + 1` 时，只要调用方先把本批 winner push 进
 * `winOrder` 再调本函数，`k` 就会从 `1,2` 变成 `2,3` —— **总额整体翻倍而零和仍成立**，
 * 这种 bug 测不出来。现在 `baseK` 显式 + `winOrder` 去重断言双重锁死。
 *
 * @param state 当前状态
 * @param from 点炮者；`null` = 自摸（此时只应有一个候选）
 * @param candidates 胡牌候选（顺序 = 胡牌序位）
 * @param baseK 本批第一位胡家的序位（1..3），调用方在 push 进 `winOrder` **之前**取
 * @param overrides 结算参数覆盖
 */
export function payHu(
  state: MahjongState,
  from: Seat | null,
  candidates: readonly HuCandidate[],
  baseK = 1,
  overrides?: Partial<ScoringOptions>,
): MultiHuResult {
  if (from === null && candidates.length > 1) {
    throw new InvariantError(
      `自摸不可能多家同时胡：from=null 但候选 ${candidates.length} 家（${candidates
        .map((item) => seatName(item.seat))
        .join('、')}）`,
    );
  }

  const delta = [0, 0, 0, 0];
  const items: SettleItem[] = [];
  const per: ScoreResult[] = [];
  let lastFan: FanResult | null = null;

  candidates.forEach((candidate, index) => {
    if (state.winOrder.includes(candidate.seat)) {
      throw new InvariantError(
        `${seatName(candidate.seat)} 已在 winOrder 里，重复结算（调用方顺序应为：先算钱，后 push winOrder）`,
      );
    }
    const k = baseK + index;
    const result = scoreWin(state, candidate.seat, from, candidate.ctx, k, overrides);
    for (let seat = 0; seat < delta.length; seat += 1) {
      delta[seat] += result.delta[seat];
    }
    items.push({ label: `—— ${seatName(candidate.seat)} 胡牌 ——`, value: 0, delta: 0 });
    items.push(...result.items);
    per.push(result);
    lastFan = result.fan;
  });

  const fan: FanResult = lastFan ?? {
    items: [],
    mainFan: 0,
    mainName: '平胡',
    bonusFan: 0,
    bloodFan: 0,
    rawFan: 0,
    totalFan: 0,
    multiplier: 0,
    score: 0,
  };

  assertZeroSum(delta);
  return { items, delta, fan, per };
}

/**
 * 杠分（刮风下雨）即时结算。
 *
 * | 杠型 | 金额 | 付款方 | 总收（B=1） |
 * |---|---|---|---|
 * | 直杠（明杠） | `2 × B` | 点杠者独付 | 2 |
 * | 暗杠 | `2 × B` | 其余未胡各家各付 | 6 |
 * | 补杠 | `1 × B` | 其余未胡各家各付 | 3 |
 *
 * 梯度：暗杠 6 > 补杠 3 > 直杠 2。GDD 原口径「暗杠 1×B」会让暗杠与补杠总收同为 3，
 * 与「暗杠远比补杠难」的直觉冲突，故按 PRD v1.2 与 team-lead 裁决抬到 `2×B`。
 *
 * @param state 当前状态
 * @param seat 杠牌者
 * @param kind 杠型
 * @param from 直杠时为点杠者，其余为 `null`
 * @param overrides 结算参数覆盖
 */
export function payGang(
  state: MahjongState,
  seat: Seat,
  kind: MeldKind,
  from: Seat | null,
  overrides?: Partial<ScoringOptions>,
): GangResult {
  const opts = resolveScoringOptions(state, overrides);
  const delta = [0, 0, 0, 0];

  const enabled =
    state.config.enableKongScore && !(kind === 'gangBu' && !state.config.enableAddedKongPay);
  if (!enabled) {
    return { items: [{ label: `${GANG_LABEL[kind]}：杠分已关闭`, value: 0, delta: 0 }], delta };
  }

  // 单价梯度：直杠 2×B（放杠者独付）、暗杠 2×B（其余各家各付）、补杠 1×B（其余各家各付）。
  // 按 GDD 原口径暗杠与补杠同为 1×B 时，暗杠总收 3B = 补杠总收 3B，
  // 而补杠（碰后补第四张）明显比暗杠（自己摸齐四张）容易，同价不合理，故暗杠抬到 2×B。
  const per =
    kind === 'gangMing'
      ? 2 * opts.baseScore
      : kind === 'gangAn'
        ? 2 * opts.baseScore
        : opts.baseScore;

  // ⚠️ 静默零收付必须炸：`gangMing` 的付款方就是点杠者，没有点杠者却收杠分
  // 会导致「分数凭空消失」（四家全 0，`assertZeroSum` 照样通过）。
  if (kind === 'gangMing' && from === null) {
    throw new InvariantError(
      `直杠必须有付款方：${seatName(seat)} 的直杠 from=null（点杠者丢失，杠分将凭空消失）`,
    );
  }

  const payers: Seat[] =
    kind === 'gangMing'
      ? from === null
        ? []
        : [from]
      : activeSeats(state.huFlags).filter((candidate) => candidate !== seat);

  for (const payer of payers) {
    delta[payer] -= per;
    delta[seat] += per;
  }

  assertZeroSum(delta);
  return {
    items: [
      {
        label:
          kind === 'gangMing'
            ? `${GANG_LABEL[kind]}：${payers.length > 0 ? seatName(payers[0]) : '无人'}独付 ${per}`
            : `${GANG_LABEL[kind]}：${payers.length} 家各付 ${per}`,
        value: per,
        delta: per * payers.length,
      },
    ],
    delta,
  };
}

/** 是否花猪：未胡且手里（或副露）仍有缺门花色的牌。 */
export function isHuaZhu(state: MahjongState, seat: Seat): boolean {
  if (state.huFlags[seat]) {
    return false;
  }
  const missing = state.missing[seat];
  if (missing === null) {
    return false;
  }
  if (hasSuit(state.counts[seat], missing)) {
    return true;
  }
  return state.melds[seat].some((meld) => Math.floor(meld.tile / 9) === missing);
}

/**
 * 流局结算（查花猪 / 查大叫 / 幸存奖励）。
 *
 * ```
 * 查花猪：  2 × B   花猪 → 每位「非花猪且未胡」玩家（各付一份）
 * 查大叫：  1 × B   未听牌者 → 每位「已听牌」玩家（各付一份）
 * 幸存奖励：1 × B   每位「已胡」玩家 → 每位「幸存（未胡）」玩家（各付一份）
 * ```
 * 花猪若同时未听牌：**只按花猪罚**（TASKS s15），不重复收查叫。
 *
 * @param state 当前状态
 * @param overrides 结算参数覆盖
 */
export function settleDraw(
  state: MahjongState,
  overrides?: Partial<ScoringOptions>,
): DrawSettleResult {
  const opts = resolveScoringOptions(state, overrides);
  const B = opts.baseScore;
  const delta = [0, 0, 0, 0];
  const items: SettleItem[] = [];

  const huSeats = activeSeats(state.huFlags.map((flag) => !flag)); // 已胡
  const alive = activeSeats(state.huFlags); // 未胡（幸存）
  const huaZhu = alive.filter((seat) => isHuaZhu(state, seat));
  const normal = alive.filter((seat) => !huaZhu.includes(seat));
  const ready = normal.filter((seat) => isTenpai(state.counts[seat], state.melds[seat].length));
  const notReady = normal.filter((seat) => !ready.includes(seat));

  if (state.config.enableDrawPenalty) {
    // ① 查花猪
    for (const seat of huaZhu) {
      const payees = normal;
      for (const payee of payees) {
        delta[seat] -= 2 * B;
        delta[payee] += 2 * B;
      }
      items.push({
        label: `查花猪：${seatName(seat)} 向 ${payees.length} 家各赔 ${2 * B}`,
        value: 2 * B,
        delta: -2 * B * payees.length,
      });
    }

    // ② 查大叫
    for (const seat of notReady) {
      for (const payee of ready) {
        delta[seat] -= B;
        delta[payee] += B;
      }
      if (ready.length > 0) {
        items.push({
          label: `查大叫：${seatName(seat)} 未听牌，向 ${ready.length} 家各赔 ${B}`,
          value: B,
          delta: -B * ready.length,
        });
      }
    }
  }

  // ③ 幸存奖励（已胡 → 幸存，每对一份）
  if (state.config.enableSurviveBonus && huSeats.length > 0 && alive.length > 0) {
    for (const payer of huSeats) {
      for (const payee of alive) {
        delta[payer] -= B;
        delta[payee] += B;
      }
    }
    items.push({
      label: `幸存奖励：${huSeats.length} 位已胡玩家向 ${alive.length} 位幸存者各付 ${B}`,
      value: B,
      delta: B * huSeats.length * alive.length,
    });
  }

  assertZeroSum(delta);
  return { items, delta, huaZhu, notReady, ready };
}

/**
 * 追加一局成绩到 8 局总分表（返回累计总分，最后一行 = 全部局之和）。
 *
 * @param matchScores 既有累计表（每行是当时的总分）
 * @param roundDelta 本局四家 `delta`
 */
export function appendRoundScore(
  matchScores: readonly number[][],
  roundDelta: readonly number[],
): number[][] {
  const last = matchScores.length > 0 ? matchScores[matchScores.length - 1] : [0, 0, 0, 0];
  const nextRow = last.map((value, index) => value + (roundDelta[index] ?? 0));
  return [...matchScores.map((row) => row.slice()), nextRow];
}

/** 取 8 局总分的最终一行。 */
export function totalMatchScores(matchScores: readonly number[][]): number[] {
  if (matchScores.length === 0) {
    return [0, 0, 0, 0];
  }
  return matchScores[matchScores.length - 1].slice();
}
