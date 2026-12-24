# 共享轨迹多模型编排（Plan-Execute）技术方案

## 1. 背景与第一性原理

在一个真实的长程软件工程任务中，不同步骤所需的认知难度极不均匀：
- **高难度决策峰（约占 10%–20% 步数）**：跨文件调用链摸底、根因定位、接口契约设计、核心算法草拟、以及阶段性边界复查与纠偏。
- **高 IO 常规执行（约占 80%–90% 步数）**：读文件、按明确方案批量改码、跑编译/Linter/单元测试、翻日志——随着上下文增长，这些步骤消耗了全任务绝大部分的输入 Token。

常见多模型省钱方案存在三类结构性瓶颈：

| 方案 | 核心瓶颈 |
| :--- | :--- |
| **入口静态路由（Static Router）** | 首轮无法预判长程任务中途的复杂度漂移；只要中间有一步非强模型不可，整场会话就无法降本。 |
| **每轮外部路由（Per-turn Router）** | 轻量分类器面对十万级上下文猜测“下一步难不难”容错率极低——漏判一次关键决策即导致后续数十轮偏航，且无法前置简化任务。 |
| **隔离窗口子代理（Isolated Subagents）** | 适合互不依赖的并行只读探索或防上下文污染；但若把强耦合多文件改码硬拆进独立子窗口，会造成冷启动重复 Prefill、摘要交接丢细节与总轮次膨胀。 |

### 核心思路：改分布 + 同轨迹一刀切 + 硬门控切回

1. **前置降难（改分布）**：会话默认启动在强模型（`planner`）的**只读规划态**，先摸清现场并把根因、目标文件、核心代码片段/契约、验证命令与止损条件（`Re-plan if`）一次性拍实。
2. **同轨迹无缝切换**：在同一条追加式（append-only）会话历史里，将后续高 IO 读写、编译与单测直接交给高速低成本模型（`executor`）接力，**不拆独立窗口、不靠摘要传话**。
3. **硬门控防偏航**：弱模型连续执行会累积误差，且往往意识不到自己何时该停手。通过运行时硬门控（步数周期上限、连续失败熔断、用户插话拦截与 `PlanHandback` 强制兜底）定期将方向盘拉回强模型复核，1–2 轮纠偏后继续推进或收尾。

---

## 2. 为什么不需要用户主动提示切换？

真实使用中，用户只需正常下达业务指令（例如：`修复某某模块的 bug 并跑通单测`），**无需在提问中提及任何模式名、模型名或工具名**。自动切换完全由插件在后台闭环驱动：

1. **会话初始化自动绑定强模型**：`agent/created` 触发时自动执行 `agent.model.select(planner)`，并进入 `plan` 态。
2. **系统提示词自动注入阶段职责**：`ctx.systemPrompt.section('plan-execute:policy')` 动态告知当前模型所处阶段、可用执行档位及交接条件。
3. **写工具硬拦截倒逼交棒（`plan_mode_gate`）**：在 `plan` 态下，插件通过 `ctx.tools.guard()` **硬拒绝一切文件修改工具**（`write`、`edit`、`apply_patch`、`str_replace_editor` 等）。即使强模型试图自己直接改代码，也会立刻收到门控拒绝并按指引调用 `exit_plan_mode` 将方案交给执行模型。
4. **执行异常/到点自动拉回**：执行模型若顺利跑通测试可直接交付；一旦触达步数上限、连续失败达阈值或用户中途插话，运行时自动锁死除 `enter_plan_mode` 外的全部工具（若模型忽略门控只回纯文本，`PlanHandback` 直接强制切回强模型）。

---

## 3. 系统架构（控制面与数据面分层）

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                         单会话共享轨迹 (Session)                         │
│     Append-only 事件流 + 跨阶段静态工具目录（保活前缀 KV Cache）          │
└───────────────────┬─────────────────────────────────┬───────────────────┘
                    │                                 │
                    ▼                                 ▼
┌───────────────────────────────────┐   ┌─────────────────────────────────┐
│     控制面 (本插件实现)            │   │   数据面 (DSH + pi-ai 内置能力)  │
│  • 角色配置 (planner /            │   │  • 单 Step 模型绑定冻结          │
│    executors / reviewer?)         │   │    (LlmRuntime.prepareCall)     │
│  • 原生切换 agent.model.select()  │   │  • 跨模型思考链自动隔离          │
│  • 静态交接工具:                   │   │    (!isSameModel 自动剥离对方   │
│    exit_plan_mode /               │   │     thinking，保留自身思考链)    │
│    enter_plan_mode /              │   │  • 原生 replayState 与前缀缓存   │
│    request_review?                │   │  • Token Usage 统计上报          │
│  • 硬门控 ctx.tools.guard()       │   └────────────────┬────────────────┘
│  • 三路 reviewDue 锁存 +          │                    │
│    PlanHandback 强制兜底          │                    │
└───────────────────┬───────────────┘                    │
                    └─────────────────┬──────────────────┘
                                      ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                        可观测账本 (tracePath JSONL)                     │
