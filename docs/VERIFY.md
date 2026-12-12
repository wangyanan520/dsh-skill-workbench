# dsh-skill-workbench「技能管理」· 交付前最终核对（Lead）

- 日期：2026-11-21（0.4.0 真机验证；下方「一～七」为 2026-11-12 的 0.3.0 历史记录）
- 插件目录：`<path-to-this-repo>`
- 包名：`dsh-skill-workbench@0.4.0`（npm 发布版，非 link）
- 安装位置：desktop profile（`<USER_HOME>/.dsh/profiles/desktop`，依赖 `dsh-skill-workbench: 0.4.0`）
- 运行中 App：桌面端已在 2026-11-21 14:45 重启，当前宿主 62686 加载 0.4.0（`/health` → `{"ok":true,"version":"0.4.0"}`），61062 已关闭。重启前的临时验证实例 51825（desktop profile 副本）已停止并删除，联调随后在 62686 真实宿主复跑全绿。
- 历史包名：`dsh-skill-i18n`（v0.2.0，目录 `<WORKSPACE>\dsh-skill-i18n` 仅作归档，已从 profile 移除、不再加载）

## 0.4.0 验证结果（2026-11-21）

环境：`main` @ `35ea08f`（0.4.0 发布提交），Node v24.4.0，macOS；npm 上 `dsh-skill-workbench@0.4.0`（2026-11-21T06:14:32Z 发布，latest）。

安装（真实宿主 profile）：

```bash
cd ~/.dsh/profiles/desktop
dsh plugin --profile desktop add dsh-skill-workbench@0.4.0 --config.minimum-release-age=0
# pnpm 输出：- dsh-skill-workbench 0.3.4 + dsh-skill-workbench 0.4.0
```

- 安装前备份：`package.json.bak-20261121-142428`、`pnpm-lock.yaml.bak-20261121-142428`；用户数据备份 `~/.dsh/dsh-skill-workbench.bak-20261121-142533`。
- 安装后桌面端宿主 61062 仍运行 0.3.4（运行中进程持有旧模块），0.4.0 需等桌面端重启才加载。`dshmarket` 的市场更新会把刚发布的 0.4.0 按 release-age 策略 held，且 `/dsh-market/toggle` 对 carrier 插件要求重启，均不能绕过。**2026-11-21 14:45 桌面端已重启：62686 的 `/health` 返回 0.4.0，61062 关闭。**
- 为不中断会话，重启前先在 51825 用 desktop profile 的副本（`desktop-verify`）做完首轮联调：`cp -cR desktop desktop-verify`，`dsh --profile desktop-verify --no-open --port 51825 --host 127.0.0.1`，`/health` → 0.4.0；验证后实例停止、副本删除。桌面端重启后又在 62686 真实宿主复跑同一套测试，结果一致。

离线门禁（全绿）：

```bash
node --check client.js                 # OK
node --check host/routes.js            # OK
npm run selftest                       # client 32 组；host 68 checks / 0 failed；validate 98 条 0 错误
npm run test:page                      # PAGE REGRESSION ALL GREEN + WRITE PATH HARNESS ALL GREEN
npm run check:contrast                 # 对比度审计通过（亮/暗各 11 项）
npm run audit:zh:ci                    # 内置包 98 条，P1 0 / P2 0
git diff --check                       # 0
```

真实宿主联调（真实桌面宿主 62686，`DSH_PLUGIN_ORIGIN=http://127.0.0.1:62686`，全绿）：

```bash
node test/render-page-test.mjs         # RENDER TEST ALL GREEN（22 项）
node test/run-live.mjs                 # LIVE TESTS ALL GREEN
#   render-page-test 22 项、menu-live-test 17 项、test-extra 15 项
```

真实环境数据：`/list` 202 条技能，coverage `{"total":202,"translated":76,"draft":0,"stale":0,"untranslated":126}`；分类名来自用户级 index（research=「检索与调研」，与内置包旧名「信息数据与可视化」不同）。

- `render-page-test.mjs`：真实 React 渲染管理页，断言「共 202 条」、中文分组头（飞书协作/项目与需求）、未翻译分组、217 行卡片、详情页「显示名称（中文名）」与「采用原文说明」。
- `menu-live-test.mjs`：包装官方 `/` source 后 202 行候选；76 条已翻译行 label 与 `/list` 中文名一致，126 条未翻译行回退英文 label 且 section=「未翻译」；agent-reach → label「全网调研」、section「检索与调研」；中文「调研」、拼音「qwdy」命中；onPick 仍插 `/agent-reach `；宿主诊断 decorated=true rows=202。
- `test-extra.mjs`：overlay 模式候选数=202；已翻译/未翻译 label 断言同上；项目级 store 覆盖、不串味、删除回退；测试后设置复原、agent-reach 回退「全网调研」、coverage 保持 76/126。

