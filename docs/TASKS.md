# 蜀麻牌局 · 任务分解（执行清单）

> 作者：高见远（架构师）｜ 配套：`docs/ARCHITECTURE.md`
> **规则依据**：**`docs/ARCHITECTURE.md` §15（v1.2，权威）** > 资料库 GDD > `docs/PRD.md`（v1.0，部分作废）。
> **v1.2 的三条已裁决口径**（D-1 麻将指数计分 16 倍封顶 / D-2 补 自摸 +1 番 / D-11 斗地主配对相乘 64 封顶）**与 GDD 原文不同属有意偏离，按本清单执行，不要回查 GDD 改回去**。
> 文件路径、类型名、函数名均与 `ARCHITECTURE.md` 第 7 节 + §15.7 一致，可直接按名建文件。

> ## ⚠️ v1.1 修订摘要（2026-12-04，先看这里）
> 用户拍板三项变更，规格基准切到资料库 GDD。本文已同步修订，**新增 7 个文件（64→71）、新增 6 个子步骤（30→36）**。
>
> | 变更 | 对本清单的影响 |
> |---|---|
> | **V1 横竖自适应**（竖屏锁定作废） | 新增 `T05.9`；`T05.3`/`T05.4` 验收追加横屏；`T05.6` 的 manifest 不再锁竖屏且必须保 `configChanges` |
> | **V2 斗地主对齐 GDD** | `T04.2`/`T04.5` 验收重写；新增 `T04.7`（加倍阶段） |
> | **V3 麻将对齐 GDD** | `T02.3`/`T02.4` 验收重写；新增 `T02.5`（计分模型重写）、`T03.7`（响应窗口超时） |
> | **V4 视觉基准 5 色制** | 新增 `T05.10`；`T05.1` 的色令牌全部换掉 |
> | **V5 用例 ≥120** | 新增 §9 用例清单（v1.2 已扩到 **189 条 / 11 组**），替代原先的 A/D 两组零散用例 |
>
> **在本清单与 ARCHITECTURE §1–§14 冲突时，一律以 `ARCHITECTURE.md` §15 为准。**

> ## ⚠️ v1.2 修订摘要（2026-12-04 晚，**这一版才可开工**）
> team-lead 对三处口径做了最终裁决，本清单已同步。**没有新增文件、没有新增子步骤（仍 36 个）**，只改用例期望值 + 2 条验收标准。
>
> | 裁决 | 内容 | 对本清单的影响 |
> |---|---|---|
> | **D-1** | 麻将计分改**指数模型** `S = B × 2^(番-1)`，**5 番封顶 = 16 倍**（不采 GDD 线性） | **G3 24→27 条**、**G4 全组期望值重算**（s1/s2/s4/s5 及 s21）；`T02.4` 验收标准改写；新增反向断言「不得等于线性结果」 |
> | **D-2 补** | 番种 = GDD 10 种 **+ 自摸 +1 番** = **11 种** | `T02.3` 验收加一条「自摸必须 +1 番」；G3 的 f14 期望从「1 番」改回「2 番 → ×2」 |
> | **D-11** | 斗地主结算改**配对相乘**（地主侧×农民侧都乘），封顶**默认 64 倍** | **G8 16 条全部重算**（m1–m16）；`T04.5` 验收重写；G10 的 c10 `capMultiplier` 默认 `null → 64` |
>
> **力度提示**：D-1 与 D-11 都是「数学结构」级改动，但**都只落在两个函数**（`fanToMultiplier` / `calcMultiplier`）上，其余代码一行不动。用例是唯一防线——期望值已在本机用独立脚本逐条实算，**工程师不要凭直觉改数**。

> ## ⚠️ v1.2.1 修订摘要（2026-12-04，T03 交付后复审）
> 架构师按 40 条契约清单对账 T03（166 tests 全绿，200 局 1482ms），无严重缺陷；以下是复审回写。**没有新增文件、没有新增子步骤**。
>
> | 编号 | 内容 | 对本清单的影响 |
> |---|---|---|
> | **F-2** | 杠门槛 `wall.length >= 2` → **`>= 1`**（旧门槛让「海底捞月含杠后补摸」永远不可达，实测 150 局「补摸后牌墙空」= 0 次） | `T03.3` ⑤ 改写；**`e13` 反转为双向断言**（`===1` 含 gang / `===0` 不含）；新增验收信号「补摸摸最后一张成胡 → 番型同含 海底捞月+杠上开花+自摸」 |
> | **F-1** | 抢杠窗口把第 4 张牌弄丢（实测 24 步 `Σcounts+wall+副露折算+river === 107`） | 无验收文字改动；要求补一条**逐步守恒断言** `=== 108` |
> | **命名** | `reduce` → **`mahjongReducer`**（斗地主侧 `ddReducer`），避免两模块同名 import 打架 | `T04.4`/`T05` 实现时按此命名；§9.1 契约已同步 |
> | **口径** | `rejected` **不推进 `rev`**、返回同一 `state` 引用；判断成败只看 `events` 里的 `rejected` | `T05.1` ④ 的「`state.rev` 不变时不重复触发」恰好依赖这条 |
> | **护栏** | `InvariantError` 必须被 driver 接住，不许穿透到 render | 新增 `T05.1` ⑥（try/catch → 回主菜单 + 提示 + 用例） |
> | **斗地主预检** | G8 的 m3/m4/m7 与 `T04.5` ④ 同犯 `B` 一字双义（m7 甚至三义）；`T04.2` ② 曾要求非连型也断言 `length`（与 `Pattern` 定义冲突，照抄必红） | 已全部改写：农民统一叫**甲/乙**、`B` 只指底分；`Pattern` 断言改为「`type`+`compareKey`+`size`，只有连型另断 `length`」 |

---

## 0. 怎么用这份清单

1. 按 `T01 → T02 → T03 → T04 → T05` 顺序做，**不要跳阶段**。
0. **开工前必读 `ARCHITECTURE.md` §15**（v1.2 权威增量）：麻将指数计分（D-1）、自摸 +1 番（D-2 补）、斗地主 14 牌型/加倍/配对相乘（D-11）、横竖双布局、5 色视觉都在那里改过，只读 §1–§14 会写出返工代码。
2. T04（斗地主）只依赖 T01，**可以和 T02/T03 并行**，但一个人做就按编号顺序。
3. 每个子步骤（`T0x.y`）做完必须跑通它写的「验收标准」，再进下一步。
4. 每步的验收标准都是**可执行命令或可断言的单测**，不写「看起来对」这种话。
5. 全程只需三条命令：`npm run dev`（看界面）、`npm test`（跑逻辑）、`npm run build`（查类型+打包）。
   **`gradlew` 只在 CI 跑**，本机没有 JDK —— 不要试图本地编译 APK。

```bash
npm test -- hu        # 只跑某个文件的用例
npm test -- --run    # 跑一次就退出
npm run typecheck    # 类型检查（等价 tsc -b --noEmit）
```

---

## 1. 阶段总览

| 阶段 | 标题 | 文件数 | 依赖前置 | 优先级 | 产出物 |
|---|---|---|---|---|---|
| **T01** | 工程基础设施（构建 / 存档 / 令牌 / 骨架 / 配置开关） | 20 | — | P0 | `npm run dev` 能出主菜单、`npm test` 有 1 个绿用例、`npm run build` 出 `dist/` |
| **T02** | 麻将判定内核（编码 / 胡牌 / **番种 + 指数计分** / 结算） | 9 | T01 | P0 | 用例 G1–G4 全绿，覆盖 **7 主番（平胡/碰碰胡/七对/清一色/清对/龙七对/天地胡）+ 4 加番（自摸/杠上开花/海底捞月/抢杠）** + 序位 + 16 倍封顶 + 杠分 + 流局 + 幸存奖励 + 一炮多响 |
| **T03** | 麻将状态机 + AI（引擎 / 仲裁 / 超时 / 局制 / 决策） | 4 | T02 | P0 | 300 局全 AI 自动对局跑通、零非法动作、每局零和 |
| **T04** | 斗地主全栈（**14 牌型** / **加倍** / **配对相乘结算** / AI） | 10 | T01 | P0 | 用例 G6–G9 全绿 + 100 局自动对局跑通 |
| **T05** | UI（**横竖双布局**）+ 安卓工程 + CI | 28 | T01–T04 | P0 | 两方向两玩法均可玩；CI 产出可安装 APK |
| | **合计** | **71** | | | |

> 子步骤数：T01×6 + T02×5 + T03×7 + T04×7 + T05×11 = **36 个**（v1.0 为 30 个，v1.1 新增 6 个）。

> 文件数与「代码量」不成正比：T03 只有 4 个文件，但 `engine.ts` 是**单个最大的文件**（预计 600–700 行，含全部阶段流转、仲裁、局制），是全程最需要专注的一块。

```
T01 ──┬──▶ T02 ──▶ T03 ──┐
      │                  ├──▶ T05
      └──▶ T04 ──────────┘
```
```mermaid
graph LR
    T01["T01 工程基础设施<br/>20 文件"] --> T02["T02 麻将判定内核<br/>9 文件"]
    T01 --> T04["T04 斗地主全栈<br/>10 文件"]
    T02 --> T03["T03 麻将状态机+AI<br/>4 文件"]
    T03 --> T05["T05 UI+安卓+CI<br/>28 文件"]
    T04 --> T05
```

> 关键路径 = `T01 → T02 → T03 → T05`。若时间紧张，**先保麻将链路通，再补斗地主**（PRD 的 DoD 要求两者都通，但麻将规则复杂度高，早暴露风险更有价值）。

---

## 2. T01 · 工程基础设施

**目标**：一个能跑、能测、能构建的空壳。做完之后所有后续任务都只加文件、不改配置。

**涉及文件（20）**
`index.html`、`package.json`、`tsconfig.json`、`tsconfig.node.json`、`vite.config.ts`、`vitest.setup.ts`、`capacitor.config.ts`、`.gitignore`、`README.md`、`src/main.tsx`、`src/App.tsx`、`src/core/{types,rng,bus,assert}.ts`、`src/storage/{schema,saveStore}.ts`、`src/game/config.ts`、`src/styles/{tokens,global}.css`
> `src/game/config.ts` 放这里（而不是 T05），因为 T02/T03/T04 的引擎都要读 `MahjongConfig`/`DoudizhuConfig`，必须早于它们存在；T05.10 只负责把它接到设置面板。

