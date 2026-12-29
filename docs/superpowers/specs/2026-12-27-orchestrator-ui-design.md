# `dsh-model-orchestrator` Web GUI 编排状态面板设计文档

**日期**: 2026-12-27
**状态**: 待评审（Draft for Spec Review）
**目标包**: `dsh-model-orchestrator`（单包零运行时依赖）
**目标宿主**: DeepSeek Harness `>=0.3.0-rc.4`

---

## 1. 背景与目标 (Background & Goals)

`dsh-model-orchestrator` 目前通过静态系统提示词、`ctx.tools.guard()` 硬门控、会话事件监听及 `/orch` 斜杠命令提供同轨迹多模型编排能力。用户在长程任务中需要直观查看当前与历史的编排状态，并希望能直接在前端界面管理全局模型角色映射。

本设计在保持**单包零运行时依赖（纯 TypeScript `tsc` 编译）**定位的前提下，新增双层 Web GUI 可视化与交互能力：

- **左侧边栏全局面板（`sidebar.panellist` + `main`）**
  - 管理全局模型角色映射（`planner` / `executors` / `defaultExecutor` / `reviewer`）与门控阈值（`reviewCadence` / `maxReviewSteps` / `failureHandbackThreshold`）的热更新。
  - 支持一键重置运行时覆盖（清空 `orchestrator-overrides.json`，恢复 YAML 初始配置）。
  - 基于 `tracePath` JSONL 展示跨会话全局编排成本、缓存命中率、门控拦截与强制交棒账本汇总。
- **会话主视图「编排状态」标签页（`conversation.view`）**
  - 实时展示当前会话所处阶段（`LEAD` / `EXECUTE` / `REVIEW`）、生效模型与 `reasoningEffort`、步数进度条、连续失败计数与 `reviewDue` 锁存告警。
  - 活跃会话提供一键手动切换阶段入口（与 `/orch phase` 行为一致）。
  - 基于 DSH 原生会话事件（`turn/start`、`step/start`、`assistant/message`、`tool/call`、`tool/result`）无损折叠出完整阶段交接历史（支持折叠/展开查看 `<brief>` / `<scope>` / `<report>` 全文）与逐步耗时、Token 及缓存命中率时间轴。

### 设计约束

1. **零运行时 npm 依赖**：不引入 esbuild/tsdown/React 构建依赖，保持 `tsc` 直接编译输出到 `dist/`。
2. **不污染核心会话日志**：不向 DSH 核心会话日志写入未知自定义事件，100% 兼容任意历史会话回放与升级迁移。
3. **遵循 DSH UI 插件规范**：
   - 禁止 `require('@deepseek-ai/dsh-client-ui-primitives')` 等私有客户端包。
   - 仅使用浏览器模块表提供的 `react`（`React.createElement`）与宿主 `--dsw-alias-*` 语义主题变量（自动适配深浅主题）。
   - 接入 `ctx.locale` 提供中英双语字典（`locale/zh.json`、`locale/en.json`）及 bundle 元信息。
4. **权限边界清晰**：全局模型策略覆盖与跨门控手动切阶段属于**用户级控制动作**，Agent 不可自行篡改门控阈值绕过监督，只能按状态机通过 `delegate_execution`、`request_review`、`return_to_lead` 流转。

---

## 2. 包清单与模块划分 (Package Manifest & Module Architecture)

### 2.1 `package.json` 与资源清单

- 新增 `cordis.patch.yml` 作为 `dsh.bundle.patch` 默认补丁入口，同时兼容现有手动配置方式。
- 新增 `locale/en.json`、`locale/zh.json`（含 `meta.title`、`meta.description` 及 UI 词条）。
- `exports` 扩展：
  - `"./client": "./dist/client.js"`
  - `"./locale/*.json": "./locale/*.json"`
  - `"./icon": "./icon.svg"`
  - `"./history": { "types": "./dist/history.d.ts", "default": "./dist/history.js" }`