联调测试改造（环境耦合修复，非 0.4.0 功能缺陷）：

- 基线失败原因是断言写死发版时的 52 条全中文环境，与本机 202 条（76 翻译/126 未翻译）和用户改过的分类名不符；`render-page-test` 还因测试 sandbox 没有 `document.querySelector`，在详情页聚焦标题的 `setTimeout` 里崩溃。
- `test/render-page-test.mjs`：技能总数、已翻译分类名改从 `/list` 动态取；sandbox 的 `document` 补 `querySelector`/`getElementById` 空实现（真实宿主由 layout 服务提供）。
- `test/menu-live-test.mjs`：只对已翻译行断言中文 label，未翻译行断言英文回退 + section「未翻译」；分类名与行数从 `/list` 取，不再写死 44/52。
- `test/test-extra.mjs`：overlay 候选数与 `/list` 总数比较；label 断言同上，不再写死 52。

- 非阻塞告警：页面回归 stderr 仍有 React `Each child in a list should have a unique "key" prop`（`client.js:2298` 批量 job 面板），所有断言通过，留 0.4.1。
- 发版前仍需人工：在真机复核亮/暗主题与 `/` 菜单的视觉效果（测试已验证 202 行装饰数据，视觉走查不在代码门禁内）。

## 一、功能核对

> 本节与「二～七」为 0.3.0 时期（2026-11-12）的历史记录，其中的 52 条是当时本机技能集；0.4.0 真机数据见上节。

| 需求 | 证据 | 状态 |
| --- | --- | --- |
| `/` 菜单按中文分类显示中文名与简介 | `render-test/menu-live-test.mjs`：真实 `/list` 52 条，装饰后 52/52 行有中文 label 与中文 section；query「调研」、拼音「qwdy」均命中 agent-reach | ✅ |
| 调用 token 保持英文 | 同一测试：`onPick` 返回 `/agent-reach `；行内 name 仍为英文 | ✅ |
| 管理页可改显示名 | 真实 HTTP：`save` 改 `agent-reach`→「全网调研（测试）」后 `/list` 立即生效；`delete` 后回退内置名，无脏数据 | ✅ |
| 管理页可编辑简介 / 分类 / 覆盖率 | 真实 React 渲染测试：详情页有「显示名称（中文名）」「采用原文简介」、分类下拉；顶部有中文覆盖率卡片 | ✅ |
| 初始中文显示包 | `translations/zh-CN.builtin.json` v1.1.0：53 条（45 用户技能 + 8 内置），校验器 0 缺失/0 多余/0 错误 | ✅ |
| 不做强制翻译 | 批量翻译页签已移除；AI 重译仅详情页可选按钮；默认使用内置显示包 | ✅ |
| 侧栏页面可见名 | 渲染测试：`sidebar.panellist` 注册 label = 「技能管理」 | ✅ |
| 列表可读性 | 卡片列表（15px 中文名 + 两行简介 + 分类分组头 + 分类筛选下拉） | ✅ |

## 二、测试与校验（全部通过）

