# 接口契约审查清单（T03 / T04）

> 作者：高见远（架构师）｜ 依据：`ARCHITECTURE.md` §9.1–§9.5、§4.1、§15.2 / §15.3、§15.4.3
> 用法：**逐条打勾**。✗ 的条目按「严重 / 一般 / 建议」升级，不要口头放过——这份清单里每一条都对应过一次「测试全绿但玩法错」的真实失败模式。
> 约定：`✅` = 满足；`✗` = 不满足（写清 file:line）；`N/A` = 本阶段不涉及。

---

## 第一部分 · T03（麻将状态机 + AI）

### 0. T02 遗留修复验收（**先验这 5 条，再做下面的**）

| # | 修复项 | 判据 | 结果 |
|---|---|---|---|
| 0.1 | `payHu` 的 `k` 不再隐式依赖调用时刻的 `winOrder` | 签名有 `baseK` **或** 函数内 `assert(!state.winOrder.includes(seat))`；构造「已 push 再结算」的用例会**报错/算对**，而不是静默翻倍 | |
| 0.2 | `payGang('gangMing', from=null)` 抛 `InvariantError` | 不返回全 0 delta | |
| 0.3 | `payHu(from=null, candidates.length>1)` 抛 `InvariantError` | 自摸只允许一个候选 | |
| 0.4 | `fan.score` 不再就地赋值 | `const fan = { ...calcFan(...), score }` 或拆 `ScoredFanResult` 类型 | |
| 0.5 | `payGang` 文案：无人可付时不再输出「0 家各付 2」 | 出现「无人可付」字样 | |
| 0.6 | `drawFromTail` 改名（`drawFromFront` / `drawFromHead`） | 名字与 `shift()` 行为一致；`engine` 内调用点同步 | |
| 0.7 | `G3 f27` 补测（D-12：清一色+碰碰胡+自摸 = 16 分） | 实现不改，只补测试 | |

### 1. 模块边界与纯度（§9.1）

| # | 硬约束 | 判据 | 结果 |
|---|---|---|---|
| 1.1 | `src/mahjong/*` 零 DOM / 零 `window` / 零 `localStorage` | `grep -rn "window\.\|document\.\|localStorage" src/mahjong` 空 | |
| 1.2 | 零 `Date.now()` / `new Date()` / `Math.random()` | 同上；时间戳只能由 UI 在消费事件时补 | |
| 1.3 | `reduce` 不修改入参 | 冻结入参（`Object.freeze` 或深比较 `rev` 前后引用）仍能跑 | |
| 1.4 | 每次 `reduce` 都 `rev += 1`（含 `rejected`） | 连续两次非法动作 → `rev` 也 +2 | |
| 1.5 | 返回值恒为 `{ state, events }`，`events` 顺序 = 发生顺序 | 一炮多响时 `hu` 事件按 `winOrder` 顺序 | |
| 1.6 | **全仓零处手写 `(seat + 1) % 4`**（除 `advanceTurn` 内部） | `grep -rn "% 4" src/mahjong` 只命中 `advanceTurn` | |
| 1.7 | 只在「逻辑不可达」才 `assertLegal` 抛错；用户可犯的错一律 `rejected` | 乱序出牌 / 未定缺就出牌 / 无牌可碰仍申报 → `rejected` + `reason`，`state` 深比较不变 | |

### 2. `engine.ts` 导出的签名（必须与 ARCHITECTURE 一致）

