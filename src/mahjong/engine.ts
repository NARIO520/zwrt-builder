/**
 * 麻将状态机（T03.1–T03.4 / T03.6）。纯函数 reducer，零 DOM、零 `Math.random`、零 `Date.now`。
 *
 * 设计要点（ARCHITECTURE §1.3 / §4.1 / §15.2）：
 * - `mahjongReducer(state, action) → { state, events }`，每次成功 reduce `rev += 1`。
 * - **非法动作不抛异常**：返回原 state（同一引用）+ 一条 `rejected` 事件。
 * - `advanceTurn()` 是**唯一**的回合推进出口，任何地方不许手写 `(seat + 1) % 4`。
 * - 血战到底：胡牌者冻结（`huFlags`），`activeSeats` 收敛；只剩 1 家立即结束且**不查叫**。
 * - 一炮多响：`resolveClaims` 收集候选后交给 `score.payHu` 统一赔付。
 * - 自摸/天胡/地胡/杠上开花在摸牌后**自动判胡**（四川规则不允许弃胡），避免 AI 遗漏导致卡死。
 * - 步数护栏 `MAX_STEPS_PER_ROUND`：超限抛 `InvariantError`，绝不死循环。
 */

import { InvariantError, assertLegal } from '../core/assert';
import type { Seat } from '../core/types';
import { MAHJONG_SEAT_NAME, advanceSeat, allSeats, seatDistance } from '../core/types';
import { MAHJONG_DEFAULT } from '../game/config';
import { deal } from './deal';
import { calcMainFan, meldTiles } from './fan';
import type { HuContext } from './fan';
import { canWin, canWinWith, isTenpai } from './hu';
import {
  appendRoundScore,
  payGang,
  payHu,
  seatName,
  settleDraw,
} from './score';
import { hasSuit, suitOf } from './tiles';
import { MAX_STEPS_PER_ROUND, activeSeats, createMahjongState } from './types';
import type {
  Claim,
  ClaimKind,
  ClaimWindow,
  MahjongAction,
  MahjongEvent,
  MahjongPhase,
  MahjongState,
  Meld,
} from './types';

/** 一场几局。 */
export const MATCH_ROUNDS = 8;

/** 一局的座位列表（麻将固定 4 家）。 */
const SEATS: readonly Seat[] = allSeats(4);

/** reduce 返回值。 */
export interface MahjongReduceResult {
  state: MahjongState;
  events: MahjongEvent[];
}

/** 校验结果。 */
export interface ValidateResult {
  ok: boolean;
  reason: string;
}

const OK: ValidateResult = { ok: true, reason: '' };

function fail(reason: string): ValidateResult {
  return { ok: false, reason };
}

// ---------------------------------------------------------------------------
// 深拷贝（reducer 绝不修改入参）
// ---------------------------------------------------------------------------

function cloneClaimWindow(window: ClaimWindow | null): ClaimWindow | null {
  if (!window) {
    return null;
  }
  return {
    tile: window.tile,
    from: window.from,
    eligible: window.eligible.slice(),
    received: { ...window.received },
  };
}

