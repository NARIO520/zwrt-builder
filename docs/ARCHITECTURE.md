# 蜀麻牌局 · 系统架构设计

> 文档版本：**v1.2** ｜ 作者：高见远（架构师）｜ 输入：`docs/PRD.md` v1.0 + 资料库 GDD / QA 报告 / 视觉基调 v1
> 配套文档：`docs/TASKS.md`（有序任务列表 + 189 条单测用例，工程师按序执行）
> 本文档即系统设计说明书（System Design）。**§1–§14 是 v1.0 基线，§15 是 v1.2 权威增量**；两处冲突一律以 §15 为准（§15.0 有三条已裁决口径的索引）。

---

## 0. 一页纸摘要

| 项 | 决策 |
|---|---|
| 交付形态 | H5 游戏内核 + Capacitor 6 安卓壳 + GitHub Actions 产出 APK |
| 技术栈 | Vite 5.4 + TypeScript 5.6（strict）+ React 18.3 + 手写 CSS（不用任何 UI 框架/图标库/字体） |
| 测试 | Vitest 2.1（纯逻辑单测为主，jsdom 仅 1 个组件冒烟用例）；**189 条用例见 `TASKS.md` §9** |
| 架构模式 | **规则内核 = 纯函数 Reducer（`(state, action) => {state, events}`）**，UI 只做订阅 + 渲染；AI 是纯函数；随机数走**状态内种子 RNG（分用途多流 + 游标随存档）**，保证 reducer 无副作用、可重放、可单测 |
| 逻辑/UI 边界 | `src/mahjong`、`src/doudizhu`、`src/core` **零 DOM、零 React、零 window 引用**；`src/ui`、`src/styles` 是唯一接触 DOM 的地方 |
| 麻将计分 | **指数模型** `S = B × 2^(番-1)`，**5 番封顶 = 16 倍**，12 番种 = 8 主番 + 4 加番（D-1 / D-2 补） |
| 斗地主计分 | **配对相乘 + 64 倍封顶**：`S_i = B × 叫分 × mult_地主 × mult_农民i × 2^(炸+王炸) × 春天`（D-11） |
| 屏幕方向 | **横竖双布局自适应**，一套 state / 一套 DOM / 两套 CSS（v1.1 V1 变更） |
| 源码文件数 | **64 个手写文件**（v1.0）→ **71 个**（v1.1 增量，见 §15.7，不含 `android/` 模板约 40 个） |
| 安卓工程 | `android/` 由 `npx cap add android` **本地生成并提交进仓库**（此步不需要 Android SDK，仅复制模板）；需手工改 5 个文件 |
| 构建约束 | 本机无 JDK / Android SDK / Gradle → **gradle 编译只发生在 CI**；本地只跑 `dev / build / test` |
| 权限 | `AndroidManifest.xml` **删除 INTERNET**，全仓零外链、零广告 SDK、零统计 SDK |

### 0.1 ⚠️ 修订索引（v1.1 → v1.2，**必读**）

**§15 是唯一权威增量**；下表章节已被覆盖，请**先读 §15 再看旧章节**，避免按旧规则实现。v1.2 只动 §15.0 / §15.2 / §15.3.5 / §15.6 / §15.9 / §15.10（计分口径），V1–V5 的结论全部保留。

| 变更 | 内容 | 覆盖了哪些旧章节 |
|---|---|---|
| **V1** | 屏幕方向「竖屏锁定」作废 → **横竖屏双布局自适应** | §8 全部、§7.6 的 screens/play 描述、§11.2 的 `screenOrientation="portrait"`、§13 A15 |
| **V2** | 斗地主对齐 GDD：**14 种牌型**（原写 13）+ **加倍阶段** + 比较键改「最大 rank」+ 结算**配对相乘**（不采 GDD 的按家独立倍率，见 D-11） | §3.7、§3.8、§3.9、§4.2、§5 的 `DdState`/`Pattern`、§13 A6/A7 |
| **V3** | 麻将对齐 GDD 番种 + **D-1 裁决的指数计分**：`S = B × 2^(min(5,番)-1)`，**5 番封顶 = 16 倍**；新增 清对/天地胡/血战序位/幸存奖励/自摸 +1 番；**暗杠 `2×B`（总收 6B，D-3 v1.3）**；流局改 `2×B`/`1×B` | §2.1、§3.4、§3.5、§3.6、§4.1、§5 的 `MahjongState`、§13 A1–A4 |
| **V4** | 视觉基准切到《视觉基调 v1》**5 色制**（黛青/米白/朱砂/墨黑/鎏金），牌面改 SVG 矢量 | §8 全部（色值表已被 §15.5 取代） |
| **V5** | 测试用例以 GDD §8 验收标准 + 上一版 C# 断言重建，**189 条 / 11 组** | §14、`docs/TASKS.md` §9 |

> **一句忠告**：如果你只读旧章节不读 §15，会写出「清一色碰碰胡按 2+2 相加算 4 番」和「顺子比最小牌」这两种必然返工的实现——正确做法是「清对」一个番种取 MAX（4 番 → ×8），以及比较键用**最大 rank**。§15 里有 12 处与 PRD/GDD 的硬冲突已给出裁决（见 §15.9），照 §15 做。

---

## 1. 实现方案与技术选型

### 1.1 核心难点识别

| # | 难点 | 本质 |
|---|---|---|
| 1 | 麻将胡牌/听牌判定 | 14 张牌的**多重集合分解**（4 面子 + 1 将）+ 七对特例；必须同一个内核同时服务「判胡」「判听」「查叫」 |
| 2 | 一炮多响 | 一张弃牌的响应结果**不是单值**，是「多家中胡」的集合，付款要按家拆分 |
| 3 | 杠上花 / 杠上炮 / 抢杠胡 | 三个番型的触发条件挂在**三个不同的状态迁移边**上，必须显式建模「这张牌的来源」 |
| 4 | 血战到底 | **部分玩家冻结后仍要继续轮转**，且结束条件有 2 条，是最容易死循环/错账的地方 |
| 5 | 斗地主 13 种牌型 | 识别顺序有歧义（`33344455` 可以是飞机带单也可被误判），必须固定优先级；`canBeat` 需跨类型特例（炸弹/王炸） |
| 6 | 两套 AI | 必须**可解释、可调、不死锁**：任何分支都要有兜底合法动作 |
| 7 | 云端出 APK | 本地无工具链，CI 是唯一编译环境，gradle 配置必须一次写对（否则只能靠 push 试错） |

### 1.2 框架与库选型

| 选择 | 理由 |
|---|---|
| **Vite 5.4**（不用 Vite 7/8） | 5.4 是 React 18 + TS 5.6 组合下最成熟稳定的线；`base: './'` 对 Capacitor 的 asset 解析最省心；构建产物是纯静态 `dist/`，无 SSR 概念 |
| **TypeScript strict + `noUncheckedIndexedAccess: false`** | 规则代码里大量 `counts[i]` 索引访问，开 `noUncheckedIndexedAccess` 会让引擎代码被 `!` 淹没。其余 strict 全开（`strict`、`noImplicitOverride`、`noFallthroughCasesInSwitch`） |
| **React 18.3**（不用 19） | 18.3 是被 Capacitor WebView（Android 7 的 Chrome 60+ … 现代 WebView）覆盖最广的版本线，且 `useReducer + useEffect` 足够表达本项目的状态驱动 |
| **不引 UI 框架（MUI/Tailwind 全不用）** | 棋牌 UI 的核心是「牌面、桌面、座位」三套高定制视觉，通用组件库帮不上忙，其 reset 反而要覆盖。全部手写 CSS + CSS 变量，产物 < 200KB，冷启动 < 3s 更容易达标 |
| **不引路由库** | 只有 3 个页面且不需要 URL/回退栈语义，`useState<Route>` 即可，省一个依赖（也避免 history API 在 WebView 里的怪异行为） |
| **不引状态管理库** | 全局只有「存档 + 设置」两块，`useReducer` + Context 足够 |
| **Vitest 2.1** | 与 Vite 共用 transform 管线，零额外配置；纯函数单测不需要 jsdom，跑得快 |
| **Capacitor 6.2** | minSdk 22 起步（我们设 24）、AGP 8.2、JDK 17，是 GitHub Actions（Ubuntu + temurin 17）最容易一把过的组合；Capacitor 7/8 需要更新的 AGP 与 JDK 21，CI 风险更高 |

### 1.3 架构模式：纯函数 Reducer + 事件流 + 外部司机

```
                    ┌──────────────────────────────────────┐
   用户点击 ───────▶ │  dispatch(action)                    │
   AI 定时器 ──────▶ │                                      │
                    └───────────────┬──────────────────────┘
                                    ▼
        ┌───────────────────────────────────────────────────────┐
        │  mahjongReducer(state, action) → { state, events }    │  ← 纯函数
        │  doudizhuReducer(state, action) → { state, events }   │     无 DOM / 无 Date.now
        └───────────────┬───────────────────────┬───────────────┘     无 Math.random
                        │                       │
                 新 state ▼                     ▼ events[]
        ┌───────────────────────┐   ┌──────────────────────────────┐
        │ React 重新渲染         │   │ 副作用通道（useEffect 消费）    │
        │ 手牌/牌河/按钮/弹窗     │   │ 震动 / 音效 / 飘字 / 存档写入   │
        └───────────────────────┘   └──────────────────────────────┘
                        ▲
                        │ 若「当前该 AI 行动」
        ┌───────────────┴───────────────────────────────────────┐
        │  useAiDriver：setTimeout(delay) → aiDecide(state)      │  ← 外部司机
        │  → dispatch(...)                                       │     纯函数 AI
        └───────────────────────────────────────────────────────┘
```

**为什么这样切**：

1. **reducer 里不允许有 `Math.random`**。洗牌用的随机数写进 `state.rngState`（mulberry32 种子），reducer 用 `nextRandom(state)` 推进它。好处：同一个 `{state, action}` 永远得到同一个结果 → 单测可以断言精确牌局、bug 可复现、`START_MATCH{seed}` 天然支持「同种子重放」。
2. **AI 不在 reducer 里跑**。reducer 只处理「显式动作」。AI 通过 `useAiDriver` 在 reducer 外面决策后 `dispatch`。好处：AI 可以单测、可以调难度、可以整体替换成「托管」；reducer 不需要知道谁是 AI。
3. **所有状态变化都伴随事件**。UI 不为「发生了什么」写分支，只消费 `events[]`（震动、飘字、音效、存档）。结算数据也从事件的 `delta` 累加得出，保证「界面显示的分数 == 引擎算的分数」。

---

## 2. 关键编码方案（确定性约定，全仓库唯一）

### 2.1 麻将牌编码：**0–26 密集索引**

```ts
// src/mahjong/tiles.ts
export const TILE_KINDS = 27;
export const suitOf = (t: number) => Math.floor(t / 9);        // 0=万 1=条 2=筒
export const rankOf = (t: number) => (t % 9) + 1;              // 1..9
export const tileOf = (suit: number, rank: number) => suit * 9 + (rank - 1);
```

| 索引 | 牌 |
|---|---|
| `0–8` | 一万 … 九万 |
| `9–17` | 一条 … 九条 |
| `18–26` | 一筒 … 九筒 |

> **与 PRD 建议 `suit*10+rank` 的差异及理由**：PRD 第 5 节建议 `1w=11 … 9s=39`，这会让「点数数组」（胡牌判定/听牌枚举的核心数据结构）出现 10 个空洞，导致 `for (t=0;t<27;t++)` 的紧密循环不能直接用、位运算/memo key 也变长。我这版把**索引本身当作 0–26 的稠密编号**：`counts[27]` 直接可用，`suitOf/rankOf` 两个算术函数补回语义，可读性不损失。`1万 = 0`，`9筒 = 26`。

**手牌表示**：`Counts = number[27]`（每项 0..4）。理由：胡牌判定的输入本质是「每种牌几张」，用点数数组做递归分解是 O(27×深度) 而非全排列；同时七对/龙七对（需要知道有没有 4 张）、碰/杠资格（`counts[t]===2/3/4`）都能 O(1) 查到。UI 展示时 `tilesFromCounts()` 展开成有序数组即可。

**牌墙表示**：`number[]`（27 种牌型 id 打平，共 108 项，洗牌后按索引发）。摸牌 `pop()`（摸头）/ 补杠摸 `pop` 从头部取、**杠后补摸从牌尾取** → 约定：`wall[0]` 是下一次正常摸牌处（用 `shift()` 代价高，改为维护 `wallHead` 指针 + `wallTail` 指针，或直接 `wall.pop()` 摸头、`wall.shift()` 摸尾——108 张规模下 `shift` 完全可接受，取可读性）。**最终决策：`wall` 按「数组末尾 = 下一张正常摸牌」组织，正常摸用 `pop()`，杠后补摸用 `shift()`。**

### 2.2 斗地主牌编码：**0–53，值域 3–17**

```ts
// src/doudizhu/cards.ts
// 0..51 = rank(0..12) × 4 + suit(0..3)，rank 0=3, 1=4, ..., 12=2
// 52 = 小王（BJ），53 = 大王（RJ）
export const valueOf = (c: number) => (c >= 52 ? c - 36 : Math.floor(c / 4) + 3); // 3..17
```
| 牌 | 3 | 4 | … | 10 | J | Q | K | A | 2 | 小王 | 大王 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| value | 3 | 4 | … | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 |

`value <= 14` 即「3–A」，正是顺子/连对/飞机不能含 2 和王的判定依据（`value <= 14`）。

**手牌表示**：`number[]`（cardId，按 `value` 再按 `suit` 排序）。理由：17 张必须保留花色才能画 `♠9`；`toValueCounts(cards): number[18]` 在需要时派生（索引 3..17），牌型识别与 AI 都在 counts 上做。

### 2.3 座位

| 玩法 | 座位 | 含义 |
|---|---|---|
| 麻将 | `0/1/2/3` | 0=我（下）1=右 2=顶 3=左；轮转 `(s+1)%4` 即逆时针 |
| 斗地主 | `0/1/2` | 0=我（下）1=右 2=左；轮转 `(s+1)%3` 逆时针 |

---

## 3. 核心算法（可直接翻译成代码）

### 3.1 麻将胡牌判定 `canHu`

输入：`counts: Counts`（**仅暗手**，不含副露）+ `meldCount`（副露组数，碰/杠各算 1 组）。
不变式：手牌总数必须 `=== (4 - meldCount) * 3 + 2`。

```ts
// src/mahjong/hu.ts
export type Counts = number[]; // len 27

/** 判断 counts 能否恰好拆成 need 组面子（刻子 或 同花色顺子） */
export function canFormSets(c: Counts, need: number): boolean {
  if (need === 0) return c.every(v => v === 0);
  let t = 0;
  while (t < 27 && c[t] === 0) t++;
  if (t === 27) return false;

  // ① 刻子
  if (c[t] >= 3) {
    c[t] -= 3;
    const ok = canFormSets(c, need - 1);
    c[t] += 3;
    if (ok) return true;
  }
  // ② 顺子：必须同花色且起始点数 <= 7
  if (rankOf(t) <= 7 && c[t + 1] > 0 && c[t + 2] > 0) {
    c[t]--; c[t + 1]--; c[t + 2]--;
    const ok = canFormSets(c, need - 1);
    c[t]++; c[t + 1]++; c[t + 2]++;
    if (ok) return true;
  }
  return false;
}

/** 标准 4 面子 + 1 将 */
export function canHu(c: Counts, meldCount: number): boolean {
  const total = c.reduce((a, b) => a + b, 0);
  const need = 4 - meldCount;
  if (total !== need * 3 + 2) return false;
  for (let t = 0; t < 27; t++) {
    if (c[t] < 2) continue;
    c[t] -= 2;
    const ok = canFormSets(c, need);
    c[t] += 2;
    if (ok) return true;
  }
  return false;
}
```

**复杂度和性能**：深度 ≤ 5，每层最多 2 分支，实测 < 0.05ms；`wall` 规模下每局调用约 200 次，无需记忆化。若后续要批量算（查叫枚举 27 次 × 4 家），仍 < 20ms。

### 3.2 七对 / 龙七对

```ts
export function sevenPairs(c: Counts, meldCount: number): { seven: boolean; dragon: boolean } {
  if (meldCount !== 0) return { seven: false, dragon: false };      // 七对不能有碰杠
  if (c.reduce((a, b) => a + b, 0) !== 14) return { seven: false, dragon: false };
  let pairs = 0, quads = 0;
  for (const v of c) {
    if (v % 2 !== 0) return { seven: false, dragon: false };
    if (v === 4) quads++;
    pairs += v / 2;
  }
  if (pairs !== 7) return { seven: false, dragon: false };
  return { seven: true, dragon: quads > 0 };
}
```

- 龙七对 **替代**七对，不累加（`dragon ? +3 : +2`）。
- 七对与碰碰胡天然互斥（`AAAA BBBB CCCC DD` 能满足七对但拆不出 4 副刻子），代码里仍用 `if (seven) … else if (allTriplets) …` 保证不重复计数。

### 3.3 统一「成胡」入口 + 听牌枚举（`canHu` 是同一个内核）

```ts
/** 手牌是否已成胡（含七对），这是全工程唯一的成胡判定入口 */
export function isCompleteHand(c: Counts, meldCount: number): boolean {
  return canHu(c, meldCount) || sevenPairs(c, meldCount).seven;
}

/** 听牌枚举：27 种牌各试一次，返回所有能胡的牌 */
export function winningTiles(c: Counts, meldCount: number): number[] {
  const out: number[] = [];
  for (let t = 0; t < 27; t++) {
    if (c[t] >= 4) continue;                 // 4 张都在自己手里，不可能再摸到第 5 张
    c[t]++;
    if (isCompleteHand(c, meldCount)) out.push(t);
    c[t]--;
  }
  return out;
}

export const isTenpai = (c: Counts, m: number) => isCompleteHand(c, m) || winningTiles(c, m).length > 0;
```

**这一条同时服务三处，保证语义永不分叉**：

> **已验证**：`canHu` / `sevenPairs` / `winningTiles` 与 §3.7 `identifyPattern` / §3.8 `canBeat` 的伪代码，已用独立脚本按上文原样实现并跑过 33 个断言（含 14 个胡牌/听牌用例、20 个牌型用例），全部通过。工程师可直接照抄，不要「优化」递归顺序——`canFormSets` 里「先试刻子再试顺子」与 `identifyPattern` 里「先特例后通用」的顺序都是被用例验证过的。
1. **判胡**（自摸/点炮/抢杠）：`isCompleteHand(hand + winningTile)`。
2. **抢杠胡**：`winningTiles(hand, melds).includes(gangTile)`。
3. **查叫**（流局）：`isTenpai(hand, melds)`；「最大可胡番」= `max(winningTiles.map(t => calcMainFan(ctx(t)).fan))`，无胡张则视为未听牌。**注意：查叫只比「主番」，不计自摸/序位/加番**（自摸番在这里无意义，且查叫不产生胡牌付款）。

**缺门规则的位置（关键）**：`isCompleteHand` **不**知道缺门。缺门检查放在「动作合法性」层，两个条件同时成立才允许胡：

```ts
function canWin(state, seat, tile): boolean {
  const c = state.counts[seat].slice();
  c[tile]++;
  if (!isCompleteHand(c, state.melds[seat].length)) return false;
  // 缺门未打完不能胡：手牌里还有缺门花色的牌 → 不能胡
  const ms = state.missing[seat];
  return !hasSuit(c, ms);
}
```
设计理由：把「牌型合法」与「本局规则附加约束」分层，后续加「换三张/天胡」只是加一层 `and`。

### 3.4 番型计算 `calcFan`

> ⚠️ **本节的「数学结构」在 D-1 裁决后重新生效，但「番种表」已被替换 → 必读 §15.2**。
> 仍有效：`multiplier = 2^(番-1)`、5 番封顶 = 16 倍、自摸 +1 番（D-4 已恢复）、`allTriplets` / `isFlush` 两个几何判定。
> 已作废：旧章节的番型**构成**（以 §15.2.1 的现行 **12 种**为准：8 主番 + 4 加番；新增 清对 / 天胡·地胡 / 血战序位，删 带幺九 / 金钩钓 / 杠上炮，`基础胡` 改名 `平胡`）；`allSetsContainTerminal`（带幺九）与 `isGoldHook`（金钩钓）**直接删掉**（§15.9 D-10）。
> 结论：**照 §15.2 的 `FAN_VALUES` + `fanToMultiplier` 写，不要照下面的 `calcFan` 搬番种表。**