| 编号 | 标题 | 涉及文件 | 依赖 | 验收标准（可测） |
|---|---|---|---|---|
| **T01.1** | 依赖与脚本 | `package.json`、`.gitignore` | — | ① 依赖版本与 `ARCHITECTURE.md §10` **完全一致且无 `^`**；② `npm i` 成功并生成 `package-lock.json`；③ `npm run dev` 起得来（默认 5173）；④ `.gitignore` 含 `node_modules`、`dist`、`android/app/build`、`android/.gradle`、`android/local.properties`、`*.jks` |
| **T01.2** | TS / Vite / Vitest 三件套 | `tsconfig.json`、`tsconfig.node.json`、`vite.config.ts`、`vitest.setup.ts` | T01.1 | ① `npm run typecheck` 零错误；② `vite.config.ts` 内 `base:'./'`、`test.environment:'node'`、`test.setupFiles` 只在 jsdom 用例生效；③ `npm test -- --run` 能跑空测试集不报错；④ `npm run build` 产出 `dist/index.html` + `dist/assets/*.js` |
| **T01.3** | 种子随机 + 断言 + 总线 | `src/core/types.ts`、`src/core/rng.ts`、`src/core/bus.ts`、`src/core/assert.ts` | T01.2 | ① `rng.shuffle` 用同一 `state` 两次结果完全相同、用不同 state 结果不同；② `SPEED_DELAY` 三档 = 1200/700/350；③ `types.ts` 导出 `Seat/AiLevel/Speed/GameEvent/ReduceResult`；④ 每个文件零 import React / 零 `window` 引用 |
| **T01.4** | 存档层 | `src/storage/schema.ts`、`src/storage/saveStore.ts` | T01.3 | ① `load()` 在 localStorage 为空 / 存 `"garbage"` / 存 `"{}"` / 存部分字段 四种情况下**都不抛异常**且返回完整 `DEFAULT_SAVE`；② `save()` 后 `JSON.parse(localStorage['shuma_save_v1'])` 字段齐全；③ `clearStats()` 保留 settings、清零金币与统计；④ `normalizeSave` 对 `speed:'xx'` 这种非法枚举回退默认值 |
| **T01.5** | 视觉令牌 + 全局样式 | `src/styles/tokens.css`、`src/styles/global.css` | T01.2 | ① `tokens.css` 含 `ARCHITECTURE.md §8` 表里**每一个**变量，无遗漏；② 全局字体栈是系统字体、无 `@font-face`；③ `#root` 高度 `100dvh` 且 `max-width:480px` 居中；④ 绒布背景可见（径向渐变 + 织纹） |
| **T01.6** | 应用骨架 | `index.html`、`src/main.tsx`、`src/App.tsx`、`README.md`、`capacitor.config.ts` | T01.4, T01.5 | ① `npm run dev` 打开就是深绿绒布 + 「蜀麻牌局」标题 + 两个占位按钮（无白屏、无 console 报错）；② `capacitor.config.ts` 的 `appId==='com.shuma.cards'`、`appName==='蜀麻牌局'`、`webDir==='dist'`；③ README 写清 dev / test / cap add android / CI 出包四段 |

**T01 完成标记**：`npm run dev` 可见骨架页 且 `npm test -- --run` 绿 且 `npm run build` 成功。

---

## 3. T02 · 麻将判定内核（纯函数，最高风险，必须先做对）

**目标**：把「什么算胡、算几番、付多少分」变成三组可单测的纯函数。**此阶段不碰 UI、不碰回合流转。**

**涉及文件（9）**
`src/mahjong/tiles.ts`、`types.ts`、`deal.ts`、`hu.ts`、`fan.ts`、`score.ts`、`__tests__/hu.test.ts`、`__tests__/fan.test.ts`、`__tests__/score.test.ts`

| 编号 | 标题 | 涉及文件 | 依赖 | 验收标准（可测） |
|---|---|---|---|---|
| **T02.1** | 牌编码与发牌 | `tiles.ts`、`types.ts`、`deal.ts` | T01.3 | ① `tileOf(2,9)===26`、`suitOf(26)===2`、`rankOf(26)===9`；② `buildWall()` 长度 108，每种牌型恰好 4 张；③ `deal()` 后四家 14/13/13/13 且 `wall.length===55`，总和 108 守恒；④ `label(0)==='一萬'`、`label(17)==='九條'`；⑤ `Meld`/`ClaimWindow`/`MahjongState`/`PlayerView` 类型齐全 |
| **T02.2** | 胡牌内核 | `hu.ts` | T02.1 | ① 下表用例 **A1–A12 全绿**；② `winningTiles` 单次调用 < 5ms（console.time 验证）；③ `isCompleteHand` 对同一输入永远返回同值（纯函数，无内部状态残留） |
| **T02.3** | **番种：主番取 MAX + 加番累加（含自摸）** | `fan.ts` | T02.2 | ① 用例 **G3 组（f1–f27）全绿**；② `calcMainFan` 对「清一色+碰碰胡」返回 `{name:'清对', fan:4}` 而**不是** 2+2；③ 对「龙七对」返回 `{name:'龙七对', fan:4}` 而**不是** 2+4；④ 天地胡满足时**忽略其他主番**（清一色+天胡仍返回 4）；⑤ **自摸必须出现在 `calcBonusFan` 里（`fan===1`）**，点炮时**不得**出现（D-2 补）；⑥ `fanToMultiplier(1..5)` 严格等于 `[1,2,4,8,16]`，`fanToMultiplier(9)===16`（封顶） |
| **T02.4** | **结算：指数计分 + 刮风下雨 + 流局** | `score.ts` | T02.3 | ① 用例 **G4 组（s1–s22）全绿**；② `scoreWin`「B=2、k=2、清一色+杠上开花」返回 **16**（2+1+1=4 番 → ×8 → ×2）；③ **自摸 +1 番**：平胡自摸 2 番 → 每家 2 分（共收 6），点炮同牌型只收 1 分；④ `scoringModel='linear'` 时同一场景返回 8（对照断言，证明两条路径都在且可切）；⑤ 杠分 **`2×B`（直杠独付）/ `2×B`（暗杠三家）/ `1×B`（补杠三家）**，总收梯度 6B > 3B > 2B（D-3 v1.3：暗杠**也是** 2×B）；⑥ 流局 花猪 `2×B` / 查大叫 `1×B` / 幸存奖励 `1×B`（**每对一份**）；⑦ 任何单局 `delta` 四家之和 `=== 0`（含幸存奖励的付出方向） |
| **T02.5** | 番型明细结构 + 结算条目 | `fan.ts`、`score.ts`、`types.ts` | T02.4 | ① `FanResult` 含 `items/mainFan/mainName/covered/bonusFan/bloodFan/rawFan/totalFan/multiplier/score`（十个字段，一个都不能少）；② `ScoreResult.items` 是 `SettleItem[]`（`{label,value,delta}`），**UI 不需要硬编码任何番种名**（ADR-001 验收）；③ 结算条目顺序固定：加番 → 主番 → 序位 → 「N 番 → ×M」→ 「× 底分 B = S 分」→ 付款方式；④ 封顶时第 3 段文案必须是「9 番（封顶 5 番）→ ×16」，不能只显示 5 番（否则玩家以为引擎算错）；⑤ 覆盖率：11 个番种名每个至少 1 条用例断言 `items` 里出现它 |

> **这些用例不是拍脑袋写的**：A1–A6、A8、A10 与 D1–D20 的期望值已用独立脚本按 `ARCHITECTURE.md` 的同款伪代码**实跑验证过**（33 个断言）。其中两个最初写错的用例已修正，别改回去：
> - **A4**：原稿写成 `… + 五萬 + 六萬`（两张散牌当将）—— 牌数是 11 张但不是有效牌型，`canHu` 正确返回 `false`。必须用真对子。
> - **A8**：原稿只期望 `條5` 一个胡张。实测 `條2` 也成立（`22` 作将 + `345` 顺子），所以是**两门听**。写单张会误判引擎有 bug。
> - **B9b** 是专门用来验证「带幺九必须用专用 DFS」的反例：通用 `canHu` 返回 `true`，但该手牌的正确判定是**不带幺九**（`123萬 234萬` 这两副不含 1/9）。

> ⚠️ **v1.0 遗留表说明**：下面 3.1–3.4 与 5.1–5.2 的 A/B/C/D/E 五张表是 v1.0 版本。
> - **A 组（胡牌/听牌）仍然有效**，可作 §9 G2 的补充。
> - **B 组（番型/封顶）作废**：番种表已换成 GDD 的 11 种（D-10），合成规则已换成指数+16 倍封顶（D-1），以 G3 为准。
> - **C 组（查叫 16 分）作废**：流局改 `2×B` / `1×B` / `1×B`，以 G4 为准。
> - **D 组仍然有效**，但要把 `keyValue` 换成 `compareKey`，且顺子/连对/飞机的键是**最大 rank**（D4 的 `keyValue=3` 是错的，应为 7），以 G6 为准。
> - **E 组（64 倍封顶）在 D-11 裁决后重新生效**，数值与 G8 的 m8–m10、m16 一致（但 E 组不含配对相乘的 `mult_地主 × mult_农民i`，只能当「纯炸弹指数」的参考）。
> **一律以 §9 的 G1–G11 为准。**

### 3.1 单测用例表 A：胡牌 / 听牌（`hu.test.ts`）

牌 id：万 `0-8`、条 `9-17`、筒 `18-26`。

| ID | 手牌（暗手） | meldCount | 期望 | 验证点 |
|---|---|---|---|---|
| A1 | `一二三萬 四五六萬 七八九萬 二三四條 五條×2` | 0 | `canHu=true` | 标准 4 顺子 + 1 将 |
| A2 | `一一一萬 三三三條 五五五筒 七七七萬 九條×2` | 0 | `canHu=true` | 4 刻子 + 将（同时 `allTriplets=true`） |
| A3 | `一一一萬 二二二條 三三三筒 四五「六」條...` 缺一将 | 0 | `canHu=false` | 无将不可胡 |
| A4 | `一一一萬 + 三三三條 + 五五五筒 + 五萬×2`（11 张暗手） | 1 | `canHu=true` | 副露后只需 3 组 + 将（**注意：将牌必须真是对子，别写成 4+5 两张散牌，那是 11 张但不是有效牌型**） |
| A5 | `一一 二二 三三 四四 五五 六六 七七`（各 2 张，14 张） | 0 | `sevenPairs=true, dragon=false` | 七对 |
| A6 | `一一一一 二二 三三 四四 五五 六六`（4+10=14） | 0 | `sevenPairs=true, dragon=true` | 龙七对（4 张同牌） |
| A7 | 胡牌型 + 缺门牌在手（如手里还有 `1 张條`，缺條） | 0 | `isCompleteHand=true` 但 `canWin=false` | **缺门未打完不能胡**（两个函数分层验证） |
| A8 | `一二三萬 四五六萬 七八九萬 二三四條 五條` + 摸 `五條` | 0 | `winningTiles === [條2, 條5]`（**两门听**） | 单钓 + 两面双听：`條5` 单钓成刻，`條2` 则 `22` 作将 + `345`。**这里必须断言「两个都对」**，只写一个说明用例没想清楚 |
| A9 | 听 3 张的两面：`三四萬` 搭子等 `二萬/五萬` | 1 | `winningTiles` 含 `1`(二萬) 与 `4`(五萬) | 枚举不漏 |
| A10 | 已听牌但某张自己手里 4 张（如等 `五條` 而自己握 4 张） | 0 | `winningTiles` **不含**该牌 | `c[t]>=4` 跳过 |
| A11 | 13 张未成型 | 0 | `isTenpai=false` | 查叫用「未听」判定 |
| A12 | `一二三萬 四五六萬 七八九萬 二三四條 五條` | 0 | `isTenpai=true` | 13 张听牌 |

