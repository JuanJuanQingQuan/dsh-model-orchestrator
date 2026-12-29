# dsh-model-orchestrator

[English](README.md) | 简体中文

面向 **DeepSeek Harness（`dsh@0.3.x`）** 的零运行时依赖 **Node.js + TypeScript** **同轨迹多模型编排**插件。

配套仓库：[agent-model-orchestrator](https://github.com/JuanJuanQingQuan/agent-model-orchestrator)（面向 Claude Code 与 Codex 的子代理角色与 `PreToolUse` 硬卡口安装包）。

长程任务里每一步需要的智能并不均匀：真正需要高智能决策（根因定位、方案取舍、接口契约、核心代码片段与纠偏）的只占一两成，剩下八九成都是按既定思路推进的常规执行（编码场景里常见如读文件、批量改码、跑构建单测、翻日志）。`dsh-model-orchestrator` 按**智能需求**拆分，而非机械区分「计划文档 vs 写代码」：让强模型（`planner`）在 `lead` 阶段想清楚并直接给出关键代码片段，再把常规执行交给高速执行模型（`executor` / `executors`，以及可选的只读 `reviewer`），全程共用**同一条只追加的会话轨迹**，通过 DSH 原生 `agent.model.select()` 按步接力，并用运行时硬门控管住步数上限与错误累积。

完整背景、原理、缓存分析与评测方法见设计方案：[docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md) | [docs/DESIGN.md](docs/DESIGN.md)。

## 运行时 Hook 与门控流程

插件挂载后，靠静态提示词注册、`ctx.tools.guard()` 硬门控、生命周期事件监听和 `/orch` 命令组成运行时闭环：

```mermaid
flowchart TB
    Init["agent/created"] --> Sel["agent.model.select(planner)<br/>(默认进入 LEAD)"]
    SP["ctx.systemPrompt.section()<br/>严格静态策略"] -. "启用期间静态" .-> Step["模型 Step"]
    Sel --> Step

    Step --> |"调用工具"| Gate["ctx.tools.guard()"]
    Gate --> |"拦截: LEAD/REVIEW 写工具<br/>或 reviewDue 已锁存"| Step
    Gate --> |"交接工具"| Handoff["delegate_execution / request_review / return_to_lead<br/>→ agent.model.select(目标模型)"]
    Gate --> |"普通工具"| Res["tools/result<br/>(累计 consecutiveFailures)"]

    Step --> |"assistant/message"| Ev["session/event<br/>(计步 / PlanHandback)"]
    Res -. "连败达阈值 → reviewDue" .-> Pre["agent/pre-step<br/>(仅在尾部追加 notice)"]
    Ev -. "步数到上限 → reviewDue<br/>或强切回 PlanHandback" .-> Pre
    U["用户中途插话"] -. "reviewOnUserMessage" .-> Pre
    Pre --> Step

    Cmd["/orch 命令"] -. "热换并持久化<br/>orchestrator-overrides.json" .-> Sel
```

- **不污染核心会话日志**：当前阶段状态只放内存；开启 `tracePath` 后单独写入 JSONL 成本账本。
- **静态前缀、动态尾部**：阶段变更与复查提醒通过工具结果和尾部 notice 传递。启用或关闭编排可能改变提示前缀，影响前缀 KV Cache。

完整的三阶段状态机、前缀 KV Cache 时序图和按智能需求拆分的设计理念见：[docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md) | [docs/DESIGN.md](docs/DESIGN.md)。

## 核心能力

- **同轨迹无损接力，不挑厂商**：支持 DSH 里配置的任意模型组合。所有角色共用同一条会话历史与静态工具表，既避开了独立子窗口的摘要丢细节问题，又能保住各自的前缀 KV Cache。
- **用户照常提问，后台自动切换**：无需在提问里写任何模式名或工具名。启用的会话默认落在只读 `plan` 态，写文件工具被 `ctx.tools.guard()` 硬拦截；强模型看完源码后自然调用 `delegate_execution` 附带 `<brief>` 交棒给执行模型。
- **硬门控防跑偏（`reviewDue` + `PlanHandback`）**：执行步数触达 `reviewCadence`（默认 `15` 步）、工具连续报错达 `failureHandbackThreshold`（默认 `2` 次）或用户中途插话时，自动锁死除 `return_to_lead` 外的全部工具要求汇报；假如模型无视门控只回纯文本，`PlanHandback` 会直接强切回强模型。
- **支持多档执行模型、只读审查员与角色级 `reasoningEffort` 分档**：可配单个 `executor`，也可配 `executors` 按任务轻重选档位，还可加配只读 `reviewer`（自动注册 `request_review`）。建议为每个角色显式指定 `reasoningEffort`（尤其是配置了深度 `reviewer` 时，让 `planner` 跑轻量快调度档 `low`/`medium`、`reviewer` 跑 `high`，既避免单步无上限长思考撞流空闲超时，也从根源消除 LEAD 与 REVIEWER 重复深度推理），启动期与 `/orch` 热换均会按模型目录校验 `reasoningEffort` 合法性。
- **内置 DSH Web 可视化面板与 `/orch` 热切换**：左侧边栏挂载**模型编排**全局面板（支持零配置待机引导、角色与门控实时保存、一键恢复初始 YAML、跨会话 `tracePath` 账本统计），每个会话顶部在 `Chat` / `Trajectory` 旁挂载**编排状态**标签页（实时查看当前阶段、步数进度、连续报错、`reviewDue` 门控横幅、手动切阶段及完整交接时间线），聊天框内也可随时用 `/orch` 零 Token 热换模型。
- **零日志污染原生重放 & 全链路观测账本**：当前阶段状态仅在内存维护（不向 DSH 核心会话日志写入未知自定义事件），会话 Resume 时直接从 DSH 0.3.x 原生 `tool/call` 与 `assistant/message` 事件无损还原阶段、步数与模型选择（向下兼容旧 `model-orchestrator/state` 事件）；开启 `tracePath` 后自动记录每次切换、门控拦截及每步的 `reasoningEffort`、`stepDurationMs`、`switchedFrom`、`cacheHitRatio` 与 Token 明细，并在 `/orch status` 实时汇总。

## 让 Agent 自主安装与适配

把下面这段话直接发给你的 DSH（或 Claude Code / Codex）即可：

```text
阅读 https://github.com/JuanJuanQingQuan/dsh-model-orchestrator/blob/main/AGENT_INSTALL.md，先检查我本机的 DSH profile 与已配置模型（不要打印密钥），给出 Lead/Executor 角色映射方案等我确认，再编译、挂载插件、备份并合并 cordis.patch.yml，并用 --dump-config 验收。
```

完整引导见 [AGENT_INSTALL.md](AGENT_INSTALL.md)。

## 快速上手

### 编译并安装插件到目标 Profile

```bash
npm install --legacy-peer-deps
npm run build
dsh plugin --profile web add /absolute/path/to/dsh-model-orchestrator
```

> 若目标 profile 包含 `pnpm-workspace.yaml` 导致 `dsh plugin add` 报 `ERR_PNPM_ADDING_TO_ROOT`，可直接把构建目录挂入 `cordis.patch.yml`（`name: /absolute/path/to/dsh-model-orchestrator/dist/index.js`），并将 DSH 宿主的 `node_modules/@deepseek-ai` 软链到插件 `node_modules/@deepseek-ai` 下，详见 [AGENT_INSTALL.md](AGENT_INSTALL.md)。

### 写入默认配置 `~/.dsh/cordis.patch.yml`

DSH 启动时会自动读取 `~/.dsh/cordis.patch.yml`（全局生效；只对 Web 生效则写入 `~/.dsh/profiles/web/cordis.patch.yml`）。先在 Web 界面 `Settings -> Models` 或配置文件里填好模型，再启用 `model-orchestrator`（完整示例见 [examples/model-orchestrator.patch.yml](examples/model-orchestrator.patch.yml)）：

```yaml
# 可选关掉内置 plan-mode（其工具为 exit_plan_mode，与 delegate_execution 不重名），避免两套规划流程并存
- id: plan-mode
  disabled: true

- insert:
    - id: model-orchestrator
      name: dsh-model-orchestrator
      config:
        planner:
          provider: <your-planner-provider>
          model: <your-planner-model>
          # 建议显式配置思考档位；若同时配了深度 reviewer，planner 用 low/medium 可避免单步超长思考与重复审查
          reasoningEffort: low
        executors:
          fast:
            provider: <your-fast-executor-provider>
            model: <your-fast-executor-model>
            reasoningEffort: high
            description: "主力高频编码、批量读取、构建与单测执行"
          light:
            provider: <your-light-executor-provider>
            model: <your-light-executor-model>
            reasoningEffort: low
            description: "轻量快速局部修改与日志提取"
        defaultExecutor: fast
        reviewer:
          provider: <your-reviewer-provider>
          model: <your-reviewer-model>
          reasoningEffort: high
          description: "只读深度审查（契约、逻辑、并发与安全 P0-P2）"
        reviewCadence: 15
        maxReviewSteps: 8
        failureHandbackThreshold: 2
        reviewOnUserMessage: true
        tracePath: ~/.dsh/orchestrator-trace.jsonl
```

只有一个执行模型时，可直接把 `executors` 换成 `executor: { provider, model, reasoningEffort? }`。

### 校验并启动

```bash
dsh --profile web --dump-config
# 注意：--dump-config 只校验 YAML 合并，不会实际 import 插件代码。
# 建议再跑一次单步无副作用校验，确认无 "failed to import" 警告且 tracePath 已写入 session_init：
dsh --profile headless --json "Reply OK only."
dsh web
```

## Web GUI 编排面板

启动 `dsh web` 后，插件会自动挂载全局配置面板与单会话状态页（内置中英双语）：

- **左侧边栏全局面板（`模型编排`）**：支持 `config: {}` 零配置待机初始化，可直接可视化调整 **Planner（`LEAD`）**、命名 **Executors** 档位（增删改与切换默认档）及可选只读 **Reviewer**，实时修改监督门控参数（`reviewCadence`、`maxReviewSteps`、`failureHandbackThreshold`、`blockWriteInLead`、`reviewOnUserMessage`），支持一键恢复初始 YAML 配置，并汇总展示跨会话 `tracePath` JSONL 账本统计（会话数、总步数、阶段切换、缓存命中率、按模型拆分的 Token 与耗时、门控拦截次数及最近编排事件）。
- **会话视图标签页（`编排状态`，位于 `Chat` / `Trajectory` 旁）**：实时展示当前阶段徽章（`LEAD` / `EXECUTE` / `REVIEW`）与生效模型、步数预算进度条与连续失败计数、`reviewDue` 复查锁存横幅，支持在线会话手动切换阶段，并提供单会话阶段占比条与原生轨迹重放时间线（可按交接事件 Handoffs 或单步执行 Steps 筛选，展开查看 `<brief>` / `<scope>` / `<report>` 原文及每步耗时、Token 与缓存命中率）。

**新增 Executor** 时，下拉框只显示 `default`、`fast`、`light`、`standard`、`deep` 中未使用的名称，也可选「自定义」填写其他名称。名称不决定模型、推理强度或默认执行档位。只有取消或保存成功才会关闭表单。会话里切换档位时只能选择已经配置的 Executor。

## 运行时用 `/orch` 命令热换模型

在 DSH Web 或 TUI 聊天框里输入 `/orch`，无需改 YAML 或重启即可查看、切换会话编排与角色绑定。角色覆盖项会校验模型目录并写入 `$DSH_HOME/orchestrator-overrides.json`：

```text
/orch on | off                                      启用或关闭当前会话编排（别名 enable | disable）
/orch status                                        查看当前会话开关、阶段、步数与绑定模型
/orch models                                        列出当前 DSH 已挂载的全部 <provider>/<model>
/orch planner <provider>/<model> [effort]           热切换规划模型
/orch executor [档位名] <provider>/<model> [effort] 修改默认执行模型或新增、更新命名档位
/orch default <档位名>                              切换默认执行档位
/orch reviewer <provider>/<model> [effort] | off    开启、更换或关闭只读审查角色
/orch cadence <n>                                   调整周期复查步数上限（0 关闭周期复查）
/orch phase <lead|plan|execute> [档位名]            手动翻转当前会话阶段
/orch reset                                         清空持久化覆盖项并恢复 YAML 初始配置
```

### 只在需要时开启编排

默认情况下，新会话会启用编排。如果只想在复杂任务里使用，在插件的 `config` 下设置 `defaultSessionEnabled: false`，保留原有角色配置。进入在线会话后，使用 `/orch on`、`/orch off` 或 Web 的「编排状态」标签页切换。

| 操作 | 当前会话的变化 |
| --- | --- |
| 关闭 | 保留当前模型。插件停止注入策略、拦截普通工具和统计步骤。交接工具仍然注册，但会拒绝调用。其他插件的限制照常生效。 |
| 从关闭切换到开启 | 选择 Planner，回到 `LEAD`，重置阶段步数、连续失败计数和复查锁。 |
| 已开启时重复开启 | 保留当前阶段、模型和预算。 |

每个会话的开关及其在轨迹中的位置单独保存在 `$DSH_HOME/orchestrator-sessions/`。重启后恢复同一个会话，手动选择仍生效。它不依赖 `tracePath`，也不会被 `/orch reset` 清除。插件不会把开关写进 DSH 核心日志。若宿主未提供 `dshHomePath`，切换会报错并保持原状态。工具调用本身无法开启编排。

`initSessionWithPlanner` 只控制新会话的初始选模，`injectGuidance` 只控制策略提示。若使用 `config: {}`，请先在全局面板配置角色。

**验证会话隔离**。设置默认关闭后，打开 A、B 两个会话。只在 A 执行 `/orch on` 和 `/orch phase execute`，再执行一次 `/orch on`。用 `/orch status` 确认 A 仍为 `EXECUTE`，B 仍为 `OFF`。在 Web 里关闭 A，重启并恢复 A，确认仍为 `OFF`。再次开启应回到 `LEAD`。

其他 DSH 插件也可以直接调用 `ctx.modelOrchestrator.updateRoles(patch, { agent })` 与 `ctx.modelOrchestrator.resetRoles({ agent })`。

## 配置项说明

| 字段 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `planner` | 是 | — | `{ provider, model, reasoningEffort?, description? }` |
| `executor` | 二选一 | — | 单执行模型简写（与 `executors` 互斥） |
| `executors` | 二选一 | — | 命名执行模型表，由 `delegate_execution` 按需选用 |
| `defaultExecutor` | 否 | `'default'` 或首项 | 使用 `executors` 时的默认执行键名 |
| `reviewer` | 否 | `null` | 可选只读审查角色（配置后注册 `request_review`） |
| `reviewCadence` | 否 | `15` | 执行步数周期上限（配置文件设 `0` 可关闭；模型传参覆盖必须 `>= 1`） |
| `maxAllowedReviewCadence` | 否 | `max(50, reviewCadence)` | 模型单次覆盖 `review_cadence` 的最大允许值 |
| `maxReviewSteps` | 否 | `8` | 审查阶段步数上限（`0` 关闭） |
| `failureHandbackThreshold` | 否 | `2` | 连续工具报错触发复查的阈值（`0` 关闭） |
| `reviewOnUserMessage` | 否 | `true` | 执行阶段收到用户新消息时立即锁存复查 |
| `blockWriteInLead` | 否 | `true` | `plan`（lead）阶段是否拦截写工具（`review` 阶段始终只读） |
| `writeTools` | 否 | 内置列表 | `plan`（开启 `blockWriteInLead` 时）与 `review` 阶段禁止调用的写工具名列表 |
| `exitToolName` | 否 | `delegate_execution` | 切换到执行模型的工具名 |
| `enterToolName` | 否 | `return_to_lead` | 交回 `planner` 的工具名 |
| `reviewToolName` | 否 | `request_review` | 切换到 `reviewer` 的工具名 |
| `commandName` | 否 | `'orch'` | Web/TUI 注册的斜杠命令名（设为 `false` 可关闭） |
| `overridesPath` | 否 | `$DSH_HOME/orchestrator-overrides.json` | `/orch` 运行时覆盖项的持久化文件路径（设为 `false` 可关闭） |
| `defaultSessionEnabled` | 否 | `true` | 布尔值，会话编排默认开关；设为 `false` 可按会话启用 |
| `initSessionWithPlanner` | 否 | `true` | 新会话创建时自动选中 `planner` |
| `injectGuidance` | 否 | `true` | 启用时注入 `model-orchestrator:policy` 系统提示段落 |
| `tracePath` | 否 | `null` | JSONL 观测日志路径（支持 `~/`） |

> **待机模式（`config: {}`）**：插件包内置的 [`cordis.patch.yml`](cordis.patch.yml) 默认配置为 `config: {}`（零开销待机模式），直到通过 `cordis.patch.yml`、`/orch` 命令或 Web GUI 左侧「模型编排」面板完成 `planner` 与 `executor`/`executors` 绑定后正式接管会话编排。

## 本地开发与测试

```bash
npm run typecheck
npm test
```

## 许可证

MIT