| # | 契约 | 判据 | 结果 |
|---|---|---|---|
| 2.1 | `reduce(state: MahjongState, action: MahjongAction): ReduceResult` | 导出名与签名逐字一致 | |
| 2.2 | `advanceTurn(state, from)` 是**唯一**回合推进出口 | 其它函数想换 turn 时只调它；`rejected` 路径不得改 `turn` | |
| 2.3 | `advanceTurn` 内部顺序：**先结束判定 → 再找下一个未胡 → 摸牌/流局** | 只剩 1 家时立即 `RoundOver` 且 `reason==='lastStanding'`，**不走查叫** | |
| 2.4 | `legalActions(state, seat)` / `validateAction(state, action)` 二选一（**不能两个都没有**） | AI 与 UI 都靠它；`legalActions` 不含非法动作，`validateAction` 对每个非法的返回带 `reason` | |
| 2.5 | `resolveClaims(state)` 是响应窗口的唯一裁决点 | 优先级 **胡 > 直杠 > 碰 > 过**；同优先级按**距打牌者逆时针近者** | |
| 2.6 | `settleRound(state, reason)` 唯一收尾点 | `'lastStanding'` 不查叫；`'draw'` → 查花猪+查大叫+幸存奖励；`'allHu'` 正常结算 | |
| 2.7 | 步数护栏 `stepCount > MAX_STEPS_PER_ROUND(2000)` → 强制流局 | 构造死循环场景仍能收敛 | |

### 3. 状态字段不变量（写进 `engine.test.ts`）

| # | 不变量 | 判据 | 结果 |
|---|---|---|---|
| 3.1 | `wall.length` 是**唯一**剩余牌数（`pop` / `shift` 共用） | 不存在第二个游标/索引字段 | |
| 3.2 | `winOrder` **只在结算完成后** push | 见 0.1；`hu` 事件的 `delta` 用 push 前的 `k` | |
| 3.3 | `huFlags[i]===true` ⇒ `turn` 永不再停在 i | 300 局回归里断言 | |
| 3.4 | `roundDelta` === 本局所有 `hu`/`gang`/`drawGame` 事件 `delta` 之和 | 逐事件累加后深比较 | |
| 3.5 | **任何时刻**四家 `roundDelta` 之和 === 0（不是只在 `RoundOver`） | 每步 assert | |
| 3.6 | `matchScores` 行数 === `matchRound`；最后一行 === 各局之和 | 8 局跑完校验 | |
| 3.7 | `phase==='Discard'` ⇒ `Σcounts[turn] % 3 === 2`；`'ClaimWindow'` ⇒ `claim !== null` | 阶段不变式（§4.1） | |
| 3.8 | 四家 `counts` 总数 + `wall.length` + 副露折算 === 108（守恒） | 每步 assert（杠会 -1 补 1，注意口径） | |

### 4. 血战到底的接线点（§15.2.7 / §3.11）

| # | 规则 | 判据 | 结果 |
|---|---|---|---|
| 4.1 | 抢杠**不是新 phase**，是 `phase==='KongSupplement'` + `robGang !== null` 的内部子态 | 无 `'RobGang'` 顶层 phase | |
| 4.2 | 补杠流程：**先开抢杠窗口 → 全部 pass 才收杠分 + 补摸** | 抢杠成功时 `melds` 仍是 `peng`、**不收杠分**、第 4 张不回牌墙 | |
| 4.3 | 杠上开花：`drewFromGang=true` 只由 `KongSupplement` 的补摸置位，并在**下一条动作后清零** | 不会「吃后续摸牌当杠上花」 | |
| 4.4 | 海底捞月：**任何摸牌**（`pop` 或补摸 `shift`）后 `wall.length===0` 即为海底 | 含「杠后补摸摸到最后一张」 | |
| 4.5 | 定缺完成前 `CanWin/HU` 一律 `rejected` | 三家定缺 + 第四家尝试出牌 → `rejected` | |
| 4.6 | 缺门牌在手 → 不提供 `peng`/`gangMing`/`hu` | 三条都断言 | |
| 4.7 | `ClaimWindow` 3s 超时：`CLAIM_TIMEOUT` **只把未申报者补成 pass** | 已申报者不被覆盖；超时与牌速无关（固定 3000ms） | |
| 4.8 | 一炮多响：点炮者对**每位**胡家分别付各自的 `S_i` | 各家用各自的 `k` 与番型 | |

### 5. `ai.ts` 三档接口（§3.10 / §9.5）