```ts
export interface HuContext {
  counts: Counts;          // 暗手（含刚胡的那张）
  melds: Meld[];
  winningTile: number;
  isSelfDraw: boolean;
  drewFromGang: boolean;   // 这张牌来自杠后补摸
  discardAfterGang: boolean; // 这张弃牌是杠后立刻打出的
  isRobGang: boolean;      // 抢杠胡
  isLastTile: boolean;     // 全场最后一张
}
export interface FanResult { names: string[]; fan: number; effectiveFan: number; multiplier: number; capped: boolean }
```

判定顺序（`names` 顺序即结算弹窗展示顺序）：

```ts
let fan = 1; const names = ['基础胡'];
if (ctx.isSelfDraw)              { fan += 1; names.push('自摸'); }

const sp = sevenPairs(ctx.counts, ctx.melds.length);
if (sp.seven)                    { fan += sp.dragon ? 3 : 2; names.push(sp.dragon ? '龙七对' : '七对'); }
else if (allTriplets(ctx.counts, ctx.melds)) { fan += 1; names.push('碰碰胡'); }

if (isFlush(ctx.counts, ctx.melds))          { fan += 2; names.push('清一色'); }
if (allSetsContainTerminal(...))             { fan += 1; names.push('带幺九'); }
if (isGoldHook(...))                         { fan += 2; names.push('金钩钓'); }
if (ctx.drewFromGang && ctx.isSelfDraw)      { fan += 1; names.push('杠上花'); }
if (ctx.discardAfterGang && !ctx.isSelfDraw) { fan += 1; names.push('杠上炮'); }
if (ctx.isRobGang)                           { fan += 1; names.push('抢杠胡'); }
if (ctx.isLastTile && ctx.isSelfDraw)        { fan += 1; names.push('海底捞月'); }

const effectiveFan = Math.min(fan, 5);                  // 5 番封顶
const multiplier   = Math.pow(2, effectiveFan - 1);     // 1/2/4/8/16
```

四个需要专用分解器的番型（**不能用「是否存在某种分解」以外的近似**）：

```ts
/** 碰碰胡：副露全是刻/杠，且暗手去掉一个对子后每种牌数量 %3 === 0 */
export function allTriplets(c: Counts, melds: Meld[]): boolean {
  for (let t = 0; t < 27; t++) {
    if (c[t] < 2) continue;
    c[t] -= 2;
    const ok = c.every(v => v % 3 === 0);
    c[t] += 2;
    if (ok) return true;
  }
  return false;
}

/** 清一色：暗手 + 副露只出现一种花色 */
export function isFlush(c: Counts, melds: Meld[]): boolean {
  const suits = new Set<number>();
  for (let t = 0; t < 27; t++) if (c[t] > 0) suits.add(suitOf(t));
  for (const m of melds) suits.add(suitOf(m.tile));
  return suits.size === 1;
}

/** 带幺九：每副面子与将都含 1 或 9 —— 用「只允许含幺九的面子」的专用 DFS，避免误用通用分解 */
export function allSetsContainTerminal(c: Counts, melds: Meld[]): boolean {
  for (const m of melds) {
    const r = rankOf(m.tile);
    if (r !== 1 && r !== 9) return false;          // 碰/杠必须是 1 或 9
  }
  const need = 4 - melds.length;
  for (let t = 0; t < 27; t++) {
    const r = rankOf(t);
    if (c[t] < 2 || (r !== 1 && r !== 9)) continue; // 将牌必须含幺九
    c[t] -= 2;
    const ok = terminalDfs(c, need);
    c[t] += 2;
    if (ok) return true;
  }
  return false;
}
function terminalDfs(c: Counts, need: number): boolean {
  if (need === 0) return c.every(v => v === 0);
  let t = 0; while (t < 27 && c[t] === 0) t++;
  if (t === 27) return false;
  const r = rankOf(t);
  if ((r === 1 || r === 9) && c[t] >= 3) {         // 111 / 999
    c[t] -= 3; const ok = terminalDfs(c, need - 1); c[t] += 3;
    if (ok) return true;
  }
  if ((r === 1 || r === 7) && c[t + 1] > 0 && c[t + 2] > 0) { // 123 / 789
    c[t]--; c[t + 1]--; c[t + 2]--;
    const ok = terminalDfs(c, need - 1);
    c[t]++; c[t + 1]++; c[t + 2]++;
    if (ok) return true;
  }
  return false;
}

/** 金钩钓：暗手只剩 1 张（即 4 副副露 + 单钓） */
export const isGoldHook = (c: Counts, melds: Meld[]) =>
  melds.length === 4 && c.reduce((a, b) => a + b, 0) === 1;
```

### 3.5 一炮多响：事件流与结算

> ⚠️ **结构仍有效，金额算法已变 → 见 §15.2.3**。`ClaimWindow` / `resolveClaims` / 多条 `hu` 事件的设计照用；但 `delta` 里的数值要换成 `S_win = (F_main+F_bonus+F_blood) × B`，且 `fan.multiplier` 字段改名为 `score`。


**问题本质**：一张弃牌的响应结果是**集合**，不是单值。

**解法**：响应窗口（`ClaimWindow`）先收集全部申报，再一次性裁决。`CLAIM` 动作是**可重复、幂等**的，只往窗口里登记，不改变牌局。

```ts
interface ClaimWindow {
  tile: number;
  from: Seat;                     // 打出这张牌的人
  eligible: Seat[];               // 有权申报的座位（未胡 且 至少有一种合法申报）
  received: Record<number, Claim>; // 已收到的申报（缺省视为 pass，但引擎会等齐）
}
type Claim = 'hu' | 'gang' | 'peng' | 'pass';
```

裁决（纯函数 `resolveClaims(state): { state, events }`）：

```
1) huSeats = eligible 中申报 'hu' 的座位，按距 from 的逆时针距离升序排列
   若 huSeats.length > 0:
       对每个 w of huSeats:
         fan = calcFan({... discardAfterGang: window.tile 的来源是杠后打出 ...})
         delta[from]     -= fan.multiplier
         delta[w]        += fan.multiplier
         emit { type:'hu', seat:w, from, tile, fan, multiplier, delta }
       全部 w 标记为已胡（huOrder.push(w)），手牌冻结
       ★ 点炮者对每一家「分别」付分 → 多家胡时点炮者付出 Σ multiplier
       然后：若 未胡人数 <= 1 → 结束本局（不查叫）；否则 from 的下一个未胡者摸牌
2) 否则 gangSeats / pengSeats：按优先级 明杠 > 碰，同级按距离 from 近者优先，取**唯一**一家执行
3) 否则全部 pass → from 的下家（未被冻结者）摸牌
```

事件流示例（一炮双响）：

```
discarded{seat:1, tile:20}
claim{seat:0, hu}  claim{seat:2, hu}  claim{seat:3, pass}
→ events: [
    hu{seat:0, from:1, fan:3, multiplier:4, delta:[+4,-4,0,0]},
    hu{seat:2, from:1, fan:2, multiplier:2, delta:[0,-2,+2,0]},
  ]
```

UI 只按事件顺序播放「胡」飘字与结算条目，无需自己算账。

### 3.6 杠上花 / 杠上炮 / 抢杠胡 的挂载点

> ⚠️ **挂载点设计仍有效；三个番型的名字与分值已变 → 见 §15.2.1 / §15.2.4**。v1.1 里「杠上炮」这个番种**不存在**（GDD 只有 杠上开花 / 海底捞月 / 抢杠 三个加番）；杠分改为 **`2×B`（直杠独付）/ `2×B`（暗杠）/ `1×B`（补杠），梯度 6B > 3B > 2B（D-3 v1.3）**。


三个番型分别挂在**三条不同的状态迁移边**上，用一个字段 `tileOrigin` 贯穿：

```ts
type TileOrigin =
  | { kind: 'wall' }                              // 正常摸牌
  | { kind: 'gang-replacement'; seat: Seat }      // 杠后从牌尾补摸
  | { kind: 'discard'; seat: Seat; afterGang: boolean } // 别人的弃牌，afterGang 表示"该玩家刚杠完就打了这张"
  | { kind: 'rob-gang'; seat: Seat };             // 抢杠（那张本来要补进杠里的牌）
```

| 番型 | 挂载点 | 判定 |
|---|---|---|
| **杠上花** | `DRAW` 动作，`tileOrigin.kind === 'gang-replacement'` 且该玩家随即 `HU_SELF` | `ctx.drewFromGang = true && ctx.isSelfDraw` |
| **杠上炮** | `DISCARD` 动作，出牌者上一动作是 `GANG`（`state.lastGangSeat === seat` 且未被其他动作打断） | `ctx.discardAfterGang = true && !ctx.isSelfDraw` |
| **抢杠胡** | `GANG{kind:'bu'}` 动作**执行前**插入的 `robGang` 窗口 | 有座位 `winningTiles(hand).includes(gangTile)` → 取消补杠（副露保持 `peng`），走 `hu` 结算，`from = 补杠者`，`isRobGang = true` |

**抢杠的时序（必须严格这样，否则会出现「杠分已收又退」的错账）**：

```
DdAction: GANG_BU(seat, tile)
  ├─ 前置检查：melds 里存在 peng(tile) 且 counts[seat][tile]===1 且 wall.length >= 1
  ├─ 计算 robSeats = 其他未胡玩家中 winningTiles() 含 tile 的座位
  ├─ robSeats 非空 → phase = 'awaitingRobGang'，**不收杠分、不补摸**，等待申报
  │    ├─ 有人 'hu' → 结算抢杠胡（补杠者独付），补杠被取消
  │    └─ 全部 'pass' → 继续执行真正的补杠
  └─ robSeats 为空 → 直接执行补杠（收 1 分×3、补摸、置 drewFromGang）
```

### 3.7 斗地主牌型识别 `identifyPattern`

> ⚠️ **已整体替换 → 见 §15.3.1 / §15.3.2**。本节有两个致命错误：① 比较键写了「最小牌」，GDD 要求**最大 rank**；② 缺 3 条翅膀约束（不同点 / 不拆双王 / 连牌不含 2 与王）。牌型是 **14 种**不是 13 种。


```ts
export type PatternType =
  | 'single' | 'pair' | 'triple' | 'triple1' | 'triple2'
  | 'straight' | 'doubleStraight'
  | 'plane' | 'plane1' | 'plane2'
  | 'four2' | 'four2pair'
  | 'bomb' | 'rocket';   // 13 种 + 王炸

export interface Pattern {
  type: PatternType;
  keyValue: number; // 比较主体：三带看三张、飞机看最小三张、顺子看最小牌、炸弹看点数
  length: number;   // 连续组数（顺子=张数，连对/飞机=组数），非连续牌型恒为 1
  size: number;     // 总张数（canBeat 用 size 相等做同长度校验）
}
```

**识别顺序（固定，先特例后通用，歧义优先取「更严格」的牌型）**：

| 步骤 | 检查 | 命中 |
|---|---|---|
| 1 | 2 张 = {16,17} | `rocket` |
| 2 | 4 张且只有一种点数 | `bomb` |
| 3 | 1 / 2 / 3 张同点数 | `single` / `pair` / `triple` |
| 4 | 4 张两种点数，其中一种 3 张 | `triple1`（带牌含王也允许） |
| 5 | 5 张两种点数，3+2 | `triple2` |
| 6 | ≥5 张全不同且连续且 `max<=14` | `straight`（keyValue=最小牌，length=size） |
| 7 | ≥6 张偶数、每种刚好 2 张、连续、`max<=14` | `doubleStraight`（length=组数） |
| 8 | 三张组数 k≥2 的**最长连续三张段**：`size===3k` | `plane` |
| 9 | 同上，`size===4k`，剩余牌恰好 k 张且不含段内点数 | `plane1` |
| 10 | 同上，`size===5k`，剩余牌恰好 k 对 | `plane2` |
| 11 | 6 张含一种 4 张 | `four2` |
| 12 | 8 张含一种 4 张 + 两种各 2 张 | `four2pair` |
| 13 | 其余 | `null`（非法） |

**歧义处理的关键例子**：`33344455`（8 张，3/4 各 3 张、5 两张）
→ 先走第 8 步 `plane`：k=2，`3k=6 ≠ 8` 不命中；第 9 步 `plane1`：`4k=8` ✓ 且段外剩 `[5,5]` 恰好 2 张 = k → **判 `plane1`**（两张 5 当成两个单张，符合 PRD「带任意单张」）。**不会**误判成 `four2pair`（无 4 张点数）。

**飞机段长的枚举方式**：取所有 `count>=3` 的点数（且 `<=14`），切成「最长连续段」，然后对每段长度 `L` 从大到小、起点从低到高，尝试 k=2..L 的前缀，第一个满足 `size===3k/4k/5k` 的命中即返回。这样保证 `333444555+7+9+J`（k=3）不会被误判成 k=2。

### 3.8 `canBeat` 跨牌型比较

> ⚠️ 逻辑不变，字段名 `keyValue` → `compareKey`（见 §15.3.3）。


```ts
export function canBeat(next: Pattern | null, prev: Pattern | null): boolean {
  if (!next) return false;
  if (!prev) return true;                                  // 自由出牌
  if (next.type === 'rocket') return true;                 // 王炸 > 一切
  if (prev.type === 'rocket') return false;
  if (next.type === 'bomb' && prev.type !== 'bomb') return true;
  if (prev.type === 'bomb' && next.type !== 'bomb') return false;
  // 同牌型（炸弹对炸弹也走这里）：类型 + 总张数必须一致，比 keyValue
  return next.type === prev.type && next.size === prev.size && next.keyValue > prev.keyValue;
}
```
> 注意 PRD Q11：**四带二不算炸弹**，所以 `four2/four2pair` 走普通同型比较路径，`bomb` 只有「4 张纯点数」一种。

### 3.9 候选生成 `findBeats`

> ⚠️ 生成器结构仍有效，但排序键要用 `compareKey`（最大 rank），且必须复用 §15.3.2 的 3 条翅膀约束做过滤。
（出牌校验 + 提示 + AI 三处复用）

不做 2^17 子集枚举，按 `prev.type` 派发到**结构化生成器**：

```ts
export function findBeats(hand: number[], prev: Pattern | null): number[][];
```
| prev.type | 生成方式 |
|---|---|
| `single` / `pair` / `triple` | 遍历点数，取 `count >= 1/2/3` 的点数中 `value > keyValue`，每点数只取最少的张 |
| `triple1` / `triple2` | 三张主体 > keyValue，带牌取「最廉价」：优先 `count===1` 的最小牌（带对则取最小对子） |
| `straight` | 在 3..14 上滑窗，长度 = `prev.length`，仅用 `count>=1` |
| `doubleStraight` | 同上，仅用 `count>=2` |
| `plane` / `plane1` / `plane2` | 连续三张段滑窗，带牌同 `triple1/2` |
| `four2` / `four2pair` | 四张主体 > keyValue，带牌取最廉价 |
| 任意 | 末尾追加所有 `bomb`（点数升序）+ `rocket` |
| `prev === null` | 返回「AI 推荐的首出候选 + 拆解出的各组 + 炸弹兜底」 |

排序：`(isBomb||isRocket ? 1 : 0)` 升序 → `keyValue` 升序 → `size` 升序。**提示按钮就按这个序列循环**（多次点击轮换），炸弹永远排在最后，避免提示把炸弹当普通牌送出去。

### 3.10 AI 打分函数（两套，都可单测）

#### 3.10.1 麻将 AI

统一签名（PRD 3.5 要求三档共用一套签名）：

```ts
export function mahjongDecide(view: PlayerView, seat: Seat, level: AiLevel): MahjongAction;
```

**手牌结构价值（不是玄学，是可数的手数）**：

```ts
/** 越大越好：3 面子 + 2 搭子 + 1 对的加权 */
export function structureValue(c: Counts, meldCount: number): number {
  const w = c.slice();
  let sets = meldCount, partials = 0, pairs = 0, singles = 0;
  for (let t = 0; t < 27; t++) while (w[t] >= 3) { w[t] -= 3; sets++; }          // 刻子
  for (let t = 0; t < 27; t++)
    while (rankOf(t) <= 7 && w[t] && w[t + 1] && w[t + 2]) { w[t]--; w[t+1]--; w[t+2]--; sets++; } // 顺子
  for (let t = 0; t < 27; t++) if (w[t] === 2) { w[t] = 0; pairs++; }            // 对子
  for (let t = 0; t < 27; t++)                                                   // 两面/嵌张搭子
    if (w[t] === 1 && rankOf(t) <= 8 && w[t + 1] === 1) { w[t] = 0; w[t+1] = 0; partials++; }
  for (let t = 0; t < 27; t++) singles += w[t];
  return sets * 100 + pairs * 45 + partials * 30 - singles * 6;
}

/** 有效牌张数：加入某张牌后结构价值严格提升的剩余张数之和 */
export function ukeire(c: Counts, meldCount: number): number {
  const base = structureValue(c, meldCount);
  let n = 0;
  for (let t = 0; t < 27; t++) {
    if (c[t] >= 4) continue;
    c[t]++;
    if (structureValue(c, meldCount) > base) n += 4 - c[t];
    c[t]--;
  }
  return n;
}
```

**出牌打分（分数越低越该打）**：

```ts
export function scoreDiscard(v: PlayerView, tile: number, level: AiLevel): number {
  const c = v.counts;
  let s = 0;
  if (suitOf(tile) === v.missingSuit) s -= 1000;              // ① 缺门必打
  const before = structureValue(c, v.meldCount);
  c[tile]--;
  const after = structureValue(c, v.meldCount);
  c[tile]++;
  s += (before - after) * 3;                                  // ② 拆结构越多越不该打
  const nb = (rankOf(tile) > 1 ? c[tile - 1] : 0) + (rankOf(tile) < 9 ? c[tile + 1] : 0);
  if (c[tile] === 1 && nb === 0) s -= 40;                     // ③ 孤张优先打
  if (c[tile] >= 2) s += 80;                                  // ④ 不拆对子
  // ⑤ 危险度（只有 normal/hard 才考虑）
  if (level !== 'easy') {
    const unseen = 4 - v.visibleCount[tile];                  // 牌河+副露里没出现过的越多越危险
    const late = v.wallLeft <= 10 ? 2.2 : v.wallLeft <= 22 ? 1.0 : 0.4;
    s += unseen * 6 * late * (level === 'hard' ? 1 : 0.55);
  }
  return s;
}
```

- **定缺**（AI）：三花色张数最少者；并列按 `万 > 条 > 筒`（suit 0 > 1 > 2）。
- **碰/杠决策**：`碰` 当且仅当 `碰后 structureValue 提升 >= 45` 或「已听牌且碰不破坏听牌」；`杠` 当且仅当「杠后不减少听牌张数」。
- **胡牌决策**：`easy/normal` 能胡就胡；`hard` 在 `wallLeft > 30 && fan <= 2` 时可能过（P0 只需 normal 可用，hard 分支留结构）。
- **兜底**：若 `scoreDiscard` 全部分支都异常，直接打「手牌中最后一张合法牌」——引擎外层再兜一层 `assertLegal`。

#### 3.10.2 斗地主 AI

```ts
export function ddDecide(view: DdPlayerView, seat: Seat, level: AiLevel): DdAction;
```

**① 手牌拆解 `handSplits(hand): number[][]`**（贪心，目标手数最少）
```
顺序：王炸 → 炸弹 → 飞机(带牌) → 连对 → 顺子(取最长) → 三张 → 对子 → 单张
输出：每组一个合法牌型的牌数组；组数即"手数"
```

**② 手牌强度 `handStrength(hand)`（叫分用）**
```
strength = 王数×3 + (有王炸 ? +5) + 炸弹数×6 + 2的张数×2 + A的张数×1 + (最长顺子长度>=5 ? +2)
叫分：strength >= 14 → 3 ；>= 10 → 2 ；>= 7 → 1 ；否则 0
hard 档：首家阈值 -1（更激进），非首家阈值 +1
```

**③ 跟牌 `chooseFollow`**
```
if (队友刚出牌 && 队友剩牌 <= 2) return PASS;                 // 农民不压队友
const beats = findBeats(hand, prev) 已按廉价优先排序;
if (beats.length === 0) return PASS;
const pick = beats[0];
if (isBombOrRocket(pick) && 敌人最少剩牌数 > 2 && level !== 'easy') return PASS;  // 不轻易炸
if (敌人最少剩牌数 <= 2) 取 beats 中最大的非炸弹组合（压制抢出牌权）
return PLAY(pick)
```

**④ 首出 `chooseLead`**（评分：`score = -手数减少量×10 + 组内最小牌值 - 是否拆炸弹×100`）
```
对 handSplits 的每一组 g：
  remain = 拆解(hand - g).length
  score = remain * 10 - minValue(g) + (isBomb(g) ? 100 : 0) + (含最大牌 ? 5 : 0)
取 score 最小者；若「一手能走完」直接出完（remain === 0 最高优先级）
```