│  记录每次切换、阶段、门控拦截、来源模型、输入/缓存命中/输出/思考 Token    │
└─────────────────────────────────────────────────────────────────────────┘
```

### 为什么采用显式交接工具（`exit_plan_mode` / `enter_plan_mode`）？

LLM 本身无法修改外层运行时下一轮调用的模型，必须向 Harness 发出明确信号。相比“正文约定字符串标记”或“外部每轮打分器”：
- **零误触发**：讨论代码或文档时不会因正文中恰好出现标记词而误切模型；
- **结构化交接单校验**：强制要求非空 `<plan>`（含具体文件、代码片段、验收命令）与非空 `<report>`（含已完成项、测试输出、阻塞点）；
- **可被硬门控精确锁定**：当 `reviewDue=true` 时，门控可以精准做到“仅放行 `enter_plan_mode`、拒绝其余所有工具”；
- **静态工具目录不破缓存**：所有配置开启的交接工具在插件启动时一次性注册，跨阶段绝不动态增删，保证工具 Schema 前缀逐字节稳定。

---

## 4. 状态机与监督护栏细节

```text
          exit_plan_mode(plan, executor?, review_cadence?)
  ┌──────┐ ──────────────────────────────────────────────► ┌─────────┐
  │ PLAN │                                                 │ EXECUTE │
  │(只读)│ ◄────────────────────────────────────────────── │ (可读写)│
  └──┬───┘      enter_plan_mode(reason) / PlanHandback     └────┬────┘
     │ ▲                                                        │
     │ │  enter_plan_mode(reason)                               │
     │ │  或 PlanHandback                                       │
     ▼ │                                                        │
  ┌────────┐ ◄──────────────────────────────────────────────────┘
  │ REVIEW │          request_review(scope, summary?)
  │ (只读) │          [仅在配置了 reviewer 角色时启用]
  └────────┘