| # | 契约 | 判据 | 结果 |
|---|---|---|---|
| 5.1 | 纯函数 + 只吃 `PlayerView`（**拿不到他家暗手**） | `decideXxx(view, level)`；类型上无 `hands` 全量字段 | |
| 5.2 | 命名：`decideMissing / decideDiscard / decideClaim`，返回 `Seat`-less 决策或 `MahjongAction` | 与 §9.5 命名规范一致 | |
| 5.3 | 三档 `easy/normal/hard` **可区分**且有测试断言差异 | 同 seed 下三档决策不总相同 | |
| 5.4 | **任何输入都返回合法动作**（含无牌可出时只能过） | 100 局随机局面模糊测试 | |
| 5.5 | AI **不在 reducer 内**被调用（由 `useAiDriver` 驱动） | `engine.ts` 内无 `ai.ts` import | |
| 5.6 | AI 决策不消耗 RNG 之外的时间/随机源 | 同 seed 同局面 → 同决策 | |

### 6. 回归

| # | 判据 | 结果 |
|---|---|---|
| 6.1 | 300 局全 AI 自动对局：每局到 `RoundOver`、无异常、每局 `delta` 和 0 | |
| 6.2 | `npm test -- --run` 全绿且用例数 ≥ 设计值（不新增 skip） | |
| 6.3 | `npm run typecheck` 零错误 | |

---

## 第二部分 · T04（斗地主）预检清单

> **写这份的原因**：上一轮 s16 的**期望值本身算错**，工程师照抄 → 测试通过但玩法错。下面每条都是「照着 TASKS 抄会写错」的地方，**先对齐再动手**。

### 7. 会直接写错的四个口径（**P0，动手前必须确认**）

| # | 陷阱 | 正确写法 | 结果 |
|---|---|---|---|
| 7.1 | **`B` 一字双义**：T04.5 ④ 里 `B=2, …, B×1` —— `B` 既是**底分**又是**农民 B** | 农民改名 **甲 / 乙**（或 P1/P2）。凡出现 `B` 一律指底分。**照抄会写出 `2*3*2*1` 还是 `1*3*2*1` 全凭猜** | |
| 7.2 | **配对相乘漏一侧倍率**：只乘 `mult_农民i` 或只乘 `mult_地主` | `M_i = 叫分 × mult_地主 × mult_农民i × 2^(炸+王炸) × 春天`（**两个 mult 都乘**）。护栏用例：m6（地主 mult 1→4 结果必须变）、m7（两农民结果必须不等） | |
| 7.3 | **封顶卡在金额上** | `S_i = B × min(64, M_i)`，**不是** `min(64, B × M_i)`。B=5 时差 5 倍 | |
| 7.4 | **地主只付一份** | 农民胜时地主付 **Σ S_i（两份）**；`delta[landlord] = -Σ S_i` | |

### 8. `pattern.ts` 契约

| # | 契约 | 判据 | 结果 |
|---|---|---|---|
| 8.1 | `Pattern = {type, compareKey, size, length?}`：`size`=总张数、`length`=连牌节数（仅连型有） | 见 TASKS G6 头部定义；非连型**不要**写 `length: 1` | |
| 8.2 | 连型 `compareKey` = **最大** rank（`34567`→7） | p6/p11/p14/p15 全绿 | |
| 8.3 | `identifyPattern` 对**整手**返回单一牌型或 `null`，**不做子集拆分**（拆分只属于 `findBeats`） | `333444+3+3` → `null`（翅膀与三张同点），不是「先拆飞机再判」 | |
| 8.4 | 三条翅膀约束：不与三张同点 / 不拆双王 / 连牌不含 2 与王 | p19/p20/p9 | |
| 8.5 | 四带二**不是炸弹**：`8888+3+5` 打不过 `9999` | p21 + b7/b8 | |
| 8.6 | `王炸` 计 1 次（**不是 2 次**，两张王 = 一个 rocket） | 建议加 `m9b`：同一局 1 王炸 + 1 炸弹 → `2^2=4` | |

### 9. `engine.ts`（斗地主）状态机

