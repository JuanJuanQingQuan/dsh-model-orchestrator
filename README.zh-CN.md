# dsh-model-orchestrator

[English](README.md) | 简体中文

面向 **DeepSeek Harness（`dsh@0.3.x`）** 的零运行时依赖 **Node.js + TypeScript** **同轨迹多模型编排**插件。

配套仓库：[agent-model-orchestrator](https://github.com/JuanJuanQingQuan/agent-model-orchestrator)（面向 Claude Code 与 Codex 的子代理角色与 `PreToolUse` 硬卡口安装包）。

长程任务里每一步需要的智能并不均匀：真正需要高智能决策（根因定位、方案取舍、接口契约、核心代码片段与纠偏）的只占一两成，剩下八九成都是按既定思路推进的常规执行（编码场景里常见如读文件、批量改码、跑构建单测、翻日志）。`dsh-model-orchestrator` 按**智能需求**拆分，而非机械区分「计划文档 vs 写代码」：让强模型（`planner`）在 `lead` 阶段想清楚并直接给出关键代码片段，再把常规执行交给高速执行模型（`executor` / `executors`，以及可选的只读 `reviewer`），全程共用**同一条只追加的会话轨迹**，通过 DSH 原生 `agent.model.select()` 按步接力，并用运行时硬门控管住步数上限与错误累积。

完整背景、原理、缓存分析与评测方法见设计方案：[docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md) | [docs/DESIGN.md](docs/DESIGN.md)。

## 原理与状态机

### 1. 三阶段状态机与硬门控

整个会话始终运行在同一条轨迹上，靠三个显式阶段管住「谁来决策、谁能改文件、什么时候必须回来汇报」：

```mermaid
stateDiagram-v2
    [*] --> LEAD : 新会话默认绑定 planner
    LEAD --> EXECUTE : delegate_execution(brief, executor?, review_cadence?)
    EXECUTE --> LEAD : return_to_lead(report) / PlanHandback
    LEAD --> REVIEW : request_review(scope, summary?)
    EXECUTE --> REVIEW : request_review(scope, summary?)
    REVIEW --> LEAD : return_to_lead(report) / PlanHandback
    REVIEW --> EXECUTE : delegate_execution(brief, executor?)
    state EXECUTE {
        [*] --> Running
        Running --> ReviewDue : 步数上限 / 连续报错 / 用户插话
        ReviewDue --> [*] : 仅放行 return_to_lead (否则 PlanHandback 强切回)
    }
```

- **`LEAD`（强模型）**：负责探索定位、方案取舍、接口契约和核心代码片段。默认开启 `blockWriteInLead: true` 拦住写文件工具，避免把昂贵 Token 浪费在常规体力活上。
- **`EXECUTE`（执行档位）**：放开文件写入，按交接的 `<brief>` 完成批量改码、构建和测试，直到做完或触发复查门控。
- **`REVIEW`（可选审查员）**：始终只读且受 `maxReviewSteps` 限制，专门排查契约、并发、异常处理和安全边界。
- **两段式兜底（`ReviewDue` → `PlanHandback`）**：步数到上限、连续报错或用户中途插话时，第一段先锁死除 `return_to_lead` 外的全部工具，逼执行模型先交状态报告；万一模型无视门控直接回纯文本，第二段 `PlanHandback` 会强制把控制权切回 `LEAD`。

### 2. 同轨迹切换与前缀 KV Cache 时序

下面这条时序图展示一次普通提问如何在不提示模式名的前提下完成切模接力，同时尽可能保住前缀缓存：

```mermaid
sequenceDiagram
    participant U as 用户
    participant H as DSH 宿主 + Orchestrator
    participant L as LEAD (强模型)
    participant E as EXECUTOR (高速廉价模型)
    participant Log as 只追加会话历史

    Note over H,Log: 静态 systemPrompt 策略 (保活前缀 KV Cache)
    U->>H: 正常提业务需求 (无需提示模式名)
    H->>L: 探索与决策 (blockWriteInLead=true 时拦截写工具)
    L->>Log: 读源码、定契约、给出核心代码片段
    L->>H: delegate_execution(brief, executor?)
    H->>H: agent.model.select(executor)
    H->>E: 直接继承同一条历史 + brief 工具结果
    E->>Log: 改码、构建、跑测试 (零摘要折损)
    alt 触发复查门控 (reviewCadence / 连续报错 / 用户插话)
        H->>E: 锁死除 return_to_lead 外的全部工具
        E->>H: return_to_lead(report) (无视则 PlanHandback 强切回)
    end
    H->>H: agent.model.select(planner)
    H->>L: 核查实际 Diff 与测试结果后收口
```

- **系统提示词严格静态**：`model-orchestrator:policy` 里不拼接 `phase`、步数或 `reviewDue`；所有动态状态变化都只通过只追加的 tool result 和 `agent/pre-step` 尾部提醒传入，避免改写开头导致前缀缓存整体失效。
- **用户侧零心智负担**：照常提业务需求即可，交接由 `ctx.tools.guard()` 和 `agent.model.select()` 在运行时闭环驱动。
- **真实的成本边界**：不同模型/端点之间的 KV Cache 通常互相隔离，切换一次会产生冷启动 prefill。只有当 `LEAD` 与 `EXECUTOR` 的价差足够大、且卸载了足够多常规步骤时，省下来的时间与费用才能盖过冷启动开销。

## 核心能力

- **同轨迹无损接力，不挑厂商**：支持 DSH 里配置的任意模型组合。所有角色共用同一条会话历史与静态工具表，既避开了独立子窗口的摘要丢细节问题，又能保住各自的前缀 KV Cache。
- **用户照常提问，后台自动切换**：无需在提问里写任何模式名或工具名。新会话默认落在只读 `plan` 态，写文件工具被 `ctx.tools.guard()` 硬拦截；强模型看完源码后自然调用 `delegate_execution` 附带 `<brief>` 交棒给执行模型。
- **硬门控防跑偏（`reviewDue` + `PlanHandback`）**：执行步数触达 `reviewCadence`（默认 `15` 步）、工具连续报错达 `failureHandbackThreshold`（默认 `2` 次）或用户中途插话时，自动锁死除 `return_to_lead` 外的全部工具要求汇报；假如模型无视门控只回纯文本，`PlanHandback` 会直接强切回强模型。
- **支持多档执行模型与只读审查员**：可配单个 `executor`，也可配 `executors` 按任务轻重选档位，还可加配只读 `reviewer`（自动注册 `request_review`）。
- **内存态维护，账单可追踪**：当前阶段状态仅在内存维护（不向 DSH 核心会话日志写入未知自定义事件），兼容重放历史已有的 `model-orchestrator/state` 事件；开启 `tracePath` 可将每次切换、门控拦截及输入/缓存命中/输出/思考 Token 写入 JSONL。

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
          reasoningEffort: high
        executors:
          fast:
            provider: <your-fast-executor-provider>
            model: <your-fast-executor-model>
            reasoningEffort: low
            description: "高频读写、构建与单测执行"
          standard:
            provider: <your-executor-provider>
            model: <your-executor-model>
            reasoningEffort: medium
            description: "多文件常规实现"
        defaultExecutor: fast
        reviewCadence: 15
        failureHandbackThreshold: 2
        reviewOnUserMessage: true
        tracePath: ~/.dsh/orchestrator-trace.jsonl
```

只有一个执行模型时，可直接把 `executors` 换成 `executor: { provider, model, reasoningEffort? }`。

### 校验并启动

```bash
dsh --profile web --dump-config
dsh web
```

## 运行时用 `/orch` 命令热换模型

在 DSH Web 或 TUI 聊天框里直接输入 `/orch`，无需改 YAML 或重启即可实时查看、切换各角色绑定（由宿主直接执行，零 Token 开销，会自动校验 `ctx.llm` 模型目录并原子写入 `$DSH_HOME/orchestrator-overrides.json`）：

```text
/orch status                                        查看当前会话阶段、步数与绑定模型
/orch models                                        列出当前 DSH 已挂载的全部 <provider>/<model>
/orch planner <provider>/<model> [effort]           热切换规划模型
/orch executor [档位名] <provider>/<model> [effort] 修改默认执行模型或新增、更新命名档位
/orch default <档位名>                              切换默认执行档位
/orch reviewer <provider>/<model> [effort] | off    开启、更换或关闭只读审查角色
/orch cadence <n>                                   调整周期复查步数上限（0 关闭周期复查）
/orch phase <lead|plan|execute> [档位名]            手动翻转当前会话阶段
/orch reset                                         清空持久化覆盖项并恢复 YAML 初始配置
```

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
| `initSessionWithPlanner` | 否 | `true` | 新会话创建时自动选中 `planner` |
| `injectGuidance` | 否 | `true` | 自动注入静态 `model-orchestrator:policy` 系统提示段落（保活前缀 KV Cache） |
| `tracePath` | 否 | `null` | JSONL 观测日志路径（支持 `~/`） |

## 本地开发与测试

```bash
npm run typecheck
npm test
```

## 许可证

MIT