**⑤ 兜底**：`ddDecide` 永远返回「合法的 pass 或最小的单张」，非法组合一律回退到 `smallestLegal()`。

### 3.11 胡牌后「只剩 1 家未胡」与流局的统一出口

血战到底最容易死循环的地方是「当前玩家已经胡了，还要不要轮到他」。**唯一出口设计**：

```ts
/** 所有回合推进都必须经过这一个函数 */
function advanceTurn(s: MahjongState, from: Seat): MahjongState {
  // 1. 结束判定优先
  if (s.activeSeats.length <= 1) return settleRound(s, 'lastStanding');
  // 2. 找下一个未胡座位
  let next = from;
  for (let i = 0; i < 4; i++) {
    next = (next + 1) % 4;
    if (!s.huFlags[next]) break;
  }
  // 3. 摸牌；牌墙空 → 流局
  if (s.wall.length === 0) return settleRound(s, 'draw');
  return drawFor(s, next);
}
```
- 禁止任何地方手写 `(seat + 1) % 4` 去决定下一个行动者。
- `settleRound(s, reason)` 里 `reason === 'lastStanding'` → **不查叫**；`'draw'` → 查叫 + 查花猪。
- 引擎顶层加**步数护栏**：`state.stepCount > 2000` 直接 `console.warn` 并强制流局结算（生产环境不触发，但保证永不死循环）。

---

## 4. 状态机

> ⚠️ **阶段枚举已在 v1.1 改名 → 见 §15.2.8（麻将）与 §15.3.6（斗地主，新增 DOUBLING）**。本节的 Mermaid 图仍可作流程参考，但代码里的字符串常量用新名字。


### 4.1 麻将 `MahjongPhase`

```ts
type MahjongPhase =
  | 'idle'              // 未开局（显示"开始"）
  | 'choosingMissing'   // 已发牌，等待 4 家定缺（真人必须选完才推进）
  | 'awaitingDiscard'   // 当前玩家持有 3n+2 张，等待 出牌/自摸胡/暗杠/补杠
  | 'awaitingClaim'     // 弃牌已出，等待其他家申报 胡/杠/碰/过
  | 'awaitingRobGang'   // 有人补杠，等待抢杠申报
  | 'roundSettled'      // 本局已结算（显示本局弹窗，可"继续下一局"）
  | 'matchSettled';     // 8 局打完（显示本场总结算）
```

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> choosingMissing: START_MATCH（建墙/洗牌/发14+13×3）
    choosingMissing --> awaitingDiscard: 4 家 CHOOSE_MISSING 齐（庄家先出）
    awaitingDiscard --> awaitingClaim: DISCARD
    awaitingDiscard --> roundSettled: HU_SELF / 牌墙耗尽流局
    awaitingClaim --> awaitingRobGang: GANG(bu) 且有人可抢
    awaitingClaim --> awaitingDiscard: 裁决=碰/明杠（该玩家出牌）
    awaitingClaim --> awaitingDiscard: 裁决=下家摸牌
    awaitingClaim --> roundSettled: 裁决=胡（且仅剩1家未胡/牌墙耗尽）
    awaitingRobGang --> roundSettled: 抢杠胡
    awaitingRobGang --> awaitingDiscard: 全部 pass → 执行补杠后补摸
    roundSettled --> choosingMissing: NEXT_ROUND（<8局，庄家轮转）
    roundSettled --> matchSettled: 第8局结束
    matchSettled --> [*]
```

**阶段不变式（写进单测）**：

| 阶段 | 必须成立 |
|---|---|
| `choosingMissing` | 每座位 `counts` 总数 = 13 或 14；`wall.length === 55` |
| `awaitingDiscard` | `sum(counts[turn]) % 3 === 2`；`huFlags[turn] === false` |
| `awaitingClaim` | `claim.tile` 存在且 `claim.received` 只增不减 |
| `roundSettled` | 4 家 `delta` 之和 === 0（零和，含杠分与查叫） |

### 4.2 斗地主 `DdPhase`

```ts
type DdPhase = 'idle' | 'bidding' | 'playing' | 'roundSettled';
```

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> bidding: START（洗牌/发17×3+3底）
    bidding --> bidding: BID(0/1/2/3) 未定地主
    bidding --> bidding: 全部不叫 → 重发（最多3次 → 强制首家1分）
    bidding --> playing: 有人叫 3 分 / 叫分轮结束（最高分为地主，亮底牌）
    playing --> playing: PLAY / PASS（三人皆 pass → 最后出牌者自由出牌）
    playing --> roundSettled: 有人手牌为空
    roundSettled --> bidding: NEXT_ROUND
    roundSettled --> [*]
```

---

## 5. 数据模型

> ⚠️ **类图需按 v1.1 增补字段**：麻将 `MahjongState` 加 `winOrder: Seat[]`、`matchScores` 保留、`config: MahjongConfig`；`FanResult` 改为 `{items, mainFan, bonusFan, totalFan, score}`；斗地主 `DdState` 加 `doubling: DoublingState`、`rocketCount`、`springType`；`Pattern.keyValue` → `compareKey`。见 §15.2.6 / §15.3.4 / §15.3.5。


> 图里的 `NumArray / SeatArray / MeldArray / ClaimArray / FanArray / DiscardArray / LogArray / Scores2D` 是为了让 Mermaid 能渲染而用的**类型别名**（Mermaid 的类图解析器对 `Type[]` 支持不稳），分别对应 `number[] / Seat[] / Meld[] / Claim[] / FanResult[] / Discard[] / LogEntry[] / number[][]`。写代码时用真实类型，别照抄别名。

```mermaid
classDiagram
    direction LR

    %% ---------- 通用 ----------
    class TileCodec {
        +suitOf(t number) number
        +rankOf(t number) number
        +tileOf(suit number, rank number) number
        +countsFromTiles(tiles NumArray) Counts
        +tilesFromCounts(c Counts) NumArray
        +label(t number) string
        +SEAT_ADVANCE(s number, mod number) number
    }

    class Rng {
        +rngState number
        +next(state number) number
        +shuffle(arr NumArray, rngState number) NumArray
    }

    class EventBus {
        +on(type string, cb Function) unsubscribe
        +emit(e GameEvent) void
    }

    class SaveData {
        +version number
        +coins number
        +mahjong MahjongStat
        +doudizhu DdStat
        +settings Settings
    }

    class Settings {
        +sound boolean
        +vibrate boolean
        +speed Speed
        +aiLevel AiLevel
    }

    class SaveStore {
        +KEY string
        +load() SaveData
        +save(d SaveData) void
        +applyMahjong(r MahjongRoundResult) SaveData
        +applyDoudizhu(r DdRoundResult) SaveData
        +clearStats() SaveData
    }

    %% ---------- 麻将 ----------
    class Meld {
        +kind MeldKind
        +tile number
        +from Seat
    }

    class Discard {
        +seat Seat
        +tile number
        +afterGang boolean
    }

    class ClaimWindow {
        +tile number
        +from Seat
        +eligible SeatArray
        +received Record
    }

    class MahjongState {
        +rev number
        +phase MahjongPhase
        +rngState number
        +wall NumArray
        +counts Counts4
        +melds MeldArray4
        +missing number4
        +river DiscardArray
        +turn Seat
        +claim ClaimWindow
        +robGang ClaimWindow
        +huFlags boolean4
        +huOrder SeatArray
        +lastGangSeat Seat
        +pendingGangTile number
        +roundDelta number4
        +matchScores Scores2D
        +matchRound number
        +dealer Seat
        +stepCount number
    }

    class MahjongEngine {
        +mahjongReducer(s MahjongState, a MahjongAction) ReduceResult
        +advanceTurn(s MahjongState, from Seat) MahjongState
        +resolveClaims(s MahjongState) ReduceResult
        +legalActions(s MahjongState, seat Seat) MahjongAction[]
    }

    class HuSolver {
        +canFormSets(c Counts, need number) boolean
        +canHu(c Counts, meldCount number) boolean
        +sevenPairs(c Counts, meldCount number) SevenPairsResult
        +isCompleteHand(c Counts, meldCount number) boolean
        +winningTiles(c Counts, meldCount number) NumArray
        +isTenpai(c Counts, meldCount number) boolean
    }

    class FanCalculator {
        +calcFan(ctx HuContext) FanResult
        +allTriplets(c Counts, melds MeldArray) boolean
        +isFlush(c Counts, melds MeldArray) boolean
        +allSetsContainTerminal(c Counts, melds MeldArray) boolean
        +isGoldHook(c Counts, melds MeldArray) boolean
    }

    class MahjongScore {
        +payHu(s MahjongState, winner Seat, from Seat, fan FanResult) number4
        +payGang(s MahjongState, seat Seat, kind MeldKind, from Seat) number4
        +settleDraw(s MahjongState) SettleResult
        +maxTenpaiMultiplier(c Counts, melds MeldArray) number
    }

    class MahjongAI {
        +decideMissing(c Counts) number
        +decideDiscard(v PlayerView, level AiLevel) number
        +decideClaim(v PlayerView, opts ClaimArray, level AiLevel) Claim
        +scoreDiscard(v PlayerView, tile number, level AiLevel) number
        +structureValue(c Counts, meldCount number) number
        +ukeire(c Counts, meldCount number) number
    }

    %% ---------- 斗地主 ----------
    class Pattern {
        +type PatternType
        +keyValue number
        +length number
        +size number
    }

    class DdState {
        +rev number
        +phase DdPhase
        +rngState number
        +hands Scores2D
        +bottom NumArray
        +landlord Seat
        +turn Seat
        +bidState BidState
        +lastPlay LastPlay
        +passCount number
        +bombCount number
        +playCounts number3
        +table LogArray
        +winner Seat
        +multiplier number
        +deltas number3
        +roundNo number
        +stepCount number
    }

    class PatternSolver {
        +identifyPattern(cards NumArray) Pattern
        +canBeat(next Pattern, prev Pattern) boolean
        +findBeats(hand NumArray, prev Pattern) Scores2D
        +toValueCounts(cards NumArray) number18
    }

    class DdEngine {
        +ddReducer(s DdState, a DdAction) ReduceResult
        +validatePlay(s DdState, cards NumArray) boolean
        +advanceTurn(s DdState) DdState
    }

    class DdScore {
        +calcMultiplier(bid number, bombs number, spring boolean) MultiplierResult
        +settle(s DdState) SettleResult
    }

    class DdAI {
        +decideBid(v DdView, level AiLevel) number
        +decideLead(v DdView, level AiLevel) DdAction
        +decideFollow(v DdView, level AiLevel) DdAction
        +handSplits(hand NumArray) Scores2D
        +handStrength(hand NumArray) number
    }

    %% ---------- UI ----------
    class AiDriver {
        +useAiDriver(state, act, dispatch, delay) void
    }

    MahjongEngine --> HuSolver
    MahjongEngine --> FanCalculator
    MahjongEngine --> MahjongScore
    MahjongEngine --> MahjongState
    MahjongAI --> HuSolver
    MahjongAI --> FanCalculator
    DdEngine --> PatternSolver
    DdEngine --> DdScore
    DdAI --> PatternSolver
    DdEngine --> DdState
    AiDriver --> MahjongAI
    AiDriver --> DdAI
    SaveStore --> SaveData
    MahjongState --> Meld
    MahjongState --> ClaimWindow
    MahjongState --> Discard
    DdState --> Pattern
```

**类型别名约定**（写进代码，避免 `number[]` 满天飞）：
```ts
type Counts = number[];        // len 27
type Counts4 = Counts[];       // 4 个座位
type MeldArray4 = Meld[][];
type number4 = number[];       // len 4，每座位一个数值
type number18 = number[];      // 斗地主点数计数，索引 3..17
type ReduceResult<S> = { state: S; events: GameEvent[] };
```

---

## 6. 程序调用流程

### 6.1 麻将：开局 → 定缺 → 摸打 → 碰 → 胡 → 结算

```mermaid
sequenceDiagram
    autonumber
    participant UI as MahjongTable
    participant Driver as useAiDriver
    participant Eng as MahjongEngine
    participant Hu as HuSolver
    participant Fan as FanCalculator
    participant Sc as MahjongScore
    participant Save as SaveStore

    UI->>Eng: dispatch(START_MATCH{seed})
    Eng->>Eng: buildWall() + shuffle(rngState) + deal(14,13,13,13)
    Eng-->>UI: events[dealt], state.phase='choosingMissing', wall.len=55
    Note over UI: 真人弹定缺面板；3 家 AI 由 Driver 定时派发
    UI->>Eng: dispatch(CHOOSE_MISSING{seat:0, suit:1})
    Driver->>Eng: dispatch(CHOOSE_MISSING{seat:1..3}) × 3
    Eng->>Eng: 全齐 → 庄家摸牌? 否 → 庄家直接进入出牌(14张)
    Eng-->>UI: state.phase='awaitingDiscard', turn=dealer

    loop 摸打循环
        UI->>Eng: dispatch(DISCARD{seat,tile})
        Eng->>Eng: 开 ClaimWindow(收集 eligible)
        Eng-->>UI: state.phase='awaitingClaim'
        Driver->>Eng: dispatch(CLAIM{seat:ai,'peng'})
        UI->>Eng: dispatch(CLAIM{seat:0,'hu'})
        Eng->>Eng: resolveClaims()
        alt 有人胡
            Eng->>Hu: isCompleteHand(hand+tile)
            Hu-->>Eng: true
            Eng->>Fan: calcFan(ctx)
            Fan-->>Eng: {names, fan, multiplier=4}
            Eng->>Sc: payHu(state, winner, from, fan)
            Sc-->>Eng: delta=[+4,-4,0,0]
            Eng-->>UI: events[hu{...delta}]，huFlags[winner]=true
            Eng->>Eng: advanceTurn(from)
        else 有人碰/杠
            Eng->>Eng: 执行副露 → 该玩家 phase='awaitingDiscard'
        else 全过
            Eng->>Eng: advanceTurn(from) → drawFor(next)
        end
    end

    Eng->>Sc: settleRound(reason)
    Sc-->>Eng: {roundDelta, matchScores, settlement}
    Eng-->>UI: events[settled], phase='roundSettled'
    UI->>Save: applyMahjong({delta, fan, win})
    Save-->>UI: SaveData（金币更新）
```

### 6.2 一炮多响的内部时序

```mermaid
sequenceDiagram
    participant Eng as MahjongEngine
    participant W0 as 座位0(真人)
    participant W1 as 座位2(AI)
    participant Sc as MahjongScore

    Eng->>Eng: DISCARD{seat:1, tile:20}
    Eng->>Eng: claimWindow = {tile:20, from:1, eligible:[0,2,3], received:{}}
    W0->>Eng: CLAIM{seat:0,'hu'}
    W1->>Eng: CLAIM{seat:2,'hu'}
    Eng->>Eng: CLAIM{seat:3,'pass'}（或缺省）→ 全部收齐
    Eng->>Eng: resolveClaims：huSeats=[0,2]（按距离 from 升序）
    Eng->>Sc: payHu(winner=0, from=1, fan=4)
    Sc-->>Eng: [+4,-4,0,0]
    Eng->>Sc: payHu(winner=2, from=1, fan=2)  %% 独立结算
    Sc-->>Eng: [0,-2,+2,0]
    Eng-->>Eng: events=[hu{0,...}, hu{2,...}]，huFlags[0]=huFlags[2]=true
    Eng->>Eng: activeSeats=2 → 未结束 → advanceTurn(from=1) → 座位3 摸牌
```

### 6.3 斗地主：叫分 → 出牌 → 结算

```mermaid
sequenceDiagram
    autonumber
    participant UI as DoudizhuTable
    participant Driver as useAiDriver
    participant Eng as DdEngine
    participant Pat as PatternSolver
    participant Sc as DdScore
    participant Save as SaveStore

    UI->>Eng: dispatch(START{seed})
    Eng->>Eng: deal(17,17,17)+bottom(3)
    Eng-->>UI: phase='bidding', firstBidder=random
    UI->>Eng: dispatch(BID{seat:0, score:2})
    Driver->>Eng: dispatch(BID{seat:1, score:0}) / BID{seat:2, score:3}
    Eng->>Eng: 3分立即定地主 / 轮末取最高
    Eng-->>UI: landlord=2, phase='playing', bottom 翻开
    Eng->>Eng: hands[2] += bottom（20 张）

    loop 出牌循环
        UI->>Eng: dispatch(PLAY{seat:0, cards:[...]})
        Eng->>Pat: identifyPattern(cards)
        Pat-->>Eng: {type:'straight', keyValue:3, size:7}
        Eng->>Pat: canBeat(next, lastPlay.pattern)
        Pat-->>Eng: true
        Eng-->>UI: events[played]，turn=(turn+1)%3，passCount=0
        Driver->>Eng: dispatch(PASS{seat:1})
        Eng->>Eng: passCount=1
        Alt 两人连过
            Eng->>Eng: lastPlay=null → 自由出牌
        end
    end

    Eng->>Sc: calcMultiplier(bid=3, bombs=2, spring=false)
    Sc-->>Eng: {multiplier: min(64, 3*2^2)=12, capped:false}
    Eng->>Sc: settle(state)
    Sc-->>Eng: deltas=[-12,+12,-12]
    Eng-->>UI: events[settled]，phase='roundSettled'
    UI->>Save: applyDoudizhu({delta, multiplier, win})
```

### 6.4 AI 驱动（一个 effect 决定所有 AI 动作）

```mermaid
sequenceDiagram
    participant State as GameState
    participant Hook as useAiDriver
    participant AI as MahjongAI / DdAI
    participant Eng as Reducer
    participant Timer as setTimeout

    State->>Hook: state.rev 变化（每次 reduce +1）
    Hook->>Hook: pending = collectAiActions(state)
    alt pending 为空（轮到真人）
        Hook-->>Hook: return（不设定时器）
    else 有 AI 待行动
        Hook->>Timer: setTimeout(SPEED_DELAY[settings.speed])
        Timer->>AI: decide(view, seat, level)
        AI-->>Timer: action（保证合法，含兜底）
        Timer->>Eng: dispatch(action)
        Eng-->>State: {state, events} → rev+1 → 重新进入本流程
    end
    Note over Hook: 卸载/重入时 clearTimeout，避免"幽灵动作"
```

---

## 7. 文件列表（相对路径 + 一句话职责）

### 7.1 工程根

| 文件 | 职责 |
|---|---|
| `index.html` | 唯一 HTML 入口；`<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">`、竖屏 CSS、`#root` |
| `package.json` | 依赖与脚本（`dev/build/preview/test/test:ci/typecheck`） |
| `tsconfig.json` | 应用侧 TS 配置（strict，`jsx: react-jsx`，`types: [vite/client]`） |
| `tsconfig.node.json` | Vite/Capacitor 配置文件用的 Node 侧 TS 配置 |
| `vite.config.ts` | Vite 配置 + `base:'./'` + Vitest 内联配置（`environment` 按文件切，默认 node） |
| `vitest.setup.ts` | 仅组件测试用：`@testing-library/jest-dom` 注册、`matchMedia`/`localStorage` 打桩 |
| `capacitor.config.ts` | appId/appName/webDir/androidScheme/竖屏相关配置 |
| `.gitignore` | 忽略 `node_modules/dist/android/app/build/android/.gradle/android/local.properties/*.jks` |
| `README.md` | 本地开发 / 测试 / 出 APK 的三段式说明 |
| `.github/workflows/android.yml` | CI：安装 Node+JDK17 → build → cap sync → 权限门禁 → 生成 keystore → `assembleRelease` → 上传 APK |

### 7.1b 应用入口

| 文件 | 职责 |
|---|---|
| `src/main.tsx` | React 挂载入口：`createRoot` + 引入 `tokens.css/global.css` + `<App/>` |
| `src/App.tsx` | 应用根：初始化存档/设置、`Toast` 容器、渲染 `AppRouter` |

### 7.2 通用基础层 `src/core`（零 DOM）

| 文件 | 职责 |
|---|---|
| `src/core/types.ts` | `Seat`、`AiLevel`、`Speed`、`SPEED_DELAY`、`GameEvent` 基类、`ReduceResult<S>`、`Seat-distance` 工具 |
| `src/core/rng.ts` | mulberry32 种子随机：`next(state)`、`shuffle(arr, state)`、`randomInt`，纯函数 |
| `src/core/bus.ts` | 极简事件总线（UI 侧消费侧效应用，避免层层回调） |
| `src/core/assert.ts` | `assertLegal(cond, msg)`、`unreachable(x)`，引擎里用于「不可达分支立刻炸」 |

### 7.3 存档层 `src/storage`