| # | 契约 | 判据 | 结果 |
|---|---|---|---|
| 9.1 | `Idle → Dealing → Bidding → RevealBottom → Doubling → Playing → Settle → RoundOver` | 八态齐全；`Playing` 内部用 `leadMode: 'LEAD'\|'FOLLOW'` | |
| 9.2 | `enableDoubling=false` **不进 Doubling 态**（不是进去秒退） | g9：`phase` 直接从 `RevealBottom` 到 `Playing`；§15.3.6 状态图已补这条边 | |
| 9.3 | 加倍阶段**必须有超时兜底**（真人 10s 不选 → 默认不加倍） | 固定常量 `DOUBLE_TIMEOUT_MS = 10000`（不进配置，单机不需要玩家调）；否则真人局死锁 | |
| 9.4 | 叫分全过**第 3 次当场强制首位叫 1 分**（不是第 4 次） | g4 | |
| 9.5 | `PASS` 两人连过 → `lastPlay=null`，回到最后出牌者 `LEAD` | g11 | |
| 9.6 | `playCounts` 在**出牌动作内**累加；春天判定在**手牌清空后**读 | g13 + m11–m14 | |
| 9.7 | `DdScore` 不用 `state.hands` 算命，只看 `bombCount/rocketCount/playCounts/mult/callScore` | 纯函数可脱离 state 单测 | |

### 10. 视图隔离（ADR-001）

| # | 契约 | 判据 | 结果 |
|---|---|---|---|
| 10.1 | `revealed===false` 时 `DdView` **不含** `mult` 字段（不是值隐藏） | g8；字段缺失而非 `undefined` 渲染 | |
| 10.2 | 结算时 `revealed=true`，`SettleItem[]` 列出三家加倍（`×1/×2/×4`） | 结算页无硬编码文案 | |
| 10.3 | 斗地主 `delta` 是**三元组**、麻将四元组 | `SettleList` / `assertZeroSum` 必须按长度泛化，不许写死 4 | |

### 11. 用例自身的可信度（**这次多一步**）

| # | 判据 | 结果 |
|---|---|---|
| 11.1 | G8 的 16 条期望值**逐条**用独立脚本复算（我已经算过一遍：m1 `+6/-3/-3`、m2 `+32/-16/-16`、m3 `-36/+24/+12`、m4 `+72/-48/-24`、m5 `-72/+48/+24`、m6 `+24/-12/-12`、m7 `-15/+12/+3`、m16 封顶 `-128/+64/+64`） | |
| 11.2 | 每条 `S_i` 断言配一条「不等于旧口径（按家独立倍率）」的反向断言 | |
| 11.3 | 零和断言覆盖：地主胜、农民胜、封顶开启/关闭 四种组合 | |
| 11.4 | 100 局全 AI 自动对局：每局零和、无非法动作、无死锁（含加倍超时路径） | |
| 11.5 | **守恒式必须写成互斥分区**：`Σhands + bottom(未亮时) + Σ各家出牌堆(含各自 lastPlay) === 54`。`lastPlay` **只归入它所属那家的出牌堆，不额外加一项** | 写成「`Σhands + lastPlay + 出牌堆`」会观测到「明明没少牌却 = 55/53」的假阳性，比真缺陷更浪费时间（麻将 108 那 24 步 107 就是这么找出来的） |
| 11.6 | **逐步**校验（不是只在 `RoundOver`）：三元组 `Σdelta === 0`；`phase==='Playing'` ⇒ 三家手牌合计 `54`（底牌已入地主手）；春天判定与 `playCounts` 在同一个 reduce 内交叉校验 | 加倍阶段→出牌阶段交界、以及「最后一手」都是短暂不守恒的高发点 |

---

## 附：这份清单与 ARCHITECTURE 的对应关系

| 清单条目 | 文档出处 |
|---|---|
| 1.x 纯度与 rev | §9.1 引擎契约 |
| 2.x 签名与唯一出口 | §3.11、§15.2.8 |
| 3.x 不变式 | §4.1 阶段不变式、§9.2 事件协议 |
| 4.x 血战接线 | §15.2.3 / §15.2.4 / §15.2.5 / §15.2.7 |
| 5.x AI 接口 | §3.10、§9.5 |
| 7.x 配对相乘 | §15.3.5、§15.9 D-11 |
| 8.x 牌型 | §15.3.1 / §15.3.2、TASKS G6 头部 |
| 9.x 斗地主状态机 | §15.3.6 |
| 10.x 视图隔离 | ADR-001、§15.3.4 |

