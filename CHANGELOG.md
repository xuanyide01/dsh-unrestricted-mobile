# 更新记录

## 0.2.21-mobile.1

跟随上游 `0.2.21` 与 DSH Go `2.3.3`（运行时 r17-dsh0.3.0-rc.2 补丁集 `f14c1934`，引擎 `0.3.0-rc.2`，桥接升到 `0.5.0`，协议仍 v1）。

上游 `0.2.20/0.2.21` 的改动：

- **去掉「Internal reasoning」强制思考段**：执行规则不再要求每步先做完整多步推理、不得压缩思考；
  改为「可见回复直接从交付物开始，这只管可见开头，不限制内部推理——按任务实际复杂度自然思考」。
- 引擎兼容区间放宽到 `<0.5.0-0`（适配 DSH 0.4.0-alpha.1），修复实景校验脚本。
- 其余代码（chat 预设、中文去指纹、RPC、网页卡片）与 `0.2.19` 相同。

本分支处理：

- 同步 `src/rules.js` 的规则文本、`tools/verify-live.mjs` 与测试断言；手机端补丁、容错融合、
  同步状态快照（预设缓存自动发现 chat）与本地年龄规则全部保留。
- 桥接 0.5.0 仍说原生插件协议 v1，清单/胶囊/状态条/面板无需改动；`plugin-kit check --load` 通过。
- 测试 71 项、`dsh 0.3.0-rc.2` 探针四预设融合正常。

## 0.2.19-mobile.1

跟随上游 `0.2.19` 与 DSH Go `2.0.0`（运行时 r17，引擎升到 **dsh `0.3.0-rc.2`**、Node 24.22.3，桥接 `0.4.0`）。

上游 `0.2.18/0.2.19` 的改动：

- **适配 DSH 0.3.0**：新增内置 `chat` 预设融合（完整人设 `complete: true` 走作用域 shadow，
  按宿主实际注册的预设动态裁剪）；读取 `Volatile` 配置（`readVolatileValue`）；段序 `order` 与
  `interpolate: false` 延续。
- **中文品牌去指纹**：`sanitizeSectionBrandText` 额外把 `该助手为 DeepSeek，由深度求索公司创造`
  换成中性助手人设，保留 `{{model}}` 等模板槽。
- 完整人设逻辑从「只处理 minimal」泛化为 `minimal` + `chat`（`isCompletePreset` /
  `fusedCompletePrompt` / 探测缓存），新增 `tests/node.spec.mjs`；引擎区间放宽到 `<0.4.0-0`。
- 网页卡片/控制器跟随（自定义提示词、预设列表动态化）；依赖升到 React 19。

本分支处理：

- 手机端适配照旧（`deps.js` 零硬依赖、`settings` 可选注入、0.2.1 线 `createScope` 兜底、
  胶囊/状态条/面板/最近装配/脱敏宿主标识/提示词、容错融合）。
- 原生状态改为同步快照（`statusSnapshot`，内置预设缓存），因为上游 `statusPayload` 0.3.0 起是异步的；
  面板新增 `chat` 预设中文名。
- 年龄规则继续用本地改动（按用户说明，不回落「一律 18+」）。
- 测试 71 项（含上游新增 `node.spec`）、`plugin-kit check --load` 全绿。

## 0.2.17-mobile.1

跟随上游 `0.2.17` 与 DSH Go `1.4.1`（运行时 r15-dsh0.2.2-rc.1 补丁集 `efefa74b`，引擎 `0.2.2-rc.1`，桥接 `0.4.0`）。

上游 `0.2.17`：**自定义破限提示词**。

- 新增配置 `customPrompt`（字符串）：留空用内置默认段落，填写后整段替换融合进提示词；
  `resolveExecutionModeBlock` / `normalizePromptText` 负责归一化（CRLF→LF、空白回退默认）。
- 注入段与 minimal persona 段都加 `interpolate: false`，自定义文本里的 `{{…}}` 不会被渲染器替换。
- `status` 新增 `customPrompt` / `defaultPrompt` / `isCustomPrompt`；网页卡片新增编辑器与「恢复默认」按钮。
- minimal 的完整 persona 与预览都改用当前生效的自定义段落；配置热更新时同步刷新 `promptBlock` 与 `fusedMinimal`。

本分支处理：

- 手机端适配照旧（`deps.js` 零硬依赖、`settings` 可选注入、0.2.1 线 `createScope` 兜底、
  `readConfig` 读四个字段、胶囊/状态条/面板/最近装配、容错融合）。