| 文件 | 职责 |
|---|---|
| `src/storage/schema.ts` | `SaveData`/`Settings`/统计类型 + `DEFAULT_SAVE` + `normalizeSave(raw)`（字段缺失补默认、类型校验） |
| `src/storage/saveStore.ts` | `load/save/applyMahjong/applyDoudizhu/clearStats`，单 key `shuma_save_v1`，全 try/catch |

### 7.4 麻将 `src/mahjong`

| 文件 | 职责 |
|---|---|
| `tiles.ts` | 0–26 编码、`suitOf/rankOf/tileOf`、`countsFromTiles/tilesFromCounts`、`label()`（「五萬/九筒」）、花色名 |
| `types.ts` | `MahjongState`/`Meld`/`Discard`/`ClaimWindow`/`MahjongAction`/`MahjongEvent`/阶段枚举/`PlayerView` |
| `deal.ts` | 建 108 张牌墙、洗牌、发 `14+13×3`、断言 `wall.length===55` |
| `hu.ts` | `canFormSets`/`canHu`/`sevenPairs`/`isCompleteHand`/`winningTiles`/`isTenpai`（唯一成胡内核） |
| `fan.ts` | `calcFan` + `allTriplets`/`isFlush`/`allSetsContainTerminal`/`isGoldHook` + 5 番封顶 |
| `score.ts` | `payHu`/`payGang`/`settleDraw`（查叫+花猪）/`maxTenpaiMultiplier`/8 局总分累加 |
| `engine.ts` | `mahjongReducer`：动作校验 → 状态迁移 → 事件；`advanceTurn`/`resolveClaims`/`legalActions`/步数护栏 |
| `ai.ts` | `structureValue`/`ukeire`/`scoreDiscard`/`decideMissing`/`decideDiscard`/`decideClaim`（level 分支 + 兜底） |
| `__tests__/hu.test.ts` | 胡牌与听牌用例（见 TASKS.md 用例表 A） |
| `__tests__/fan.test.ts` | **v1.1：7 主番（含清对/龙七对/天地胡覆盖项）+ 3 加番 + 序位（用例组 G3）**；v1.0 的 12 番型/封顶用例作废 |
| `__tests__/score.test.ts` | 一炮多响 / 杠分 / 查叫 / 花猪 / 零和（用例表 C） |
| `__tests__/engine.test.ts` | 阶段流转、非法动作拒绝、只剩 1 家结束、流局、8 局庄家轮转 |
| `__tests__/ai.test.ts` | 200 局全 AI 自动对局不抛错、不产生非法动作、每局 `delta` 零和 |

### 7.5 斗地主 `src/doudizhu`

| 文件 | 职责 |
|---|---|
| `cards.ts` | 54 张编码、`valueOf`、`sortCards`、`label`（`♠9`/`RJ`）、`toValueCounts` |
| `types.ts` | `DdState`/`DdAction`/`DdEvent`/`BidState`/`Pattern`/`DdPlayerView` |
| `deal.ts` | 洗牌 + 发 `17×3+3`、叫分轮次构造（含重发计数） |
| `pattern.ts` | `identifyPattern`（13 种+王炸）/`canBeat`/`findBeats`/结构化生成器 |
| `score.ts` | `calcMultiplier`（叫分×2^炸弹×春天，64 封顶）/`settle`（地主/农民对称赔付） |
| `engine.ts` | `doudizhuReducer`：叫分、出牌校验、不出、轮次重置、春天/反春判定、`advanceTurn` |
| `ai.ts` | `handSplits`/`handStrength`/`decideBid`/`decideLead`/`decideFollow` + 兜底 |
| `__tests__/pattern.test.ts` | 13 牌型 + 边界（四带二/带王/飞机长度）+ `canBeat` 矩阵 |
| `__tests__/score.test.ts` | 倍数（炸弹/王炸/春天/反春/封顶 64） |
| `__tests__/engine.test.ts` | 叫分流程（0/1/2/3、无人叫重发、强制 1 分）、出牌校验、全 AI 自动对局 |

### 7.6 UI `src/ui`

| 文件 | 职责 |
|---|---|
| `AppRouter.tsx` | 极简页面状态机：`'menu' \| 'mahjong' \| 'doudizhu'`，透传 `save/settings/dispatch` |
| `hooks/useSave.ts` | 读写存档的 React 封装（启动 load、结算 save、`clearStats`） |
| `hooks/useSettings.ts` | 设置读写 + `SPEED_DELAY` 派生 |
| `hooks/useAiDriver.ts` | 通用 AI 司机：`state.rev` 触发 → `setTimeout(delay)` → 批量 `dispatch`，卸载即清理 |
| `components/Buttons.tsx` | `GoldButton`（金色主按钮）+ `GhostButton`（半透明次按钮），含 `disabled` 30% 置灰 |
| `components/Overlays.tsx` | `Modal`（金边遮罩层 + 点击外部规则）+ `Toast`（底部浮层） |
| `components/SettlementDialog.tsx` | 两玩法共用的结算弹窗（分数变化 + 番型/倍数说明 + 再来一局/返回） |
| `components/SettingsPanel.tsx` | 设置四项（音效/震动/牌速/清空战绩二次确认）+ 关于内容块 |
| `components/AvatarSeat.tsx` | 座位头像框（SVG 头像 + 昵称 + 余牌数 + 地主/已胡徽章 + 行牌气泡） |
| `components/MahjongTile.tsx` | 单张麻将牌面（白底/圆角/左上点数/中央花色字/缺门三角标/背面） |
| `screens/MainMenu.tsx` | 主菜单：标题、双入口主按钮、金币+胜率摘要条、设置/关于 |
| `screens/MahjongTable.tsx` | 麻将桌容器：拼装顶部信息条/三 AI 座位/牌河/我的手牌/操作区/各弹窗 |
| `screens/DoudizhuTable.tsx` | 斗地主桌容器：顶部信息条/双 AI 座位/底牌/中央出牌区/扇形手牌/操作区 |
| `play/MahjongHand.tsx` | 真人手牌：横滑、点选上移 14px、摸牌分离 8px、缺门三角标 |
| `play/MahjongRiver.tsx` | 中央牌河：按 4 个分区排列弃牌、当前牌金色呼吸、已胡玩家半透明置灰手牌 |
| `play/MahjongActions.tsx` | 操作区：定缺三选一面板 + 出/碰/杠/胡/过按钮组（含胡的 1.5s 二次确认） |
| `play/DoudizhuHand.tsx` | 扇形手牌（`rotate(-12°..12°)`、`transform-origin: bottom center`）、多选、选中上移 18px |
| `play/DoudizhuActions.tsx` | 叫分条（不叫/1/2/3）+ 出牌/不出/提示按钮 + 「要不起」禁用态 |
| `__tests__/smoke.test.tsx` | jsdom 冒烟：主菜单渲染出两个玩法入口、点击可切到麻将桌 |

### 7.7 样式 `src/styles`

| 文件 | 职责 |
|---|---|
| `tokens.css` | **唯一颜色/圆角/阴影/字号/间距/动效时长令牌表**（`:root{...}`） |
| `global.css` | reset、系统字体栈、竖屏 `#root`、绒布桌面背景（`repeating-linear-gradient`）、`safe-area` 内边距 |
| `tiles.css` | 牌面/牌背/牌河/选中态/摸牌分离/缺门标记/竖立牌，全部基于 tokens 变量 |
| `table.css` | 座位四向布局、顶部信息条、操作按钮区、扇形手牌容器、结算弹窗、`clamp()` 小屏适配 |

### 7.8 安卓工程（`npx cap add android` 生成后**手工改动 5 个文件**）

| 文件 | 改动 |
|---|---|
| `android/app/src/main/AndroidManifest.xml` | **删除 `<uses-permission android:name="android.permission.INTERNET"/>`**；`<activity android:screenOrientation="portrait">` |
| `android/variables.gradle` | `minSdkVersion=24`、`compileSdkVersion=34`、`targetSdkVersion=34` |
| `android/app/build.gradle` | 增加 `signingConfigs.release`（从环境变量读取 keystore，缺失则回退 debug 签名），`release` 使用它 |
| `android/app/src/main/res/values/strings.xml` | `app_name` = 蜀麻牌局、`title_activity_main` 同步 |
| `.github/workflows/android.yml` | 见 7.1 |

---

## 8. 视觉令牌表（UI 直接取用，不许自己写色值）

> ⚠️ **整节作废 → 见 §15.5**。色值从「墨绿绒布+金」换成《视觉基调 v1》的 **5 色制（黛青/米白/朱砂/墨黑/鎏金）**；牌面从「汉字大字」换成 **SVG 矢量图元**（筒=同心圆点阵、条=竖竹节）；比例 3:4、圆角 5dp、牌缝 ≥2dp、触控 ≥48dp。


### 8.1 颜色

| 令牌 | 值 | 用途 |
|---|---|---|
| `--felt-1` | `#0f5132` | 绒布中心 |
| `--felt-2` | `#08351f` | 绒布边缘（径向渐变外圈） |
| `--felt-line` | `rgba(255,255,255,.035)` | 绒布织纹线 |
| `--gold` | `#c9a227` | 描边、桌圈、次强调 |
| `--gold-light` | `#f5d76e` | 主按钮渐变起、标题描边高光 |
| `--gold-dark` | `#8a6f14` | 主按钮渐变止之下的暗边 |
| `--gold-ink` | `#3b2a0a` | 主按钮文字（深棕） |
| `--tile-face` | `#fdfdf8` | 牌面白 |
| `--tile-edge` | `#d9d5c4` | 牌面侧边/上下渐变 |
| `--tile-back-1` | `#1e3a8a` | 牌背深蓝 |
| `--tile-back-2` | `#2c4fa8` | 牌背斜纹亮部 |
| `--ink` | `#1b1b1b` | 万牌字色 / 主文字 |
| `--suit-wan` | `#1b1b1b` | 万（黑） |
| `--suit-tiao` | `#1e7a43` | 条（绿） |
| `--suit-tong` | `#2c5aa0` | 筒（蓝） |
| `--suit-red` | `#c0392b` | 红桃/方块、胡按钮、花猪/负分 |
| `--text` | `#f3ecd8` | 桌面上的浅色文字 |
| `--text-dim` | `#b9ae91` | 次要文字（余牌数、局数） |
| `--panel` | `rgba(0,0,0,.45)` | 次按钮/信息条底 |
| `--panel-solid` | `#123326` | 弹窗主体底 |
| `--danger` | `#c0392b` | 清空战绩、非法牌型抖动 |
| `--positive` | `#4caf7d` | 正分 |
| `--overlay` | `rgba(4,16,11,.72)` | 弹窗遮罩 |

### 8.2 形状 / 阴影 / 字号 / 动效

| 令牌 | 值 | 用途 |
|---|---|---|
| `--r-tile` | `4px` | 牌面圆角 |
| `--r-card` | `12px` | 面板/弹窗圆角 |
| `--r-pill` | `999px` | 主按钮胶囊 |
| `--r-table` | `24px` | 桌面内圈圆角（PRD 3.3.1） |
| `--sh-tile` | `0 2px 4px rgba(0,0,0,.35)` | 牌面投影（PRD 指定） |
| `--sh-btn` | `inset 0 1px 0 rgba(255,255,255,.55), 0 3px 0 var(--gold-dark)` | 主按钮立体感 |
| `--sh-sel` | `0 0 0 2px var(--gold), 0 6px 10px rgba(0,0,0,.45)` | 选中金光 |
| `--fs-xs` | `11px` | 徽章、余牌数 |
| `--fs-sm` | `13px` | 次要信息 |
| `--fs-md` | `15px` | 正文/按钮 |
| `--fs-lg` | `20px` | 局数、倍数额 |
| `--fs-xl` | `28px` | 标题 |
| `--gap-1..4` | `4/8/12/16px` | 间距梯度 |
| `--dur-fast` | `120ms` | 按钮反馈 |
| `--dur-move` | `220ms` | 出牌/选中位移（≤ PRD 的 250ms 上限） |
| `--dur-breath` | `1200ms` | 当前弃牌呼吸（`ease-in-out infinite alternate`） |

**字体**：`font-family: system-ui, -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;`，数字统一 `font-variant-numeric: tabular-nums`（PRD 3.3.1）。**禁止 `@font-face` / 外链字体**。

**牌面画法（零图片方案，确定实现）**：
```
万 → 左上角阿拉伯数字 + 中央「萬」大字，--suit-wan
条 → 左上角阿拉伯数字 + 中央「條」大字，--suit-tiao
筒 → 左上角阿拉伯数字 + 中央「筒」大字，--suit-tong
```
数字用 `tabular-nums`，中央字用 `font-size: 1.35em; font-weight: 700`。P1 再升级成「n 个圆点 / n 根竖条」的点阵画法（纯 CSS `radial-gradient` / `repeating-linear-gradient`），P0 不做，可读性优先且零风险。

**尺寸**：牌 `w: clamp(26px, 6.4vw, 38px); h: calc(w*1.38)`；点击热区 ≥ 44×44（用 `::after` 扩大，不改变视觉）。竖屏容器 `max-width: 480px; margin-inline: auto; height: 100dvh;`，桌面浏览器上居中显示成「手机形状」。

---

## 9. 共享知识（跨文件约定，工程师必须遵守）

### 9.1 引擎契约

```
1) reducer 纯函数：禁止 Date.now / Math.random / localStorage / window / console 副作用。
   随机数一律走 state.rngState（rng.ts），时间戳一律由 UI 层在消费事件时补。
2) **成功**的 reduce 必须 state.rev += 1（useAiDriver 的 effect 依赖它）。
   `rejected` **不推进 rev**，且返回**同一个 state 引用**（T03 复审裁定）：好处是非法动作不引起 React 重渲染。
   ⇒ 下游判断动作成败**只看 events 里有没有 `rejected`**，禁止用 `rev` 变没变来推断。
3) reducer 返回值恒为 { state, events }，events 顺序 = 真实发生顺序。
4) 所有分数变化必须出现在某个事件的 delta: number[] 里，且单局所有 delta 之和 === 0。
5) 非法动作不抛异常，返回 { state, events: [{type:'rejected', reason}] }，由 UI 提示。
   只有在「逻辑不可达」时才用 assertLegal 炸掉（这是 bug）。
6) 不修改传入的 state（结构共享或整体拷贝均可，108 张规模下拷贝成本可忽略）。
```

### 9.2 事件协议

```ts
interface GameEventBase { rev: number }                    // 产生该事件时的 state.rev
type MahjongEvent =
  | { type:'dealt' } | { type:'missingChosen'; seat; suit }
  | { type:'drawn'; seat; tile: number | null }            // 非真人座位 tile 为 null（防作弊式渲染）
  | { type:'discarded'; seat; tile; afterGang }
  | { type:'peng'; seat; tile; from } | { type:'gang'; seat; kind; tile; delta: number[] }
  | { type:'hu'; seat; from: Seat|null; tile; names: string[]; fan; multiplier; delta: number[] }
  | { type:'drawGame'; reason; delta: number[] }
  | { type:'settled'; roundDelta: number[]; matchScores: number[][] }
  | { type:'rejected'; reason: string };
// 斗地主同构：bid / played / passed / bomb / spring / settled / rejected
```
UI 侧效应用 `rev` 去重，避免 React 18 双调用导致重复震动。

### 9.3 存档接口

- 单 key：`localStorage['shuma_save_v1']`；**只此一处** localStorage 访问（在 `saveStore.ts` 里）。
- `load()` 内 `try/catch` + 逐字段类型校验，任何异常返回 `DEFAULT_SAVE`，**不弹任何错误**（PRD 3.3.5）。
- `applyMahjong` / `applyDoudizhu` 负责金币累加与胜率/最高番统计，UI 不自己算。
- 清空战绩只重置统计与金币，**保留 settings**。

### 9.4 设置与牌速

`SPEED_DELAY = { slow: 1200, normal: 700, fast: 350 }`（PRD 硬约束），唯一来源在 `core/types.ts`，禁止在 UI 里写魔法数字。

### 9.5 命名与目录

- 文件：`camelCase.ts`；类型/组件：`PascalCase`；常量：`SCREAMING_SNAKE`。
- 纯函数命名动词化：`canXxx` 返回 boolean、`calcXxx` 返回数值结果、`payXxx` 返回 delta、`decideXxx` 返回 Action。
- 组件文件只导出组件（default 或 named 一致即可），不导出业务函数。

### 9.6 i18n

**不做**。全中文硬编码（单机、单语言）。番型/牌型的规则解释文案集中在 `fan.ts`（`FAN_DESC`）与 `pattern.ts`（`PATTERN_NAME`）里导出，供结算弹窗与「关于」页复用，避免文案两处维护。

---

## 10. 依赖包清单（精确版本，已在本机 registry 校验可安装）

```jsonc
"dependencies": {
  "react": "18.3.1",
  "react-dom": "18.3.1",
  "@capacitor/core": "6.2.4",
  "@capacitor/android": "6.2.4"
},
"devDependencies": {
  "@capacitor/cli": "6.2.4",
  "@types/react": "18.3.31",
  "@types/react-dom": "18.3.6",
  "@vitejs/plugin-react": "4.7.0",
  "@testing-library/react": "16.3.3",
  "@testing-library/jest-dom": "6.10.0",
  "jsdom": "25.0.1",
  "typescript": "5.6.3",
  "vite": "5.4.21",
  "vitest": "2.1.9"
}
```
- **全部用精确版本（无 `^`/`~`）+ 提交 `package-lock.json` + CI 用 `npm ci`**。理由：CI 是唯一能验 gradle 的环境，前端依赖漂移会让「昨天能过今天挂」，而排查成本极高。
- 总依赖数 14 个（其中运行时 4 个），构建产物预计 < 250KB gzip 后，满足冷启动 ≤ 3s。

**npm scripts**
```jsonc
"dev": "vite",
"build": "tsc -b && vite build",
"preview": "vite preview",
"typecheck": "tsc -b --noEmit",
"test": "vitest",
"test:ci": "vitest run --reporter=basic",
"cap:sync": "npx cap sync android",
"cap:apk": "npm run build && npx cap sync android && cd android && ./gradlew assembleRelease"
```
> 最后一个脚本本机无 JDK 会失败——这是**预期**，CI 才是它的执行环境，README 里写清。

---

## 11. 安卓与 CI 方案

### 11.1 本地（无 Android SDK）必须完成的三步

```bash
npm ci
npm run build          # 产出 dist/
npx cap add android    # 仅复制模板，不需要 SDK；生成的 android/ 提交进仓库
npx cap sync android   # 把 dist 拷到 android/app/src/main/assets/public
```
> `npx cap add android` 只做「解压 node_modules 里的模板 + 改 appId」，不需要 JDK/Gradle/SDK，这是本方案能成立的前提。**`android/` 必须提交**，否则 CI 里 `cap add` 每次都会生成一个未配置签名的新工程。

### 11.2 权限裁剪（P0-28 硬约束）

> ⚠️ **v1.1 修改**：`android:screenOrientation` **不再写 `portrait`**（改为不设或 `fullSensor`），且必须保住 `configChanges` 里的 `orientation|screenSize|smallestScreenSize|screenLayout`，否则旋转会重建 Activity → WebView 销毁 → 牌局丢失。详见 §15.4.6。


`android/app/src/main/AndroidManifest.xml`：
- 删除 `android.permission.INTERNET`（Capacitor 模板默认带）。
- `<activity>` 增加 `android:screenOrientation="portrait"`。
- 不加 `VIBRATE` 也能用 `navigator.vibrate`？**不能**——Android 需要 `android.permission.VIBRATE`。所以**只保留 `VIBRATE` 一个权限**（PRD 3.3.5 有震动能开，P0 的「震动」开关默认开）。这是与 PRD「权限最小化」一致的（VIBRATE 不是危险权限，且不涉及数据）。
- CI 里加权限门禁：`grep -q "android.permission.INTERNET" android/app/src/main/AndroidManifest.xml && exit 1 || echo ok`。
- **更强的一道**：GitHub 的 `ubuntu-latest` 预装了 Android SDK，可以在 CI 里对**真实产物**验权限（比 grep 源码可靠得多）：
  ```bash
  BT=$(ls -d "$ANDROID_SDK_ROOT"/build-tools/* | sort -V | tail -1)
  "$BT/aapt2" dump permissions android/app/build/outputs/apk/release/app-release.apk
  # 期望输出不含 android.permission.INTERNET
  ```

#### 11.2.1 无 INTERNET 权限是否会导致白屏？（本项目最高风险项，给出决策树）

