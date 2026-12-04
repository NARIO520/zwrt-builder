# 蜀麻牌局（shuma-cards）

单机双玩法棋牌：**四川麻将（血战到底）** + **斗地主**。
H5 内核（纯函数 reducer）+ Capacitor 6 安卓壳 + GitHub Actions 产出 APK。

- 技术栈：Vite 5.4 + TypeScript 5.6（strict）+ React 18.3 + 手写 CSS（**零 UI 框架 / 零图标库 / 零网络字体 / 零外链**）
- 测试：Vitest 2.1（默认 `environment: node`，组件用例单独声明 jsdom）
- 规则规格：`docs/ARCHITECTURE.md` §15（v1.1 权威）+ `docs/TASKS.md`

## 1. 本地开发

```bash
npm ci          # 首次；锁定 package-lock.json
npm run dev     # http://localhost:5173
```

其他脚本：

```bash
npm run typecheck   # tsc --noEmit（应用侧 + 配置文件侧各一遍）
npm run build       # typecheck + vite build → dist/
npm run preview     # 预览 dist/
```

## 2. 测试

```bash
npm test                    # vitest（watch）
npm test -- --run           # 跑一次就退出
npm test -- hu              # 只跑文件名含 hu 的用例
npm run test:ci             # CI 用：vitest run --reporter=basic
```

约束：`src/core`、`src/storage`、`src/mahjong`、`src/doudizhu` **零 DOM、零 React**，
可以直接在 node 环境跑；只有 `src/ui/**` 的组件用例在文件头写 `// @vitest-environment jsdom`。

## 3. 安卓工程（本地只需要生成，不需要 SDK）

> 本机**没有 JDK / Android SDK / Gradle**，因此本地**不要**执行 `./gradlew`、`gradle`、`sdkmanager`。
> `android/` 由下面的命令生成后**提交进仓库**，编译只发生在 CI。

```bash
npm run build          # 必须先有 dist/
npx cap add android    # 首次：复制模板生成 android/（不需要 SDK）
npx cap sync android   # 之后每次改了前端代码：把 dist/ 同步进 asset
```

关键配置（生成后手工维护，见 `docs/TASKS.md` T05.6）：

- `android/app/src/main/AndroidManifest.xml`：**删除 `INTERNET` 权限**，只保留 `VIBRATE`；
  `<activity>` **不写** `screenOrientation`（横竖自适应），且必须保留
  `configChanges="...orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden..."`（否则旋转丢牌局）。
- `android/variables.gradle`：`minSdkVersion=24` / `compileSdkVersion=34` / `targetSdkVersion=34`。
- `android/app/build.gradle`：`signingConfigs.release` 从环境变量 `SHUMA_KEYSTORE` 读取，缺省回退 debug 签名。
- `android/app/src/main/res/values/strings.xml`：`app_name` = 蜀麻牌局。

## 4. CI 出包（APK）

CI 是**唯一**能编译安卓的环境（`ubuntu-latest` 自带 JDK 17 + Android SDK）。

```bash
push 到 main → .github/workflows/android.yml
  1) npm ci
  2) npm run typecheck
  3) npm run test:ci
  4) npm run build
  5) npx cap sync android
  6) 权限门禁：源码 grep 无 INTERNET
  7) 生成 keystore（secrets 提供，缺省用脚本生成的临时签名）
  8) ./gradlew assembleRelease
  9) aapt2 dump permissions 校验真实 APK 无 INTERNET
 10) 上传 artifact：shuma-apk（内含 app-release.apk）
```

> 本地 `npm run cap:apk` 会失败（无 JDK）——这是**预期行为**，README 与文档均已说明。

## 5. 目录约定

```
src/
  core/        纯 TS：类型、种子 RNG、事件总线、断言（零 DOM）
  storage/     存档 schema + localStorage 读写（全仓唯一 localStorage 访问点）
  game/        玩法配置开关（MahjongConfig / DoudizhuConfig）
  styles/      tokens.css（5 色制令牌）+ global.css + 后续 tiles/table/layout-*.css
  mahjong/     麻将判定内核 + 状态机 + AI（T02/T03）
  doudizhu/    斗地主牌型 + 状态机 + AI（T04）
  ui/          组件、页面、hooks（T05，唯一接触 DOM/React 的业务层）
docs/          PRD / ARCHITECTURE / TASKS
```

## 6. 合规底线（不要破坏）

- 全仓**零外链**（无 `http(s)://` 资源）、零分析/广告 SDK。
- 牌面与图标全部 CSS/SVG 生成，**不引用任何图片或网络字体**。
- `AndroidManifest.xml` 不得出现 `android.permission.INTERNET`。