### 3.2 单测用例表 B：番型（`fan.test.ts`）

| ID | 场景 | 期望 `names` | `fan` | `multiplier` |
|---|---|---|---|---|
| B1 | 平胡点炮 | `['基础胡']` | 1 | 1 |
| B2 | 平胡自摸 | `['基础胡','自摸']` | 2 | 2 |
| B3 | 清一色点炮 | `['基础胡','清一色']` | 3 | 4 |
| B4 | 碰碰胡自摸 | `['基础胡','自摸','碰碰胡']` | 3 | 4 |
| B5 | 清一色 + 碰碰胡 + 自摸 | 4 项 | 5 | **16（封顶）** |
| B6 | 七对点炮 | `['基础胡','七对']` | 3 | 4 |
| B7 | 龙七对点炮 | `['基础胡','龙七对']` | 4 | 8 |
| B8 | 龙七对自摸 | 3 项 | 5 | 16 |
| B9 | 带幺九（`111萬 999萬 123筒 789筒 + 将一筒×2`）自摸 | 含 `带幺九` | 3 | 4 |
| B9b | **带幺九反例**：`111萬 123萬 234萬 789萬 999萬`（`0×3,1×2,2×2,3×1,6×1,7×1,8×4`） | `['基础胡','清一色']`，**不含** `带幺九` | 3 | 4 |
| B10 | 金钩钓（4 副露 + 单钓） | 含 `金钩钓` | 3 | 4 |
| B11 | 杠上花（`drewFromGang && isSelfDraw`） | 含 `杠上花` | 3 | 4 |
| B12 | 杠上炮（`discardAfterGang && !isSelfDraw`） | 含 `杠上炮` | 2 | 2 |
| B13 | 抢杠胡（`isRobGang`） | 含 `抢杠胡` | 2 | 2 |
| B14 | 海底捞月（`isLastTile && isSelfDraw`） | 含 `海底捞月` | 3 | 4 |
| B15 | 清一色+碰碰胡+自摸+杠上花+带幺九（理论 7 番） | — | 7 | **16，`capped===true`** |
| B16 | 七对且同时满足 `allTriplets` 的构造 | **只出现一次**（取七对，不出现碰碰胡） | 3 | 4 |

### 3.3 单测用例表 C：结算（`score.test.ts`）

| ID | 场景 | 期望 |
|---|---|---|
| C1 | 座位 1 点炮给座位 0，4 倍 | `delta=[+4,-4,0,0]` |
| C2 | 座位 0 自摸 4 倍，座位 2 已胡 | `delta=[+8,-4,0,-4]`（**已胡者不付**） |
| C3 | **一炮双响**：座位 1 打牌，0 与 2 都胡（4 倍 / 2 倍） | `0:+4, 1:-6, 2:+2, 3:0` |
| C4 | 明杠：座位 1 打牌，座位 3 直杠 | `3:+2, 1:-2`，其余 0 |
| C5 | 暗杠：座位 2 暗杠，三家均未胡 | `2:+6`，其余各 `-2` |
| C6 | 补杠：座位 0 补杠 | `0:+3`，其余各 `-1` |
| C7 | 流局：座位 1 是花猪（2 家未胡） | 座位 1 向每个非花猪未胡者赔 **16** |
| C8 | 流局：座位 0 听牌（最大 4 倍），座位 3 未听 | `0:+4, 3:-4` |
| C9 | 只剩 1 家未胡即结束 | `settleRound(reason==='lastStanding')` **不调用** `settleDraw`，`delta` 不含查叫 |
| C10 | 上述任意用例 | `delta.reduce(sum) === 0` |

**T02 完成标记**：`npm test -- hu fan score` 三文件全绿；`src/mahjong/{tiles,types,deal,hu,fan,score}.ts` 全部零 React / 零 DOM import。

---

## 4. T03 · 麻将状态机 + AI

**目标**：把 T02 的判定装进一个「能自己跑完 8 局」的状态机，并给出能打完整局的 AI。

**涉及文件（4，但 `engine.ts` 是全程最大的单文件）**
`src/mahjong/engine.ts`、`src/mahjong/ai.ts`、`__tests__/engine.test.ts`、`__tests__/ai.test.ts`
（另需在 T02 的 `types.ts` 补 `MahjongAction` / `MahjongEvent`）

| 编号 | 标题 | 涉及文件 | 依赖 | 验收标准（可测） |
|---|---|---|---|---|
| **T03.1** | 引擎骨架与阶段流转 | `engine.ts`、`types.ts` | T02.4 | ① `START_MATCH{seed:1}` 后 `phase==='choosingMissing'` 且 `wall.length===55`；② 4 家 `CHOOSE_MISSING` 齐后 `phase==='awaitingDiscard'`、`turn===dealer`、`sum(counts[dealer])%3===2`；③ `DISCARD` 后 `phase==='awaitingClaim'` 且 `claim.eligible` 只含合法申报者；④ 非法动作（不轮到你出牌 / 打不存在的牌）返回 `rejected` 事件且 state 不变 |
| **T03.2** | 响应窗口仲裁 | `engine.ts` | T03.1 | ① 优先级 `胡 > 明杠 > 碰 > 过` 正确（构造三家同时申报的用例）；② **一炮多响**：两家申报 `hu` 时产生 **2 条 hu 事件**、点炮者合计付两份（直接复用 C3）；③ 同级多家（两家都能碰）按距打牌者逆时针近者优先；④ 窗口未收齐时不推进（`received` 只增） |
| **T03.3** | 杠三种 + 补摸 + 抢杠窗口 | `engine.ts` | T03.2 | ① 明杠/暗杠/补杠后 `wall.length` 各减 1、杠分与 C4/C5/C6 一致；② 补杠前若有人听该牌 → `phase==='awaitingRobGang'` 且**此时未收杠分**；③ 抢杠胡成 → 杠被取消、`melds` 仍是 `peng`、番型含 `抢杠胡`；④ 全部 pass → 正常补杠；⑤ **杠门槛 `wall.length >= 1`**（F-2 裁决，原 `>= 2` 会让「海底捞月含杠后补摸」永远不可达）：`wall.length===0` 时 `legalActions` 不含任何杠 |
| **T03.4** | 冻结 / 结束 / 8 局局制 | `engine.ts` | T03.3 | ① 胡后该座位 `huFlags=true`，`legalActions` 空，`advanceTurn` 跳过它；② `activeSeats.length===1` → `roundSettled` 且 `reason==='lastStanding'`；③ `wall.length===0` 且需要摸牌 → `roundSettled` 且走查叫；④ 第 8 局后 `phase==='matchSettled'` 且 `matchScores` 有 8 行；⑤ 庄家 = 上局首个胡者，流局连庄（用 2 局用例验证） |
| **T03.5** | 麻将 AI | `ai.ts` | T03.4 | ① `decideMissing` 取张数最少花色，并列时选 `suit` 最小（万优先）；② `scoreDiscard` 对「缺门牌」恒低于任意非缺门牌（差值 > 500）；③ `decideDiscard` 对同一输入确定（纯函数）；④ `decideClaim` 在能胡时**必选** `'hu'`（normal 档）；⑤ 三档 `level` 都返回合法动作（不出 `undefined`） |
| **T03.6** | **响应窗口 3s 超时 + 血战序位 + 幸存奖励接线** | `engine.ts`、`__tests__/engine.test.ts` | T03.5 | ① `phase==='ClaimWindow'` 时 `CLAIM_TIMEOUT` 动作可用，且**只把未申报者补成 pass**、不覆盖已申报；② 超时 3000ms 与牌速设置无关；③ `winOrder` 正确记录 k=1,2,3，且 `scoreWin` 取到对应 `F_blood`；**★ 顺序硬约束：先算钱、后 push**（`payHu` 的 `k` 依赖 `winOrder.length`，先 push 会让 k 整体后移 → 金额翻倍且零和断言照样通过）；④ 幸存奖励**每对一份**：只剩 1 家未胡时 = 每位已胡 `-1×B`、幸存者 `+(已胡人数)×B`；若 2 胡 + 2 幸存则 `[-2,-2,+2,+2]`，四家和恒为 0；⑤ 关闭 `enableSurviveBonus` 时无此收付 |
| **T03.7** | 全 AI 回归测试 | `__tests__/ai.test.ts`、`engine.test.ts` | T03.6 | ① 跑 **300 局**（seed 0..299），每局都能推进到 `RoundOver`，**无异常抛出**；② 每局每步 `legalActions(seat)` 都包含实际执行的动作；③ 每局 `delta` 四家和 === 0（含刮风下雨 + 查罚 + 幸存奖励）；④ 单局步数 < 2000（护栏未触发）；⑤ 胡牌判定 `p99 < 5ms`（GDD A-P1）；⑥ 平均单局 reduce 次数 < 400（性能哨兵） |

**T03 完成标记**：`npm test -- mahjong` 全绿，200 局自动对局在 10s 内跑完。

---

## 5. T04 · 斗地主全栈（只依赖 T01，可与 T02/T03 并行）

**涉及文件（10）**
`src/doudizhu/cards.ts`、`types.ts`、`pattern.ts`、`deal.ts`、`score.ts`、`engine.ts`、`ai.ts`、`__tests__/pattern.test.ts`、`__tests__/score.test.ts`、`__tests__/engine.test.ts`