---

## 第一部分的 T03 对账结果（架构师实跑，2026-12-04）

> 判据分两类：**读码**（静态）与**探针**（临时测试文件跑完即删，未入库）。探针共 3 个：
> P-A 150 局逐步检查零和 / 108 守恒 / 补摸成海底；P-B 60 局 3127 次出牌上比三档决策；P-C 120 局逐步检查「事件 delta 累加 === roundDelta」与「`Discard` 阶段手牌 `%3===2`」。

| 组 | 结论 | 备注 |
|---|---|---|
| 0. T02 遗留 7 条 | ✅ 7/7 | 见 §0 逐条；`baseK` 显式传参、`f27` 已补 |
| 1. 纯度与模块边界 | ✅ 8/8（其中 1.4 口径见下） | `grep` 命中 `window.` 全是局部变量 `ClaimWindow`，非 DOM 全局 |
| 2. 签名与唯一出口 | ✅ 7/7（其中 2.1 / 2.7 口径见下） | `% 4` 零代码命中；`advanceSeat(seat, 4)` 是唯一取模点 |
| 3. 状态不变量 | ✅ 7/8，**3.8 ✗** | 见下方 F-1；3.4 / 3.5 / 3.7 由 P-A、P-C 实测为 0 违例 |
| 4. 血战接线 | ✅ 7/8，**4.4 不可达** | 见下方 F-2 |
| 5. AI 三档 | ✅ 6/6 | P-B：easy≠normal 42.3%、normal≠hard 13.7%（3127 次采样） |
| 6. 回归 | ✅ 3/3 | 全量 **166** tests 全绿；200 局 1482ms / 平均 63.6 步 / 胡 498 次 / 流局 72 次 |

### 三条实测数据（供后续重构当护栏）

1. **零和是「恒成立」而不是「结束时成立」**：P-A 150 局 × 每一步，`ΣroundDelta === 0` 违例 **0** 次。原因是 `payHu / payGang / settleDraw` 各自 `assertZeroSum`，`applyDelta` 只做累加 ⇒ 归纳成立。但**代码里没有逐步断言**，建议在 `finishRound` 之外补一条 `if (import.meta.env.DEV) assertZeroSum(draft.roundDelta)`，把它从「测试保证」升级成「运行期保证」。
2. **事件 delta 累加 === `roundDelta`**：P-C 0 次不符 ⇒ 3.4 成立，UI 可以放心用事件流做动画而不用轮询差值。
3. **`Discard` 阶段 `Σcounts[turn] % 3 === 2`**：P-C 0 次违背（碰 -2 / 直杠 -3+1 / 暗杠 -4+1 / 补杠 -1+1 四条路径都对）。

### 需要裁决 / 修正的 4 处口径（都不是「实现写错」，是清单与代码谁让谁）

| 编号 | 冲突 | 结论 |
|---|---|---|
| **1.4** | 清单要求「`rejected` 也 `rev += 1`」，代码返回**同一 state 引用**、`rev` 不变 | **以代码为准**：`rejected` 不推进 `rev`，`rev` 只是「成功迁移」的计数器。好处是非法动作不引起 React 重渲染（`engine.test.ts` e2 断言 `state` 引用不变）。下游判断成败必须看 `events` 里有没有 `rejected`，**不许看 `rev`** |
| **2.1** | 清单/§9.1 写 `reduce`，代码导出 `mahjongReducer` | **以代码为准**（`reduce` 太泛，且 T04 斗地主也有 reducer，同名会撞）。§9.1 的签名段落应改称 `mahjongReducer` |
| **2.7** | 清单写「步数超限 → 强制流局」，代码**抛 `InvariantError`** | 保留抛错（死循环是 bug，不是状态），但 **T05 的 `useAiDriver` 必须 `try/catch` 后强制 `FlowEnd`**，否则真机白屏。这一条已列入 T05 验收 |
| **4.4** | 「海底捞月含杠后补摸」与「杠门槛」是否自洽 | **✅ 已裁决 (a)**：门槛 `>= 2` → `>= 1`，本句才可达。见 F-2 |