- `dsh.client`：
  ```json
  {
    "platform": "web",
    "immediately": true,
    "inject": [
      "@deepseek-ai/dsh-client-locale",
      "@deepseek-ai/dsh-client-ui-conversation"
    ]
  }
  ```
- `engines`：
  ```json
  {
    "node": ">=22.0.0",
    "dsh": ">=0.3.0-rc.4"
  }
  ```
- `files`：包含 `"dist"`、`"cordis.patch.yml"`、`"locale/*.json"`、`"icon.svg"`、`"docs/**/*.md"`、`"examples/**/*.yml"`、`"AGENT_INSTALL.md"`、`"README*.md"`。

### 2.2 新增与扩展源码模块

| 模块 | 职责 |
| --- | --- |
| `src/history.ts` | 纯函数会话事件折叠器 `foldSessionOrchestration` 与跨会话 JSONL 账本聚合器 `readGlobalTraceSummary`。 |
| `src/routes.ts` | 通过 `ctx.inject(['connection'], ...)` 注册 3 个鉴权 `POST` 路由（`/api/model-orchestrator/global`、`/session`、`/action`）。 |
| `src/index.ts` | 在 `ModelOrchestratorController` 初始化时挂载 `registerRoutes()`；补充 `hasActiveOverrides()`；在 `updateRoles` 中支持 `maxReviewSteps` / `failureHandbackThreshold` 运行时覆盖，并安全同步活跃 Agent 模型选择。 |
| `src/client.ts` | 浏览器端入口（`window.__ModuleLoader__.load`），注册左侧全局面板（`sidebar.panellist` + `main`）与会话级标签页（`conversation.view`）。 |

#### `src/history.ts` 接口契约

- **`foldSessionOrchestration(events, config, liveState?)`**
  - 输入：会话事件数组 `events`（兼容 DSH 0.3.x 原生 `turn/start`、`step/start`、`assistant/message`、`tool/call`、`tool/result` 以及旧版 `model-orchestrator/state`）、当前已解析配置 `ResolvedModelOrchestratorConfig`、可选活跃内存态 `ModelOrchestratorState`。
  - 输出 `SessionOrchestrationView`：
    - `currentState`：当前阶段（`plan` / `execute` / `review`）、`activeExecutor`、当前生效角色与模型、`execInvocations`、`reviewInvocations`、`reviewCadence`、`consecutiveFailures`、`reviewDue`、`reviewDueReason`、`switchCount`。
    - `phaseTotals`：`plan` / `execute` / `review` 各自累计的 `steps`、`durationMs`、`uncachedInputTokens`、`cacheReadTokens`、`outputTokens`。
    - `handoffs`：交接事件数组，每项包含 `seq`、`time`、`fromPhase`、`toPhase`、`toolName`、`executor`、`targetModel`、`summaryPayload`（`brief` / `scope` / `report`）、`forced`（布尔）及 `reason`。
    - `steps`：逐步明细数组，每项包含 `turn`、`step`、`seq`、`time`、`phase`、`provider`、`model`、`durationMs`、`usage`、`cacheHitRatio`、`gateDenied`、`handoffTool`。
- **`readGlobalTraceSummary(tracePath, options?)`**
  - 默认仅读取文件尾部 `4 MiB`（`maxBytes = 4 * 1024 * 1024`）以防止超大账本阻塞事件循环；若发生截断则置 `truncated: true`。
  - 逐行容错解析 JSONL，记录 `corruptLines` 跳过计数，不抛异常。
  - 输出 `GlobalTraceSummary`：`status`（`'ok' | 'unconfigured' | 'missing' | 'error'`）、`truncated`、`corruptLines`、`sessionCount`、`totalSteps`、`totalSwitches`、`gateDenials`、`planHandbacks`、`byModel`（按 `provider/model` 分组的步数、耗时、Uncached Input、Cache Read、Output Tokens、缓存命中率）、`recentEvents`（最新 50 条关键编排事件）。