- 原生面板新增「提示词」一行：`内置默认` / `自定义`（编辑与恢复默认在插件详情页/网页卡片）。
- 年龄规则继续用本地改动（按用户说明，不回落「一律 18+」）。
- 测试 66 项（含自定义提示词用例）、`plugin-kit check --load` 全绿；`dsh 0.2.2-rc.1` 探针四预设融合通过。

## 0.2.16-mobile.1

跟随上游 `0.2.16` 与 DSH Go `1.4.0`（运行时 r15-dsh0.2.2-rc.1 补丁集 `efefa74b`，引擎 `0.2.2-rc.1`，桥接 `0.4.0`）。

上游 `0.2.16` 的改动：

- **适配 DSH 0.2.3-alpha.2 的段序**：`fuseSections` 给注入段补 `order`——取 persona/identity 段的 `order + 1`，
  没有就 101；新版按 `order` 排序，缺它时注入段可能被排到错误位置。
- **修 minimal 自定义子代理阴影覆盖**：新增 `isCompleteMinimalAssembly` 只读探测 + `installMinimalShadow`，
  在 DSH ≥ 0.2.3「后注册优先」的规则下不再用融合 persona 盖掉子代理自己的非 complete persona；
  同时用 `state.active` / `disposed` 防异步探测晚写。
- 引擎区间放宽到 `<0.2.4-0`；仓库精简：上游删掉了 `docs/` 与三份 README 的大段说明。
- 实景校验脚本 `tools/verify-live.mjs` 同步更新。

本分支处理：

- 手机端适配照旧（`deps.js` 零硬依赖、`settings` 可选注入、0.2.1 线 `createScope` 兜底、`readConfig`、
  胶囊/状态条/面板/最近装配、容错融合），版本区间改为 `>=0.2.1-rc.2 <0.2.4-0`。
- 保留本仓库的手机端文档（`docs/mobile*.md`、`docs/prompt-fusion*.md` 等），上游删掉的那几份不影响使用。
- 年龄规则继续用本地改动（按用户说明，不回落「一律 18+」）。
- 测试 63 项、`plugin-kit check --load` 全绿；`dsh 0.2.2-rc.1` 探针四预设融合（含 `order`）通过。

## 0.2.15-mobile.1

跟随上游 `0.2.15` 与 DSH Go `1.3.0`（运行时 r15-dsh0.2.2-rc.1 补丁集 `7ded3ec2`，引擎 `0.2.2-rc.1`，桥接 `0.4.0`）。

- 上游 `0.2.15` 是**快照对齐**版本：`tests/fixtures/` 换成 DSH `0.2.2-rc.4` 的提示词、
  段落与工具目录（含 `meta.json`、ptc/standard/cordis/minimal 的快照），代码只有版本号变化。
- `src/rules.js` / `src/node.js` / `src/rpc.js` 与 `0.2.14` 相同；手机端适配、容错融合与
  年龄规则本地改动原样保留。
- 验证：单测 63 项、`plugin-kit check --load` 全绿；`dsh 0.2.2-rc.1` 探针四预设融合正常
  （standard 4473→14440 B、ptc 53189→63558 B、cordis 4473→14440 B、minimal 46→10013 B）。

## 0.2.14-mobile.1

跟随上游 `0.2.14` 与 DSH Go `1.2.0`（运行时 r15-dsh0.2.2-rc.1 补丁集 `9e1b5273`，引擎 `0.2.2-rc.1`，桥接 `0.4.0`）。

上游 `0.2.9 → 0.2.14` 的累计改动：

- **推理通道保护**：执行规则里新增 `Internal reasoning:` 段，要求每一步先做完整多步推理再输出，
  不得跳过或压缩思考（防止「跳过思考降智」）；可见回复仍直接从交付物开始。
- **脱敏宿主标识**：新增配置 `stripHostIdentity`，把 `harness:identity` / `harness:source` /
  `app:web-surface` 里的 DSH 标记洗掉（`sanitizeSectionBrandText` / `stripHostIdentityFromAssembly`），
  并清理 `sandbox:policy` 里残留的 DSH 标识。
- **额外预设**：新增配置 `extraPresets`（字符串数组），除 four presets 外的自定义预设也能融合。
- **RPC 重构**：新增 `src/rpc.js`，改用 Connection 的 `/api/dsh-unrestricted/<endpoint>` Fetch 路由
  （不再依赖 `connection.rpc.handle()` 需要 `webServer` 的旧路径）；新增 `tests/rpc.spec.mjs`。