| 编号 | 标题 | 涉及文件 | 依赖 | 验收标准（可测） |
|---|---|---|---|---|
| **T04.1** | 牌编码 / 发牌 / 叫分构造 | `cards.ts`、`types.ts`、`deal.ts` | T01.3 | ① `valueOf(0)===3`、`valueOf(51)===15`、`valueOf(52)===16`、`valueOf(53)===17`；② `deal()` 后三家 17 张 + `bottom.length===3`，54 张不重不漏；③ 叫分起始座位随机但由 `rngState` 决定（同 seed 同结果） |
| **T04.2** | **14 牌型识别（比较键 = 最大 rank）** | `pattern.ts`（`identifyPattern`） | T04.1 | ① 用例 **G6 组（p1–p24）全绿**；② 每个用例断言 `type` + `compareKey` + `size` 三元组；**只有连型（STRAIGHT / DOUBLE_STRAIGHT / PLANE / PLANE_SINGLE / PLANE_PAIR）另断言 `length`**（非连型**不写** `length`，形状见 G6 头部定义）；③ **顺子/连对/飞机的 `compareKey` 取最大 rank**（`34567` → 7，不是 3）；④ 三条翅膀约束生效：翅膀与三张同点 → `null`、翅膀含双王 → `null`、连牌含 2/王 → `null`；⑤ `33344455` → `PLANE_SINGLE`（不是 `FOUR_TWO_PAIR`）；⑥ 非法 7 张 `3334445` → `null` |
| **T04.3** | 压制与候选生成 | `pattern.ts`（`canBeat`、`findBeats`） | T04.2 | ① 用例 **G7 组（b1–b12）全绿**；② `findBeats` 返回的每一组都满足 `canBeat(identify(g), prev)===true`（**自校验断言**）；③ 炸弹/王炸排在结果末尾；④ `findBeats(hand, null)` 不返回空；⑤ 生成器产出的飞机候选必须过 3 条翅膀约束 |
| **T04.4** | 引擎 | `engine.ts` | T04.3 | ① 3 分立即定地主并亮底牌；② 全员不叫 → 重发；**连续全过达 3 次时当场强制首位叫 1 分**（GDD A-F3，不是第 4 次）；③ 非法出牌返回 `rejected` 且 state 不变；④ 两人连续 `PASS` → `lastPlay=null`（自由出牌）；⑤ 手牌为空 → `roundSettled`；⑥ `playCounts` 正确记录每家出牌次数 |
| **T04.5** | **配对相乘结算 + 64 倍封顶（D-11）** | `score.ts` | T04.4 | ① 用例 **G8 组（m1–m16）全绿**；② 公式 `M_i = 叫分 × mult_地主 × mult_农民i × 2^(炸+王炸) × 春天`，`S_i = B × min(64, M_i)`；③ **地主胜**：农民 i 各付 `S_i`（**含地主自己的倍率**）；**农民胜**：地主付**两份**（`Σ S_i`），两个农民的 `S_i` 可以不等；④ 用例 m4 复现「**底分 2，地主 ×2，农民甲 ×2，农民乙 ×1**，叫分 3，1 炸」→ 地主胜 `+72/-48/-24`（**不是 +36/-24/-12**，那是 GDD 旧口径）；⑤ `capMultiplier` 默认 **64**，设 `null` 时 m16 返回 `-1536/+768/+768`；⑥ 春天只看 `farmerPlayCount` 之和为 0，反春只看 `landlordPlayCount===1`，二者互斥；⑦ 封顶卡在**倍率**上而不是金额上（B=5 时用例能区分） |
| **T04.6** | **加倍阶段（DOUBLING）** | `engine.ts`、`types.ts`、`ai.ts`、`play/DoublingBar.tsx` | T04.5 | ① 状态机按 `Bidding → RevealBottom → Doubling → Playing` 推进，`RevealBottom` 后地主手牌 17→20；② 三家各选 `1/2/4`，`doubling.received` 只记录不公开，`revealed===false` 时 UI 不得显示 AI 选择；③ 结算时 `revealed=true` 且结算页列出三家加倍；④ 关闭 `enableDoubling` → 跳过本阶段，全部 `×1`；⑤ AI 三档策略可区分（初级随机、中级按 `handStrength` 阈值、高级修正阈值），且任何情况返回合法 `1/2/4`；⑥ 切换加倍面板时手牌选中态不丢 |
| **T04.7** | 斗地主 AI + 自动对局（含加倍决策） | `ai.ts`、`__tests__/engine.test.ts` | T04.6 | ① `handSplits` 对 17 张能拆出全部合法组且组数 ≤ 手牌数；② `decideBid` 三档都返回 `0 / 1 / 2 / 3` 之一且不超过当前最高分；③ 农民在队友剩 ≤2 张时**不压队友**（构造用例）；④ **跑 500 局**全 AI 自动对局（硬门），每局到 `roundSettled`、无异常、无非法动作、无死锁；且**逐步**校验四条不变量：(a) `Σdelta(3 家) === 0`（不是只在 `RoundOver`）；(b) **54 张守恒**按互斥分区算 `Σhands + bottom(未亮时) + Σ各家出牌堆(含各自 lastPlay) === 54`——`lastPlay` **只归入它所属那家的出牌堆，不额外加一项**，否则会出现「没少牌却 = 55/53」的假阳性；(c) `phase==='Playing'` ⇒ 三家手牌合计 `=== 54`（底牌已被地主吃进，`Doubling → Playing` 交界不漏账）；(d) 春天时序交叉校验：`landlordPlayCount` / `farmerPlayCount` 与 `hands` 张数在**同一个 reduce** 内互相对照，防「最后一手」漏算；⑤ 任何情况下 `decideLead/Follow` 都返回合法动作 |

### 5.1 单测用例表 D：牌型（`pattern.test.ts`）

| ID | 输入 | 期望 |
|---|---|---|
| D1 | `[3]` / `[7,7]` / `[9,9,9]` | `single` / `pair` / `triple` |
| D2 | `999 + 大王` | `triple1`（**带王合法**，PRD Q12） |
| D3 | `999 + 44` | `triple2` |
| D4 | `34567` | `straight`，`keyValue=3`，`length=5` |
| D5 | `3456`（4 张） | `null` |
| D6 | `JQKA2`（含 2） | `null`（顺子不得含 2） |
| D7 | `334455` | `doubleStraight`，`length=3` |
| D8 | `3344`（2 组） | `null`（连对至少 3 组） |
| D9 | `333444` | `plane`，`keyValue=3`，`length=2` |
| D10 | `333444 + 7 + 9` | `plane1` |
| D11 | `333444 + 77 + 99` | `plane2` |
| D12 | `8888 + 3 + 5` | `four2`（**不是炸弹**，PRD Q11） |
| D13 | `8888 + 33 + 55` | `four2pair` |
| D14 | `3334445`（7 张） | `null`（飞机带单需 4k 张） |
| D14b | `33344455`（8 张） | `plane1`（**歧义用例**，不是 four2pair） |
| D14c | `333444555 + 789`（若 7/8/9 各一张） | 能识别为 `plane`+带牌或 `null`，需断言与实现约定一致 |
| D14d | `8888` / `大王+小王` | `bomb` / `rocket` |
| D15 | `canBeat(bomb, straight)` | `true` |
| D16 | `canBeat(rocket, bomb)` | `true` |
| D17 | `canBeat(bomb5, bomb4)` | `true`；`canBeat(bomb4, bomb5)` → `false` |
| D18 | `canBeat(顺子6张, 顺子5张)` | `false`（长度必须相等） |
| D19 | `canBeat(four2, bomb)` | `false`（四带二不是炸弹，不能压炸弹） |
| D20 | `canBeat(任意, null)` | `true`（自由出牌） |

### 5.2 单测用例表 E：倍数（`score.test.ts`）

| ID | 输入 | 期望倍数 |
|---|---|---|
| E1 | `bid=3, bombs=0, spring=false` | 3 |
| E2 | `bid=3, bombs=2` | 12 |
| E3 | `bid=3, bombs=3` | 24 |
| E4 | `bid=3, bombs=5`（96） | **64（封顶）**，`capped===true` |
| E5 | `bid=1, bombs=1, spring=true` | 4 |
| E6 | `bid=2, bombs=0, 反春=true` | 4 |

**T04 完成标记**：`npm test -- doudizhu` 全绿，100 局自动对局在 5s 内跑完。

---

## 6. T05 · UI + 安卓工程 + CI

> 这是最后一个阶段，工作量最大（**28 文件 / 11 个子步骤**），但**技术风险最低**（没有算法，全是拼装）。建议节奏：`T05.1 → T05.10` 先把界面在浏览器跑通两玩法 + 两方向，再做 `T05.6/T05.7` 上安卓。
> ⚠️ v1.1 起，**布局不再是「一个方向调好就行」**：T05.8 要求竖横两套都过验收，且旋转不丢状态。

**涉及文件（28 = 27 个 src 文件 + 1 个 CI workflow）**
`src/ui/AppRouter.tsx`、`hooks/{useSave,useSettings,useAiDriver,useOrientation}.ts`、`components/{Buttons,Overlays,SettlementDialog,SettingsPanel,AvatarSeat,MahjongTile,tileArt,SettleList}.tsx`、`screens/{MainMenu,MahjongTable,DoudizhuTable}.tsx`、`play/{MahjongHand,MahjongRiver,MahjongActions,DoudizhuHand,DoudizhuActions,DoublingBar}.tsx`、`src/ui/__tests__/smoke.test.tsx`（含方向用例 c14）、`src/styles/{tiles,table,layout-portrait,layout-landscape}.css`、`.github/workflows/android.yml`
（另需**手工改动** `android/` 下 4 个已生成文件，见 T05.6，不计入 71）
> v1.1 新增 7 个：`useOrientation.ts`、`tileArt.tsx`、`SettleList.tsx`、`DoublingBar.tsx`、`layout-portrait.css`、`layout-landscape.css`（这 6 个在 T05），以及 `src/game/config.ts`（在 T01）。合计 64 + 7 = **71**。