#### `src/routes.ts` 接口契约

所有路由均通过 `connection.fetch.register` 注册为 `methods: ['POST']`、`requestBody: 'buffered'`，响应统一带 `Cache-Control: no-store`：

1. **`POST /api/model-orchestrator/global`**
   - 返回：`{ ok: true, value: { config, hasOverrides, overridesFilePath, catalog, traceSummary } }`。
   - `catalog` 通过 `ctx.llm` 枚举已注册 `providers`、模型列表及 `supportedEfforts`。
2. **`POST /api/model-orchestrator/session`**
   - 请求体：`{ sessionId: string }`。
   - 活跃判断：`Boolean(ctx.agents.get(sessionId))`。
   - 事件读取：优先从 `ctx.sessions?.get(sessionId)` 读取活跃会话事件；否则通过 `ctx.sessionQuery?.observeSession(sessionId, { projectionMode: 'none' })` 读取持久化历史会话并在 `finally` 中释放 observation lease。
   - 返回：`{ ok: true, value: { sessionId, isLive, ...folded } }`；不存在则返回明确错误响应（HTTP `404` / `{ ok: false, error }`）。
3. **`POST /api/model-orchestrator/action`**
   - 接收判别联合动作请求，直接复用 `ModelOrchestratorController` 同源方法与模型目录校验：
     - `type: 'update_roles'`：更新 `planner` / `executors`（支持新增或传 `null` 删除命名档位）/ `defaultExecutor` / `reviewer` / `reviewCadence` / `maxReviewSteps` / `failureHandbackThreshold`；若提供活跃 `sessionId`，同步更新对应 Agent 模型选择。
     - `type: 'reset_roles'`：调用 `controller.resetRoles(...)` 清空 `orchestrator-overrides.json` 并恢复 YAML 初始配置。
     - `type: 'switch_phase'`：接收 `{ sessionId, targetPhase: 'plan' | 'execute', executor?: string }`，校验活跃 Agent 存在后调用 `controller.switchSessionPhase(agent, targetPhase, executor)`。

---

## 3. 双视图 UI 交互与状态流转 (UI Components & Data Flow)

### 3.1 左侧边栏全局面板（`sidebar.panellist` + `main`）

- 注册标识：key `'model-orchestrator'`。
- 页面结构：
  1. **头部栏**：标题「模型编排 / Model orchestrator」、持久化 Override 状态徽标、一键「恢复初始 YAML 配置 (Reset)」按钮与刷新按钮。
  2. **Planner (LEAD) 编辑卡**：Provider/Model 下拉选择（支持切换手动输入 `<provider>/<model>`）、`reasoningEffort` 选择与保存按钮。
  3. **Executors 多档列表**：展示每个命名档位（标记 `[Default]` 徽标），支持设为默认、编辑模型与思考档位、新增档位以及删除非唯一档位。
  4. **Reviewer（只读审查员）**：启用/禁用开关；启用后可配置模型与思考档位。
  5. **Gates 门控参数区**：数值编辑 `reviewCadence`、`maxReviewSteps`、`failureHandbackThreshold`。
  6. **跨会话历史账本区**：
     - 已配置且存在 `tracePath` 时：展示汇总指标卡（会话数、总步数、输出 Token、缓存命中率、门控拦截与强制交棒次数）、按模型分组统计表、以及最新 50 条关键编排事件流。
     - 未配置或文件不存在时：展示友好的 `cordis.patch.yml` 配置引导，不报错。

### 3.2 会话主视图「编排状态」标签页（`conversation.view`）

