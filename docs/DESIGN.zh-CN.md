# 同轨迹多模型编排设计方案

[English](DESIGN.md) | 简体中文

## 长程编码任务的难度分布本来就不均匀

跑一轮完整的多文件研发任务，模型在每一步需要的智能差得很大：

- **需要高智能决策的步骤只占一两成**：前期探索式调研、理解需求与权衡取舍、敲定跨模块契约、写出核心代码片段或伪代码，以及测试报错后的边界复查与纠偏。
- **只需按既定思路推进的常规执行占了八九成**：在编码场景里，常见的例子有方向确定后的定向读写与搜索、批量改代码、跑编译和单测、翻日志。真正烧掉大头输入 Token 的往往是中后段这些步骤。

同样是「读文件、搜代码」，**前期探索式调研**需要上下文推理，留在强模型；**执行阶段的定向读写与搜索**难度低得多，才适合交给执行模型。划线的标准在于**哪些步需要高智能决策，哪些步只是常规执行**（顺着「前高后低」分配智能，而不是机械拆成「写文档」和「写代码」）。而且**强弱模型的能力与价格差必须够大**——两者差距不大时，双模型切换反而可能不如单模型或更轻的方案划算。

---

## 现有省钱方案卡在哪里

围绕多模型降本，常见做法有三条路，放进长程编码场景都会撞墙：

| 常见做法 | 落地瓶颈 |
| --- | --- |
| **入口静态路由** | 任务复杂度会中途漂移。开头第一轮猜不准后面第 30 步会不会冒出并发或兼容坑；只要中途有一步非强模型不可，整场会话就省不下钱。 |
| **每轮外部路由** | 让轻量分类器顶着十万级上下文猜「下一步难不难」，容错率极低。漏判一次关键决策，后面几十步跟着跑偏；被动分类也无法像强模型那样先把方案理顺、提前压低执行难度。 |
| **隔离窗口子代理** | 适合互不依赖的并行搜索或日志摸底。一旦把强耦合的多文件改码拆进独立子窗口，每次派活都要重新冷启动 Prefill，跨窗口靠摘要传话还会漏掉现场细节、拉爆总轮次。 |

`dsh-model-orchestrator` 面向 **DeepSeek Harness（`dsh@0.3.x`）** 换了一种切法：所有参与模型待在**同一条只追加（append-only）的会话轨迹**里。强模型先在只读态把根因和关键代码拍实，再把同轨迹方向盘交给低成本执行模型跑读写与单测，全程由运行时硬门控盯着，到点或遇错自动拉回强模型复核。

---

## 核心原理

### 把难度聚到前半段，在同一条轨迹上接力

1. **只读前置定方案（`plan` 阶段）**：新会话默认绑定 `planner` 强模型；开启 `blockWriteInLead`（默认 `true`）时会锁死写文件工具。强模型只能读源码、查上下文，摸清根因后调用 `delegate_execution`，把目标文件、关键代码片段、验收命令和止损条件（`Re-plan if`）一次性装进 `<brief>` 交棒。
2. **同轨迹切模型干体力活（`execute` 阶段）**：`delegate_execution` 解开写文件限制，同时调用 DSH 原生 `agent.model.select()`，把下一 `Step` 切到指定的 `executor` 模型。两边共用同一份 DSH 会话日志，执行模型直接看到强模型刚读过的所有文件和工具结果，零摘要折损。
3. **可选的只读独立终审（`review` 阶段）**：配置了 `reviewer` 角色时，可调用 `request_review` 切入受 `maxReviewSteps` 约束的只读审查阶段，专门核对跨文件契约、并发竞态、异常处理与安全边界。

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

- **为什么要分 `ReviewDue` 和 `PlanHandback` 两步**：触发复查后先留当前模型跑最后一轮「只放行 `return_to_lead`」的收尾 turn，让它主动交出已完成项、测试结果和卡点；只有当它无视门控直接回纯文本时，`PlanHandback` 才硬切回 `LEAD`。

### 切换与回收全靠运行时硬门控驱动

使用时只管按平时习惯提业务需求（比如「修好 `retry_budget.py` 的边界 bug 并跑通单测」），不用在提问里提模式名、模型名或交接工具。切换动作由插件内部的运行时机制闭环触发：