| 编号 | 标题 | 涉及文件 | 依赖 | 验收标准（可测） |
|---|---|---|---|---|
| **T05.1** | 通用 UI 基件 + AI 司机 | `components/Buttons.tsx`、`components/Overlays.tsx`、`components/AvatarSeat.tsx`、`components/MahjongTile.tsx`、`hooks/useAiDriver.ts`、`hooks/useSave.ts`、`hooks/useSettings.ts`、`styles/tiles.css` | T01.6 | ① `GoldButton` 用 `--c-surface→--c-gold` 浅金渐变 + `--c-ink` 文字（**5 色制令牌，见 ARCH §15.5**，旧的 `--gold-*` 已废弃）；② `disabled` 时 `opacity:.3` 且不可点（PRD 3.3.3 要求置灰不隐藏）；③ `MahjongTile` 用 **SVG 矢量**画牌面：筒=同心圆点阵、条=竖竹节、万=汉字数字+「万」；三色用 `--c-primary/--c-accent/--c-ink`；**零图片请求、零字体渲染花色**；④ `useAiDriver` 在 `state.rev` 不变时不重复触发（用 fake timers 断言只 dispatch 一次）；⑤ 组件卸载后 `clearTimeout`（断言无「卸载后 dispatch」警告）；⑥ **`mahjongReducer` 必须包在 `try/catch` 里**：捕获 `InvariantError`（步数护栏 / 摸空牌墙等「逻辑不可达」断言）后强制 `dispatch({type:'BACK_TO_IDLE'})` 并弹一次提示，**绝不允许异常穿透到 render 造成真机白屏**；同时补一条「注入必抛的 reducer stub 后界面仍可回到主菜单」的用例。**提示与 `console.error` 必须带错误上下文**——`phase` / `stepCount` / `seed` / 触发它的最后一条 `action`（JSON），否则线上出现白屏时无法复现（护栏抛错恰恰是最难复现的一类） |
| **T05.2** | 主菜单 / 设置 / 关于 | `screens/MainMenu.tsx`、`components/SettingsPanel.tsx`、`ui/AppRouter.tsx`、`src/App.tsx` | T05.1 | ① 主菜单显示金币与胜率（来自存档，刷新不变）；② 两个入口按钮点击进入对应桌；③ 设置改牌速 → 重开页面仍保留（localStorage 断言）；④ 「清空战绩」需二次确认，确认后金币归零、settings 保留 |
| **T05.3** | 麻将桌 UI | `screens/MahjongTable.tsx`、`play/MahjongHand.tsx`、`play/MahjongRiver.tsx`、`play/MahjongActions.tsx`、`styles/table.css` | T03.6, T05.2 | ① **竖屏 390×844 与横屏 844×390 都不溢出、不重叠**，且 480×854 小屏手牌双排生效（`document.body.scrollWidth === clientWidth`）；② 点选手牌上移 14px 且金色描边；③ 摸到的第 14 张与其余手牌留 8px 缝；④ 定缺面板三选一，选完 0.6s 收起；⑤ 「胡」需 1.5s 内二次确认，超时自动取消；⑥ 缺门牌左下角有三角标记；⑦ 已胡玩家头像有「已胡」徽章且手牌半透明置灰 |
| **T05.4** | 斗地主桌 UI | `screens/DoudizhuTable.tsx`、`play/DoudizhuHand.tsx`、`play/DoudizhuActions.tsx` | T04.6, T05.2 | ① 手牌扇形用 `--dd-fan-step`（竖屏 1.35deg / 横屏 0deg）驱动 `rotate(calc(var(--i) * var(--dd-fan-step)))`，**不写死角度**；② 多选可用，非法出牌抖动 + 红色 Toast「牌型不合法」；③ 叫分按钮低于当前最高分时隐藏；④ 地主头像有 👑 且底牌翻开；⑤ 「提示」多次点击轮换候选；⑥ 无牌可压时「出牌」禁用并提示「要不起」 |
| **T05.5** | 结算弹窗接线 + 存档写回 | `components/SettlementDialog.tsx`、`hooks/useSave.ts` | T05.3, T05.4 | ① 麻将：本局结算 + 本场（8 局）总结算两个入口都正确显示番型名/倍数/各家分数；② 斗地主：显示倍数与春天/炸弹标记；③ 结算后金币按 `delta` 累加并 `save()`；④ 「再来一局」不清档、直接开新局；⑤ 「返回主菜单」回到菜单且数据已持久化 |
| **T05.6** | 安卓工程生成与权限裁剪 | `android/**`（`npx cap add android` 生成）→ 手改 4 个文件：`app/src/main/AndroidManifest.xml`、`variables.gradle`、`app/build.gradle`、`res/values/strings.xml` | T05.5 | ① `npm run build && npx cap add android` 成功且 `android/` 生成（**本机无需 SDK**）；② `grep -c INTERNET android/app/src/main/AndroidManifest.xml` → **0**；②b `grep -c 'screenOrientation' AndroidManifest.xml` → **0**；③ 只有 `VIBRATE` 一个权限；④ **不锁方向**：`<activity>` **无** `android:screenOrientation`（或 `fullSensor`），**且 `configChanges` 必含** `orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden`（漏了就会旋转重建→丢牌局）；⑤ `variables.gradle` 三值 = 24/34/34；⑥ `app/build.gradle` 含从 `SHUMA_KEYSTORE` 读签名的 `signingConfigs.release`，缺省回退 debug；⑦ `strings.xml` 的 `app_name` = 蜀麻牌局；⑧ `android/` 已 `git add`（`app/build`、`.gradle`、`local.properties` 被忽略） |
| **T05.7** | CI 出 APK | `.github/workflows/android.yml` | T05.6 | ① push 到 main 触发；② 步骤顺序 = typecheck → test:ci → build → cap sync → 权限门禁 → 生成 keystore → `assembleRelease` → **`aapt2 dump permissions` 校验真实 APK 无 INTERNET** → upload-artifact；③ Actions 绿；④ 产物 `shuma-apk` artifact 内有 `app-release.apk`；⑤ APK 能安装启动到主菜单（**人工真机一次，同时关闭「无 INTERNET 是否白屏」这个风险**，见 ARCHITECTURE §11.2.1 决策树） |
| **T05.8** | **横竖双布局（V1）** | `hooks/useOrientation.ts`(新)、`styles/layout-portrait.css`(新)、`styles/layout-landscape.css`(新)、`screens/MahjongTable.tsx`、`screens/DoudizhuTable.tsx`、`play/*`（5 个）、`App.tsx` | T05.3, T05.4 | ① `useOrientation` 是**全工程唯一** `matchMedia` 调用点（`grep -rn matchMedia src/` 只有 1 处）；② 旋转后 **`state.rev` 不变**（用测试断言：「旋转前 rev=N → 触发 mq change → rev 仍 N」）；③ 选中的手牌旋转后仍选中；④ 竖屏五段式（14/16/32/28/10）与横屏三栏 + 操作区右下竖列**均生效**；⑤ DOM 只一套：`wrapper.querySelectorAll('.mj-table').length === 1`，无 `key={orientation}`；⑥ `grep -n "orientation" src/mahjong src/doudizhu src/core` → **零命中**（方向不进状态层） |
| **T05.9** | **视觉令牌 v1.1 + SVG 牌面（V4）** | `styles/tokens.css`、`styles/tiles.css`、`components/MahjongTile.tsx`、`components/tileArt.tsx`(新)、`components/AvatarSeat.tsx` | T05.1 | ① `tokens.css` 只有 **5 个独立色值**（`#1E3A36/#F4EEE0/#C0392B/#262626/#E6B34A`），`grep -c "#" tokens.css` 不出现第 6 个色相；② `tongDots(1..9)` 分别返回 1/2/3/4/5/6/7/8/9 个圆，且排布符合「圆圈与实心点交替」；③ `tiaoBars(1)` 返回竹枝竹叶（非 1 根竖条），`tiaoBars(n>=2)` 返回 n 个竹节；④ 牌面 3:4、圆角 5dp、牌缝 ≥2dp；⑤ 状态靠描边+位移+透明度，**不改底色**（选中朱砂 2px、可操作鎏金 2px、置灰 0.4 去饱和）；⑥ 剪影测试：把牌填纯黑后筒/条/万仍可区分（截图目检） |
| **T05.10** | **配置开关 C1–C7（UI 接线）** | `game/config.ts`(T01 已建，此处补校验收紧)、`storage/schema.ts`、`components/SettingsPanel.tsx`、`App.tsx` | T01.6, T05.2 | ① 两个 config 接口字段与 ARCH §15.6 完全一致；② 全部持久化到 `shuma_save_v1.settings`，刷新后保持；③ 底分档位（1/2/5）**仅新局生效**（进行中的局用开局 B）；④ 关闭「加倍」→ 跳过 DOUBLING；关闭「刮风下雨」→ 杠仍补牌但不收付；关闭「查罚」→ 流局不罚；⑤ 每个开关至少 1 条单测断言其对结算数值的影响 |
| **T05.11** | 合规自检 + 收尾 | `README.md`、`package.json` | T05.7 | ① `grep -rInE "https?://" src/ index.html` 无命中；② `grep -rInE "ads\|analytics\|umeng\|firebase" package.json` 无命中；③ `npm run build` 产物内 `grep -r "http" dist/assets/*.js` 只允许 React/许可注释类字符串，无资源 URL；④ README 三段说明齐全；⑤ `npm test -- --run` 全绿、`npm run typecheck` 零错误 |

---

## 7. 依赖关系与并行建议

```mermaid
graph TD
    T01["T01 基础设施<br/>T01.1–T01.6"]
    T02["T02 麻将判定内核<br/>T02.1–T02.4"]
    T03["T03 麻将状态机+AI<br/>T03.1–T03.6"]
    T04["T04 斗地主全栈<br/>T04.1–T04.6"]
    T05["T05 UI+安卓+CI<br/>T05.1–T05.8"]

    T01 --> T02
    T01 --> T04
    T02 --> T03
    T03 --> T05
    T04 --> T05
```

| 串行链（必须按序） | 可并行组 |
|---|---|
| `T01.1 → T01.2 → T01.3 → T01.4 → T01.5 → T01.6` | — |
| `T02.1 → T02.2 → T02.3 → T02.4` | 与 T04.1–T04.6 无依赖 |
| `T03.1 → T03.2 → T03.3 → T03.4 → T03.5 → T03.6` | 与 T04 无依赖 |
| `T04.1 → T04.2 → T04.3 → T04.4 → T04.5 → T04.6` | 与 T02/T03 无依赖 |
| `T05.1 → T05.2 → {T05.3 ‖ T05.4} → T05.5 → T05.6 → T05.7 → T05.8` | T05.3 与 T05.4 可交换顺序 |

**给单一工程师的建议节奏**（按「风险优先」排序，而不是按编号）：
1. `T01`（半天）→ 2. `T02`（最硬，先啃）→ 3. `T03`（把麻将跑起来，能自动打完 8 局就算过了最大的坎）
→ 4. `T04`（模式已验证，复制一遍心智）→ 5. `T05.1–T05.5`（浏览器可玩）→ 6. `T05.6–T05.8`（上安卓、等 CI）。

---

## 8. 完成定义（DoD，逐条对照 PRD §4）

| PRD DoD | 由哪些任务保证 | 验收动作 |
|---|---|---|
| ① 麻将完整 8 局 → 总结算 → 金币正确 | T02、T03、T05.3、T05.5 | 浏览器实打一场 8 局 |
| ② 斗地主完整一局（含炸弹+提示）→ 结算正确 | T04、T05.4、T05.5 | 浏览器实打一局 |
| ③ 规则单测全绿（**7 主番 + 4 加番（含自摸）/ 14 牌型 / 多胡 / 查罚 / 配对相乘**） | T02.2–T02.5、T04.2–T04.5 | `npm test -- --run`（**≥189 条**，见 §9） |
| ④ 合规（零外链 / 无广告 SDK / 无 INTERNET） | T05.6、T05.8 | 三条 grep + manifest 检查 |
| ⑤ CI 产出可安装 APK | T05.7 | Actions 绿 + 真机装一次 |

---

## 9. 单测用例清单（**v1.2 · 189 条**，基准 = GDD §8 验收标准 + 上一版 C# 断言）

> **为什么重建**：上一版（Unity + C#）有 222 个单测全绿但源码未入库。后来在资料库根目录找到了**部分真实测试源码**（`MahjongWinningTests.cs` / `GoldenTests.cs` / `DeterministicRngTests.cs` / `ResumeGoldenTests.cs` / `AtomicWriteTests.cs`），其断言已**原值搬进 G11 组**；其余按 GDD §2/§4/§8 推导。
> 覆盖 `canHu` `calcFan` `fanToMultiplier` `identifyPattern` `canBeat` `calcMultiplier` 六个核心函数 + 状态机 + 确定性/存档 + UI 图元。
> **总数 189 条**（要求 ≥120），分 11 组。**每条都必须能写成一行 `expect(fn(input)).toEqual(expected)`**。
>
> **记法约定**
> - 麻将牌：`m`=万 `s`=条 `p`=筒；`123m` = 一万二万三万；`1111m` = 四张一万；`+` 分隔副露与暗手。
> - 斗地主 rank：`3..10`、`J(11)`、`Q(12)`、`K(13)`、`A(14)`、`2(15)`、`w`=小王(16)、`W`=大王(17)。
> - `meldCount` = 副露组数（碰/杠各算 1）；`B` = 底分。
> - **麻将所有分值的期望都已按 D-1 指数模型（`S = B × 2^(min(5,番)-1)`）实算**；**斗地主所有分值按 D-11 配对相乘（封顶 64）实算**。两处都留有「不等于线性/独立倍率结果」的反向断言，改模型必红。