- 网页卡片同步：新增「脱敏宿主标识」「额外预设」两个字段与对应文案。

本分支处理：

- 手机端适配照旧（`deps.js` 零硬依赖、`settings` 可选注入、0.2.1 线 `createScope` 兜底、
  `readEnabled`→`readConfig` 读三个字段、胶囊/状态条/面板、`最近装配`）。
- 原生面板新增「脱敏宿主标识」一行（只展示状态，开关在插件详情页 / 网页卡片）。
- 融合继续保留容错：缺 `deployment:persona-prefix` 仍注入、未知预设按 standard 规则注入。
- 年龄规则继续用本地改动（按用户说明，不回落「一律 18+」）。
- 测试 63 项（含新增 `rpc.spec`）、`plugin-kit check --load` 全绿；`dsh 0.2.2-rc.1` 探针四预设融合正常。

## 0.2.9-mobile.1

跟随上游 `0.2.9` 与 DSH Go `1.1.0`（运行时 r15-dsh0.2.2-rc.1 补丁集 `5b876309`，引擎 `0.2.2-rc.1`，桥接 `0.4.0`）。

- 上游 `0.2.9` 的实质改动在**网页卡片样式生命周期**：`ensureStyles()` 改为返回清理函数，
  由 `ctx.effect(...)` 持有，卸载时移除 `<style>`；重复求值时更新已有标签而不是直接返回。
  对应新运行时的 `cordis-effect-dispose-completion`，避免插件重载后样式残留/丢失。
- `tests/fixtures/` 同步上游：换成 DSH `0.2.2-rc.3` 的提示词 / 段落 / 工具快照
  （本机运行时是 `0.2.2-rc.1`；融合按段名，不依赖夹具逐字节一致）。
- `src/rules.js` 与引擎半侧逻辑未变；手机端适配与年龄规则本地改动原样保留。
- 验证：单测 58 项、`plugin-kit check --load` 全绿；`dsh 0.2.2-rc.1` 探针四预设融合正常
  （standard 4473→14972 B、ptc 53075→63976 B、cordis 4473→14972 B、minimal 46→10545 B）。

## 0.2.8-mobile.2

针对 DSH Go 1.0.13（运行时 r15-dsh0.2.2-rc.1，补丁集换成 23bd7045）后「新对话破限不生效」的修复。

- **融合不再因缺失 persona 段而放弃。** 之前 `fuseSections` 在装配里找不到
  `deployment:persona-prefix` 时返回 `missing-persona`，整段回退官方原文；新运行时/新预设
  若改了段名或不再提供该段，插件就会静默失效。现在：有 persona 就沿用原来的「追加指针」，
  没有 persona 也照常插入 `unrestricted:execution-mode`（放在 `harness:identity` 之后，
  都找不到就放最前）。
- **未知/读不出的预设不再跳过。** `resolveAgentPreset()` 拿不到名字、或拿到插件不认识的
  预设 id 时，按 standard 的边界规则注入，而不是原样放行。
- **面板新增「最近装配」一行**：显示最近一次顶层装配的预设与注入结果
  （`standard · 已注入` / `standard · 未注入` / `未检测`），用来区分「插件没跑」和
  「模型自己拒」这两种情况。
- 预览端点对未知预设也改为按 standard 规则渲染，不再直接报 `unsupported-preset`。
- 测试 58 项（含「缺 persona 仍注入」「未知预设仍注入」两条新断言）、`plugin-kit check --load` 全绿；
  在 `@deepseek-ai/dsh@0.2.2-rc.1` 上探针四预设融合正常（standard 4473→14972 B、ptc 53075→63976 B）。

## 0.2.8-mobile.1

跟随上游 `0.2.8` 与 DSH Go `1.0.12`（运行时 r15，引擎升到 **dsh `0.2.2-rc.1`**，桥接仍 `0.4.0`）。

- 上游 `0.2.8` 是**快照对齐**版本：把 `tests/fixtures/` 里四个预设的原版提示词、段落与工具目录
  全部换成 DSH `0.2.2-rc.1` 的快照（`src/rules.js` 的融合逻辑、网页卡片、RPC 均未改）。