- **静态系统提示词（`model-orchestrator:policy`）**：通过 `ctx.systemPrompt.section()` 注册严格静态的角色与分工策略（不随 `phase`、步数或 `reviewDue` 变化），让阶段切换保留策略前缀；动态阶段变更与复查提醒仅通过只追加的 tool result 与 `agent/pre-step` 尾部 notice 消息传递。启用或关闭编排可能改变提示前缀，影响前缀 KV Cache。
- **工具硬门控（`ctx.tools.guard()`）**：
  - `plan` 与 `review` 阶段直接拦截写文件工具（默认含 `write`、`edit`、`apply_patch`、`str_replace_editor`、`Write`、`Edit`、`MultiEdit`，支持经 `writeTools` 自定义）。强模型就算想顺手直接改代码也会被拦回，只能走 `delegate_execution` 交棒。
  - `execute` 或 `review` 阶段一旦锁存 `reviewDue`，除 `return_to_lead` 外的**全部工具**都会被拒绝，逼当前模型先交出一份包含已完成项、测试结果和卡点的状态报告。
- **自动锁存 `reviewDue` 的触发条件**：
  - **步数上限（`reviewCadence`）**：执行阶段默认跑满 `15` 步触发（审查阶段由 `maxReviewSteps` 控制，默认 `8` 步）。该值与**执行模型的能力余量**直接相关：执行模型越强、越不易偏航且越会主动交回，阈值可调大；反之应调小。运维配置层设 `reviewCadence: 0` 可关闭周期复查；模型调 `delegate_execution` 传入的 `review_cadence` 覆盖值则强制要求为正整数（`1..maxAllowedReviewCadence`），防止模型自己把监督门控关掉。
  - **连续工具失败（`failureHandbackThreshold`）**：执行阶段工具连续报错达阈值（默认 `2` 次）立即锁存；门控自身的拦截和交接工具不计入失败，任一工具成功即归零。
  - **用户中途插话（`reviewOnUserMessage`）**：默认开启。执行阶段在 `agent/pre-step` 收到用户新消息时立即锁存，先把控制权拉回强模型评估需求变化。
- **`PlanHandback` 强制接管与防自重置**：
  - 锁存 `reviewDue` 后，假如执行模型无视门控、不调 `return_to_lead` 而直接回复纯文本，`PlanHandback` 会在该步结束时直接调用 `agent.model.select(planner)` 强切回强模型，并塞入 `[plan review]` 复查提醒。
  - 处于 `execute` 阶段时再次调 `delegate_execution`（或处于 `review` 阶段时再次调 `request_review`）会直接报错拒绝，堵死执行模型给自己重置步数预算的口子。

### 历史只追加才能保住前缀缓存

中途切模型省不省钱，取决于切回来那一下能不能命中前序 KV Cache：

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

1. **历史只追加，工具表固定不变**：对话消息和工具输出全程只往后追加，所有交接工具在插件启动时一次性注册，跨阶段绝不增删工具定义。`Planner → Executor → Planner` 切回强模型时，前序历史跟离开时逐字节一致，只要没超厂商缓存 TTL，首轮就能直接命中旧前缀缓存。
2. **DSH 原生隔离跨模型思考链**：DSH 底层的 `@earendil-works/pi-ai` 在 `transformMessages` 里按 `provider + api + model` 检查 `isSameModel`：
   - 切到异构模型（`!isSameModel`）时，自动摘除前序模型的 `thinking` 思考块，下游模型不用替别人的草稿付输入费，也不会学歪格式；
   - 切回原模型（`isSameModel`）时，逐字节保留它自己早先写下的 `thinking` 块与签名，保证推理连贯和缓存前缀命中。
3. **控制单会话参与模型的数量**：每往同一会话里多加一个新模型，它第一次接手时都要对当前累积历史做一次冷启动 Prefill。日常开发配 **一强一快两个模型（`planner` + `executor`）** 最划算，强弱单价差越大越省钱；只有涉及并发、契约或安全的高风险改动，才值得再挂第三个只读 `reviewer`。

---

## 怎么接入与使用

DSH 标准 `anthropic-messages`、`openai-completions` 和 `openai-responses` 协议下的模型开箱即用，不需要传命令行 `--patch` 参数，也不需要额外部署外部代理。

### 安装插件

```bash
dsh plugin --profile web add /absolute/path/to/dsh-model-orchestrator
```

### 在默认配置里声明角色

DSH 启动时会自动加载 `$DSH_HOME/cordis.patch.yml`（即 `~/.dsh/cordis.patch.yml`，对所有 profile 生效；只想对 Web 生效则写进 `~/.dsh/profiles/web/cordis.patch.yml`）。先在 Web 界面 `Settings -> Models`（或直接在 `cordis.patch.yml`）配好模型，再补上 `model-orchestrator`：