| 组 | 主题 | 被测文件 | 条数 |
|---|---|---|---|
| G1 | 麻将 发牌 / 编码 | `mahjong/deal.ts`、`tiles.ts` | 8 |
| G2 | 麻将 胡牌 / 听牌 | `mahjong/hu.ts` | 24 |
| G3 | 麻将 番种（7 主番 + 4 加番含自摸 + 序位 + 指数合成） | `mahjong/fan.ts` | **27** |
| G4 | 麻将 计分 / 收付 / 流局（指数） | `mahjong/score.ts` | 22 |
| G5 | 麻将 状态机 / 仲裁 / 冻结 | `mahjong/engine.ts` | 14 |
| G6 | 斗地主 14 牌型识别 | `doudizhu/pattern.ts` | 24 |
| G7 | 斗地主 压制与候选 | `doudizhu/pattern.ts` | 12 |
| G8 | 斗地主 倍率与结算（**配对相乘**） | `doudizhu/score.ts` | 16 |
| G9 | 斗地主 状态机（含加倍） | `doudizhu/engine.ts` | 14 |
| G10 | 基础设施（rng/存档/config/视觉图元/方向） | `core/*`、`storage/*`、`game/config.ts`、`ui/components/tileArt.tsx`、`ui/hooks/useOrientation.ts` | 14 |
| **G11** | **上一版 C# 断言直译（确定性 / 存档 / 重放 / 性能）** | `core/rng.ts`、`storage/*`、`mahjong/hu.ts`、`mahjong/fan.ts`、`engine` 回归 | **14** |
| | **合计** | | **189** |

### G1 · 麻将发牌与编码（8）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| d1 | `tileOf`/`suitOf`/`rankOf` | `tileOf(2,9)` | `26`；`suitOf(26)===2`；`rankOf(26)===9` |
| d2 | `buildWall` | 无 | `length===108`，且 27 种牌型每种恰好 4 张 |
| d3 | `deal` | seed=1 | 四家张数 `[14,13,13,13]`（庄家 14） |
| d4 | `deal` | seed=1 | `wall.length===55` |
| d5 | `deal` | seed=1 | `Σhands + wall.length === 108`（守恒） |
| d6 | `deal` | seed=42 连续两次 | 两家手牌与牌墙**逐项相等**（可重放） |
| d7 | `deal` | seed=1 vs seed=2 | 手牌不同（不同种子不同牌） |
| d8 | `label` | 0/8/9/17/18/26 | `'一萬'/'九萬'/'一條'/'九條'/'一筒'/'九筒'` |

### G2 · 麻将胡牌与听牌（24）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| h1 | `canHu` | `123m 456m 789m 234s 55s`, meld=0 | `true` |
| h2 | `canHu` | `111m 333s 555p 777m 99s` | `true`（4 刻子 + 将） |
| h3 | `canHu` | `123m 456m 789m 234s 5s`（13 张） | `false`（张数不符） |
| h4 | `canHu` | `111m 333s 555p 55s`, meld=1 | `true` |
| h5 | `canHu` | `111m 333s 55s`, meld=2 | `true` |
| h6 | `sevenPairs` | `11m 22m 33m 44s 55s 66p 77p` | `{seven:true, dragon:false}` |
| h7 | `sevenPairs` | `1111m 22m 33s 44s 55p 66p` | `{seven:true, dragon:true}` |
| h8 | `sevenPairs` | 同上但 `meldCount=1` | `{seven:false, dragon:false}`（七对不能有副露） |
| h9 | `canWin` | 胡牌型 + 手里仍有缺门牌 | `false`（`isCompleteHand` 为 `true`，但缺门未打完） |
| h10 | `canWin` | 胡牌型 + 缺门牌已打完 | `true` |
| h11 | `winningTiles` | `123m456m789m 234s 5s` | `[條2, 條5]`（**两门听**：5s 单钓 / 2s 则 22 将 + 345） |
| h12 | `winningTiles` | `123m456m789m 34m 55s` | `[二萬, 五萬]`（两面） |
| h13 | `winningTiles` | 等五條但自己握 4 张五條 | 结果**不含**五條 |
| h14 | `isTenpai` | 13 张未成型 | `false` |
| h15 | `isTenpai` | 13 张听牌 | `true` |
| h16 | `canHu` | 跨花色伪顺子 `78m 9s 1p ...` | `false`（顺子不跨花色） |
| h17 | `canHu` | `1111m` 当「刻子+单张」用 | `false`（第 4 张不能单挂） |
| h18 | `sevenPairs` | 含 2 组 4 张（双龙） | `dragon:true` |
| h19 | `allTriplets` | `44m55m66m77m88m99m11m` | `false`（全是对子，拆不出 4 刻子） |
| h20 | `canHu` | 3n+1 张（摸牌前的手牌） | `false` |
| h21 | `canHu` | 将牌错位（两张都构不成对） | `false` |
| h22 | `canHu` | 清一色平胡 `123m456m789m 234m 55m` | `true` |
| h23 | `canHu` | `111m 999m 123p 789p 11p` | `true` |
| h24 | `winningTiles` | 上表任意输入 × 1000 次 | 单次 `p99 < 5ms`（GDD A-P1） |

### G3 · 麻将番种（**27**）—— **11 番种 + D-1 指数合成**

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| f1 | `calcMainFan` | 平胡 | `{name:'平胡', fan:1}`；`fanToMultiplier(1)===1` |
| f2 | `calcMainFan` | `111m333s555p777m99s` | `{name:'碰碰胡', fan:2}` |
| f3 | `calcMainFan` | 清一色平胡 | `{name:'清一色', fan:2}` |
| f4 | `calcMainFan` | 清一色 + 碰碰胡 | `{name:'清对', fan:4}`，`covered===['清一色','碰碰胡']` |
| f5 | `calcMainFan` | 七对 | `{name:'七对', fan:2}` |
| f6 | `calcMainFan` | 龙七对 | `{name:'龙七对', fan:4}`，**断言 `fan !== 6`**（不是 七对2+龙4） |
| f7 | `calcMainFan` | 庄家起手成胡 | `{name:'天胡', fan:4}` |
| f8 | `calcMainFan` | 天胡 + 清一色 + 碰碰胡 | 仍 `{name:'天胡', fan:4}`，**断言 `fan !== 8`**（独占不叠加） |
| f9 | `calcMainFan` | 闲家首摸成胡 | `{name:'地胡', fan:4}` |
| f10 | `calcBonusFan` | 杠后补摸自摸 | 含 `{name:'杠上开花', fan:1}` **和** `{name:'自摸', fan:1}`（两条都成立） |
| f11 | `calcBonusFan` | 摸最后一张自摸 | 含 `海底捞月 1` + `自摸 1` |
| f12 | `calcBonusFan` | 抢他补杠 | 含 `抢杠 1`，**不含** `自摸` |
| **f13** | `mergeFan` | 清对 + 杠上开花 + 海底捞月，k=1 | `rawFan===6` → `totalFan===5`（**封顶生效**）→ `multiplier===16` |
| **f14** | `mergeFan` | **平胡自摸，k=1** | `bonusFan===1`（**自摸有番**）、`totalFan===2`、`multiplier===2`；`items` 里出现「自摸」 |
| f15 | `calcMainFan` | `111m999m123p789p11p` | `name==='平胡'`（**不含** `带幺九`，GDD 无此项） |
| f16 | `calcMainFan` | 4 副露 + 单钓 | 不含 `金钩钓` |
| f17 | `calcBonusFan` | 他人杠后打出的牌被胡（原「杠上炮」） | `[]`（**不含** `杠上炮`，也不含 `自摸`） |
| f18 | `mergeFan` | k=1 | `bloodFan===0` |
| f19 | `mergeFan` | k=2 | `bloodFan===1` |
| f20 | `mergeFan` | k=3 | `bloodFan===2` |
| **f21** | `scoreWin` | 清一色 + 杠上开花，k=2，**B=2** | `totalFan===4`（2+1+1）→ `multiplier===8` → **`score===16`** |
| **f22** | `scoreWin` | 龙七对，k=2，B=1 | `totalFan===5`（4+0+1）→ `multiplier===16` → **`score===16`** |
| **f23** | `scoreWin` | 碰碰胡，k=3，B=1 | `totalFan===4`（2+0+2）→ `multiplier===8` → **`score===8`** |
| **f24** | `scoreWin` | 清对 + 3 加番 + k=3，B=5（raw 9 番） | `totalFan===5`（封顶）→ `multiplier===16` → **`score===80`**；**反向断言**：`score !== 45`（线性值）且 `score !== 1280`（未封顶 256 倍） |
| **f25** | `fanToMultiplier` | 番数 `1/2/3/4/5/6/9` | 严格返回 `[1,2,4,8,16,16,16]`（前 5 个是 `2^(n-1)`，后面全 16） |
| **f26** | `scoreWin` | 平胡 + 抢杠，**k=2**，B=1（1+1+1 = 3 番） | `multiplier===4` → `score===4`；**反向断言**：`score !== 3`（线性值）且 `score !== 2`（若漏算「抢杠」或漏算「序位」） |
| **f27** | `scoreWin` | **D-12 回归**：清一色 + 碰碰胡 + **自摸**，k=1，B=1 | `mainName==='清对'`（4 番）+ 自摸 1 = **5 番** → `multiplier===16` → **`score===16`**；**反向断言**：`score !== 8`（＝把碰碰胡记成 1 番的旧算例）、`score !== 4`（＝清对不带自摸）。**状态：实现已正确（T02 审查实跑验证过），测试由工程师在 T03 补齐，不要改实现** |

### G4 · 麻将计分与收付（22）