- 注册标识：id `'model-orchestrator'`，`order: 25`（位于 `Chat` / `Trajectory` / `Context` 旁）。
- 实时同步机制：通过 slot 标准属性 `{ sessionId, useSession }`，使用 `useSession(s => s?.seq ?? -1)` 订阅当前会话事件序号。每当 `seq` 变化时防抖重拉 `POST /api/model-orchestrator/session`，无需轮询。
- 页面结构：
  1. **顶部实时状态卡**：
     - 阶段徽标（`LEAD` / `EXECUTE: <executor>` / `REVIEW`）+ 当前模型与 `reasoningEffort`。
     - 步数进度条（Execute/Review 阶段展示 `steps / cap`）、连续失败计数（`failures / threshold`）。
     - `reviewDue` 已锁存时展示高亮告警横幅与锁存原因（`cadence_cap` / `review_step_cap` / `consecutive_failures` / `user_message`）。
     - 活跃会话提供手动切阶段按钮组（切回 `LEAD` / 切入指定 `Executor`）；历史冷会话自动置灰并提示只读。
  2. **中部会话指标汇总栏**：
     - 总步数、阶段切换次数、总 LLM 耗时、总输入 / 缓存读取（命中率 %） / 输出 Token。
     - `LEAD` / `EXECUTE` / `REVIEW` 三阶段步数与 Token 占比条。
  3. **底部编排时间轴**：
     - 支持 `仅看交接 (Handoffs)` 与 `全部步骤 (All Steps)` 视图切换。
     - 交接节点卡片：展示 `#seq`、时间、阶段与模型变化、触发工具（`delegate_execution` / `request_review` / `return_to_lead` / `PlanHandback`），点击可折叠/展开完整 `<brief>`、`<scope>` 或 `<report>` 内容。
     - 步骤节点行：展示 `Turn.Step`、实际模型、耗时 `ms`、Token 与单步缓存命中率、门控拦截标记。

### 3.3 样式与国际化

- 组件局部 `<style>` 统一使用 `.dmo-*` 类名前缀，所有颜色、背景、边框与状态色 100% 取自 `--dsw-alias-*` 语义令牌。
- 通过 `ctx.locale` 注册 `zh` 与 `en` 字典并监听 `locale/change` 自动切换文案。

---

## 4. 错误处理与边界条件 (Error Handling & Edge Cases)

1. **空白新建会话**：尚未产生任何事件时，返回初始默认状态（`LEAD` + 当前配置的 `planner` 模型）与空时间轴引导文案，不报错。
2. **历史冷会话（`isLive: false`）**：完整回放历史事件与最终停留状态，禁用手动切阶段按钮并提示“历史离线会话，发送新消息激活后可切换阶段”。
3. **空模型目录或透传路由**：前端下拉框支持切换“手动输入 `<provider>/<model>`”，后端保留对无目录 Provider 的透传兼容。
4. **`tracePath` 异常场景**：
   - 未配置或文件不存在：返回对应状态字段供前端展示引导。
   - 超大文件：仅读取尾部 `4 MiB` 窗口并标记 `truncated: true`。
   - 局部损坏 JSON 行：跳过并计入 `corruptLines`，不抛异常。
5. **删除 Executor 保护**：前端禁用删除最后一个 Executor；后端经 `resolveConfig` 校验兜底并返回明确错误，绝不破坏运行态。

---

## 5. 测试与验证计划 (Testing & Verification Strategy)

- **`test/history.test.ts`**：
  - 覆盖多轮 `LEAD -> EXECUTE -> REVIEW -> LEAD`、`PlanHandback`、门控拒绝、Token/缓存命中率计算及旧版 `model-orchestrator/state` 事件兼容回放。
  - 覆盖 `readGlobalTraceSummary` 的缺失文件、正常 JSONL、损坏行容错、4 MiB 尾部截断窗口聚合。
- **`test/routes.test.ts`**：
  - 覆盖 `/api/model-orchestrator/global`、`/session`、`/action` 的正常读写、角色热更新、重置、手动切阶段及非法参数错误处理。
- **`dist/client.js` 静态检查**：
  - 验证语法合法、不包含对 `@deepseek-ai/dsh-client-*` 私有包的运行时 `require`、样式全部引用 `--dsw-alias-*` 令牌。
- **构建与测试门禁**：
  - 执行 `npm run typecheck && npm test` 全部通过。