### 两个待修实现缺陷

- **F-1（一般）抢杠把牌弄丢了 1 张。** `engine.ts:1058` 补杠分支 `hand[tile] -= 1` 之后开抢杠窗口，但这张牌**没进 `river`**（`openRobGangWindow` 只发了 `discarded{afterGang:true}` 事件）。P-A 实测：150 局中出现 **24 步** `Σcounts + wall + 副露折算 + river === 107`，全部落在 `phase='KongSupplement' && robGang !== null`。全 pass 时 `peng→gangBu` 补回 1 张，守恒恢复；**抢杠成功时永久少 1 张**（此路径 150 局未自然出现，但 `e11` 单测覆盖了它）。
  建议改法（2 行，与已发出的 `discarded` 事件对齐）：开窗口时把牌 `push` 进 `river`，抢杠成功就留在河里（等价「点炮」），全 pass 时先 `removeLastDiscard` 再升格副露。
- **F-2（一般，已裁决 2026-12-04 → 方案 a）`wall.length >= 2` 让 4.4 变成死条款。** 补摸要求开局 `wall.length >= 2`，摸完必然 `>= 1` ⇒ **杠后补摸永远不可能把牌墙摸空**。P-A 实测：150 局里「补摸后牌墙空」**0 次**，「牌墙只剩 1 张但仍可杠」**0 次**。所以 v1.3 新增的「海底捞月含杠后补摸」在旧门槛下**不可能触发**。
  **裁决：门槛降为 `wall.length >= 1`**（team-lead 采纳 (a)）。落地清单（4 处代码 + 1 处用例）：
  1. `validateAction` 的 `GANG` 分支：`state.wall.length < 2` → `< 1`（`engine.ts:742`）；
  2. `legalActions` 的杠枚举：`if (state.wall.length >= 2)` → `>= 1`（`engine.ts:851`）；
  3. `computeEligible` 的 `canGangIt`：`state.wall.length >= 2` → `>= 1`（`engine.ts:438`）；
  4. `validateClaimKind` 的 `gangMing` 分支：`state.wall.length < 2` → `< 1`（`engine.ts:809`）——**四处少改一处，`legalActions` 与 `validateAction` 就会打架**；
  5. `e13` 反转为双向断言：`===1` **含** `gang`、`===0` **不含**。
  **额外收益（顺手钉一条新用例）**：门槛降下来后，"补摸拿最后一张成胡" 首次可达 → 断言番型同时含 `海底捞月 + 杠上开花 + 自摸`（`totalFan` 至少 +3）。这条是 F-2 的唯一验收信号，缺了它等于没修。
  **注意**：`drawForCurrent` 已能兜住 `wall.length===0 → 流局`，**不需要**为此加分支。

### `ai.ts` 的 4 条小问题（建议级，不阻塞）

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| A-1 | `ai.ts:441` `aiDecideAction(state, seat)` | 入口吃整个 `MahjongState`（虽然只读 `config.aiLevel` + `legalActions`），隔离靠约定不靠类型 | 可保持（`legalActions` 需要 state）；但**在文件头注明**「本函数是 `PlayerView` 边界上的唯一例外，禁在内部读写 `state.counts[其他座位]`」 |
| A-2 | `ai.ts:323` `estimateMeldValue` 的 `isGang` 参数 | 两个调用点都传 `false`（`ai.ts:299/306`），分支是死代码；直杠决策因此完全没算「杠多收 2×B + 多摸一张」的收益 | 删参数，或直杠分支改用 `true` 并加一条「杠明显更优时必须杠」的用例 |
| A-3 | `ai.ts:185` `seenCount` | `for (const melds of [view.melds])` 是多余的一层数组包装；且每个副露只记 1 张（碰实际 3 张），`dangerScore` 会把碰过的牌算得更危险 | 展平循环 + 按 `meld.kind` 记 3/4 张 |
| A-4 | `ai.ts:31` `sameSuitAdjacent` | 名字带 Adjacent 但只判花色，不判相邻 | 改名 `sameSuit`（纯命名） |