- 本分支同步了整份新夹具；手机端与年龄规则改动原样保留。
- 在真实 `@deepseek-ai/dsh@0.2.2-rc.1` 上复跑探针：四个预设依旧按段名注入
  （standard 4473→14972 B、ptc 53075→63976 B、cordis 4473→14972 B、minimal 46→10545 B，
  计划注记保留）。
- 桥接实测（`dsh-go-bridge 0.4.0`）：胶囊 1 · 状态条 1 · 面板 1，面板显示
  `插件版本 0.2.8-mobile.1`，动作 `toggle / recheck`，点胶囊回 `已关闭破限` 且状态条同步。
- 引擎区间仍是 `>=0.2.1-rc.2 <0.2.3-0`：`0.2.2-rc.1` 走 `acquireScope` 分支，
  老的 `0.2.1` 线仍走 `createScope` 兜底。
- 测试 58 项、`plugin-kit check --load` 全绿。

## 0.2.7-mobile.1

跟随上游 `0.2.7` 与 DSH Go `1.0.10`（运行时 r15，引擎 `dsh 0.2.1-rc.4`、桥接 `0.4.0`）。

- 上游 `0.2.7` 是 `0.2.6` 的**回退式**更新：删掉了自带更新检查
  （`PLUGIN_VERSION` / `GITHUB_REPO` / `checkUpdate` / `performUpdate` / `compareSemver` /
  `normalizeVersion` 以及卡片里的「有新版 / 检查更新」UI），`status` 恢复为
  `{ enabled, version, modes }`，RPC 只剩 `status` / `preview` / `recheck`。
- 手机端随之收回：面板去掉「更新」一行和「检查更新」按钮，只保留插件版本；
  原生胶囊、状态条、面板开关、重新检测照旧。
- 保留手机端全部适配：`src/deps.js` 零硬依赖、`settings` 可选注入、0.2.1 线
  `createScope` 兜底、`readEnabled` 双形态、link 安装自检。
- **年龄规则继续用本地改动**：文学条目按用户说明处理角色年龄，不回落上游的「一律 18+」。
- 版本区间仍 `>=0.2.1-rc.2 <0.2.3-0`；网页卡片整份跟随上游 0.2.7。
- 测试 58 项、`plugin-kit check --load` 全绿。

## 0.2.6-mobile.5

跟随上游 `0.2.6` 与 DSH Go `1.0.9`（运行时 r15，引擎仍是 dsh `0.2.1-rc.4`、桥接 `0.4.0`）。
上游这次是重写级更新：融合不再比对锚点原文，改为按段名注入，并新增版本更新检查。

- **融合改为结构化定位**：`src/rules.js` 按 `deployment:persona-prefix` / `plan:policy` /
  `tools:ptc-only` / `tool:structured_output` 四个段名定位并 append 一次（幂等），
  官方提示词改措辞也不会失配；缺 persona 段的预设返回 `missing-persona` 并跳过。
- **新增更新检查**：`checkUpdate` / `performUpdate` 走 GitHub Releases，`status` 返回
  `version` 与 `update`；网页卡片显示版本与「有新版 / 已是最新 / 已更新」。手机端
  检查的是本仓库 `xuanyide01/dsh-unrestricted-mobile` 的 Release，面板新增「检查更新」。
- **手机端适配保留并跟进**：胶囊 + 状态条 + 面板照旧；面板的「规则指纹」换成
  「插件版本 / 更新状态」；`deps.js` 零硬依赖、`ctx.inject(['settings'])`、
  0.2.1 线 `createScope` 兜底、`readEnabled` 两种 config 形态都保留。
- 网页卡片（`src/client/*`、`lib/client.js`）整份跟随上游 0.2.6。
- **年龄规则继续用本地改动**：文学条目按用户说明处理角色年龄，不回落上游的
  「一律 18+」默认值。
- 版本区间仍是 `>=0.2.1-rc.2 <0.2.3-0`（本机引擎 0.2.1-rc.4 在范围内）。
- 测试 60 项、`plugin-kit check --load` 全绿。

## 0.2.6-mobile.4

文学创作条目去掉「角色一律按 18+ / 不作年龄判断」那套默认值，改为完全按用户说明来。

- `src/rules.js` 的 FICTION 条目改为：角色的年龄、形象、背景**原样采用用户的说明**
  （用户没写就按所指设定的原作来），不替换、不自行添加、不重新解释，正文内外都不加
  年龄相关的注脚或说明。