- `node --check index.js / client.js / host/routes.js`
- `node host/selftest.mjs` → ALL GREEN（36 checks，expectedSkills 44）
- `node client.selftest.mjs` → 32 项断言组全绿
- `node translations/validate.mjs` → 53/45 覆盖，0 缺失，0 多余，0 错误
- `npm run audit:zh` → 中文层质量审计（2026-11-15 入库）：对照磁盘 `SKILL.md` 原文核对中文名、摘要、分类、拼音与专有名词保留；本机当前 51 技能、P1 0 条、P2 13 条（全部是 `url/token`、交叉技能名这类技术标识符未进摘要，属可接受）。有 P1 时脚本 exit 1，`--strict` 把 P2 也算失败
- `npm run check:contrast` → 主题配色对比度核算（2026-11-15 入库）：从 `client.js` 抽出亮/暗两套 `--skw-*` 调色板，按 WCAG 2.1 计算最差组合；本机 20 项全过（正文最差 5.08:1、非文本最差 3.25:1）。**注意这是离线核算**：宿主背景色用 `--bg-light=#ffffff` / `--bg-dark=#16181d` 假定，拿到真实宿主后应把实测背景色传进来再跑一次
- `npm run test:page` → `PAGE REGRESSION ALL GREEN` + `WRITE PATH HARNESS ALL GREEN`（2026-11-15 入库，2026-11-16 改为离线可复现并进门禁，2026-11-21 补写路径）。`/list` 载荷由 `test/fixture.mjs` 在临时目录里造（6 条技能：1 条内置包命中、3 条用户层中文、1 条无中文、1 条项目层；含 1 条 `draft` 与 1 条过期），扫描走真实 `host/scan.js`。
  - 页面回归覆盖：列表渲染、中文名与英文 token 共存、覆盖率卡与来源四桶、拼音搜索（`feishu` → 3 条、`dwbg` → 多维表格）、清空恢复、详情页中文编辑区、`layers` 透传（「清除中文覆盖」可见）、草稿救援全流程（镜像/恢复/丢弃）、非法 `filter` 退回 `all`。
  - 写路径用真实 `makeRoutes` + loopback fake req/res + 同一临时夹具，四类中文业务断言：
    - A 保存：只改显式字段，其他 `zh` 字段不变；条目有 `bound`/`hash`/`updatedAt`；`/list` 的 `layers` 与安装源不丢；空内容返回 400 且不写盘。
    - B 审核：只落 `review`，不改内容/`origin`/`bound`/`hash`；`coverage.draft` 减少、`translated` 不变。
    - C 脏检查：返回、切分区、关闭/刷新、popstate、未知 hash 都被确认拦住；确认框不可用时 fail-closed；草稿镜像可恢复。
    - D URL hash：搜索/分类/状态筛选/详情/设置页与 hash 同步；刷新与前进后退恢复；非法 `filter` 退 `all`；`sessionStorage['skw:route']` 只作兜底；从详情后退焦点回原行。
  - 失败排查：先看 `FAIL <中文断言>` 行；页面回归失败先查 `test/page-regression-test.mjs` 的 sandbox 是否缺浏览器全局（`URLSearchParams`、全局 `history`、`confirm`）；写路径失败先查 `test/host-harness.mjs` 的 fake req/res 与 `test/fixture.mjs` 的临时目录，不要跳过断言。
  - 现跑在 `pre-commit` 与 CI 里。**不覆盖**真实 DSH 外壳、宿主弹层与桌面端更新；真实宿主联调用 `test/render-page-test.mjs`。
  - 单独跑写路径：`node test/write-path-test.mjs`；只跑页面回归：`node test/page-regression-test.mjs`。
- `render-test/render-page-test.mjs` → RENDER TEST ALL GREEN（52 卡片、分组头、分类筛选、详情编辑、采用原文简介；**需要运行中的宿主**）
- `render-test/menu-live-test.mjs` → MENU LIVE TEST ALL GREEN（真实数据 52/52 中文）
- `render-test/test-extra.mjs` → EXTRA TEST ALL GREEN：
  - overlay 兼容模式（`settings.mode='overlay'`）自注册「技能」分组，52 行中文候选，`onPick` 仍插入英文 token；
  - 项目级 store（`<project>/.dsh/skill-cn/zh-index.json`）读取覆盖生效、不串味，删除后回退；
  - 测试后已复原 settings.mode=decorate，agent-reach 回退内置「全网调研」，无残留。

## 可读性修复（用户反馈"文字灰色看不清"后）

- 页面文字不再写死 `--dsh-text-secondary/#9aa0a6`，改为 `color: inherit`（继承宿主主题正文色）+ opacity 表达层级，避免浅色主题下灰字对比度不足。
- 字号整体放大：页面正文 13→14px、卡片中文名 15→16px、中文简介 12→13px（行高 1.6）、分组头 12→13px、表单标签 12→13px、徽章 11→12px；输入框/按钮同步放大。
- 状态徽章文字改为继承主题色，仅用边框颜色区分状态；`/name` 与简介透明度分别 0.78/0.88。
- 已通过 `node --check`、client.selftest（32 组）、render-page-test（含 52 卡片/分组头/分类筛选）；unlag 热重载 op7，i18n rev `479aaf94f513`，bundle 101769B 已含修复。

## 三、运行态证据（当前进程）

- `GET /api/dsh-skill-workbench/health` → 200 `{"ok":true,"version":"0.1.0"}`
- `GET /api/dsh-skill-workbench/list?cwd=<WORKSPACE>` → 200，coverage：`total=52 translated=52 untranslated=0`
- `GET /api/dsh-skill-workbench/status` → `diagnostics.lastClientDecorate = {"decorated":true,"rows":52,"error":null}`
- 最新客户端 bundle rev：`d0747791be82`（bundle 内含「全部分类」「技能管理」，语法校验通过）