function cloneState(state: MahjongState): MahjongState {
  return {
    ...state,
    wall: state.wall.slice(),
    counts: state.counts.map((counts) => counts.slice()),
    melds: state.melds.map((melds) => melds.map((meld) => ({ ...meld }))),
    missing: state.missing.slice(),
    river: state.river.slice(),
    huFlags: state.huFlags.slice(),
    winOrder: state.winOrder.slice(),
    roundDelta: state.roundDelta.slice(),
    matchScores: state.matchScores.map((row) => row.slice()),
    drawCounts: state.drawCounts.slice(),
    claim: cloneClaimWindow(state.claim),
    robGang: cloneClaimWindow(state.robGang),
    config: { ...state.config },
  };
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function applyDelta(draft: MahjongState, delta: readonly number[]): void {
  for (let seat = 0; seat < draft.roundDelta.length; seat += 1) {
    draft.roundDelta[seat] += delta[seat] ?? 0;
  }
}

function totalCount(counts: readonly number[]): number {
  return counts.reduce((sum, value) => sum + value, 0);
}

/** 该座位是否还有缺门花色的牌（缺门牌必须先打完）。 */
function mustDiscardMissing(state: MahjongState, seat: Seat): boolean {
  const missing = state.missing[seat];
  if (missing === null) {
    return false;
  }
  return hasSuit(state.counts[seat], missing);
}

/** 牌是否属于该座位的缺门花色（缺门牌不可碰/杠）。 */
function isMissingTile(state: MahjongState, seat: Seat, tile: number): boolean {
  const missing = state.missing[seat];
  return missing !== null && suitOf(tile) === missing;
}

/** 缺门信息（传给 hu.ts 的分层判定）。 */
function missingInfo(state: MahjongState, seat: Seat): { missingSuit: number | null; meldTiles: number[] } {
  return {
    missingSuit: state.missing[seat],
    meldTiles: meldTiles(state.melds[seat]),
  };
}

// ---------------------------------------------------------------------------
// 唯一回合推进出口
// ---------------------------------------------------------------------------

/**
 * 取 `from` 之后的下一位「未胡」座位。
 *
 * @param state 当前状态
 * @param from 起点座位（可为已胡者）
 */
export function nextActiveSeat(state: MahjongState, from: Seat): Seat {
  let seat = from;
  for (let step = 0; step < 4; step += 1) {
    seat = advanceSeat(seat, 4);
    if (!state.huFlags[seat]) {
      return seat;
    }
  }
  return from; // 理论上不可达（至少 1 家未胡才会继续轮转）
}

/**
 * 回合推进：把 `turn` 交给下一位未胡玩家并摸牌。
 *
 * ⚠️ 这是**唯一**允许计算「下一家」的地方；别处手写 `(seat + 1) % 4` 一律视为 bug。
 *
 * @param draft 可变草稿
 * @param events 事件收集器
 * @param from 当前回合者（其下家将接手）
 */
export function advanceTurn(draft: MahjongState, events: MahjongEvent[], from: Seat): void {
  const alive = activeSeats(draft.huFlags);
  if (alive.length <= 1) {
    finishRound(draft, events, 'lastStanding');
    return;
  }
  draft.turn = nextActiveSeat(draft, from);
  drawForCurrent(draft, events, false);
}

/** 正常摸牌（末尾 pop）/ 杠后补摸（头部 shift）；摸完牌后自动判自摸，否则进入出牌阶段。 */
function drawForCurrent(draft: MahjongState, events: MahjongEvent[], fromTail: boolean): void {
  const seat = draft.turn;
  draft.phase = fromTail ? 'KongSupplement' : 'Draw';

  if (draft.wall.length === 0) {
    endRoundByDraw(draft, events);
    return;
  }

  const tile = fromTail ? draft.wall.shift() : draft.wall.pop();
  assertLegal(tile !== undefined, '摸牌时牌墙为空（wall.length 校验失效）');
  draft.counts[seat][tile] += 1;
  draft.drawCount += 1;
  draft.drawCounts[seat] += 1;
  events.push({ type: 'drawn', rev: draft.rev, seat, tile, fromTail });

  // ★ 海底捞月规格（team-lead 确认）：**任何**摸牌动作之后 `wall.length === 0` 都算海底，
  // 包含杠后补摸（`fromTail === true`）。所以这里判的是「摸完之后牌墙是否空」，
  // 而不是「这是不是常规摸牌」。
  const isLastTile = draft.wall.length === 0;
  if (canWin(draft.counts[seat], draft.melds[seat].length, missingInfo(draft, seat))) {
    settleSelfDraw(draft, events, seat, {
      isSelfDraw: true,
      isHeavenly: false,
      isEarthly: !fromTail && seat !== draft.dealer && draft.drawCounts[seat] === 1,
      drewFromGang: fromTail,
      isLastTile,
      isRobGang: false,
    });
    return;
  }

  draft.phase = 'Discard';
}

// ---------------------------------------------------------------------------
// 事件负载
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 胡牌
// ---------------------------------------------------------------------------

interface HuFlags {
  isSelfDraw: boolean;
  isHeavenly: boolean;
  isEarthly: boolean;
  drewFromGang: boolean;
  isLastTile: boolean;
  isRobGang: boolean;
}

function buildHuContext(draft: MahjongState, seat: Seat, winTile: number, flags: HuFlags): HuContext {
  const counts = draft.counts[seat].slice();
  if (!flags.isSelfDraw) {
    counts[winTile] += 1; // 点炮/抢杠的牌不在暗手里
  }
  return {
    counts,
    melds: draft.melds[seat].map((meld) => ({ ...meld })),
    isSelfDraw: flags.isSelfDraw,
    isHeavenly: flags.isHeavenly,
    isEarthly: flags.isEarthly,
    drewFromGang: flags.drewFromGang,
    isLastTile: flags.isLastTile,
    isRobGang: flags.isRobGang,
  };
}

/** 自摸胡：摸牌后自动判胡的落点。 */
function settleSelfDraw(draft: MahjongState, events: MahjongEvent[], seat: Seat, flags: HuFlags): void {
  const winTile = winningTileOfSelfDraw(draft, seat);
  settleHu(draft, events, seat, null, winTile, flags);
}

/** 自摸时「胡的那张」= 刚摸到的牌（摸牌后 counts 已加 1，此处还原牌 id）。 */
function winningTileOfSelfDraw(draft: MahjongState, seat: Seat): number {
  // 摸牌阶段刚加入的那张：取 draft 中记录的最近摸牌不现实，
  // 因此按「去掉任意一张后仍是胡牌」反推；这种反推在自摸时唯一且开销极小。
  const counts = draft.counts[seat];
  for (let tile = 0; tile < counts.length; tile += 1) {
    if (counts[tile] === 0) {
      continue;
    }
    counts[tile] -= 1;
    const stillWin = canWin(counts, draft.melds[seat].length, missingInfo(draft, seat));
    counts[tile] += 1;
    if (!stillWin) {
      return tile;
    }
  }
  // 任何一张去掉都能胡（多解），取第一张非零牌即可：番型与牌 id 无关。
  for (let tile = 0; tile < counts.length; tile += 1) {
    if (counts[tile] > 0) {
      return tile;
    }
  }
  return 0;
}

/**
 * 单家胡牌落账（内部统一入口）。
 *
 * @param from 点炮/抢杠者；`null` = 自摸
 */
function settleHu(
  draft: MahjongState,
  events: MahjongEvent[],
  seat: Seat,
  from: Seat | null,
  winTile: number,
  flags: HuFlags,
): void {
  const ctx = buildHuContext(draft, seat, winTile, flags);
  // ★ 顺序锁死：先算钱（baseK 显式传入），后 push winOrder。反过来会让 k 整体 +1。
  const result = payHu(draft, from, [{ seat, ctx }], draft.winOrder.length + 1);
  applyDelta(draft, result.delta);
  draft.huFlags[seat] = true;
  draft.winOrder.push(seat);

  events.push({
    type: 'hu',
    rev: draft.rev,
    seat,
    from,
    tile: winTile,
    fan: {
      names: result.fan.items.map((item) => item.name),
      totalFan: result.fan.totalFan,
      multiplier: result.fan.multiplier,
      score: result.fan.score,
    },
    delta: result.delta.slice(),
  });

  draft.phase = 'CheckRemainAlive';
  continueAfterHu(draft, events, from === null ? seat : from);
}

/** 一炮多响：多家同时胡同一张牌，各自按自己的序位独立算番。 */
function settleMultiHu(
  draft: MahjongState,
  events: MahjongEvent[],
  from: Seat,
  winTile: number,
  winners: readonly Seat[],
): void {
  // 序位按「距打牌者逆时针近者优先」排，保证 `winOrder` 序位不漂移。
  const ordered = winners
    .slice()
    .sort((a, b) => seatDistance(from, a, 4) - seatDistance(from, b, 4));

  const candidates = ordered.map((seat) => ({
    seat,
    ctx: buildHuContext(draft, seat, winTile, {
      isSelfDraw: false,
      isHeavenly: false,
      isEarthly: false,
      drewFromGang: false,
      isLastTile: false,
      isRobGang: false,
    }),
  }));

  // ★★ 顺序锁死（架构师 T02 复审 #1）：**先算钱，后 push winOrder**。
  // `baseK` 在此刻取；一旦先把 winner push 进 winOrder，`k` 会整体 +1 且零和仍然成立。
  const baseK = draft.winOrder.length + 1;
  const settled = payHu(draft, from, candidates, baseK);
  applyDelta(draft, settled.delta);

  ordered.forEach((seat, index) => {
    draft.huFlags[seat] = true;
    draft.winOrder.push(seat);
    const one = settled.per[index];
    events.push({
      type: 'hu',
      rev: draft.rev,
      seat,
      from,
      tile: winTile,
      fan: {
        names: one.fan.items.map((item) => item.name),
        totalFan: one.fan.totalFan,
        multiplier: one.fan.multiplier,
        score: one.fan.score,
      },
      delta: one.delta.slice(),
      winOrder: draft.winOrder.slice(),
    });
  });

  draft.phase = 'CheckRemainAlive';
  continueAfterHu(draft, events, from);
}

/** 胡牌之后：只剩 1 家 → 结束（不查叫）；否则从 `from` 的下家继续摸牌。 */
function continueAfterHu(draft: MahjongState, events: MahjongEvent[], from: Seat): void {
  if (activeSeats(draft.huFlags).length <= 1) {
    finishRound(draft, events, 'lastStanding');
    return;
  }
  draft.turn = nextActiveSeat(draft, from);
  drawForCurrent(draft, events, false);
}

// ---------------------------------------------------------------------------
// 流局与收尾
// ---------------------------------------------------------------------------

function endRoundByDraw(draft: MahjongState, events: MahjongEvent[]): void {
  draft.phase = 'FlowEnd';
  const settled = settleDraw(draft);
  applyDelta(draft, settled.delta);
  events.push({
    type: 'drawGame',
    rev: draft.rev,
    reason: 'wallEmpty',
    delta: settled.delta.slice(),
  });
  finishRound(draft, events, 'draw');
}

/**
 * 收尾：累计本场总分，决定 `RoundOver` 还是 `MatchSettled`（8 局打满）。
 */
function finishRound(
  draft: MahjongState,
  events: MahjongEvent[],
  reason: 'allHu' | 'lastStanding' | 'draw',
): void {
  draft.matchScores = appendRoundScore(draft.matchScores, draft.roundDelta);
  draft.phase = draft.matchRound >= MATCH_ROUNDS ? 'MatchSettled' : 'RoundOver';
  draft.claim = null;
  draft.robGang = null;
  draft.pendingGangTile = null;
  events.push({
    type: 'settled',
    rev: draft.rev,
    reason,
    roundDelta: draft.roundDelta.slice(),
    matchScores: draft.matchScores.map((row) => row.slice()),
  });
}

// ---------------------------------------------------------------------------
// 响应窗口
// ---------------------------------------------------------------------------

/** 计算某张弃牌的全部合法申报者（缺门牌不可碰/杠；胡需缺门已打完）。 */
function computeEligible(state: MahjongState, tile: number, from: Seat): Seat[] {
  const eligible: Seat[] = [];
  for (const seat of SEATS) {
    if (seat === from || state.huFlags[seat]) {
      continue;
    }
    const info = missingInfo(state, seat);
    const canHuIt = canWinWith(state.counts[seat], tile, state.melds[seat].length, info);
    const blocked = isMissingTile(state, seat, tile);
    const canPengIt = !blocked && state.counts[seat][tile] >= 2;
    // F-2：杠门槛 `wall.length >= 1`（不是 2）。按 >=2，补摸后牌墙至少剩 1 张，
    // 「海底捞月含杠后补摸」就成了一条永不生效的死条款。
    const canGangIt = !blocked && state.counts[seat][tile] >= 3 && state.wall.length >= 1;
    if (canHuIt || canPengIt || canGangIt) {
      eligible.push(seat);
    }
  }
  return eligible;
}

/** 打出牌后开响应窗口；无人可申报则直接推进回合。 */
function openClaimWindow(draft: MahjongState, events: MahjongEvent[], tile: number, from: Seat): void {
  const eligible = computeEligible(draft, tile, from);
  if (eligible.length === 0) {
    draft.claim = null;
    draft.phase = 'NextTurn';
    advanceTurn(draft, events, from);
    return;
  }
  draft.phase = 'ClaimWindow';
  draft.claim = { tile, from, eligible, received: {} };
}

/**
 * 响应窗口仲裁（优先级：胡 > 直杠 > 碰 > 过；同级按距打牌者逆时针近者优先）。
 *
 * @param draft 可变草稿
 * @param events 事件收集器
 */
export function resolveClaims(draft: MahjongState, events: MahjongEvent[]): void {
  const claim = draft.claim;
  if (!claim) {
    return;
  }
  const claims: Claim[] = claim.eligible
    .map((seat) => claim.received[seat])
    .filter((item): item is Claim => item !== undefined);

  const byDistance = (a: Claim, b: Claim): number =>
    seatDistance(claim.from, a.seat, 4) - seatDistance(claim.from, b.seat, 4);

  const huClaims = claims.filter((item) => item.kind === 'hu').sort(byDistance);
  if (huClaims.length > 0) {
    const tile = claim.tile;
    const from = claim.from;
    draft.claim = null;
    settleMultiHu(
      draft,
      events,
      from,
      tile,
      huClaims.map((item) => item.seat),
    );
    return;
  }

  const gangClaim = claims.filter((item) => item.kind === 'gangMing').sort(byDistance)[0];
  if (gangClaim) {
    const tile = claim.tile;
    const from = claim.from;
    draft.claim = null;
    meldFromDiscard(draft, events, gangClaim.seat, tile, from, 'gangMing');
    return;
  }

  const pengClaim = claims.filter((item) => item.kind === 'peng').sort(byDistance)[0];
  if (pengClaim) {
    const tile = claim.tile;
    const from = claim.from;
    draft.claim = null;
    meldFromDiscard(draft, events, pengClaim.seat, tile, from, 'peng');
    return;
  }

  // 全员放弃 → 下家摸牌
  const from = claim.from;
  draft.claim = null;
  draft.phase = 'NextTurn';
  advanceTurn(draft, events, from);
}

/** 从弃牌完成碰/直杠：移走牌河最后一张、扣暗手、补副露，再决定是否补摸。 */
function meldFromDiscard(
  draft: MahjongState,
  events: MahjongEvent[],
  seat: Seat,
  tile: number,
  from: Seat,
  kind: 'peng' | 'gangMing',
): void {
  const hand = draft.counts[seat];
  hand[tile] -= kind === 'peng' ? 2 : 3;
  assertLegal(hand[tile] >= 0, `碰/杠后手牌为负（seat ${seat} tile ${tile}）`);

  draft.melds[seat] = [...draft.melds[seat], { kind, tile, from }];
  removeLastDiscard(draft, from);
  draft.turn = seat;

  if (kind === 'peng') {
    events.push({ type: 'peng', rev: draft.rev, seat, tile, from });
    draft.phase = 'Discard';
    return;
  }

  const gang = payGang(draft, seat, 'gangMing', from);
  applyDelta(draft, gang.delta);
  events.push({
    type: 'gang',
    rev: draft.rev,
    seat,
    kind: 'gangMing',
    tile,
    from,
    delta: gang.delta.slice(),
  });
  draft.lastGangSeat = seat;
  drawForCurrentFrom(draft, events, seat);
}

/** 杠后补摸（从牌墙头部取）。 */
function drawForCurrentFrom(draft: MahjongState, events: MahjongEvent[], seat: Seat): void {
  draft.turn = seat;
  drawForCurrent(draft, events, true);
}

function removeLastDiscard(draft: MahjongState, seat: Seat): void {
  for (let index = draft.river.length - 1; index >= 0; index -= 1) {
    if (draft.river[index].seat === seat) {
      draft.river.splice(index, 1);
      return;
    }
  }
}

/** 抢杠窗口：只有能胡该牌的人有资格。 */
function openRobGangWindow(
  draft: MahjongState,
  seat: Seat,
  tile: number,
  events: MahjongEvent[],
): boolean {
  const eligible: Seat[] = [];
  for (const other of SEATS) {
    if (other === seat || draft.huFlags[other]) {
      continue;
    }
    if (canWinWith(draft.counts[other], tile, draft.melds[other].length, missingInfo(draft, other))) {
      eligible.push(other);
    }
  }
  if (eligible.length === 0) {
    return false;
  }
  draft.robGang = { tile, from: seat, eligible, received: {} };
  draft.pendingGangTile = tile;
  draft.phase = 'KongSupplement';
  // ★ F-1：补杠的第 4 张**必须进牌河**（语义上它就是一次弃牌，与下面 `discarded{afterGang}`
  // 事件对齐）。否则抢杠窗口期间状态里会永久少 1 张：
  //   Σcounts + wall + 副露折算 + river === 107。
  // 抢杠成功 → 牌留在河里（等价点炮）；全 pass → 由 `resolveRobGang` 先 `removeLastDiscard`
  // 再升格为副露，守恒自动恢复。
  draft.river = [...draft.river, { seat, tile, afterGang: true }];
  events.push({
    type: 'discarded',
    rev: draft.rev,
    seat,
    tile,
    afterGang: true,
  });
  return true;
}

/** 抢杠窗口仲裁：有人胡 → 杠取消；全过 → 正常补杠。 */
function resolveRobGang(draft: MahjongState, events: MahjongEvent[]): void {
  const window = draft.robGang;
  if (!window) {
    return;
  }
  const winners = window.eligible.filter((seat) => window.received[seat]?.kind === 'hu');
  const gangSeat = window.from;
  const tile = window.tile;
  draft.robGang = null;
  draft.pendingGangTile = null;

  if (winners.length > 0) {
    // 抢杠胡：杠取消，副露仍是碰，不收杠分，第 4 张不回牌墙
    const ordered = winners
      .slice()
      .sort((a, b) => seatDistance(gangSeat, a, 4) - seatDistance(gangSeat, b, 4));
    const candidates = ordered.map((seat) => ({
      seat,
      ctx: buildHuContext(draft, seat, tile, {
        isSelfDraw: false,
        isHeavenly: false,
        isEarthly: false,
        drewFromGang: false,
        isLastTile: false,
        isRobGang: true,
      }),
    }));

    // ★ 顺序同 settleMultiHu：先算钱，后 push winOrder。
    const baseK = draft.winOrder.length + 1;
    const settled = payHu(draft, gangSeat, candidates, baseK);
    applyDelta(draft, settled.delta);

    ordered.forEach((seat, index) => {
      draft.huFlags[seat] = true;
      draft.winOrder.push(seat);
      const one = settled.per[index];
      events.push({
        type: 'hu',
        rev: draft.rev,
        seat,
        from: gangSeat,
        tile,
        fan: {
          names: one.fan.items.map((item) => item.name),
          totalFan: one.fan.totalFan,
          multiplier: one.fan.multiplier,
          score: one.fan.score,
        },
        delta: one.delta.slice(),
        winOrder: draft.winOrder.slice(),
      });
    });

    draft.phase = 'CheckRemainAlive';
    continueAfterHu(draft, events, gangSeat);
    return;
  }

  // 全 pass → 牌不能留在河里（它马上要变成副露的第 4 张），先撤回再升格。
  // ⚠️ 只在这里撤：直接补杠（无人可抢，`handleGang` 走 `completeAddedGang`）根本没进河。
  removeLastDiscard(draft, gangSeat);
  completeAddedGang(draft, events, gangSeat, tile);
}

/** 完成补杠（抢杠窗口全过后）。 */
function completeAddedGang(draft: MahjongState, events: MahjongEvent[], seat: Seat, tile: number): void {
  const index = draft.melds[seat].findIndex((meld) => meld.kind === 'peng' && meld.tile === tile);
  assertLegal(index >= 0, `补杠失败：座位 ${seat} 没有 ${tile} 的碰`);
  const upgraded: Meld = { ...draft.melds[seat][index], kind: 'gangBu' };
  draft.melds[seat] = draft.melds[seat].map((meld, i) => (i === index ? upgraded : meld));

  const gang = payGang(draft, seat, 'gangBu', null);
  applyDelta(draft, gang.delta);
  events.push({
    type: 'gang',
    rev: draft.rev,
    seat,
    kind: 'gangBu',
    tile,
    from: null,
    delta: gang.delta.slice(),
  });
  draft.lastGangSeat = seat;
  drawForCurrentFrom(draft, events, seat);
}

// ---------------------------------------------------------------------------
// 动作校验
// ---------------------------------------------------------------------------

/**
 * 动作合法性校验（引擎内部与 UI 预判共用）。
 *
 * @param state 当前状态
 * @param action 待校验动作
 */
export function validateAction(state: MahjongState, action: MahjongAction): ValidateResult {
  switch (action.type) {
    case 'START_MATCH':
    case 'BACK_TO_IDLE':
      return OK;
    case 'START_ROUND':
    case 'NEXT_ROUND':
      return state.phase === 'RoundOver' ? OK : fail('当前不在局间，无法开新局');
    case 'CHOOSE_MISSING': {
      if (state.phase !== 'DeclaringMissing') {
        return fail('当前不是定缺阶段');
      }
      if (state.missing[action.seat] !== null) {
        return fail(`${seatName(action.seat)} 已经定过缺`);
      }
      if (![0, 1, 2].includes(action.suit)) {
        return fail(`花色非法：${action.suit}`);
      }
      return OK;
    }
    case 'DISCARD': {
      if (state.phase !== 'Discard') {
        return fail('当前不是出牌阶段');
      }
      if (state.turn !== action.seat) {
        return fail(`现在不该 ${seatName(action.seat)} 出牌`);
      }
      if (state.huFlags[action.seat]) {
        return fail(`${seatName(action.seat)} 已胡，不能再出牌`);
      }
      if (state.counts[action.seat][action.tile] <= 0) {
        return fail(`${seatName(action.seat)} 手里没有这张牌`);
      }
      if (mustDiscardMissing(state, action.seat) && !isMissingTile(state, action.seat, action.tile)) {
        return fail('手里还有缺门牌，必须先打缺门');
      }
      return OK;
    }
    case 'GANG': {
      if (state.phase !== 'Discard') {
        return fail('当前不是出牌阶段，不能杠');
      }
      if (state.turn !== action.seat) {
        return fail(`现在不该 ${seatName(action.seat)} 杠`);
      }
      if (state.wall.length < 1) {
        return fail('牌墙剩余不足，不能杠');
      }
      // PRD §3.1.2：缺门牌不能碰、不能杠（与碰/直杠同一口径，暗杠与补杠也受限）
      if (isMissingTile(state, action.seat, action.tile)) {
        return fail('缺门牌不能杠');
      }
      if (state.counts[action.seat][action.tile] >= 4) {
        return OK;
      }
      const hasPeng = state.melds[action.seat].some(
        (meld) => meld.kind === 'peng' && meld.tile === action.tile,
      );
      if (hasPeng && state.counts[action.seat][action.tile] >= 1) {
        return OK;
      }
      return fail('既不满足暗杠也不满足补杠');
    }
    case 'CLAIM': {
      const window = state.robGang ?? state.claim;
      if (!window) {
        return fail('当前没有响应窗口');
      }
      if (!window.eligible.includes(action.seat)) {
        return fail(`${seatName(action.seat)} 不在响应窗口内`);
      }
      if (window.received[action.seat]) {
        return fail(`${seatName(action.seat)} 已经申报过`);
      }
      return validateClaimKind(state, action.seat, window, action.kind);
    }
    case 'CLAIM_TIMEOUT': {
      const window = state.robGang ?? state.claim;
      return window ? OK : fail('当前没有响应窗口');
    }
    default:
      return fail('未知动作');
  }
}

function validateClaimKind(
  state: MahjongState,
  seat: Seat,
  window: ClaimWindow,
  kind: ClaimKind,
): ValidateResult {
  if (kind === 'pass') {
    return OK;
  }
  if (kind === 'hu') {
    const ok = canWinWith(
      state.counts[seat],
      window.tile,
      state.melds[seat].length,
      missingInfo(state, seat),
    );
    return ok ? OK : fail('牌型不成立或缺门未打完，不能胡');
  }
  if (window === state.robGang) {
    return fail('抢杠窗口只能申报胡或过');
  }
  if (kind === 'peng') {
    if (isMissingTile(state, seat, window.tile)) {
      return fail('缺门牌不能碰');
    }
    return state.counts[seat][window.tile] >= 2 ? OK : fail('手牌不足，不能碰');
  }
  if (kind === 'gangMing') {
    if (isMissingTile(state, seat, window.tile)) {
      return fail('缺门牌不能杠');
    }
    if (state.wall.length < 1) {
      return fail('牌墙剩余不足，不能杠');
    }
    return state.counts[seat][window.tile] >= 3 ? OK : fail('手牌不足，不能杠');
  }
  return fail('未知申报类型');
}

// ---------------------------------------------------------------------------
// 合法动作枚举（AI / UI 共用）
// ---------------------------------------------------------------------------

/**
 * 某座位此刻的合法动作列表。
 *
 * @param state 当前状态
 * @param seat 座位
 */
export function legalActions(state: MahjongState, seat: Seat): MahjongAction[] {
  const actions: MahjongAction[] = [];

  if (state.phase === 'DeclaringMissing') {
    if (state.missing[seat] === null) {
      for (const suit of [0, 1, 2]) {
        actions.push({ type: 'CHOOSE_MISSING', seat, suit });
      }
    }
    return actions;
  }

  if (state.phase === 'Discard' && state.turn === seat && !state.huFlags[seat]) {
    const counts = state.counts[seat];
    const forceMissing = mustDiscardMissing(state, seat);
    for (let tile = 0; tile < counts.length; tile += 1) {
      if (counts[tile] <= 0) {
        continue;
      }
      if (forceMissing && !isMissingTile(state, seat, tile)) {
        continue;
      }
      actions.push({ type: 'DISCARD', seat, tile });
    }
    if (state.wall.length >= 1) {
      for (let tile = 0; tile < counts.length; tile += 1) {
        if (counts[tile] >= 4 && !isMissingTile(state, seat, tile)) {
          actions.push({ type: 'GANG', seat, tile });
        }
      }
      for (const meld of state.melds[seat]) {
        if (meld.kind === 'peng' && counts[meld.tile] >= 1 && !isMissingTile(state, seat, meld.tile)) {
          actions.push({ type: 'GANG', seat, tile: meld.tile });
        }
      }
    }
    return actions;
  }

  const window = state.robGang ?? state.claim;
  if (window && window.eligible.includes(seat) && !window.received[seat]) {
    const kinds: ClaimKind[] = ['hu', 'gangMing', 'peng', 'pass'];
    for (const kind of kinds) {
      if (validateClaimKind(state, seat, window, kind).ok) {
        actions.push({ type: 'CLAIM', seat, kind });
      }
    }
  }
  return actions;
}

// ---------------------------------------------------------------------------
// reducer
// ---------------------------------------------------------------------------

/**
 * 麻将 reducer（唯一状态迁移入口）。
 *
 * @param state 当前状态（不会被修改）
 * @param action 动作
 */
export function mahjongReducer(state: MahjongState, action: MahjongAction): MahjongReduceResult {
  const check = validateAction(state, action);
  if (!check.ok) {
    return {
      state,
      events: [{ type: 'rejected', rev: state.rev, reason: check.reason }],
    };
  }

  const draft = cloneState(state);
  draft.rev += 1;
  draft.stepCount += 1;
  if (draft.stepCount > MAX_STEPS_PER_ROUND) {
    throw new InvariantError(
      `单局步数超过护栏 ${MAX_STEPS_PER_ROUND}（第 ${draft.matchRound} 局，phase=${draft.phase}）——疑似回合推进死循环`,
    );
  }
  const events: MahjongEvent[] = [];

  switch (action.type) {
    case 'START_MATCH': {
      const config = action.config ?? state.config ?? MAHJONG_DEFAULT;
      const fresh = createMahjongState(config, 0);
      fresh.rev = draft.rev;
      fresh.stepCount = draft.stepCount;
      fresh.dealer = 0;
      startRound(fresh, action.seed, events);
      return { state: fresh, events };
    }
    case 'START_ROUND': {
      startRound(draft, draft.rngState, events);
      return { state: draft, events };
    }
    case 'NEXT_ROUND': {
      const firstWinner = draft.winOrder[0];
      draft.dealer = firstWinner ?? draft.dealer; // 流局连庄
      startRound(draft, draft.rngState, events);
      return { state: draft, events };
    }
    case 'BACK_TO_IDLE': {
      draft.phase = 'Idle';
      return { state: draft, events };
    }
    case 'CHOOSE_MISSING': {
      draft.missing[action.seat] = action.suit;
      events.push({ type: 'missingChosen', rev: draft.rev, seat: action.seat, suit: action.suit });
      if (draft.missing.every((suit) => suit !== null)) {
        afterMissingChosen(draft, events);
      }
      return { state: draft, events };
    }
    case 'DISCARD': {
      const seat = action.seat;
      draft.counts[seat][action.tile] -= 1;
      draft.river = [...draft.river, { seat, tile: action.tile, afterGang: false }];
      events.push({
        type: 'discarded',
        rev: draft.rev,
        seat,
        tile: action.tile,
        afterGang: false,
      });
      openClaimWindow(draft, events, action.tile, seat);
      return { state: draft, events };
    }
    case 'GANG': {
      handleGang(draft, events, action.seat, action.tile);
      return { state: draft, events };
    }
    case 'CLAIM': {
      const window = draft.robGang ?? draft.claim;
      assertLegal(window !== null, 'CLAIM 时窗口为空（校验应已拦截）');
      window.received[action.seat] = { seat: action.seat, kind: action.kind };
      if (window.eligible.every((seat) => window.received[seat] !== undefined)) {
        if (draft.robGang) {
          resolveRobGang(draft, events);
        } else {
          resolveClaims(draft, events);
        }
      }
      return { state: draft, events };
    }
    case 'CLAIM_TIMEOUT': {
      const window = draft.robGang ?? draft.claim;
      assertLegal(window !== null, 'CLAIM_TIMEOUT 时窗口为空（校验应已拦截）');
      for (const seat of window.eligible) {
        if (!window.received[seat]) {
          window.received[seat] = { seat, kind: 'pass' };
        }
      }
      if (draft.robGang) {
        resolveRobGang(draft, events);
      } else {
        resolveClaims(draft, events);
      }
      return { state: draft, events };
    }
    default: {
      return { state: draft, events };
    }
  }
}

/** 开局发牌并进入定缺阶段。 */
function startRound(draft: MahjongState, seed: number, events: MahjongEvent[]): void {
  const dealt = deal(seed, draft.dealer);
  draft.phase = 'DeclaringMissing';
  draft.counts = dealt.counts.map((counts) => counts.slice());
  draft.wall = dealt.wall.slice();
  draft.rngState = dealt.rngState;
  draft.melds = [[], [], [], []];
  draft.missing = [null, null, null, null];
  draft.river = [];
  draft.turn = dealt.dealer;
  draft.claim = null;
  draft.robGang = null;
  draft.huFlags = [false, false, false, false];
  draft.winOrder = [];
  draft.lastGangSeat = null;
  draft.pendingGangTile = null;
  draft.roundDelta = [0, 0, 0, 0];
  draft.drawCount = 0;
  draft.drawCounts = [0, 0, 0, 0];
  draft.stepCount = 0;
  draft.matchRound += 1;
  events.push({ type: 'dealt', rev: draft.rev, dealer: dealt.dealer });
}

/** 四家定缺完成：检查天胡，否则庄家直接进入出牌阶段（他已 14 张）。 */
function afterMissingChosen(draft: MahjongState, events: MahjongEvent[]): void {
  const dealer = draft.dealer;
  // 天胡：庄家起手 14 张即胡
  if (canWin(draft.counts[dealer], 0, missingInfo(draft, dealer))) {
    const tile = winningTileOfSelfDraw(draft, dealer);
    settleHu(draft, events, dealer, null, tile, {
      isSelfDraw: true,
      isHeavenly: true,
      isEarthly: false,
      drewFromGang: false,
      isLastTile: false,
      isRobGang: false,
    });
    return;
  }
  draft.phase = 'Discard';
  draft.turn = dealer;
}

/** 暗杠 / 补杠 的落地处理（含抢杠窗口）。 */
function handleGang(draft: MahjongState, events: MahjongEvent[], seat: Seat, tile: number): void {
  const hand = draft.counts[seat];
  if (hand[tile] >= 4) {
    hand[tile] -= 4;
    draft.melds[seat] = [...draft.melds[seat], { kind: 'gangAn', tile, from: null }];
    const gang = payGang(draft, seat, 'gangAn', null);
    applyDelta(draft, gang.delta);
    events.push({
      type: 'gang',
      rev: draft.rev,
      seat,
      kind: 'gangAn',
      tile,
      from: null,
      delta: gang.delta.slice(),
    });
    draft.lastGangSeat = seat;
    drawForCurrentFrom(draft, events, seat);
    return;
  }

  hand[tile] -= 1; // 补杠：第四张离开暗手；抢杠成立时不回牌墙
  if (openRobGangWindow(draft, seat, tile, events)) {
    draft.turn = seat;
    return;
  }
  completeAddedGang(draft, events, seat, tile);
}

// ---------------------------------------------------------------------------
// 便捷入口
// ---------------------------------------------------------------------------

/** 开局（等价于 dispatch START_MATCH）。 */
export function startMatch(seed: number, config = MAHJONG_DEFAULT): MahjongReduceResult {
  return mahjongReducer(createMahjongState(config), { type: 'START_MATCH', seed, config });
}

/** 某座位的手牌是否在听（供 UI 提示 / AI 复用）。 */
export function seatListen(state: MahjongState, seat: Seat): boolean {
  return isTenpai(state.counts[seat], state.melds[seat].length);
}

/** 某座位当前主番（查叫展示用：只看主番，不计自摸/序位）。 */
export function seatMainFan(state: MahjongState, seat: Seat): number {
  return calcMainFan({
    counts: state.counts[seat],
    melds: state.melds[seat],
    isSelfDraw: false,
    isHeavenly: false,
    isEarthly: false,
    drewFromGang: false,
    isLastTile: false,
    isRobGang: false,
  }).fan;
}

/** 阶段中文名（UI 信息条用）。 */
export const PHASE_LABEL: Readonly<Record<MahjongPhase, string>> = {
  Idle: '待开局',
  Dealing: '发牌',
  DeclaringMissing: '定缺',
  Draw: '摸牌',
  Discard: '出牌',
  ClaimWindow: '等待申报',
  KongSupplement: '杠后补牌',
  Settle: '结算',
  CheckRemainAlive: '检查剩余',
  NextTurn: '轮转',
  FlowEnd: '流局',
  RoundOver: '本局结束',
  MatchSettled: '本场结束',
};

/** 座位名（UI 复用）。 */
export function playerName(seat: Seat): string {
  return MAHJONG_SEAT_NAME[seat];
}

/** 剩余牌墙张数。 */
export function wallRemaining(state: MahjongState): number {
  return state.wall.length;
}

/** 副露全景（UI 展示用，深拷贝避免外部修改状态）。 */
export function allMelds(state: MahjongState): Meld[][] {
  return state.melds.map((melds) => melds.map((meld) => ({ ...meld })));
}

/** 手牌点数数组之和（UI 展示余牌数）。 */
export function handCount(state: MahjongState, seat: Seat): number {
  return totalCount(state.counts[seat]);
}

/** 一位玩家是否已冻结（胡牌）。 */
export function isFrozen(state: MahjongState, seat: Seat): boolean {
  return state.huFlags[seat];
}