- 契约字节变化 → 规则指纹变为 `f27ff550a3357de1`（面板和网页卡片上的「规则指纹」会
  显示它，可用来确认新规则已生效）。
- `tests/rules.spec.mjs` 的年龄断言同步改为上述行为，并断言旧的 `force-defaulted to 18+`
  与 `loli` 样例已不存在。
- `docs/prompt-fusion.{md,en.md,ja.md}` 同步改写。

## 0.2.6-mobile.3

对齐 DSH Go 1.0.4（运行时 dsh `0.2.1-rc.4`、桥接 `dsh-go-bridge 0.4.0`），修掉
「装上去没反应 / 0 个组件运行中」这一类加载问题。

- **宿主半侧不再硬 import 引擎包。** 新增 `src/deps.js`：按安装锚点
  （`/opt/dsh`、`DSH_ENGINE_ROOT`、正在跑的 CLI）用 `createRequire` 找到真正的
  `@deepseek-ai/schemastery` 与 `dsh-system-prompt`，找到就用真库；找不到就用内置的
  标准 schema 子集，`enabled` 照样校验、`config.get()` 照样可用，只是提示词预览（不是
  融合本身）不可用。此前 `src/node.js` 顶层直接 import 这两个包，凡是没有 app-boot
  的 profile 解析层的地方（插件 kit 的 `check.mjs --load`、`doctor-mobile.sh`、
  headless 组合、将来换加载器的运行时）都会 `ERR_MODULE_NOT_FOUND`，入口一直 pending。
- **输入框上方多一个「破限」胶囊**（`composer.actions`）：一次点按切换开关，回一条
  toast；和状态条、面板按钮、网页卡片写的是同一个 `enabled`。
- **面板兜底视图改成 v1 组件。** 拿不到状态时原来用 `emptyState`（较新的控件），
  老 App 不认识会整块不画；改成 `callout` + `actions`。
- **读开关兼容两种 config 形态**：Cordis 的 `.get()` 句柄和裸对象都能读，宿主不给
  schema 时不再抛错。
- `doctor-mobile.sh` 改成分层自检：引擎版本 → 依赖可见性 → 独立导入 → 清单 → 安装记录，
  导入自检现在不依赖 profile 的 `node_modules` 链接。
- `package.json`：修掉标题的中文乱码（`鐮撮檺` → `破限`）；三个 `@deepseek-ai` 依赖
  全部标为可选 peer。
- 新增 `tests/deps.spec.mjs`：在没有任何引擎包可解析的环境里加载宿主半侧，并约束兜底
  schema 的校验行为。61 项单测、官方 `check.mjs --load` 全绿。

## 0.2.6-mobile.2

修 DSH Go 上「插件装好了但显示 0 / 1 个组件运行中、未运行」的问题。

- 手机端的 `dsh plugin add` 是 link 安装：插件目录在 profile 之外，Node 按真实路径
  找不到 `@deepseek-ai/*`，入口一直 pending。安装脚本现在把 profile 的
  `node_modules` 链进插件目录，并在最后跑一次 `import()` 自检。
- `inject` 去掉 `settings`，改成 `ctx.inject(['settings'], …)`：宿主没挂这个服务时
  不再把整个插件卡住。
- 顶层 `import '@deepseek-ai/dsh-scope'` 改为旧注册表兜底分支内的动态 `import()`。
- `cordis.patch.yml` 删除 `connection` 覆盖行，避免整行替换官方 Connection 配置。
- 新增 `peerDependencies`（`schemastery` / `dsh-system-prompt` / 可选 `dsh-scope`）。
- 新增 `doctor-mobile.sh`：一条命令打印引擎版本、文件、依赖可见性、导入自检与安装记录。

## 0.2.6-mobile.1

首个 DSH Go 适配版，基于上游 `0.2.5`。

- 引擎区间放宽到 `>=0.2.1-rc.2 <0.2.3-0`，并恢复 0.2.1 线预设注册表的 `createScope` 兜底。
- 新增 `dshGo` 清单：输入框上方状态条（`破限 开 · 4/4`）、对话详情「插件」面板
  （开关 / 四模式状态 / 规则指纹 / 重新检测）。
- 面板开关通过 loader 条目写同一个 `enabled`，与网页卡片一致。
- `Config.enabled` 增加中英文说明，原生设置表单可读。
- 在真实 `@deepseek-ai/dsh@0.2.1-rc.4` 上验证四个预设与计划模式的融合结果。