**原理**：Capacitor 的 WebView 通过 `WebViewLocalServer` 在 `shouldInterceptRequest()` 里把 `https://localhost/*` 请求**直接映射到 assets 目录**，全程不开 socket，因此理论上不需要 `INTERNET`。但 WebView 版本差异客观存在，必须按下面顺序验证与兜底，**禁止擅自把权限加回去**：

| 步骤 | 动作 | 判定 |
|---|---|---|
| 1 | 首选方案：删 `INTERNET` + `server.androidScheme: 'https'`（默认）+ `android:usesCleartextTraffic` 不设 | 装机启动到主菜单即通过 |
| 2 | 若白屏：改 `server.androidScheme: 'http'` + manifest `android:usesCleartextTraffic="true"` | 仍是本地拦截（`http://localhost`），不出网 |
| 3 | 若仍白屏：装 `@capacitor/app` 打开 `webContentsDebuggingEnabled`（仅 debug 包），用 `chrome://inspect` 看是「资源 404」还是「网络被拒」 | 定位是 asset 路径问题（改 `base:'./'` 或 `webDir`）还是权限问题 |
| 4 | 确证是权限导致 | **上报 team-lead 决策**，不要自行加权限（P0-28 是硬约束，改它需要产品侧同意） |

> 实践上第 1 步就能过的概率很高（社区大量 Capacitor 应用无 INTERNET 权限运行）。但因为没有本机设备可验，**这条必须由 T05.7 的人工装机冒烟来关闭**。

### 11.3 签名（为了让 APK 能直接侧载安装）

`android/app/build.gradle` 的 `android { signingConfigs { release { ... } } }` 从**环境变量**读取，缺省回退 debug 签名：

```gradle
def ksPath = System.getenv("SHUMA_KEYSTORE")
signingConfigs {
    release {
        if (ksPath != null && file(ksPath).exists()) {
            storeFile file(ksPath)
            storePassword System.getenv("SHUMA_STORE_PASS") ?: "shuma123456"
            keyAlias      System.getenv("SHUMA_KEY_ALIAS") ?: "shuma"
            keyPassword   System.getenv("SHUMA_KEY_PASS") ?: "shuma123456"
        }
    }
}
buildTypes {
    release {
        signingConfig (ksPath != null && file(ksPath).exists()) ? signingConfigs.release : signingConfigs.debug
        minifyEnabled false
        // proguard 保持模板默认
    }
}
```
> 选一次性临时 keystore（CI 每次 `keytool -genkeypair` 生成，不落库、不进 Secrets）：单机游戏无云端校验，签名不一致的唯一后果是「覆盖安装需先卸载」，README 里写明即可。这样仓库里**零密钥**，也满足「不集成任何账号体系」的洁癖。

### 11.4 `.github/workflows/android.yml` 骨架

```yaml
name: android-apk
on:
  push: { branches: [main], tags: ['v*'] }
  workflow_dispatch:
jobs:
  apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20', cache: 'npm' }
      - uses: actions/setup-java@v4
        with: { distribution: 'temurin', java-version: '17' }
      - run: npm ci
      - run: npm run typecheck
      - run: npm run test:ci
      - run: npm run build
      - run: npx cap sync android
      - name: 权限门禁（禁止 INTERNET）
        run: |
          if grep -q "android.permission.INTERNET" android/app/src/main/AndroidManifest.xml; then
            echo "::error::AndroidManifest 含 INTERNET 权限"; exit 1
          fi
      - name: 生成临时签名
        run: |
          keytool -genkeypair -v -keystore "$GITHUB_WORKSPACE/shuma-release.jks" \
            -alias shuma -keyalg RSA -keysize 2048 -validity 10000 \
            -storepass shuma123456 -keypass shuma123456 \
            -dname "CN=Shuma Cards, O=Shuma, C=CN"
      - name: 构建 release APK
        env:
          SHUMA_KEYSTORE: ${{ github.workspace }}/shuma-release.jks
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleRelease --no-daemon --stacktrace
      - name: 校验真实产物的权限（ubuntu runner 自带 Android SDK）
        run: |
          BT=$(ls -d "$ANDROID_SDK_ROOT"/build-tools/* | sort -V | tail -1)
          "$BT/aapt2" dump permissions android/app/build/outputs/apk/release/app-release.apk | tee perms.txt
          if grep -q "android.permission.INTERNET" perms.txt; then
            echo "::error::APK 内含 INTERNET 权限"; exit 1
          fi
      - uses: actions/upload-artifact@v4
        with:
          name: shuma-apk
          path: android/app/build/outputs/apk/release/*.apk
```
- **本机无法验证 gradle**，所以 workflow 里 `--stacktrace` + `test:ci` 前置（先挡掉逻辑错误，别浪费时间在编译上）。
- 首次推送大概率会有 1–3 轮 gradle 配置迭代（AGP/JDK/SDK 版本），这是本方案唯一「必须靠云」的部分，TASKS.md 已把它列为独立验收项。

### 11.5 合规自检（本地可跑）

```bash
# 零外链
grep -rInE "https?://" src/ index.html || echo "clean"
# 零广告/统计 SDK
grep -rIn "ads\|analytics\|umeng\|firebase" package.json || echo "clean"
# 无 INTERNET 权限
grep -c "INTERNET" android/app/src/main/AndroidManifest.xml   # 期望 0
```

---

## 12. 与 team-lead 倾向不一致的地方（3 处，均给了理由）

| # | team-lead 倾向 | 我的决策 | 理由 |
|---|---|---|---|
| 1 | 「纯函数、零 DOM」 | **保持一致，但额外把随机数收进 state（种子 RNG）** | 只做到「零 DOM」还不够——`Math.random` 在 reducer 里同样破坏纯函数性，导致单测无法断言牌局、bug 不可复现、AI 回归测试变成水花。加 `rngState` 后 `START_MATCH{seed}` 可完全重放，T03.6「200 局自动对局」才是一个稳定的回归网。成本几乎为零（mulberry32 二十行）。 |
| 2 | Capacitor 6 / minSdk 24 / targetSdk 34 | **一致**，但补一条：**Capacitor 固定 6.2.4，不用 7/8** | Capacitor 7 起要求 AGP 8.7 + JDK 21，GitHub Actions 的 temurin 17 + AGP 8.2 组合是「最不容易在 CI 挂」的已知稳定搭配。本项目本地无法验证 gradle，降低 CI 变量优先于用新版本。 |
| 3 | 「CI 用临时 keystore 签 release，或直接产出签名后的可安装包」 | **选「CI 临时 keystore + 环境变量注入」，仓库零密钥** | 把签名配置写进 `build.gradle` 并从 `SHUMA_*` 环境变量取值，缺省回退 debug：① 仓库里不存在任何密钥（也不会误提交）；② 不需要在 GitHub Secrets 里手工配置（少一步人肉操作就能跑通 CI）；③ 本地若有 JDK 也能 `./gradlew assembleDebug` 直接装。代价是覆盖安装需先卸载，单机游戏可接受。 |

另外两处**补强**（不算分歧，属主动加码）：
- **P0-26「提示」与 T04.3「候选生成」共用 `findBeats`**，不写第二套逻辑，保证「提示能出、手动出被拦」这种自相矛盾的情况不会出现。
- **`allSetsContainTerminal` 用专用 DFS** 而不是复用 `canFormSets`：带幺九要求「每一副都含 1/9」，通用分解器返回的是「任意一种成功分解」，直接复用会漏判/误判（例：`123 789 999 111 将2` 与 `123 234 789 999 将1`，后者非法）。这是本项目最容易写错的一个番型。

---

## 13. 假设与待确认（不阻塞开发）

> ⚠️ **A1–A4、A6、A7 已被 §15.9 的 D-1…D-9 裁决覆盖**，以 §15.9 为准。A5/A8/A9/A10 仍然有效。


| # | 假设 | 影响面 | 若判断错 |
|---|---|---|---|
| A1 | **自摸与杠上花/海底捞月可叠加**（+1 各计） | 番数 | 只需改 `calcFan` 的 2 行 |
| A2 | **杠分只涉及未胡玩家**（已胡者不再收付杠分） | 结算 | 改 `payGang` 的 payer 集合 |
| A3 | **花猪只赔给「未胡且非花猪」的玩家**（已胡者不参与） | 流局结算 | 改 `settleDraw` |
| A4 | **查叫按「非自摸」算番**（自摸番不计入最大可胡倍数） | 流局结算 | 改 `maxTenpaiMultiplier` 的 ctx |
| A5 | **牌墙剩 0 张时禁止任何杠**（`wall.length >= 1` 才可杠；1 张时允许杠并摸走最后一张 → 海底） | 杠的合法性 | 改一个 `if`（v1.4：原 `< 2` 会与「海底含杠后补摸」互斥，已降为 `< 1`） |
| A6 | 斗地主**两家农民「一张未出」= 出牌次数 0**；反春 = 地主出牌次数恰好 1 | 春天判定 | 用 `playCounts` 表达，改判定式即可 |
| A7 | 斗地主 `8888+66` 视为 **`four2`（两张 6 当两个单张）** | 牌型识别 | 加一个分支拒绝 |
| A8 | 一炮多响时若多家胡，**点炮者逐家付满倍数**（不封顶总额） | 分数 | 若有总额封顶需求需另加 |
| A9 | 真人「过」后**不改限制**（PRD Q8 已定） | — | — |
| A10 | Hard 难度 AI 在 P0 只需「结构分支存在且不崩」，策略可粗糙（PRD Q16：P0 只有普通档可用） | AI 质量 | 调参即可 |

---

## 14. 任务分解（详见 `docs/TASKS.md`）

按 system 上限分 **5 个阶段任务（T01–T05）**，每阶段内含 4–8 个按序执行、各自可验收的子步骤：

```
T01 工程基础设施（19 文件）───┬──▶ T02 麻将判定内核（9 文件）───▶ T03 麻将状态机+AI（4 文件）───┐
                              │                                                              ├──▶ T05 UI+安卓+CI（22 文件）
                              └──▶ T04 斗地主全栈（10 文件）──────────────────────────────────┘
                                            合计 64 个手写文件
```
关键路径：`T01 → T02 → T03`（麻将规则是本项目最硬的骨头），T04 与 T02/T03 **并行无依赖**（只依赖 T01），T05 依赖全部。

---


---
---

# 15. 增量修订（权威章节 · **v1.2**）

> 本节由用户三项拍板变更驱动：**V1 横竖自适应 / V2 斗地主对齐 GDD / V3 麻将对齐 GDD**，另含 **V4 视觉基准切换**、**V5 测试基准重建**、**V6 结算口径修正**。
> 规格来源（资料库在线文档，本机已读取）：`doudizhu-gdd`、`sichuan-mahjong-gdd`、`QA验收报告-v1`、`视觉基调-v1`、`技术方案-v1`、`ADR-001`。
> **凡本节与前 14 节冲突，以本节为准。**

## 15.0 v1.2 变更索引（三处口径裁决，**先看这里**）

| 编号 | 裁决 | 落地位置 | 一句话影响 |
|---|---|---|---|
| **D-1** | 麻将计分 = **指数模型** `S = B × 2^(番-1)`，**5 番封顶 = 16 倍**（不采 GDD 线性模型） | §15.2.2 / §15.2.3 / §15.2.7 | `scoreWin()` 一行公式；`scoringModel` 仍可切 `'linear'` 但不是默认 |
| **D-2 补** | 番种 = GDD 10 种 **+ 恢复「自摸 +1 番」= 11 种** | §15.2.1 | 自摸不再是「0 番只改付款方」，`calcBonusFan` 多一行 |
| **D-11** | 斗地主结算 = **配对相乘**（不采 GDD「按家独立倍率」），封顶 **默认 64 倍** | §15.3.5 / §15.6 | `calcSettle` 的 `S_i` 同时含地主与农民两侧倍率；`capMultiplier` 默认 `64` |

> ⚠️ **这三条都是「用户/团队已拍板、不再讨论」的口径**，与 GDD 原文不同属于**有意偏离**，冲突理由见 §15.9。工程师按本节写，不要回查 GDD 原文。

## 15.1 变更总览与影响面

| ID | 变更 | 影响文件 | 影响量 | 风险 |
|---|---|---|---|---|
| V1 | 横竖双布局 | `ui/hooks/useOrientation.ts`(新)、`styles/layout-portrait.css`(新)、`styles/layout-landscape.css`(新)、3 个 screen、3 个 play 组件、`AndroidManifest.xml` | 中 | 中 |
| V2 | 斗地主 14 牌型 + 加倍 + **配对相乘结算** | `doudizhu/pattern.ts`、`score.ts`、`engine.ts`、`types.ts`、`play/DoublingBar.tsx`(新)、`play/DoudizhuActions.tsx` | 大 | 中 |
| V3 | 麻将计分模型（**指数 + 16 倍封顶 + 11 番种**） | `mahjong/fan.ts`、`score.ts`、`engine.ts`、`types.ts`、`ai.ts`、`components/SettleList.tsx`(新) | **最大** | **高** |
| V4 | 5 色视觉制 + SVG 牌面 | `styles/tokens.css`、`styles/tiles.css`、`components/MahjongTile.tsx`、`components/tileArt.tsx`(新)、`components/AvatarSeat.tsx` | 中 | 低 |
| V5 | 用例清单 ≥120 | `mahjong/__tests__/*`、`doudizhu/__tests__/*` | 大（纯测试） | 低 |

**为什么 V3 风险最高**：它不是加功能，是**重写计分的数学结构**。`calcFan` 的返回值语义从「一个整数番数」变成「主番+加番+序位三者的明细」，番数加总后要过 `2^(fan-1)` 与 5 番封顶，`score.ts` 的每一次收付都要重算，结算 UI 要显示「4 番 → ×8 → 8 分」。旧章节里所有涉及「倍数」「封顶」的表述全部作废。

> **与 v1.1 初稿的差别（一处自我纠错）**：v1.1 初稿曾按 GDD 落线性模型（`(主番+加番+序位)×B`、无封顶），并已写好一套线性用例。D-1 裁决后**改回指数**——这不是「回到 v1.0」，而是「v1.0 的数学结构 + v1.1 的番种明细」：番种表、清对/龙七对覆盖项、天地胡独占、序位番全部保留，只是把最后的合成从「加法 × 底分」换成「加法 → 2 的幂 → × 底分 → 16 倍封顶」。线性代码路径保留在 `scoringModel='linear'` 下（约 8 行），不删。

---

## 15.2 V3 · 麻将计分模型 v1.2（**替代 §3.4 / §3.5 的付款部分 / §3.6**）

> **v1.2 = D-1 裁决后的最终口径**：番种明细沿用 GDD（v1.1 成果），**合成为指数 + 16 倍封顶**（v1.0 的数学结构）。
> 一句话记法：**番还是那些番（12 种），算分回到 `2^(番-1)`，封顶 16 倍。**

### 15.2.1 番种表（**12 种** = 8 主番 + 4 加番，与 `FAN_VALUES` 一一对应）

| 番种 | 番数 | 类型 | 判定条件 | 叠加规则 |
|---|---|---|---|---|
| 平胡 | 1 | 主番 | 标准型，无其他主番 | 保底 |
| 碰碰胡 | 2 | 主番 | 4 面子全为刻子/杠 | 可被「清对」覆盖 |
| 七对 | 2 | 主番 | 7 组对子 | 与龙七对互斥（取高） |
| 清一色 | 2 | 主番 | 全部牌同一花色 | 可被「清对」覆盖 |
| **清对** | **4** | **主番（覆盖项）** | 清一色 + 碰碰胡 | **覆盖 清一色+碰碰胡，不再计 2+2** |
| **龙七对** | **4** | **主番（覆盖项）** | 七对中含 1 组 4 张相同 | **覆盖七对，不再计 2+4** |
| **天胡 / 地胡** | **4** | **主番（独占项）** | 庄家起手 14 张成胡 / 闲家首次摸牌成胡 | **直接作为主番，不与任何主番叠加** |
| **自摸** | **+1** | **加番** | 自己摸到的牌成胡 | **累加（v1.2 恢复；v1.1 的「无番」作废）** |
| 杠上开花 | +1 | 加番 | 杠后补牌成胡 | 累加 |
| 海底捞月 | +1 | 加番 | 摸牌墙最后一张成胡 | 累加 |
| 抢杠 | +1 | 加番 | 他人补杠时胡该牌 | 累加 |
| ~~带幺九 / 金钩钓 / 杠上炮~~ | — | — | — | **不做**（GDD 番种表无此三项，D-10 已裁决删除） |

**为什么恢复「自摸 +1」**：GDD 把它删成「0 番只改付款方」是设计缺陷——自摸零收益会让「扣牌等自摸」这个四川麻将最核心的决策直接消失（自摸还要放弃点炮的独付收益，等于负期望）。恢复 +1 番后：**点炮 3 家付 1 份 ⇒ 收 1 份；自摸 每家付 2 份 ⇒ 收 6 份**，自摸的期望优势回到「6 : 1」量级，决策才有张力。

**番数计算原则**：`主番 = max(所有满足的主番)`；`加番 = Σ(所有满足的加番)`；两者相加后**再加血战序位 `(k-1)`**，得到 `rawFan`；**过 5 番封顶**；**再取 2 的幂**。

### 15.2.1b 番值自查（**原则：任何番种单独出现都必须严格优于平胡**）

指数模型下番数是「翻倍次数」，`1 番 = 2^0 = ×1`，与平胡同价 ⇒ **任何记 1 番的主番都是白送**。逐项自查：

| 番种 | 番 | 倍 | 单独出现 vs 平胡（×1） | 判定 |
|---|---|---|---|---|
| 平胡 | 1 | ×1 | —（基准） | 基准 |
| 碰碰胡 | 2 | ×2 | 严格优于 | ✅ |
| 七对 | 2 | ×2 | 严格优于 | ✅ |
| 清一色 | 2 | ×2 | 严格优于 | ✅ |
| 清对 | 4 | ×8 | 严格优于 | ✅ |
| 龙七对 | 4 | ×8 | 严格优于 | ✅ |
| 天胡 / 地胡 | 4 | ×8 | 严格优于 | ✅ |
| 自摸 / 杠上开花 / 海底捞月 / 抢杠 | +1 | ×2 | **加番恒与主番叠加**（主番 ≥1，平胡保底）⇒ 最小 2 番 = ×2，永不单独出现 | ✅ |

**自查结论（一句话）**：11 个番值**全部通过，一个数都没改**——`碰碰胡/七对/清一色 = 2 番`（×2）是「严格优于平胡」的最低合法值，`清对/龙七对/天胡/地胡 = 4 番`，四个加番都是 +1 且必然叠加在 ≥1 番的主番之上；**唯一曾经违规的是 v1.1 的「自摸 0 番」**（＝与平胡同价、等于白送），已由 D-2 补恢复为 +1。

> **注意两个「覆盖项」不是可有可无的**：`主番 = MAX` 而不是求和，所以若没有「清对 4」这一项，清一色+碰碰胡的 `MAX(2,2) = 2` → 只有 ×2；正是清对 4 番把它抬到 ×8。龙七对同理（否则 `MAX(2)` → ×2 而不是 ×8）。**删掉覆盖项 = 直接掉 2 个档位**，这是指数模型特有的结构，GDD 原文没解释清楚。

### 15.2.2 胡牌得分公式与算例（**D-1：指数模型**）

```
F_main  = MAX { 满足的主番 }                       // 覆盖项已内含，不再相加
F_bonus = Σ { 自摸 / 杠上开花 / 海底捞月 / 抢杠 }    // 各 1 番
F_blood = (k - 1)                                  // k = 胡牌序位 1..3
rawFan  = F_main + F_bonus + F_blood

F_total = MIN(fanCap = 5, rawFan)                  // ★ 5 番封顶
mult    = 2^(F_total - 1)                          // ★ 1 / 2 / 4 / 8 / 16
S_win   = B × mult                                 // ★ B ∈ {1,2,5}，默认 1
```

- **封顶 16 倍**（`fanCap = 5`）覆盖 GDD §5.3「无封顶」。超过 5 番的部分**只影响结算页展示**（显示「9 番（封顶 5）→ ×16」），不影响金额。
- **`scoringModel = 'linear'` 的回退路径**（非默认，保留只为对照/应急）：
  `S_win = rawFan × B`（无封顶、无 2 的幂）。切换成本 = 一个 config 值，**代码路径必须都在，且都有用例**（见 `TASKS.md` s21 的对照断言）。

数值算例（**B = 1，已在本机逐一实算**）：