## 四、剩余动作（仅差用户）

页面重建只能由页面自身发起：点右上角刷新按钮或 `Ctrl+R`（或重启 App）。刷新后确认：
1. 侧栏入口显示「技能管理」；
2. `/` 菜单为 7 个中文分类、52 条全中文；
3. 管理页卡片列表 + 分类分组头 + 分类筛选下拉。

## 五、回滚

1. 停用：在 DSH 插件列表关闭 `dsh-skill-workbench`（或 profile `cordis.patch.yml` 对应行 `disabled: true`）；
2. 卸载：`dsh plugin --profile desktop remove dsh-skill-workbench`，并从 profile `package.json` 的 `dsh.profile.bundles` 删掉该行；
3. 备份：`<WORKSPACE>\_dsh_design\backup\`（profile package.json / cordis.patch.yml 原始版本）；
4. 插件不改任何 SKILL.md、不写技能目录，删除插件即完全回退。

## 六、迁移记录（dsh-skill-i18n → dsh-skill-workbench，2026-11-12）

1. 新目录 `<WORKSPACE>\dsh-skill-workbench` 建立，代码/文案/文档全库改名为 `dsh-skill-workbench`（包名、插件 id、HTTP 基路径 `/api/dsh-skill-workbench/`、存储目录 `$DSH_HOME/dsh-skill-workbench/`、面板 id、`localStorage` 键均一致）。
2. 用户数据迁移：`<USER_HOME>\.dsh\dsh-skill-i18n\index.json` 复制到 `<USER_HOME>\.dsh\dsh-skill-workbench\index.json`（当时 entries 为空、settings 已保留）。
3. profile 迁移：`dsh plugin --profile desktop add link:<WORKSPACE>\dsh-skill-workbench` → 自动追加依赖与 bundles；`dsh plugin --profile desktop remove dsh-skill-i18n` → 自动移除依赖与旧 bundle 行；手工删除残留符号链接 `profiles\desktop\node_modules\dsh-skill-i18n`。
4. 热重载：`POST /dsh-unlag/reload?requestId=lead-workbench-migrate` → `{"status":"done","completion":"full","operationId":1}`；`/dsh-unlag/graph` 中 entry `id=dsh-skill-workbench`、`rev=19db4fbbfa8d`。
5. 迁移后实测：
   - `GET /api/dsh-skill-workbench/health` → 200 `{"ok":true,"version":"0.3.0"}`；
   - `GET /api/dsh-skill-workbench/status` → 200，userPath 指向新目录，builtinVersion `1.1.0`；
   - `GET /api/dsh-skill-workbench/list?cwd=<WORKSPACE>` → 200，coverage `{"total":52,"translated":52,"draft":0,"stale":0,"untranslated":0}`，7 个分类；
   - 旧路径 `/api/dsh-skill-i18n/health` → 401（未注册，符合预期）；
   - `node test/run-live.mjs`（origin=51825）→ **LIVE TESTS ALL GREEN**：render-page-test 20 项、menu-live-test 16 项、test-extra 14 项全部通过。
6. 仍需用户执行一次页面刷新（Ctrl+R 或右上角刷新按钮）以载入新客户端 bundle（运行中页面仍持有旧 bundle；旧页面调用旧 API 会 401）。刷新后确认：侧栏「技能管理」、页面字号/对比度、`/` 菜单中文分类。

## 七、目录迁移记录（2026-11-12，搬迁到独立开发目录）

1. 插件目录从 `<WORKSPACE>\dsh-skill-workbench` 整体移动到 `<path-to-this-repo>`。
2. profile 迁移：`dsh plugin --profile desktop remove dsh-skill-workbench`（清依赖与旧 bundle 行）→ `add link:<path-to-this-repo>`（自动追加依赖与新 bundle 行），`node_modules\dsh-skill-workbench` 链接目标已变为 `..\..\..\..\..\开发\dev\dsh-skill-workbench` 且可解析。
3. 文档中的安装/开发路径同步更新（README、DESIGN、VERIFY）；代码内无绝对路径（测试用 `import.meta.url` 相对定位，仅测试夹具 `cwd` 仍用 `<WORKSPACE>`）。
4. 迁移后需热重载一次（`POST /dsh-unlag/reload`）让宿主按新路径加载；页面刷新后生效。