```

### 五道硬护栏

1. **`plan` 与 `review` 阶段严格只读**
   - `ctx.tools.guard()` 自动拦截 `write`、`edit`、`apply_patch`、`str_replace_editor`、`Write`、`Edit`、`MultiEdit`（支持通过 `writeTools` 自定义扩展）。
2. **防预算自重置与禁关门控**
   - 在 `execute` 态再次调用 `exit_plan_mode`（或在 `review` 态再次调用 `request_review`）直接报错拒绝，防止执行模型重置自己的步数预算；
   - 仅允许运维配置层将 `reviewCadence` 设为 `0` 关闭周期复查；**模型调用工具传入的 `review_cadence` 必须为正整数（`>= 1` 且不超过 `maxAllowedReviewCadence`）**，防止模型自行关闭监督门控。
3. **三路 `reviewDue` 检查点锁存**
   - **步数周期（`reviewCadence`）**：默认 `15` 步（`review` 态对应 `maxReviewSteps`，默认 `8` 步）；
   - **连续工具失败（`failureHandbackThreshold`）**：默认连续失败 `2` 次立即锁存（门控拒绝与交接工具本身不计入失败，任一次工具成功即清零计数）；
   - **用户中途插话（`reviewOnUserMessage`）**：默认开启；`execute` 态在 `agent/pre-step` 检测到用户新消息时立即锁存，确保需求变更由强模型先审视。
4. **两段式强制回收（`门控锁死` → `PlanHandback`）**
   - 第一段：`reviewDue` 锁存后注入 `[plan review due]` 提示，门控拒绝除 `enter_plan_mode` 外的一切工具，逼当前模型先交出结构化现场报告；
   - 第二段（`PlanHandback`）：若当前模型无视门控直接回复纯文本（未调 `enter_plan_mode`），`onAssistantStepCompleted` 立即强制调用 `agent.model.select(planner)` 将下一轮切回强模型，并注入强制接管警告。
5. **会话持久化与断点恢复**
   - 每次状态变更写入紧凑的 `plan-execute/state` 会话事件（若底层存储不接受自定义事件则自动无损降级为内存态），会话 Resume 时通过 `replayStateFromEvents` 精确还原阶段、当前执行角色与步数计数。

---

## 5. 跨模型思考链隔离、KV Cache 保活与成本边界

频繁切换模型最怕“打碎前缀缓存导致全量重算，把省下的差价全吐回去”。本架构在 DSH 上能保住高缓存命中率，依赖三条底层机制：

1. **历史只追加不原地篡改**：对话正文、工具调用与工具输出全程共享且只追加；工具定义列表全程静态不变。因此当 `Model A → Model B → Model A` 切回 `Model A` 时，前序历史前缀与离开时逐字节一致，首轮即可直接命中 `Model A` 上一次的前缀缓存（只要未超厂商缓存 TTL）。
2. **DSH 原生跨模型思考链隔离**：DSH 底层的 `@earendil-works/pi-ai` 在组装请求（`transformMessages`）时按 `provider + api + model` 判定 `isSameModel`：
   - **异构模型（`!isSameModel`）**：自动剥离对方的 `thinking` 思考块，避免下游模型为无关草稿多付输入 Token 或误将其当作普通正文模仿；
   - **同模型回切（`isSameModel`）**：逐字节保留该模型自己早先生成的 `thinking` 块与签名，保证推理连续性与缓存前缀一致。
3. **多模型扩展的冷启动边界**：
   - 每向同一会话引入 1 个新模型，该模型首次接手时都要对当前累积上下文付一次**冷启动 Prefill**；
   - **最佳实践**：日常研发以 **2 个模型（强 `planner` + 低成本高速 `executor`）** 为性价比甜点；仅在高风险并发/契约/安全改动收尾时按需引入第 3 个只读 **`reviewer`**，避免在单会话内配置过多模型频繁横跳。

### 厂商协议兼容说明

- **标准 `anthropic-messages` 与 `openai-completions` / `openai-responses` 协议**（如 MiniMax、DeepSeek、Claude、OpenAI 等）：在 DSH 中**原生开箱即用，无需任何外部代理**。
- **部分 Gemini 端点的 `thoughtSignature` 注意事项**：
  - 若使用套了 OpenAI 兼容壳、将签名放在非标字段 `extra_content.google.thought_signature` 的网关，标准 OpenAI 驱动不会自动回放该非标字段，需网关/代理侧补齐；
  - 若使用严格强制校验历史异构 `toolCall` 签名的 Gemini 3+/4 端点，跨模型切换时需对无签名的异构工具调用补充 `"skip_thought_signature_validator"` 兜底。

---

## 6. DSH 默认开箱接入流程（零 `--patch` 参数、零外部代理）

DSH 默认会自动加载 `$DSH_HOME/cordis.patch.yml`（即 `~/.dsh/cordis.patch.yml`，全局生效）或 `~/.dsh/profiles/<profile>/cordis.patch.yml`（单 profile 生效）：

1. **安装插件到目标 profile**：
   ```bash
   dsh plugin --profile web add /absolute/path/to/dsh-plugin-plan-execute
   ```
2. **配置模型与编排策略**：在 Web 界面 `Settings -> Models` 添加模型（或直接写在 `~/.dsh/cordis.patch.yml`），并在 `~/.dsh/cordis.patch.yml` 中启用 `plan-execute`（参考仓库内 [examples/plan-execute.patch.yml](../examples/plan-execute.patch.yml)）：
   ```yaml
   - id: plan-mode
     disabled: true

   - insert:
       - id: plan-execute
         name: dsh-plugin-plan-execute
         config:
           planner:
             provider: minimax-cn
             model: MiniMax-M4
           executors:
             flash:
               provider: minimax-cn
               model: MiniMax-M3.1-Flash
               description: "fast coding, builds, and unit tests"
             standard:
               provider: minimax-cn
               model: MiniMax-M3
               description: "multi-file implementation"
           defaultExecutor: flash
           reviewCadence: 15
           failureHandbackThreshold: 2
           reviewOnUserMessage: true
           tracePath: ~/.dsh/plan-execute-trace.jsonl
   ```
3. **直接启动使用（无需任何额外命令行参数）**：
   ```bash
   dsh web
   ```

---

## 7. 真账 A/B 评测方法论

上线到具体业务仓库前，建议抽取 5–10 道真实多文件研发任务，结合 `tracePath` 输出的 JSONL 账本同题对比「纯强模型」与「Plan-Execute 编排」：
1. **质量门禁**：单元测试/构建一次通过率不得回退；
2. **真实花费核算**：按各模型实际 `(未缓存输入 × 输入单价) + (cacheReadTokens × 缓存单价) + (outputTokens × 输出单价)` 计算总账单，而非只看原始 Token 总数；
3. **缓存健康度**：检查每次 `enter_plan_mode` 切回强模型首轮的 `cacheReadTokens / (inputTokens + cacheReadTokens)` 命中率；
4. **监督门控健康度**：观察 `plan_mode_gate_denied`、`review_due_latched`（`cadence_cap` / `consecutive_failures` / `user_message`）与 `plan_handback` 触发频次，据此微调 `reviewCadence`。