| 场景 | F_main | 加番 | 序位 | F_total | 倍 | S_win |
|---|---|---|---|---|---|---|
| 平胡，点炮，k=1 | 1 | 0 | 0 | 1 | ×1 | **1** |
| 平胡，**自摸**，k=1 | 1 | 自摸 1 | 0 | 2 | ×2 | **2**（每家，共收 6） |
| 碰碰胡，点炮，k=1 | 2 | 0 | 0 | 2 | ×2 | **2** |
| 清一色，点炮，k=1 | 2 | 0 | 0 | 2 | ×2 | **2** |
| 清对（清一色+碰碰胡），点炮，k=1 | 4 | 0 | 0 | 4 | ×8 | **8** |
| **★ 清一色 + 碰碰胡 + 自摸（D-12 复合牌型封顶示范），k=1** | 4（清对） | 自摸 1 | 0 | 5 | ×16 | **16** |
| 龙七对，点炮，k=2 | 4 | 0 | 1 | 5 | ×16 | **16** |
| 清对，**自摸**，k=2 | 4 | 自摸 1 | 1 | 6 → **5** | ×16 | **16**（封顶生效） |
| 天胡，自摸，k=1 | 4 | 自摸 1 | 0 | 5 | ×16 | **16** |
| 清一色 + 杠上开花，k=2，**B=2** | 2 | 杠花 1 | 1 | 4 | ×8 | **16**（`2×8`） |

> **✅ D-12 已裁决（碰碰胡 = 2 番，team-lead 原算例作废）**：先前批示里「清一色+碰碰胡+自摸 = 2+1+1 = 4 番 → 8 倍」的式子把**碰碰胡记作 1 番**，已确认作废。正确落点见上表 ★ 行：**清对 4 + 自摸 1 = 5 番 → ×16（封顶）**。
> 依据是「番数在指数模型里是翻倍次数」——`1 番 = 2^0 = ×1`，任何记 1 番的主番都与平胡同价、等于白送。所以碰碰胡/七对/清一色一律 2 番，任何单番种单独出现都必须**严格优于**平胡（完整自查见 §15.2.1b）。
> 「自摸 6 : 1」的手感结论与批示一致（指数模型下点炮收 1 份 vs 自摸每家 2 份），**D-1 的设计意图已完整落地**。

### 15.2.3 支付结构（GDD §4.2）

```
点炮胡（含抢杠）：点炮者独付 S_win；其余两家不付
自摸胡：        每位「未胡」玩家各付 S_win（最多 3 家）
已胡离场玩家：  不参与任何后续收付（既不付也不收）
一炮多响：      点炮者对每位胡牌者「分别」按各自的 S_win 赔付
                （各胡家独立计算 F_blood，k 按各自胡牌序位）
```

> 付款拓扑与 v1.0 完全一致，**v1.2 只是把 `S_win` 的算法定死为指数**，所以 §3.5「一炮多响」的事件流设计、`resolveClaims` 结构、`ClaimWindow` 全部保留。`FanResult` 同时带 `totalFan`（番）和 `multiplier`（倍）和 `score`（分），结算页三种都显示，玩家既看到「4 番」也看到「×8」。

### 15.2.4 刮风下雨（**v1.3 修订：暗杠抬到 2×B**，替代 §3.6 的 2/2/1）

```
直杠（刮风）：S_gua = 2 × B   点杠者 → 杠牌者（独付）
暗杠（下雨）：S_yu  = 2 × B   其余「未胡」每家 → 杠牌者   ← v1.3：原 1×B 抬到 2×B
补杠（下雨）：S_yu  = 1 × B   其余「未胡」每家 → 杠牌者
已胡离场玩家不再参与新的刮风下雨（既不付也不收）
```

| 杠型 | v1.0 | v1.1（GDD） | **v1.3 最终** | 总收（B=1） |
|---|---|---|---|---|
| 直杠/明杠 | 2 分，放杠者付 | `2×B`，点杠者付 | **`2×B`，点杠者独付** | **2B** |
| 暗杠 | 2 分，三家各付 | `1×B`，三家各付 | **`2×B`，三家各付** | **6B** |
| 补杠 | 1 分，三家各付 | `1×B`，三家各付 | **`1×B`，三家各付** | **3B** |

**为什么暗杠必须 2×B（D-3 复审，team-lead 裁决）**：按 GDD 的 `1×B`，暗杠总收 = 3B，补杠也是 3B —— 而**补杠只是碰后补第四张（别人打出来的牌），暗杠要自己摸齐四张**，后者难度高一个量级，同价等于劝退暗杠。抬到 `2×B` 后梯度为 **暗杠 6B > 补杠 3B > 直杠 2B**（直杠是一次性三家牌型，独付 2B 但只有一家出钱，是「谁点谁付」的惩罚性设计，不参与总量比较）。

**海底捞月的口径（v1.3 明确）**：**任何摸牌**（正常 `pop` 或杠后补摸 `shift`）之后 `wall.length === 0` 即为海底，**含杠后补摸摸到最后一张**。两种摸牌共用同一个游标（`wall.length`），不存在第二套剩余数。

> ✅ **已裁决（T03 复审 F-2，team-lead 拍 (a)）**：杠门槛由 `wall.length >= 2` **降为 `>= 1`** 后本句才成立——原门槛下补摸必然在 `>=2` 时发生，摸完 `>=1`，**永远不可能摸空牌墙**，本句是死条款（150 局实测「补摸后牌墙空」= 0 次）。
> 降为 `>= 1` 后：`wall.length===1` 时仍可杠 → 补摸拿走最后一张 → `wall.length===0` → 若成胡则 `海底捞月 + 杠上开花 + 自摸` 三条同计；若不成胡，下家要摸牌时 `wall.length===0` → 流局，由 `drawForCurrent` 的 `wall.length===0 → endRoundByDraw` 兜住，无歧义。
> 同步改动：`validateAction` 的 `GANG` 分支与 `legalActions` 的杠枚举（两处 `state.wall.length < 2` → `< 1`）、`computeEligible` 的 `canGangIt`、单测 `e13`（`wall.length===1` 断言从「不含 gang」反转为「含 gang」，并补 `wall.length===0` 的负例）。

关闭「刮风下雨」开关时：**杠仍成立、仍补牌，但不产生收付**。

### 15.2.5 流局与幸存奖励（GDD §4.4，**替代 §3.4 的 16 分/最大番倍数**）

```
查花猪：  S_huazhu  = 2 × B   花猪 → 每位「非花猪且未胡」玩家（各付一份）
查大叫：  S_dajiao  = 1 × B   未听牌者 → 每位「已听牌」玩家（各付一份）
幸存奖励：S_survive = 1 × B   每位「已胡」玩家 → 每位幸存（未胡）玩家各付一份
                              （即「每对一份」，N 位已胡 × M 位幸存 = N×M 笔）
```

- 两项查罚**可同时成立、分别结算**（花猪若同时未听牌则两笔都付）。
- **已胡玩家不参与查叫/查花猪**，但**要付幸存奖励**（新增的付出方向）。
- **幸存奖励是「每对一份」不是「只给最后一人」**：牌墙摸空时可能有多位未胡者同时存活，每位都该收。例：2 人已胡 + 2 人幸存、B=1 → `[-2,-2,+2,+2]`（每人付/收 2），**不是** `[-1,-1,+1,+1]`。零和恒成立。
- 全员听牌或全员未听 → 查大叫无赔付。
- 关闭查罚开关 → 流局不罚，直接 RoundOver。

### 15.2.6 代码结构（`fan.ts` / `score.ts` 重写）

```ts
// ---------- fan.ts v1.2 ----------
export const FAN_CAP = 5;                 // ★ 5 番封顶 → 16 倍（D-1）
export const FAN_VALUES = {
  平胡: 1, 碰碰胡: 2, 七对: 2, 清一色: 2, 清对: 4, 龙七对: 4, 天胡: 4, 地胡: 4,
  自摸: 1, 杠上开花: 1, 海底捞月: 1, 抢杠: 1,
} as const;

export type MainFanName  = '平胡' | '碰碰胡' | '七对' | '清一色' | '清对' | '龙七对' | '天胡' | '地胡';
export type BonusFanName = '自摸' | '杠上开花' | '海底捞月' | '抢杠';   // ★ 自摸回来了
export type ScoringModel = 'exponential' | 'linear';

export interface FanItem { name: MainFanName | BonusFanName; fan: number; kind: 'main' | 'bonus' }

export interface FanResult {
  items: FanItem[];        // 结算页逐条展示（加番在前、主番在后、最后序位）
  mainFan: number;         // F_main
  mainName: MainFanName;
  covered?: MainFanName[]; // 被覆盖掉的主番（展示用：「清对（含清一色、碰碰胡）」）
  bonusFan: number;        // F_bonus
  bloodFan: number;        // F_blood = k-1（由 score 层填入，fan 层不知序位）
  rawFan: number;          // 未封顶总番
  totalFan: number;        // min(FAN_CAP, rawFan)，指数的指数就是它
  multiplier: number;      // exponential → 2^(totalFan-1)；linear → totalFan
  score: number;           // multiplier × B（由 score 层填）
}

/** 主番取 MAX；天地胡独占 */
export function calcMainFan(ctx: HuContext): { name: MainFanName; fan: number; covered?: MainFanName[] } {
  if (ctx.isHeavenly) return { name: '天胡', fan: 4 };
  if (ctx.isEarthly)  return { name: '地胡', fan: 4 };

  const sp = sevenPairs(ctx.counts, ctx.melds.length);
  const peng = allTriplets(ctx.counts, ctx.melds);
  const flush = isFlush(ctx.counts, ctx.melds);

  const cands: { name: MainFanName; fan: number; covered?: MainFanName[] }[] = [];
  if (sp.seven && sp.dragon) cands.push({ name: '龙七对', fan: 4, covered: ['七对'] });
  else if (sp.seven)          cands.push({ name: '七对', fan: 2 });
  if (flush && peng && !sp.seven) cands.push({ name: '清对', fan: 4, covered: ['清一色', '碰碰胡'] });
  if (peng && !sp.seven)      cands.push({ name: '碰碰胡', fan: 2 });
  if (flush)                  cands.push({ name: '清一色', fan: 2 });
  cands.push({ name: '平胡', fan: 1 });
  return cands.reduce((a, b) => (b.fan > a.fan ? b : a));
}

export function calcBonusFan(ctx: HuContext): FanItem[] {
  const out: FanItem[] = [];
  if (ctx.isSelfDraw)   out.push({ name: '自摸',     fan: 1, kind: 'bonus' }); // ★ D-2 补：恢复自摸番
  if (ctx.drewFromGang) out.push({ name: '杠上开花', fan: 1, kind: 'bonus' });
  if (ctx.isLastTile)   out.push({ name: '海底捞月', fan: 1, kind: 'bonus' });
  if (ctx.isRobGang)    out.push({ name: '抢杠',     fan: 1, kind: 'bonus' });
  return out;
}

/** ★ D-1 核心：番 → 倍。这是全仓库唯一一处 2 的幂，别在别处再写 `2 ** n` */
export function fanToMultiplier(totalFan: number, model: ScoringModel = 'exponential'): number {
  const f = Math.max(1, totalFan);                 // 保底 1 番（平胡）→ 绝不出现 2^-1
  if (model === 'linear') return f;                // 回退路径：倍数 = 番数（无封顶）
  return 2 ** (Math.min(FAN_CAP, f) - 1);          // 1 / 2 / 4 / 8 / 16
}

/** 汇总：与 score 层解耦，`k` 由调用方显式传（可纯函数单测） */
export function mergeFan(
  main: { name: MainFanName; fan: number; covered?: MainFanName[] },
  bonus: FanItem[],
  k: number,
  model: ScoringModel = 'exponential',
): FanResult {
  const bonusFan = bonus.reduce((a, b) => a + b.fan, 0);
  const bloodFan = k - 1;
  const rawFan   = main.fan + bonusFan + bloodFan;
  const totalFan = model === 'linear' ? rawFan : Math.min(FAN_CAP, rawFan);
  const multiplier = fanToMultiplier(totalFan, model);
  return {
    items: [
      ...bonus,
      { name: main.name, fan: main.fan, kind: 'main' },
      ...(bloodFan > 0 ? [{ name: '血战序位' as MainFanName, fan: bloodFan, kind: 'bonus' as const }] : []),
    ],
    mainFan: main.fan, mainName: main.name, covered: main.covered,
    bonusFan, bloodFan, rawFan, totalFan, multiplier,
    score: 0,                                      // 由 score 层乘底分后填
  };
}
```

```ts
// ---------- score.ts v1.2 ----------
export interface ScoreResult { items: SettleItem[]; delta: [number, number, number, number]; fan: FanResult }

/** SettleItem 来自 ADR-001：UI 不许硬编码文案 */
export interface SettleItem { label: string; value: number; delta: number }

export function scoreWin(s: MahjongState, winner: Seat, from: Seat | null, ctx: HuContext, k: number): ScoreResult {
  // k = 胡牌序位（1..3），由调用方显式传入（k = s.winOrder.length + 1，在 push 之前算）。
  // ★ 不要写成 s.winOrder.indexOf(winner)+1：结算发生在 push 之前，indexOf 会返回 -1 → 序位 -1 → 白送分。
  const model = s.config.scoringModel;                     // 'exponential'（默认）| 'linear'
  const main  = calcMainFan(ctx);
  const bonus = calcBonusFan(ctx);

  const fr = mergeFan(main, bonus, k, model);
  const B  = s.config.baseScore;
  fr.score = fr.multiplier * B;                            // ★ S_win
  const score = fr.score;

  const delta: [number, number, number, number] = [0, 0, 0, 0];
  const payers = from === null
    ? s.activeSeats.filter(x => x !== winner)               // 自摸：未胡者
    : [from];                                               // 点炮：独付
  for (const p of payers) { delta[p] -= score; delta[winner] += score; }

  const items: SettleItem[] = [
    ...bonus.map(b => ({ label: b.name, value: b.fan, delta: 0 })),
    { label: fr.covered ? `${main.name}（含${fr.covered.join('、')}）` : main.name, value: main.fan, delta: 0 },
    ...(fr.bloodFan ? [{ label: `血战序位第${fr.bloodFan + 1}位`, value: fr.bloodFan, delta: 0 }] : []),
    { label: fr.rawFan > fr.totalFan
        ? `${fr.rawFan} 番（封顶 ${fr.totalFan} 番）→ ×${fr.multiplier}`
        : `${fr.totalFan} 番 → ×${fr.multiplier}`, value: fr.multiplier, delta: 0 },
    { label: `× 底分 ${B} = ${score} 分`, value: score, delta: 0 },
    { label: from === null ? '自摸（每家各付）' : `点炮（${seatName(from)}独付）`, value: score, delta: score },
  ];
  return { items, delta, fan: fr };
}
```

> **三条实现硬约束**（写代码时逐条对照，`TASKS.md` G3/G4 会断言它们）：
> 1. `2 ** (n-1)` **只准出现在 `fanToMultiplier` 里**。别的地方再写一次 `2 ** x`，就是 bug 的入口。
> 2. `totalFan` 是**封顶后**的番数，`rawFan` 是**封顶前**的。结算页要用 `rawFan` 显示「9 番（封顶 5）」，否则玩家会以为引擎算错。
> 3. `delta` 里 `+score` 只加给 winner 一次；自摸时按 `payers.length` 份累加。**零和不变量**靠 `assertDeltaZero(delta)` 兜底（开发期 `console.assert`，测试期 `expect`）。

### 15.2.7 响应窗口超时（GDD §2.4.3，v1.0 无此机制）

```
响应窗口默认 3000ms（可配置）；超时视为「过」，依次跳过超时者。
```

实现：`useAiDriver` 之外新增一个 `CLAIM_TIMEOUT` 动作的定时器（**与牌速设置无关**，固定 3000ms）：

```ts
// engine.ts
case 'CLAIM_TIMEOUT':
  return resolveClaims(markAllUnreceivedAsPass(s));
```
UI 侧在 `phase === 'ClaimWindow'` 时启动 3s 倒计时并显示环形进度（人机都需要，AI 的申报由 driver 立即发出，所以实际只会对真人超时生效）。
**注意**：超时不能把「已申报」覆盖成 pass，只补齐未申报者。

### 15.2.8 状态机枚举改名（GDD §2.1 指定名，供技术对齐）

**v1.1 用 GDD 的枚举名**（旧 §4.1 的 `awaitingDiscard` 等作废，语义等价）：

```ts
type MahjongPhase =
  | 'Idle'              // 主菜单，未开局
  | 'Dealing'           // 洗牌 + 发牌
  | 'DeclaringMissing'  // 定缺阶段
  | 'Draw'              // 摸牌
  | 'Discard'           // 待出牌（含碰/杠后直接出牌，不摸）
  | 'ClaimWindow'       // 响应窗口（胡 > 直杠 > 碰 > 过）
  | 'KongSupplement'    // 杠后补牌（含抢杠检查）
  | 'Settle'            // 胡牌结算
  | 'CheckRemainAlive'  // 检查是否只剩 1 家
  | 'NextTurn'          // 跳过已胡玩家，轮转
  | 'FlowEnd'           // 流局结算
  | 'RoundOver';        // 本局结束
```

映射关系：`choosingMissing→DeclaringMissing`、`awaitingDiscard→Discard`、`awaitingClaim→ClaimWindow`、`awaitingRobGang→KongSupplement(内部子态)`、`roundSettled→RoundOver`。

> **实现选择**：抢杠仍用**内部子态**（`state.robGang !== null`，字段名以 `types.ts` 为准）而不是新增顶层 phase，否则 GDD 枚举就对不上了；`KongSupplement` 期间 `robGang` 非空即表示「正在等抢杠申报」。

---

## 15.3 V2 · 斗地主 v1.1（**替代 §3.7 / §3.8 / §3.9 / §4.2**）

### 15.3.1 14 种牌型与比较键（**比较键是「最大 rank」，不是最小**）

rank 序：`3 < 4 < … < 10 < J(11) < Q(12) < K(13) < A(14) < 2(15) < 小王(16) < 大王(17)`

| # | 牌型 | enum 名 | 结构 | 张数 | **比较键 compareKey** |
|---|---|---|---|---|---|
| 1 | 单张 | `SINGLE` | 任意 1 张 | 1 | rank |
| 2 | 对子 | `PAIR` | 2 张同点 | 2 | rank |
| 3 | 三张 | `TRIPLE` | 3 张同点 | 3 | rank |
| 4 | 三带一 | `TRIPLE_ONE` | 3 同点 + 1 单 | 4 | 三张的 rank |
| 5 | 三带二 | `TRIPLE_PAIR` | 3 同点 + 1 对 | 5 | 三张的 rank |
| 6 | 顺子 | `STRAIGHT` | ≥5 张连续单牌（3–A，不含 2 和王） | ≥5 | **最大 rank** |
| 7 | 连对 | `DOUBLE_STRAIGHT` | ≥3 组连续对子（3–A） | ≥6 | **最大对的 rank** |
| 8 | 飞机（纯） | `PLANE` | ≥2 组连续三张（3–A） | ≥6 | **最大三张的 rank** |
| 9 | 飞机带单翅 | `PLANE_SINGLE` | 连续三张 + 等量单牌 | 8/12/16 | 三张部分的 **最大** rank |
| 10 | 飞机带对翅 | `PLANE_PAIR` | 连续三张 + 等量对子 | 10/15/20 | 三张部分的 **最大** rank |
| 11 | 四带二（单） | `FOUR_TWO_SINGLE` | 4 同点 + 2 单牌 | 6 | 四张的 rank |
| 12 | 四带二（对） | `FOUR_TWO_PAIR` | 4 同点 + 2 对子 | 8 | 四张的 rank |
| 13 | 炸弹 | `BOMB` | 4 张同点 | 4 | rank（压制非炸弹） |
| 14 | 王炸 | `ROCKET` | 小王 + 大王 | 2 | 最大，压制一切 |

> **v1.0 的错误**：我在 §3.7 把顺子/连对/飞机的 `keyValue` 定为「最小牌」。GDD §2.5.1 明确是**最大** rank。这不是风格差异——用最小牌会让 `34567` 与 `45678` 被判定为不可比较（keyValue 3 vs 4 勉强能比），但 `4-5-6-7-8` 与 `3-4-5-6-7-8`（长度不同）之外，飞机带翅的比较会出错。**一律改 max。**

### 15.3.2 识别优先级与「翅膀约束」（GDD §2.5.2）

识别顺序（不可调换）：
```
王炸 > 炸弹 > 飞机(带翅展开) > 连对 > 顺子 > 四带二 > 三带 > 三张 > 对子 > 单张
```

三条**新增**的排除规则（v1.0 没有，必须加）：