> 本节所有期望值都按 **D-1 指数模型**（`S = B × 2^(min(5,番)-1)`）实算。**铁律：凡是出现 `score` 的断言，必须配一条「不等于线性结果」的反向断言**，否则将来有人把模型改回线性，用例会静默全绿。

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| s1 | `scoreWin` | 座位 1 点炮给座位 0；碰碰胡+抢杠，k=1，B=1 → 3 番 | `S===4` → `delta=[+4,-4,0,0]`；`delta` 和为 0 |
| s2 | `scoreWin` | 座位 0 **自摸平胡** k=1，B=1 → 2 番 | 每家付 2 → `[+6,-2,-2,-2]`；**反向**：同样牌型点炮只收 `+1` |
| s3 | `scoreWin` | 同 s2，但座位 2 **已胡** | `[+4,-2,0,-2]`（已胡者不付） |
| s4 | `resolveClaims` | 一炮双响：座位 1 打牌，0 胡（S=4）、2 胡（S=2） | `[+4,-6,+2,0]` |
| s5 | `resolveClaims` | 一炮三响（S 均 2） | 点炮者 `-6`，三家各 `+2` |
| s6 | `payGang` | 直杠，座位 1 点杠座位 3，B=1 | `[0,-2,0,+2]`（`2×B`，独付） |
| s7 | `payGang` | 暗杠 座位 2，B=1 | **`[-2,-2,+6,-2]`**（**`2×B`** 三家各付，总收 6B；D-3 v1.3 裁决，不是 `[-1,-1,3,-1]`） |
| s8 | `payGang` | 补杠 座位 0，B=1 | `[+3,-1,-1,-1]`（`1×B` 三家，总收 3B） |
| s9 | `payGang` | 同 s8 但 `enableKongScore=false` | 全 `0`，且牌墙仍 -1、仍补牌 |
| s10 | `payGang` | 座位 2 已胡，座位 0 暗杠，B=1 | **`[+4,-2,0,-2]`**（已胡者不付；`2×B` 只剩 2 家付） |
| s11 | `settleDraw` | 座位 1 花猪，B=1 | 向 3 家各赔 `2` → `-6`，其余各 `+2` |
| s12 | `settleDraw` | 座位 1、2 都是花猪 | 两只花猪互不赔；只赔非花猪 |
| s13 | `settleDraw` | 座位 0 听牌、座位 3 未听，B=1 | `[+1,0,0,-1]` |
| s14 | `settleDraw` | 全员听牌 | 查大叫无赔付（全 0） |
| s15 | `settleDraw` | 一只花猪 + 它同时未听牌 | **只按花猪罚**，不重复按查大叫罚 |
| s16 | `settleDraw` | 座位 0/1 已胡，座位 3 幸存，B=1 | 座位 3 `+2`，座位 0/1 各 `-1` |
| s17 | `settleDraw` | 同 s16 但 `enableSurviveBonus=false` | 幸存奖励全 0 |
| s18 | `settleDraw` | `enableDrawPenalty=false` | 全 0 |
| s19 | 不变式 | 任意单局累计 | `delta` 四项之和 `=== 0` |
| s20 | 不变式 | 杠分 + 查罚 + 幸存奖励 同时发生 | 仍 `=== 0` |
| **s21** | `scoreWin` | 同场景（3 番）**B=1 vs B=5**；以及 3 番 vs 4 番 | ① `B=5` 结果**恰好是** `B=1` 的 5 倍（底分是线性缩放）；② 3 番→4 番结果**翻倍**（番是指数）；③ **反向断言** `score !== totalFan × B`（线性模型才相等） |
| s22 | `matchScores` | 连打 8 局 | 本场总分 === 8 局 `roundDelta` 之和 |

### G5 · 麻将状态机（14）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| e1 | `reduce` | `START_MATCH{seed}` | `phase==='DeclaringMissing'`，`wall.length===55` |
| e2 | `reduce` | 只 3 家定缺 + 尝试出牌 | 动作被 `rejected`，`phase` 仍 `DeclaringMissing` |
| e3 | `reduce` | 4 家 `CHOOSE_MISSING` | `phase==='Discard'`，`turn===dealer`，`Σcounts[dealer]%3===2` |
| e4 | `reduce` | `DISCARD` | `phase==='ClaimWindow'`，`eligible` 只含合法申报者 |
| e5 | `resolveClaims` | 同时有 碰/直杠/胡 申报 | 只执行「胡」 |
| e6 | `resolveClaims` | 两家都能碰（无胡无杠） | 距打牌者逆时针近者优先，仅一家生效 |
| e7 | `legalActions` | 缺门牌在手，他家打出该缺门牌 | 该牌不提供 `peng`/`gang` |
| e8 | `legalActions` | 缺门牌在手但牌型已成 | 不提供 `hu`，且强制动作返回 `rejected` + reason |
| e9 | `reduce` | 执行 `peng` | 该玩家 `phase==='Discard'`，**不摸牌**，`wall.length` 不变 |
| e10 | `reduce` | 执行 `gang(ming)` | `wall.length-1`，且补牌来自牌墙**末尾** |
| e11 | `reduce` | 补杠且他家可胡 | 先入抢杠窗口；抢杠成功 → meld 仍 `peng`、**无杠分**、第 4 张不回牌墙 |
| e12 | `reduce` | 抢杠窗口全部 pass | 正常执行补杠（收杠分 + 补牌） |
| e13 | `legalActions` | `wall.length===1` / `===0` | **F-2 裁决后双向断言**：`===1` 时**含** `gang`（补摸拿走最后一张 → `wall.length===0`，若成胡番型含 `海底捞月` + `杠上开花` + `自摸`）；`===0` 时**不含**任何 `gang` |
| e14 | `reduce` | 3 家已胡，第 4 家仍在打 | 立即 `RoundOver` 且 `reason==='lastStanding'`，**不走查叫** |

### G6 · 斗地主 14 牌型（24）—— **比较键 = 最大 rank**

> **`Pattern` 的形状定死**（T04.2 ② 要断言四元组，字段语义不许自由发挥）：
> `{ type: PatternType; compareKey: number; size: number; length?: number }`
> - `size` = **整手总张数**（所有牌型都有，`SINGLE=1`、`PAIR=2`、`STRAIGHT=5/6/…`、`PLANE_SINGLE=8/12/16`）
> - `length` = **连牌节数**，**只有连型（STRAIGHT / DOUBLE_STRAIGHT / PLANE / PLANE_SINGLE / PLANE_PAIR）才有**；单张/对子/三张/炸弹/王炸/四带二**不设该字段**（不要写成 `length: 1`）
> - `compareKey` = 比较键；连型取**最大** rank，其余取该组 rank
> - 非法牌型一律返回 `null`（不抛错、不返回部分结果）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| p1 | `identifyPattern` | `3` | `{type:'SINGLE', compareKey:3, size:1}` |
| p2 | `identifyPattern` | `77` | `{type:'PAIR', compareKey:7, size:2}` |
| p3 | `identifyPattern` | `999` | `{type:'TRIPLE', compareKey:9}` |
| p4 | `identifyPattern` | `999+W` | `{type:'TRIPLE_ONE', compareKey:9}`（**带王合法**） |
| p5 | `identifyPattern` | `999+44` | `{type:'TRIPLE_PAIR', compareKey:9}` |
| p6 | `identifyPattern` | `34567` | `{type:'STRAIGHT', compareKey:7, length:5}`（**最大**，不是 3） |
| p7 | `identifyPattern` | `10 J Q K A` | `{type:'STRAIGHT', compareKey:14}` |
| p8 | `identifyPattern` | `3456` | `null`（顺子至少 5 张） |
| p9 | `identifyPattern` | `J Q K A 2` | `null`（含 2） |
| p10 | `identifyPattern` | `3 4 5 6 + 2` | `null` |
| p11 | `identifyPattern` | `334455` | `{type:'DOUBLE_STRAIGHT', compareKey:5, length:3}` |
| p12 | `identifyPattern` | `33445566` | `compareKey===6` |
| p13 | `identifyPattern` | `3344` | `null`（连对至少 3 组） |
| p14 | `identifyPattern` | `333444` | `{type:'PLANE', compareKey:4, length:2}` |
| p15 | `identifyPattern` | `333444555` | `{type:'PLANE', compareKey:5, length:3}` |
| p16 | `identifyPattern` | `333444+7+9` | `{type:'PLANE_SINGLE', compareKey:4}` |
| p17 | `identifyPattern` | `333444+77+99` | `{type:'PLANE_PAIR', compareKey:4}` |
| p18 | `identifyPattern` | `33344455` | `{type:'PLANE_SINGLE'}`（**歧义用例**，不是 `FOUR_TWO_PAIR`） |
| p19 | `identifyPattern` | `333444+33`（翅膀与三张同点） | `null`（GDD R1） |
| p20 | `identifyPattern` | `333444+w+W`（拆双王作翅膀） | `null`（GDD R2） |
| p21 | `identifyPattern` | `8888+3+5` | `{type:'FOUR_TWO_SINGLE', compareKey:8}`（**不是炸弹**） |
| p22 | `identifyPattern` | `8888+33+55` | `{type:'FOUR_TWO_PAIR', compareKey:8}` |
| p23 | `identifyPattern` | `8888` / `w+W` | `BOMB` / `ROCKET` |
| p24 | `identifyPattern` | `3334445`（7 张） | `null` |

### G7 · 斗地主压制与候选（12）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| b1 | `canBeat` | `8888` vs `34567` | `true` |
| b2 | `canBeat` | `w+W` vs `8888` | `true` |
| b3 | `canBeat` | 任意 vs `w+W` | `false`（王炸不可被压） |
| b4 | `canBeat` | `9999` vs `8888` / 反向 | `true` / `false` |
| b5 | `canBeat` | `45678` vs `34567` | `true`（compareKey 8 > 7） |
| b6 | `canBeat` | 6 张顺子 vs 5 张顺子 | `false`（长度不等） |
| b7 | `canBeat` | `8888+3+5` vs `9999` | `false`（四带二不是炸弹） |
| b8 | `canBeat` | `9999` vs `8888+3+5` | `true` |
| b9 | `canBeat` | `999+3` vs `888+A` | `true`（只比三张部分） |
| b10 | `canBeat` | 任意 vs `null` | `true`（自由出牌） |
| b11 | `canBeat` | `PLANE_SINGLE` vs `STRAIGHT` | `false` |
| b12 | `findBeats` | 任意 `prev` | 返回的**每一组**都满足 `canBeat(identify(g), prev)===true`（自校验） |

### G8 · 斗地主倍率与结算（16）—— **D-11 配对相乘 + 64 倍封顶**

> 公式（唯一口径）：`M_i = 叫分 × mult_地主 × mult_农民i × 2^(炸弹数 + 王炸数) × 春天倍率`；`S_i = B × min(capMultiplier=64, M_i)`。
> **地主胜**：农民 i 各付 `S_i`，地主收 `Σ S_i`。**农民胜**：地主付**两份**，农民 i 各收 `S_i`（两个 `S_i` 可以不等）。
> ⚠️ **命名铁律（`B` 一字双义是本表最大的坑）**：`B` **只**表示**底分**；两个农民一律叫 **甲 / 乙**，禁止写作 `A×2, B×1`（那会同时踩「底分」和「农民乙」两个含义，`2×3×2×1` 还是 `1×3×2×1` 全凭猜）。**函数形参**建议直接叫 `baseScore / multLandlord / multFarmerJia / multFarmerYi`。
> 所有期望值已用独立脚本实算，`delta` 三维和均为 0。
>
> | 记号 | 含义 |
> |---|---|
> | `B` | 底分（`baseScore`） |
> | 甲 / 乙 | 两个农民（地主下家 = 甲，上家 = 乙） |
> | `mult_地主` / `mult_甲` / `mult_乙` | 加倍阶段各自的 `1 / 2 / 4` |


| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| m1 | `calcSettle` | B=1, 叫3, 全×1, 0 炸, 无春, **地主胜** | `M=3` → `[+6,-3,-3]` |
| **m2** | `calcSettle` | B=1, 叫**2**, **地主×4**, 农民×1, **1 炸**, 地主胜 | `M=2×4×1×2=16` → `[+32,-16,-16]`（**地主倍率参与**：若按 GDD 旧口径会是 `+8`） |
| **m3** | `calcSettle` | B=1, 叫3, **地主×2**, 甲×2, 乙×1, 1 炸, **农民胜** | 甲: `M=24`，乙: `M=12` → `[-36,+24,+12]`（**两农民不等**） |
| **m4** | `calcSettle` | **GDD §4.2 原例**：B=2, 叫3, 地主×2, 甲×2, 乙×1, 1 炸, 地主胜 | 甲: `M=24→S=48`，乙: `M=12→S=24` → **`[+72,-48,-24]`**（**不是** GDD 的 `+36/-24/-12`） |
| m5 | `calcSettle` | 同 m4 但**农民胜** | `[-72,+48,+24]` |
| **m6** | `calcSettle` | 地主胜，其余同 m1，**地主 mult 1 → 4** | `mult=1`: `[+6,-3,-3]`；`mult=4`: **`[+24,-12,-12]`**（两者**必须不同**，这是 D-11 的第一护栏） |
| **m7** | `calcSettle` | 农民胜, 叫3, 地主×1, **甲×4, 乙×1**, 底分 `B=1` | `[-15,+12,+3]`（D-11 的第二护栏：农民胜时也按各自倍率分别算） |
| m8 | `calcMultiplier` | 叫1, 全×1, bomb=1, rocket=0 | `2` |
| m9 | `calcMultiplier` | 叫1, 全×1, bomb=0, **rocket=1** | `2`（王炸计入同一个指数） |
| m10 | `calcMultiplier` | 叫1, 全×1, bomb=2, rocket=1 | `2^3 = 8` |
| m11 | `springMult` | 地主胜 且 `farmerPlayCount_A + farmerPlayCount_B === 0` | `2` |
| m12 | `springMult` | 农民胜 且 `landlordPlayCount === 1` | `2`（反春） |
| m13 | `springMult` | 地主胜 但某农民出过 1 手 | `1` |
| m14 | `springMult` | 农民胜 但地主出过 2 手 | `1` |
| m15 | `calcMultiplier` | `enableSpring=false` | `springMult===1` 且结果与 m1 相同 |
| **m16** | `calcSettle` | **农民胜**：叫3, 地主×4, 5 炸, 春天, B=1 → raw `M=3×4×1×2^5×2=768` | `capMultiplier=64`（默认）→ `[-128,+64,+64]`；`capMultiplier=null` → `[-1536,+768,+768]`。**封顶卡在倍率上**，故 `S===64` 而不是 `S===B×768` |

### G9 · 斗地主状态机（14）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| g1 | `deal` | 任意 seed | 三家各 17 张 + 3 张底牌，54 张不重不漏 |
| g2 | `reduce` | `BID{score:3}` 且当前最高 2 | 立即定地主，跳过剩余叫分，`phase==='RevealBottom'` |
| g3 | `reduce` | 全员 `BID{0}`（第 1 次） | `phase` 回到 `Dealing`（重发），`redealCount===1` |
| g4 | `reduce` | 全员 `BID{0}` 累计达 3 次 | 当场强制首位 `callScore=1` 并定地主，**不死锁** |
| g5 | `reduce` | 最高分者定地主 | 地主持牌 `17→20`，农民仍 17 |
| g6 | `reduce` | `RevealBottom` 完成 | `phase==='Doubling'` |
| g7 | `reduce` | 三家 `DOUBLE` 齐全 | `phase==='Playing'`，`turn===landlordSeat` |
| g8 | `TableView` | `revealed===false` | 不含 AI 的 `multiplier` 字段（不可见） |
| g9 | `reduce` | `enableDoubling=false` | 跳过 `Doubling`，三家 `mult===1` |
| g10 | `reduce` | 非法出牌（牌型不符） | `rejected` + `reason`，`state` 深比较不变 |
| g11 | `reduce` | 连续两家 `PASS` | `lastPlay===null`，回到最后出牌者 `LEAD` |
| g12 | `reduce` | 某家手牌清空 | `phase==='Settle'` → `RoundOver` |
| g13 | `reduce` | 地主出 1 手后被压到底 | `landlordPlayCount===1`（反春判定输入） |
| g14 | 回归 | 100 局全 AI 自动对局 | 每局到 `RoundOver`、无异常、`delta` 三维和为 0 |

### G10 · 基础设施（14）

| ID | 被测函数 | 输入 | 期望 |
|---|---|---|---|
| c1 | `rng.shuffle` | 同 `rngState` 两次 | 结果逐项相等 |
| c2 | `rng.shuffle` | 不同 `rngState` | 结果不同 |
| c3 | `rng.shuffle` | 传入数组 | **不修改**入参数组（原数组不变） |
| c4 | `loadSave` | localStorage 为空 | 返回 `DEFAULT_SAVE` |
| c5 | `loadSave` | 存 `"garbage"` | 返回 `DEFAULT_SAVE`，**不抛异常** |
| c6 | `loadSave` | 缺 `doudizhu` 字段 | 该字段补默认，其余保留 |
| c7 | `loadSave` | `settings.speed="xx"` | 回退 `'normal'` |
| c8 | `clearStats` | 有战绩时调用 | 金币与统计归零，**settings 保留** |
| c9 | `MAHJONG_DEFAULT` | 无 | `baseScore=1, scoringModel='exponential', fanCap=5, enableKongScore=true, enableDrawPenalty=true, enableSurviveBonus=true, enableAddedKongPay=true, claimTimeoutMs=3000` |
| c10 | `DOUDIZHU_DEFAULT` | 无 | `baseScore=1, enableDoubling=true, enableSpring=true, enableHint=true, maxRedeal=3, **capMultiplier=64**`（D-11） |
| c11 | `normalizeConfig` | `baseScore=3` | 回退 `1`（只允许 1/2/5） |
| c12 | `tongDots` | `1` / `5` / `9` | 分别返回 1 / 5 / 9 个圆点，且坐标不越出牌面 |
| c13 | `tiaoBars` | `1` / `9` | `1` 返回竹枝竹叶（非单根竖条）；`9` 返回 9 个竹节 |
| c14 | `useOrientation` | 触发 `matchMedia('(orientation: landscape)')` change | `html[data-orientation]==='landscape'` 且**未发生任何 dispatch**（`state.rev` 不变） |

---

### G11 · 上一版 C# 断言的直译（14）—— **不要凭感觉改期望值**

> 来源：资料库根目录的上一版 Unity/C# 测试源码（`MahjongWinningTests.cs`、`GoldenTests.cs`、`DeterministicRngTests.cs`、`ResumeGoldenTests.cs`、`AtomicWriteTests.cs`）。这 14 条是把 C# 的 `.Should()` / `Assert.Equal` **原值搬过来**，比凭 GDD 推更可靠。
> 它们守的不是「业务对不对」，而是**确定性**：同种子必须同结果、存档中断必须能续、旋转/重放不得漂移。**这一组挂了通常意味着 reducer 不纯**，比业务 bug 严重。

| ID | 被测对象 | 输入 / 步骤 | 期望（照 C# 原值） | 来源 |
|---|---|---|---|---|
| x1 | `sevenPairs` | `MahjongTestHand.From("11223344556677", suit=TONG)` | `{seven:true, dragon:false}` | MahjongWinningTests |
| x2 | `canWin` | 同 x1 手牌，但手里**仍留缺门牌** | `false`（`isCompleteHand` 仍为 `true`）。**注：降级为布尔断言** —— 实现层 `canWin` 不返回 `invalidReason` 枚举，不为一条测试单造一套 reason 类型；缺门路径由 x2 + `h9/A7` 双重覆盖 | MahjongWinningTests（降级） |
| x3 | `winningTiles` | `"11122233344455"`（TIAO），扫 27 张 | 只在 `TIAO 1..5` 中返回合法胡张；每张 `calcMainFan.fan===4`（清对取 4，**不重复计** 清一色2+碰碰胡2） | MahjongWinningTests |
| x4 | `winningTiles` 性能 | 1000 次枚举 | `avgMs < 5.0`（C# 断言原值 5ms） | MahjongWinningTests |
| x5 | `rng` | 同 seed + 同 `streamTag`，连抽 **108** 次 | 逐项相等（等价 `buildWall` 全等） | DeterministicRngTests |
| x6 | `rng` | `streamTag='shuffle'` vs `'ai:seat0'`，前 32 抽 | 至少一半不同（两条流必须独立，不能共用一条） | DeterministicRngTests |
| x7 | `rng` | 抽 10 次 → 序列化 `state` → 反序列化 → 再抽 10 次 | 与「不中断连抽 20 次」逐项相等（**游标必须随存档走**） | DeterministicRngTests |
| x8 | 存档恢复 | `ResumeAtStep=7` 时存档，恢复后再跑 `StepsAfterResume=40` 步 | 与「一口气跑 47 步」的 `state` 深比较相等（C# 的 G1–G5 resume golden） | ResumeGoldenTests |
| x9 | 存档恢复（负例） | 恢复时**丢掉** `rng` 游标（`state=0` 重建） | 10 步内出现分歧（`Should_Diverge_When_CursorLost`）—— 这条证明 x7/x8 不是侥幸通过 | GoldenTests |
| x10 | 多 AI 流独立 | 两个 AI 各抽 100 次，比较相同位置的命中数 | `sameCount < 100/4`（`Should_KeepStreamsIndependent_When_MultipleAi`） | GoldenTests |
| x11 | 重放一致性 | 同 seed 跑 1 局，存 `actionLog`，**重放**一遍 | 每步 `state` 深比较相等（`Should_ReplayIdentically`） | GoldenTests |
| x12 | `saveStore` 原子性 | 注入一个写完就抛错的 fake storage | 原存档**完好可读**（不是半截 JSON）；`load()` 不抛异常 | AtomicWriteTests |
| x13 | 响应窗口恢复 | `ClaimWindow` 中途存档，恢复 | 剩余超时 = 存档时的剩余值（存的是**绝对截止时间**，不是剩余毫秒） | ResumeGoldenTests（E-F2） |
| x14 | 用例总量门槛 | `vitest run --reporter=json` | `numTotalTests >= 189` 且 `numPending === 0`（**防「删用例让 CI 变绿」**） | 本设计新增护栏 |

---

## 10. 用例与任务的对应关系

| 用例组 | 由哪个子步骤交付 | 验收命令 |
|---|---|---|
| G1 | T02.1 | `npm test -- deal` |
| G2 | T02.2 | `npm test -- hu` |
| G3、G4 | T02.3 / T02.4 / T02.5 | `npm test -- fan score` |
| G5 | T03.1–T03.6 | `npm test -- mahjong/engine` |
| G6、G7 | T04.2 / T04.3 | `npm test -- pattern` |
| G8 | T04.5 | `npm test -- doudizhu/score` |
| G9 | T04.4 / T04.6 / T04.7 | `npm test -- doudizhu/engine` |
| G10 | T01.3 / T01.4 / T05.9 / T05.10 | `npm test -- core storage config` |
| G11 | T01.3（x5–x7）/ T01.4（x11–x13）/ T02.2（x1–x4）/ T03.6（x8–x9）| `npm test -- rng golden resume` |

> **总验收**：`npm test -- --run` 必须报 **≥189 passed / 0 failed / 0 skipped**；任何一条 `skip` 都要在 PR 说明里写理由。