```yaml
# 可选关掉内置 plan-mode（其工具为 exit_plan_mode，与 delegate_execution 不重名），避免两套规划流程并存
- id: plan-mode
  disabled: true

- insert:
    - id: model-orchestrator
      name: dsh-model-orchestrator
      config:
        planner:
          provider: my-provider
          model: strong-planner-model
          reasoningEffort: high
        executors:
          fast:
            provider: my-provider
            model: fast-executor-model
            reasoningEffort: low
            description: "高频读写、构建与跑单测"
          standard:
            provider: my-provider
            model: balanced-executor-model
            reasoningEffort: medium
            description: "多文件常规实现"
        defaultExecutor: fast
        # 可选：配置只读审查角色后会自动注册 request_review 工具
        reviewer:
          provider: my-provider
          model: reviewer-model
          reasoningEffort: medium
        reviewCadence: 15
        maxAllowedReviewCadence: 50
        maxReviewSteps: 8
        failureHandbackThreshold: 2
        reviewOnUserMessage: true
        tracePath: ~/.dsh/orchestrator-trace.jsonl
```

只有一个执行模型时，也可以不写 `executors`，直接用单数简写 `executor: { provider, model, reasoningEffort? }`。

### 启动验证

先看一眼合并后的配置树确认挂载无误，再正常启动：

```bash
dsh --profile web --dump-config
dsh web
```

跑批处理或自动化评测可直接用 `headless` 模式：

```bash
dsh headless --permission-mode workspace-write --approval-policy never "修复失败的单元测试"
```

### 运行时用 `/orch` 命令热换模型

日常调优不想每次改 YAML 重启时，直接在 DSH Web 或 TUI 聊天框敲 `/orch` 斜杠命令即可实时改绑模型。命令由宿主直接执行，不消耗大模型 Token，会校验 `ctx.llm` 模型目录并原子写入 `$DSH_HOME/orchestrator-overrides.json`，下次重启继续生效：

- `/orch status`：查看当前会话所处阶段、已跑步数与各角色当前绑定的模型；
- `/orch models`：列出当前 DSH 已挂载的全部 `<provider>/<model>` 路由；
- `/orch planner <provider>/<model> [effort]`：热切换规划模型（当前若处于 `plan` 阶段立即生效）；
- `/orch executor [档位名] <provider>/<model> [effort]` 与 `/orch default <档位名>`：修改默认执行模型，或新增、切换命名执行档位；
- `/orch reviewer <provider>/<model> [effort] | off`：随时开启、更换或关闭只读审查角色；
- `/orch cadence <步数>` / `/orch phase <lead|plan|execute> [档位名]` / `/orch reset`：调整周期复查步数、手动翻转当前会话阶段，或清空持久化覆盖项恢复 YAML 初始配置。

其他插件也可通过 `await ctx.modelOrchestrator.updateRoles(patch, { agent })` 编程修改角色绑定。

### 跨协议兼容留意项

- **Anthropic 与 OpenAI 标准协议**：MiniMax、DeepSeek、Claude、OpenAI 等标准接口直连即用。
- **Gemini 3+/4 的 `thoughtSignature` 校验**：部分套了 OpenAI 兼容壳的网关把签名放在非标字段 `extra_content.google.thought_signature` 里，或者严格校验异构历史 `toolCall` 签名的 Gemini 3+/4 端点，跨模型切换时需要网关或 Adapter 侧补 `"skip_thought_signature_validator"` 兜底。

---

## 上线前用真实账单做同题对比

打开 `tracePath` 后，每次阶段切换、门控拦截和单步完成都会以非阻塞方式写入 JSONL，包含 `sourceProvider`、`sourceModel`、`activeExecutor`、`inputTokens`、`cacheReadTokens`、`outputTokens` 和 `reasoningTokens`。

建议挑 5–10 道真实多文件任务，拿「纯强模型」跟「Model Orchestrator 编排」同题跑对比，重点核对四项指标：

- **一次通过率**：不靠人工兜底的编译与测试通过率不能掉；
- **实际账单金额**：按各模型 `(未缓存输入 × 输入单价) + (cacheReadTokens × 缓存单价) + (outputTokens × 输出单价)` 算真账，别只看总 Token 数；
- **强模型回切缓存命中率**：看每次 `return_to_lead` 切回强模型首轮的 `cacheReadTokens / (inputTokens + cacheReadTokens)`；
- **门控触发分布**：统计 `plan_mode_gate_denied`、`review_due_latched` 与 `plan_handback` 频次，据此把 `reviewCadence` 调到贴合自家仓库复杂度的步数。