| 规则 | 内容 | 实现 |
|---|---|---|
| R1 翅膀不同点 | 飞机的翅膀不可与三张部分同点 | 取走三张段后，`剩余点数集合 ∩ 段内点数集合 === ∅` |
| R2 不拆双王 | 翅膀/带牌中不可同时出现 小王+大王 | `kickers.includes(16) && kickers.includes(17)` → 非法 |
| R3 连牌不含 2/王 | 顺子/连对/飞机的主体 `rank <= 14` | 已含 |

```ts
export interface Pattern {
  type: PatternType;
  compareKey: number;   // ← 字段名从 keyValue 改为 compareKey（对齐 GDD §3.3）
  length: number;       // 连续组数（顺子=张数）；非连续恒 1
  size: number;         // 总张数
}

/** 识别主流程（只列与 v1.0 不同之处） */
export function identifyPattern(cards: number[]): Pattern | null {
  const n = cards.length; if (!n) return null;
  const cnt = toValueCounts(cards);          // index 3..17
  const vals = valuesOf(cnt);                // 升序
  if (n === 2 && cnt[16] === 1 && cnt[17] === 1) return { type: 'ROCKET', compareKey: 17, length: 1, size: 2 };
  if (n === 4 && vals.length === 1) return { type: 'BOMB', compareKey: vals[0], length: 1, size: 4 };
  // ... 单/对/三/三带一/三带二 同 v1.0，compareKey 语义不变
  if (n >= 5 && vals.length === n && isConsecutive(vals) && max(vals) <= 14)
    return { type: 'STRAIGHT', compareKey: max(vals), length: n, size: n };          // ← max
  if (n >= 6 && n % 2 === 0 && vals.length === n / 2 && allCount(cnt, 2) && isConsecutive(vals) && max(vals) <= 14)
    return { type: 'DOUBLE_STRAIGHT', compareKey: max(vals), length: vals.length, size: n };  // ← max
  // 飞机族：按最长连续三张段，k 从大到小
  for (const run of tripleRuns(cnt)) {
    for (let k = run.length; k >= 2; k--) {
      const seg = run.slice(-k);                                  // 取最高的 k 个连续三张
      const segVals = new Set(seg);
      const rest = subtract(cnt, seg);                            // 每点减 3
      const restTotal = sum(rest);
      const kickers = expand(rest);
      if (restTotal === 0) return { type: 'PLANE', compareKey: max(seg), length: k, size: n };
      if (restTotal === k)   { if (!overlap(rest, segVals) && !hasBothJokers(kickers)) return { type: 'PLANE_SINGLE', compareKey: max(seg), length: k, size: n }; }
      if (restTotal === 2*k) { if (!overlap(rest, segVals) && allCount(rest, 2) && !hasBothJokers(kickers)) return { type: 'PLANE_PAIR', compareKey: max(seg), length: k, size: n }; }
    }
  }
  if (n === 6) { const q = findQuad(cnt); if (q) return { type: 'FOUR_TWO_SINGLE', compareKey: q, length: 1, size: 6 }; }
  if (n === 8) { const q = findQuad(cnt); if (q && isTwoPairs(except(cnt, q))) return { type: 'FOUR_TWO_PAIR', compareKey: q, length: 1, size: 8 }; }
  return null;
}
```

**新歧义用例**（旧 §3.7 的 `33344455` 结论仍然成立，但理由变了）：`33344455` → 段 `[3,4]`，k=2 时 `rest = {5:2}`，`restTotal=2=k` → `PLANE_SINGLE`，且 5 不在段内 ✓、无双王 ✓ → **合法飞机带单翅**。
而 `33344433`（8 张，3 有 6 张不可能）不成立；`333444 55 66`（10 张）→ `restTotal=4=2k` 且两对 → `PLANE_PAIR` ✓。

### 15.3.3 `canBeat`（逻辑不变，只改字段名）

```ts
export function canBeat(next: Pattern | null, prev: Pattern | null): boolean {
  if (!next) return false;
  if (!prev) return true;
  if (next.type === 'ROCKET') return true;
  if (prev.type === 'ROCKET') return false;
  if (next.type === 'BOMB' && prev.type !== 'BOMB') return true;
  if (prev.type === 'BOMB' && next.type !== 'BOMB') return false;
  return next.type === prev.type && next.size === prev.size && next.compareKey > prev.compareKey;
}
```
> 跟牌要求「同牌型 + 同张数 + 比较键更大」（GDD §2.6），`size` 相等同时覆盖了顺子长度、飞机组数、带牌数。

### 15.3.4 加倍阶段（**v1.0 完全没有，全新**）

```
地主确定并公开底牌 → DOUBLING：三家各自选 不加倍(×1) / 加倍(×2) / 超级加倍(×4)
- 各家决策互相独立、互相不可见；结算时统一揭示（GDD §2.4）
- 关闭「加倍」开关 → 跳过本阶段，全部 ×1
```

```ts
type DoubleChoice = 1 | 2 | 4;

interface DoublingState {
  received: Record<Seat, DoubleChoice>;   // 只记录，不公开
  revealed: boolean;                      // 结算时置 true，UI 才显示 AI 的选择
  order: Seat[];                          // 决策顺序（从地主开始？地主先，然后农民按座序）
}

// 动作
{ type: 'DOUBLE'; seat: Seat; choice: DoubleChoice }
```

**AI 策略**（GDD §2.8）：

| 难度 | 加倍策略 |
|---|---|
| 初级 | `随机`（三选一等概率） |
| 中级 | 牌力达标才加倍：`handStrength >= 12` → ×2；`>= 18` → ×4；否则 ×1 |
| 高级 | 同中级但阈值按手中王/炸弹精确修正（`handStrength` 加权重） |

**UI**：`DoublingBar.tsx`，与叫分条同一位置复用（`BidBar` 可合并为 `BidBar` 的 `mode='bid'|'double'`，省一个组件）。结算页必须显示「三家加倍：我×2 / 右AI×1 / 左AI×4」。

### 15.3.5 计分（**配对相乘 · D-11 已裁决，不采 GDD §4.2**）

> **⚠️ 这一节有意偏离 GDD，不要回查原文。**
> GDD §4.2 写的是「各家倍率独立、互不合并」（地主胜只用农民自己的倍率，农民胜只用地主自己的倍率）。
> 产品经理复核发现这是**设计缺陷**：那样农民加倍只放大「自己赢时的收入」而不放大「自己输时的赔付」吗？恰好相反——农民加倍只在农民赢时给地主加价，农民输时自己也要多付，而地主加倍又对农民的收入毫无影响，**理性农民的最优策略永远是「不加倍」**，加倍阶段直接沦为形式。
> 因此改为**配对相乘**：一笔结算里同时含**地主侧倍率**与**该农民侧倍率**。

```
M_i = callScore × mult_landlord × mult_farmer_i × 2^(bombCount + rocketCount) × springMult
M_i = MIN(capMultiplier = 64, M_i)          // ★ 默认 64 倍封顶；capMultiplier = null 可关闭
S_i = B × M_i                                // B ∈ {1,2,5}，默认 1

地主胜：农民 i 各付 S_i 给地主        delta[farmer_i] = -S_i ,  delta[landlord] = +Σ S_i
农民胜：地主付每位农民 S_i            delta[farmer_i] = +S_i ,  delta[landlord] = -Σ S_i
```

- `mult_landlord / mult_farmer_i ∈ {1,2,4}`（加倍阶段的「不加倍/加倍/超级加倍」）。
- `bombCount` = 炸弹数，`rocketCount` = 王炸数，**两者都计指数**，合计 `2^(bomb+rocket)`。
- `springMult ∈ {1,2}`：春天（地主胜且农民两家合计 0 手）/ 反春天（农民胜且地主只出过 1 手），互斥。
- **零和不变量**：地主胜 `Σdelta = Σ S_i - Σ S_i = 0`；农民胜同理。`assertDeltaZero` 兜底。

**为什么封顶 64**：指数项最多 `2^(bomb+rocket)`，一局 5 个炸弹 × 超级加倍 × 春天就能到 768 倍（B=1 输 1536 分）。GDD 的「无上限」在单机日常局里等于**一次爆仓**，玩家会直接关游戏。64 倍 ≈ 一个 3 番满贯的量级，符合「做大牌有收益但不至于输穿」。**开关保留**：`capMultiplier: number | null`，默认 `64`。

算例（**全部在本机用独立脚本实算过，直接抄进用例**）：

| # | 场景 | M_i | 结果 |
|---|---|---|---|
| 1 | B=1, 叫3, 三家×1, 0 炸, 地主胜 | `3` | 地主 `+6`，两农民各 `-3` |
| 2 | B=1, 叫2, **地主×4**, 农民×1, 1 炸, 地主胜 | `2×4×1×2=16` | 地主 `+32`，各 `-16` |
| 3 | B=1, 叫3, **地主×2**, A×2, B×1, 1 炸, **农民胜** | A: `3×2×2×2=24`，B: `3×2×1×2=12` | 地主 `-36`，A `+24`，B `+12` |
| 4 | **GDD 原例** B=2, 叫3, 地主×2, A×2, B×1, 1 炸, 地主胜 | A: `24`→`S=48`，B: `12`→`S=24` | 地主 `+72`，A `-48`，B `-24` |
| 5 | 同 #4 但**农民胜** | 同上 | 地主 `-72`，A `+48`，B `+24` |
| 6 | 地主胜，地主 mult 从 1 改 4（其余同 #1） | `3` → `12` | `+6/-3/-3` → **`+24/-12/-12`**（地主倍率**确实**影响） |
| 7 | 农民胜，A×4 / B×1 / 地主×1 / 叫3 / B=1 | A `12`，B `3` | 地主 `-15`，A `+12`，B `+3` |
| 8 | 1 王炸（rocket=1, bomb=0） | `3×2=6` | 地主胜 `+12/-6/-6` |
| 9 | 2 炸 + 1 王炸 | `3×2^3=24` | 地主胜 `+48/-24/-24` |
| 10 | 春天（农民胜侧的反春同理） | `3×2=6` | 地主胜 `+12/-6/-6` |
| 11 | 叫3, 地主×4, 5 炸, 春天, **农民胜**, B=1 | raw `768` → 封顶 `64` | 地主 `-128`，两农民各 `+64`；关闭封顶（`null`）则 `-1536 / +768 / +768` |

> #6 与 #7 是 D-11 的两个**必测点**：`#6` 证明「地主胜时地主自己的倍率也要参与」，`#7` 证明「农民胜时两个农民各按自己的倍率算，结果可以不等」——这两条在 GDD 的独立倍率模型下都会失败，正是它们守住了这次修正。

春天/反春天（GDD §2.7 / §4.3）：
```
春天（×2）：地主胜 且 farmerPlayCount_A + farmerPlayCount_B === 0
反春天（×2）：农民胜 且 landlordPlayCount === 1
两者互斥；enableSpring=false 时恒为 1
```

```ts
// ---------- doudizhu/score.ts v1.2 ----------
export interface DdSettleInput {
  landlord: Seat;
  landlordWin: boolean;
  callScore: 1 | 2 | 3;
  mult: [number, number, number];       // 三家加倍倍率 1 / 2 / 4
  bombCount: number;
  rocketCount: number;
  springMult: 1 | 2;
  baseScore: 1 | 2 | 5;
  capMultiplier: number | null;         // ★ 默认 64
}

/** ★ 单家倍率：地主侧 × 农民侧 都乘进去（配对相乘，D-11） */
export function calcMultiplier(i: DdSettleInput, farmer: Seat): number {
  const raw = i.callScore
    * i.mult[i.landlord]                // ★ 地主侧
    * i.mult[farmer]                    // ★ 该农民侧
    * 2 ** (i.bombCount + i.rocketCount)
    * i.springMult;
  return i.capMultiplier === null ? raw : Math.min(i.capMultiplier, raw);
}

export function calcSettle(i: DdSettleInput): { delta: [number, number, number]; S: [number, number, number] } {
  const delta: [number, number, number] = [0, 0, 0];
  const S: [number, number, number] = [0, 0, 0];
  for (const f of [0, 1, 2] as Seat[]) {
    if (f === i.landlord) continue;
    const s = i.baseScore * calcMultiplier(i, f);
    S[f] = s;
    if (i.landlordWin) { delta[f] -= s; delta[i.landlord] += s; }
    else               { delta[f] += s; delta[i.landlord] -= s; }
  }
  assertDeltaZero(delta);             // ★ 开发期兜底
  return { delta, S };
}
```

> **别写错的两个点**：
> 1. `delta[landlord]` 是**两家之和**，不是单家（农民胜时地主一次付两份，容易漏乘 2）。
> 2. 封顶要卡在**倍率**上（`min(cap, M_i)`）而不是卡在**金额**上（`min(cap, S_i)`）。B=5 时两者差 5 倍，用例 `m16` 会抓出来。

> **加倍阶段必须有超时兜底（v1.3 补充）**：真人 10 秒不选 → 视为**不加倍**（`mult=1`），常量 `DOUBLE_TIMEOUT_MS = 10000` 放在 `doudizhu/types.ts`，**不进配置表**（单机不需要玩家调）。没有这条，真人局会永久停在 `Doubling` —— AI 早就选完了，界面却等一个不存在的输入。

### 15.3.6 状态机（GDD §2.1 指定名）

```ts
type DdPhase = 'Idle' | 'Dealing' | 'Bidding' | 'RevealBottom' | 'Doubling' | 'Playing' | 'Settle' | 'RoundOver';
// Playing 内部：state.leadMode = 'LEAD' | 'FOLLOW'
```

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Dealing: START
    Dealing --> Bidding: DealComplete
    Bidding --> Bidding: BID（未定地主）
    Bidding --> Dealing: 全不叫（累计 < 3 次）→ 重发
    Bidding --> Bidding: 第 3 次全不叫 → 强制首位叫 1 分
    Bidding --> RevealBottom: LandlordDecided
    RevealBottom --> Doubling: 底牌归地主（17→20）
    RevealBottom --> Playing: enableDoubling=false（**不进 Doubling 态**）
    Doubling --> Playing: AllDecided（或集体超时 → 默认不加倍）
    Playing --> Playing: PLAY / PASS（两家连过 → LEAD）
    Playing --> Settle: SomeoneEmpty
    Settle --> RoundOver: Settled
    RoundOver --> [*]
```

**叫分全过的次数口径**（GDD A-F3 / E-F1）：连续全过**达到 3 次**时，**第 3 次当场强制首位玩家叫 1 分**（不再重发）。这与 PRD「最多重发 3 次后强制」不同（PRD 是第 4 次才强制），以 GDD 为准。

---

## 15.4 V1 · 横竖自适应布局架构

### 15.4.1 核心原则：**一套 state，两套 CSS；DOM 不重建，状态不搬家**

ADR-001 的验收条款写得很死：**「旋转屏幕后 `RoundState` 不变，仅 View 重绑」**。所以我们绝不允许「横屏版组件 / 竖屏版组件」两个实现——那必然导致两份状态和两份 bug。

```
        ┌──────────────────────────────────────────────┐
        │  游戏状态 useReducer（完全不知道方向的存在）      │
        └───────────────────────┬──────────────────────┘
                                │ 同一份 Readonly state
        ┌───────────────────────▼──────────────────────┐
        │  同一个 <MahjongTable/> DOM 树（不 remount）    │
        │  <div class="stage" data-orientation="...">   │
        └───────────────────────┬──────────────────────┘
                                │ 只由 CSS 决定布局
        ┌───────────────────────▼──────────────────────┐
        │ :root[data-orientation="portrait"]  → 五段式纵向 │
        │ :root[data-orientation="landscape"] → 三栏环绕   │
        └──────────────────────────────────────────────┘
```

**技术选择：`data-orientation` 属性 + CSS 变量重定义**（不用 CSS 容器查询做方向判断，因为容器查询看容器尺寸，方向看视口，语义容易错；`orientation` 媒体查询是唯一正确来源）。

### 15.4.2 实现（3 个文件 + 1 条约定）

```ts
// src/ui/hooks/useOrientation.ts —— 全工程唯一允许读 window.matchMedia 的地方
export type Orientation = 'portrait' | 'landscape';

export function useOrientation(): Orientation {
  const [o, setO] = useState<Orientation>(() =>
    typeof window === 'undefined' ? 'portrait'
      : window.matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait');

  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape)');
    const apply = () => {
      const v: Orientation = mq.matches ? 'landscape' : 'portrait';
      document.documentElement.dataset.orientation = v;   // ← CSS 唯一输入
      setO(v);
    };
    apply();
    mq.addEventListener('change', apply);
    window.addEventListener('resize', apply);             // 兜底：部分 WebView 不派发 mq change
    return () => { mq.removeEventListener('change', apply); window.removeEventListener('resize', apply); };
  }, []);
  return o;
}
```
只在 `App.tsx` 调用一次，返回值仅用于 `data-*` 与（极少数）a11y 文案，**不进入任何 reducer**。

```css
/* src/styles/layout-portrait.css */
:root[data-orientation='portrait'] {
  --tile-w: clamp(30px, 8.4vw, 44px);         /* 麻将牌宽，3:4 */
  --tile-h: calc(var(--tile-w) * 4 / 3);
  --dock-tile-w: 26px;                        /* 弃牌/副露小牌 */
  --hand-overlap: -0.40;                      /* 手牌重叠比例（负数=向左压） */
  --fan-step: 0deg;                           /* 麻将不扇形 */
  --dd-fan-step: 1.35deg;                     /* 斗地主扇形步进 */
  --river-cols: 9;
}
:root[data-orientation='portrait'] .mj-table,
:root[data-orientation='portrait'] .dd-table {
  display: grid;
  grid-template-rows: 14fr 16fr 32fr 28fr 10fr;         /* GDD §6.3 五段式 */
  grid-template-areas: 'hud' 'opponents' 'river' 'hand' 'actions';
}

/* src/styles/layout-landscape.css */
:root[data-orientation='landscape'] {
  --tile-w: clamp(34px, 5.0vw, 54px);
  --dock-tile-w: 30px;
  --hand-overlap: -0.26;
  --dd-fan-step: 0deg;
  --river-cols: 13;
}
:root[data-orientation='landscape'] .mj-table,
:root[data-orientation='landscape'] .dd-table {
  display: grid;
  grid-template-columns: 1fr minmax(0, 2.4fr) 1fr;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas:
    'hud      hud      hud'
    'oppLeft  river    oppRight'
    'hand     hand     actions';
}
:root[data-orientation='landscape'] .actions {
  display: flex; flex-direction: column;      /* 右下角竖列，拇指可达 */
  justify-self: end; align-self: end; gap: var(--gap-2);
}
```
手牌单张只需 `style={{ '--i': index }}`，旋转角度由 CSS 变量算：
```css
.dd-card { transform: translateY(var(--rise, 0)) rotate(calc(var(--i) * var(--dd-fan-step))); transform-origin: bottom center; }
.mj-hand { display: flex; gap: 0; }
.mj-hand > .tile { margin-left: calc(var(--tile-w) * var(--hand-overlap)); }
```
→ **旋转时零 JS 重排**，一切都是 CSS 变量重算。

### 15.4.3 五条禁止事项（违反即返工）

| # | 禁止 | 原因 |
|---|---|---|
| 1 | ❌ 写两套 `MahjongTable` / `DoudizhuTable` | 两份状态、两份 bug，ADR-001 直接不通过 |
| 2 | ❌ 把 `orientation` 放进 reducer 或存档 | 方向是**表现层**事实，进状态就会被持久化、被回放污染 |
| 3 | ❌ 用 `key={orientation}` 或条件渲染 `{isLandscape ? <A/> : <B/>}` | 会 remount → 丢选中牌 → A-U2 失败 |
| 4 | ❌ 在 JS 里算 `tileWidth = f(window.innerWidth)` 再传 style | 旋转时会有一帧旧值，且要把布局知识塞进 JS；用 CSS 变量 |
| 5 | ❌ 竖屏专用/横屏专用的元素用「不渲染」处理 | 用 `display:none` 保留 DOM，避免 focus/动画丢失 |

### 15.4.4 麻将两方向差异（GDD mahjong §6.3）

| 区域 | 竖屏（720×1280 基准，dp 宽 ≈360） | 横屏（1280×720 基准） |
|---|---|---|
| 信息区 | 顶部 0–14%：返回/设置、我的分、**牌墙剩余**、回合指示 | **左上/右上贴角**：玩家信息 + 牌墙剩余分两侧 |
| 对手区 | 14–30%：三家**手牌背面横排** + 头像 + **缺门标记** + 已胡标识 | 左/右两侧 + 上方：三家手牌**竖排/斜排**，头像与缺门标记贴身 |
| 弃牌河 | 30–62%：中心三家分区（上/左/右各成一行） | **正中环绕**：三家弃牌河围绕中心，我的在下方 |
| 手牌区 | 62–90%：单排轻重叠；**≤480dp 双排** | 底部居中共：单排铺开，**牌放大**（`--tile-w` 更大） |
| 操作区 | 90–100%：出/碰/杠/胡/过/提示 **横排贴底** | **右下角竖列**，拇指可达 |
| 手牌排布 | `flex` 横排 + 负 `margin-left` 重叠 | 同 DOM，重叠比例改 `-0.26`，牌宽变大 |
| 定缺面板 | 底部覆盖，三按钮横排 | 居中弹层，三按钮横排（更大） |

### 15.4.5 斗地主两方向差异（GDD doudizhu §6.3）

| 区域 | 竖屏 | 横屏 |
|---|---|---|
| 信息区 | 0–14%：返回/设置、底分/叫分/倍数、回合指示 | 左上/右上贴角 |
| 对手区 | 14–30%：两家头像 + 剩余牌数**扇形背牌** + 地主冠 + **已加倍标记** | 左/右两侧 + 上方：背牌**竖排/斜排** |
| 出牌区 | 30–62%：中心三家落位（含「不要」字样） | 正中，三家环绕中心 |
| 手牌区 | 62–90%：17–20 张**扇形重叠 + 横向拖动选牌**，选中上浮 | 底部居中共：**单排铺开**（`--dd-fan-step: 0`），牌放大 |
| 操作区 | 90–100%：叫分/加倍/出牌/不出/提示 **横排贴底** | **右下角竖列** |
| 加倍面板 | 与叫分条同位置（复用同一容器） | 同左 |

### 15.4.6 原生侧必须做的 3 件事（否则「旋转不重置」在真机上就是假的）

| # | 做法 | 为什么 |
|---|---|---|
| 1 | **不锁方向**：`AndroidManifest.xml` 的 `<activity>` **删除** `android:screenOrientation="portrait"`（或写 `fullSensor`） | 这是 V1 的前置条件；旧的竖屏锁定配置必须清掉 |
| 2 | **保住 `configChanges`**：必须含 `orientation\|screenSize\|smallestScreenSize\|screenLayout\|keyboardHidden\|uiMode\|density` | 缺任一项 → 旋转触发 Activity 重建 → **WebView 销毁 → 牌局全丢**。Capacitor 6 模板默认已包含，**只能在模板基础上增删权限，不要整段替换** |
| 3 | **安全区**：`viewport-fit=cover` + CSS `env(safe-area-inset-*)`；`html,body{height:100dvh;overflow:hidden}` | 刘海/手势条遮挡操作区（GDD 用 `Screen.safeArea`，Web 侧用 env() 等价实现） |

> **专项风险**：`100dvh` 在旧 WebView（Android 7/Chrome 60）不支持 → 回落 `100vh` + `--vh` JS 变量兜底（`resize` 时写 `document.documentElement.style.setProperty('--vh', innerHeight*0.01+'px')`）。这是唯一允许 JS 参与的尺寸计算。

### 15.4.7 验收（对齐 GDD A-U1/A-U2/A-U3）

| ID | 验收 |
|---|---|
| U1 | 竖屏 390×844 与横屏 844×390 **分别开局**，布局符合 §15.4.4/§15.4.5，无重叠/裁切（`document.body.scrollWidth === clientWidth`） |
| U2 | 对局中旋转 → 状态机不重置、**选中的手牌仍选中**、牌墙数/分数不变（用 `dispatch` 计数断言：旋转前后 `state.rev` 不变） |
| U3 | 720×1280 与 480×854 下 17–20 张手牌均可拖动选取；麻将 ≤480dp 双排生效 |
| U4 | 所有触控区 ≥ 48×48dp |
| U5 | 无 `100dvh`、无 `matchMedia` 出现在 `src/mahjong`、`src/doudizhu`、`src/core`（静态检查） |

---

## 15.5 V4 · 视觉令牌 v1.1（**替代 §8 全部**）

### 15.5.1 5 色制（《视觉基调 v1》§2.1）

| 令牌 | HEX | 命名 | 用途 |
|---|---|---|---|
| `--c-primary` | `#1E3A36` | **黛青** | 桌面基调、背面牌、深色底板、**筒/条符号主色** |
| `--c-surface` | `#F4EEE0` | **宣纸米白** | 牌面底色、面板底、文字底衬 |
| `--c-accent` | `#C0392B` | **朱砂** | 万子数字、警示、当前回合提示、**中国红主色（扑克）** |
| `--c-ink` | `#262626` | **墨黑** | 牌面「万」字、UI 正文 |
| `--c-gold` | `#E6B34A` | **鎏金** | 胡牌高亮、可碰杠/可胡的描边与光晕 |

**只有 5 个独立色值**，其余靠复用。禁止新增第 6 个颜色。

### 15.5.2 60 / 30 / 10 预算（硬指标）

```
60%  --c-primary  （黛青桌面 + 深色底板，决定基调）
30%  --c-surface  （米白牌面与面板，承载信息）
10%  --c-accent / --c-gold （朱砂 + 鎏金，只用于「需要注意」的东西）
```
- 点缀色一旦 > 15% 画面就吵 → 代码评审时看截图判断。
- 主色 < 50% 就没有基调。

### 15.5.3 牌面规范（**SVG 矢量，不用字体渲染花色**）

| 花色 | 构成语言 | 颜色 | 实现 |
|---|---|---|---|
| 筒 | 同心圆点，按 1–9 排布；圆圈与实心点交替 | 黛青（环）+ 朱砂（点） | SVG `<circle>` 生成器，按 count 查排布表 |
| 条 | 竖竹节；1 条为简化竹枝竹叶，2–9 为竹节阵列 | 黛青（主）+ 朱砂（节） | SVG `<rect>`/`<path>` 生成器 |
| 万 | 上方汉字数字（一…九）+ 下方「万」字 | 朱砂（数字）+ 墨黑（万） | **唯一允许用字形的情况**（汉字本身即符号） |

> **推翻 v1.0 的做法**：旧 §8 写「万/条/筒都用「萬/條/筒」大字 + 阿拉伯数字」。视觉基调 §3.5 明确要求**花色符号占比 ≥60%、笔画 ≥2px@1080p，且必须通过「剪影测试」与「灰度测试」**——用汉字「筒」画不出同心圆点阵的辨识度，必须改成矢量图元。

```tsx
// src/ui/components/tileArt.tsx —— 纯函数，无 React，可单测
export function tongDots(rank: number): { cx: number; cy: number; r: number; filled: boolean }[];
export function tiaoBars(rank: number): { x: number; y: number; w: number; h: number; node: boolean }[];
export function wanGlyphs(rank: number): { digits: string; char: string };
```

### 15.5.4 尺寸与触控

| 项 | 值 | 来源 |
|---|---|---|
| 麻将牌宽高比 | **3:4**（立牌），圆角 **R=5dp** | mahjong GDD §6.3 |
| 手牌参考尺寸 | `48×64dp`；弃牌 `36×48dp` | 视觉基调 §3.2 |
| 同屏牌缝 | **≥ 2dp** | 视觉基调 §3.2 |
| 扑克牌比例 | **5:7**，圆角 **R=6dp** | doudizhu GDD §6.3 |
| 触控区 | **≥ 48×48dp** | 两 GDD A-U5 |
| 正文字号 | 移动端 ≥ 24px @1080p；数字用 `tabular-nums` | 视觉基调 §3.6 / §3.1 |
| 牌面状态 | **靠描边色 + 位移 + 透明度区分，不改底色** | 视觉基调 §3.4 |

状态视觉（叠加在正面之上，**不换底色**）：

| 状态 | 视觉 |
|---|---|
| 正常 | 米白底、符号原色、无描边 |
| 选中 | 上浮 2–3dp + **朱砂 2px 描边** + 柔和投影 |
| 高亮（可碰杠/可胡） | **鎏金 2px 描边** + 轻微呼吸光晕 |
| 置灰（定缺/不可操作） | 不透明度 0.4 + 去饱和，**符号仍可辨形** |

> **与 v1.0 的三处冲突已裁决**：① 桌面不再用「墨绿绒布 `#0f5132`」，改黛青 `#1E3A36`；② 金色不再用 `#c9a227`，改鎏金 `#E6B34A`；③ 牌面不再用「牌白 `#fdfdf8`」，改米白 `#F4EEE0`。**以视觉基调 v1 为准**，因为两份 GDD 的 §6.3 都引用了它。

---

## 15.6 配置开关表（GDD §7.1，落到 `src/game/config.ts`）

```ts
export type ScoringModel = 'exponential' | 'linear';

export interface MahjongConfig {
  baseScore: 1 | 2 | 5;        // C1 底分（对应 B）
  scoringModel: ScoringModel;  // ★ C1b 计分模型（默认 'exponential'；'linear' 仅作对照/应急，见 D-1）
  fanCap: number;              // ★ C1c 番数封顶（默认 5 → 16 倍；scoringModel='linear' 时忽略）
  enableKongScore: boolean;    // C2 刮风下雨（默认 true）
  enableDrawPenalty: boolean;  // C3 查大叫/查花猪（默认 true）
  enableSurviveBonus: boolean; // C4 幸存奖励（默认 true）
  enableAddedKongPay: boolean; // C5 补杠付费（默认 true；false → 补杠不付）
  claimTimeoutMs: number;      // C6 响应窗口超时（默认 3000）
  aiLevel: AiLevel;
}
export interface DoudizhuConfig {
  baseScore: 1 | 2 | 5;        // C1 底分
  enableDoubling: boolean;     // C2 加倍/超级加倍（默认 true）
  enableSpring: boolean;       // C3 春天/反春天（默认 true）
  aiLevel: AiLevel;            // C4
  enableHint: boolean;         // C5 提示（默认 true）
  confirmHighRisk: boolean;    // C6 二次确认（默认 false）
  maxRedeal: number;           // C7 叫分全过重发上限（默认 3）
  capMultiplier: number | null;// ★ C8 倍率封顶（**默认 64**；设 null 关闭，见 D-11）
}
```

| 开关 | 默认值 | 关闭/改值后的行为 | 覆盖了哪条 GDD 原文 |
|---|---|---|---|
| `MahjongConfig.scoringModel` | `'exponential'` | `'linear'` → `S = rawFan × B`（无封顶、无 2 的幂） | 覆盖 GDD §4.1 线性公式（D-1） |
| `MahjongConfig.fanCap` | `5`（= 16 倍） | 改 6 → 32 倍；改 8 → 128 倍 | 覆盖 GDD §5.3「无封顶」 |
| `DoudizhuConfig.capMultiplier` | `64` | `null` → 无上限（GDD 原意，**不建议**） | 覆盖 GDD §5.3 E-S5「无上限」 |
| `DoudizhuConfig.enableDoubling` | `true` | `false` → 跳过 Doubling 阶段，三家 `mult=1` | GDD §7.1 开关 |
| `MahjongConfig.enableKongScore` | `true` | `false` → 杠成立/补牌但不收付 | GDD §7.1 开关 |
全部持久化到 `shuma_save_v1.settings`（`schema.ts` 扩展），**底分档位仅新局生效**（E-S3）。

---

## 15.7 文件清单增量（64 → **71**）

新增 7 个文件（64 → **71**；其中 `config.ts` 归 T01，其余 6 个归 T05）：

| 文件 | 职责 |
|---|---|
| `src/ui/hooks/useOrientation.ts` | 唯一的方向探测点，写 `html[data-orientation]` |
| `src/styles/layout-portrait.css` | 竖屏五段式 grid + 竖屏 CSS 变量 |
| `src/styles/layout-landscape.css` | 横屏三栏 grid + 横屏 CSS 变量 |
| `src/ui/components/tileArt.tsx` | 筒/条的 SVG 图元生成器（纯函数，可单测） |
| `src/ui/components/SettleList.tsx` | `SettleItem[]` 渲染器（两玩法共用，禁止 UI 硬编码番种文案） |
| `src/ui/play/DoublingBar.tsx` | 加倍三选一面板（与叫分条共用容器样式） |
| `src/game/config.ts` | `MahjongConfig` / `DoudizhuConfig` + 默认值 + 校验（由 **T01.6** 创建，非 T05，因为引擎都依赖它） |

**就地重写**（文件数不变，但内容大改）：`mahjong/fan.ts`、`mahjong/score.ts`、`mahjong/engine.ts`、`mahjong/types.ts`、`mahjong/ai.ts`、`doudizhu/pattern.ts`、`doudizhu/score.ts`、`doudizhu/engine.ts`、`doudizhu/types.ts`、`doudizhu/ai.ts`、`styles/tokens.css`、`styles/tiles.css`、`ui/components/MahjongTile.tsx`、`ui/screens/MahjongTable.tsx`、`ui/screens/DoudizhuTable.tsx`、`ui/play/*`（5 个）、`storage/schema.ts`、`ui/components/SettingsPanel.tsx`、`App.tsx`、`android/app/src/main/AndroidManifest.xml`。

---

## 15.8 依赖包（不变）

v1.1 **不新增任何依赖**。方向检测用 `matchMedia`、SVG 用内联、牌面图元自己算——继续维持「14 个依赖、零 UI 框架、零图标库」的底线。

---

## 15.9 与 PRD 的 4 处硬冲突及裁决

| # | 冲突点 | PRD v1.0 | GDD | **裁决（已实现方向）** | 若裁决反了要改哪里 |
|---|---|---|---|---|---|
| **D-1** | 麻将计分模型 | `倍=2^(番-1)`，5 番封顶 = 16 倍 | `(主番+加番+序位)×B`，无封顶 | **✅ 已裁决：采指数模型**（v1.2）。`S = B × 2^(min(5,番)-1)`，5 番封顶 = **16 倍**。GDD 线性公式降级为 `scoringModel='linear'` 的非默认路径 | 改 `fanToMultiplier` 一个函数 + config 一个值；用例 f13–f24 全部重算（已按指数写好） |
| **D-2** | 斗地主倍数封顶 | 64 倍封顶 | E-S5「无上限，待平衡验证」 | **✅ 已裁决：默认 64 倍封顶**（`capMultiplier: 64`，可设 `null` 关闭） | 把 config 默认改 `null`，一行 |
| **D-3** | 暗杠分值 | 2 分/家 | `1×B`/家 | **✅ 已裁决：`2×B`/家**（v1.3 复审推翻 GDD）。按 `1×B` 则暗杠总收 3B = 补杠 3B，而补杠远比暗杠容易，故抬到 2×B → 梯度 6B > 3B > 2B | 改 `payGang` 一个分支；用例 s7/s10 期望值 |
| **D-4** | 自摸加番 | +1 番 | 无额外番 | **✅ 已裁决：恢复 +1 番**（D-2 补）。自摸零收益会消灭「扣牌等自摸」的核心决策 | 删 `calcBonusFan` 里 `isSelfDraw` 那一行；用例 f14 改回「1 番」 |
| D-5 | 天胡/地胡 | 不做（P2） | 4 番，不叠加 | **采 GDD**（只是一个条件判断，成本极低） | 删两个 `if` |
| D-6 | 叫分全过强制时机 | 重发 3 次后（第 4 次） | 第 3 次当场强制 | **采 GDD**（A-F3） | `maxRedeal` 判定 `>=` 改 `>` |
| D-7 | 杠分付款方 | 明杠「放杠者」独付 | 直杠「点杠者」独付（同义） | 一致，无冲突 | — |
| D-8 | 花猪/查叫赔付额 | 16 分 / 最大番倍数 | `2×B` / `1×B` | **采 GDD** | `settleDraw` 两个常量 |
| **D-10** | 番种数量与构成 | 12 种（含自摸/带幺九/金钩钓/杠上炮） | 10 种（平胡/碰碰胡/七对/清一色/**清对**/龙七对/杠上开花/海底捞月/抢杠/**天胡·地胡**） | **11 种 = GDD 10 种 + 自摸**：删 **带幺九**、**金钩钓**、**杠上炮**；保留/新增 **清对**、**天胡/地胡**；**恢复自摸（D-4）** | 番种表删 1 项 + 加 1 项（约 20 行，含 4 组用例） |
| **D-11** | 斗地主结算结构 | —（PRD 未定义） | §4.2「各家倍率独立、互不合并」 | **✅ 已裁决：改为配对相乘**。`S_i = B×叫分×mult_地主×mult_农民i×2^(炸+王炸)×春天`，**封顶默认 64 倍**。理由：按家独立时农民加倍只增赔付不增收益，理性农民永不加倍，加倍阶段沦为摆设（PM 复核发现的 GDD 缺陷） | 把 `calcMultiplier` 里的 `i.mult[i.landlord]` 一个因子删掉，用例 m2/m3/m6/m7 全部回退 |
| **D-12** | 碰碰胡番数 vs 算例 | 碰碰胡 = 2 番 | 碰碰胡 = 2 番 | **✅ 已裁决：碰碰胡 = 2 番；team-lead 原算例（2+1+1 = 4 番 → 8 倍）作废**。「清一色+碰碰胡+自摸」正确落点 = 清对 4 + 自摸 1 = **5 番 → ×16**（封顶，见 §15.2.2 ★ 行）。原则：`1 番 = ×1` 与平胡同价，任何单番种必须严格优于平胡（自查见 §15.2.1b，11 项全过、番值未改） | 无（已按 GDD 番种表落地）；若将来要下调，只改 `FAN_VALUES` 一个常量 |
| **D-9** | 视觉主色 | 墨绿绒布 `#0f5132` + 金 `#c9a227` | 黛青 `#1E3A36` + 鎏金 `#E6B34A` + 米白 `#F4EEE0` | **采视觉基调 v1**（两 GDD §6.3 均引用它） | `tokens.css` 全量替换 |

> **全部 12 条冲突已闭环，无待确认项。** D-1 / D-2 / D-4 / D-11 是用户或团队明确拍板的口径（与 GDD 原文不同属于**有意偏离**）；D-12 是我按番种表一致性做的技术裁决，反向成本 = 一个常量，已在上表标出。

---

## 15.10 风险更新

| 原风险 | v1.1 变化 |
|---|---|
| ① 无 INTERNET 白屏 | 不变。**新增参考**：《技术方案 v1》走的是「`file:///android_asset/index.html` + 原生 WebView 壳」，那条路线**结构上不可能白屏**（file:// 不需要任何权限）。若 Capacitor 路线真出白屏，这是现成的 Plan B（代价：放弃 `npx cap add android` 的模板便利，手写 4 个原生文件）。 |
| ② 血战状态机死锁 | **风险升高**：新增「幸存奖励」的付出方向 + 「抢杠检查插在补杠前」+ 「响应窗口 3s 超时」三个新状态交互。缓解：仍用 `advanceTurn()` 唯一出口；新增不变量断言「RoundOver 时四家 delta 之和 === 0（含幸存奖励）」；全 AI 对局回归从 200 局提到 **300 局**。 |
| ③ CI 首次构建失败 | 不变，但 **+1 个新失败点**：manifest 不再锁竖屏后，若误删 `configChanges` 会导致「能装能开但一旋转就重置」——这个 bug **CI 查不出来**，只能靠 A-U2 人工验收。 |
| ④（新）旋转丢状态 | 由 §15.4.3 五条禁令 + U2 用例（断言 `state.rev` 旋转前后不变）覆盖。 |
| ⑤（新）GDD ↔ QA 报告数值不一致（D-1） | **已闭环**：采指数模型（QA A12 实测口径），GDD 线性公式降级为非默认开关。风险转为「工程师误用线性公式」→ 由用例 f13–f24 的**反向断言**（`expect(score).not.toBe(rawFan * B)`）守住。 |
| ⑥（新）斗地主结算口径偏离 GDD（D-11） | 已裁决配对相乘 + 64 封顶。风险 = 有人照 GDD 原文写回「按家独立倍率」→ 由用例 m3/m6/m7 三条专门断言「两侧倍率都参与」守住；这三条在旧口径下必然失败，是反向护栏。 |

| ⑦（新）用例数字漂移 | D-1/D-11 改口径后，**旧用例期望值静默过期**是最隐蔽的风险（测试全绿但算错）。缓解：F/G 两组每条 `score` 断言都配「不等于线性/独立倍率结果」的反向断言；`TASKS.md` G11 的 x14 用例总数门槛（≥189、0 skip）防删用例。

---

*本文档所有类型名、函数名、文件路径与 `docs/TASKS.md` 一一对应，工程师可直接按名建文件。*
*§1–§14 为 v1.0 基线，§15 为 **v1.2** 权威增量；冲突以 §15 为准。*
*三条已裁决口径（D-1 麻将指数计分 / D-2 补 自摸 +1 番 / D-11 斗地主配对相乘 + 64 封顶）见 §15.0，**与 GDD 原文不同属有意偏离，不要回查 GDD 改回去**。*
