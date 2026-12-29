# Shared-Trajectory Model Orchestrator Design

English | [简体中文](DESIGN.zh-CN.md)

## Background: Intelligence Demand Is Uneven Across a Task

A typical multi-step software engineering session mixes steps with sharply different reasoning demands:

- **High-intelligence decision steps (~10–20% of steps)**: open-ended exploratory research, requirement clarification, design trade-offs, cross-module contracts, core code snippets or pseudocode, and mid-run review/course-correction.
- **Routine execution steps (~80–90% of steps)**: steps that follow established direction without needing frontier reasoning. In coding tasks, common examples include **directed** reads/searches, batch edits, builds/test loops, and log inspection — and they account for most cumulative input tokens as context grows.

Even actions with the same tool name differ sharply by phase: **exploratory reading** stays on the Lead model, whereas **directed reading/editing/testing** after the path is locked moves to the Executor. The split boundary is **intelligence demand**, not "plan prose vs. writing code" and not IO volume alone. The capability and price gap between Lead and Executor must also be large enough to justify switching; when the gap is narrow, simpler strategies often win on cost.

---

## What Problem This Solves

Existing multi-model cost-reduction patterns each break down on long-horizon coding tasks:

| Pattern | Where It Breaks Down |
| --- | --- |
| **Task-entry static router** | Complexity shifts mid-task. If step 25 needs frontier reasoning, locking one model at step 1 either fails the task or forfeits all savings. |
| **Per-turn external classifier** | Judging step difficulty over a 100K-token context has near-zero fault tolerance. Misrouting a single pivotal decision derails dozens of subsequent steps, and a passive router cannot front-load design to make execution easier. |
| **Isolated-window subagents** | Effective for parallel read-only search or log triage, but splitting tightly coupled multi-file edits across separate context windows incurs cold-start prefill overhead, drops crucial details across summaries, and inflates total turn counts. |

`dsh-model-orchestrator` addresses this inside **DeepSeek Harness (`dsh@0.3.x`)** by keeping every participating model on **one shared, append-only session trajectory**, front-loading design onto a read-only **Planner**, offloading routine IO onto a fast **Executor**, and enforcing deterministic runtime checkpoints so execution cannot drift unchecked.

---

## How It Works

### Reshaping the Task Curve on One Trajectory

1. **Read-only front-loading (`plan` phase)**: Every fresh session starts on the configured `planner` model. When `blockWriteInLead` is `true` (default), mutating file tools are blocked at the runtime boundary, so the Planner investigates the codebase read-only and produces a concrete `<brief>` containing target file paths, key code snippets or contracts, verification commands, and explicit `Re-plan if` stop conditions.
2. **Same-trajectory handoff (`execute` phase)**: Calling `delegate_execution` unlocks file editing and binds the next step to the selected `executor` model via DSH's native `agent.model.select()`. Because both models read from the exact same append-only DSH session log, the Executor sees every file read and tool output already gathered, with zero summary loss.
3. **Optional read-only verification (`review` phase)**: When a `reviewer` role is configured, `request_review` switches the session into a read-only review phase bounded by `maxReviewSteps` to inspect contracts, concurrency, error handling, and security before concluding.

Every session moves through three explicit phases on a single trajectory, so switching models never spins up a separate sub-window or drops tool history:

```mermaid
stateDiagram-v2
    [*] --> LEAD : New session (initSessionWithPlanner)
    LEAD --> EXECUTE : delegate_execution(brief, executor?, review_cadence?)
    EXECUTE --> LEAD : return_to_lead(report) / PlanHandback
    LEAD --> REVIEW : request_review(scope, summary?)
    EXECUTE --> REVIEW : request_review(scope, summary?)
    REVIEW --> LEAD : return_to_lead(report) / PlanHandback
    REVIEW --> EXECUTE : delegate_execution(brief, executor?)
    state EXECUTE {
        [*] --> Running
        Running --> ReviewDue : cadence cap / 2x tool errors / user input
        ReviewDue --> [*] : return_to_lead required (else forced PlanHandback)
    }
```

- **Why `ReviewDue` precedes `PlanHandback`**: Keeping the active model for one final locked turn lets it hand back a structured summary (completed edits, test output, open blockers) instead of switching abruptly. Only if it ignores the gate does `PlanHandback` force the return to `LEAD`.

### Runtime Supervision Without User Prompting

Users issue ordinary task prompts ("fix the bug in `retry_budget.py` and make tests pass") without naming modes, models, or handoff tools. Transitions are driven automatically by four runtime mechanisms:

- **Static system-prompt policy (`model-orchestrator:policy`)**: Registered as a strictly static section (independent of `phase`, step count, and `reviewDue`) so phase switches preserve the policy prefix; dynamic transitions and checkpoint notices flow exclusively through append-only tool results and `agent/pre-step` trailing notice messages.
- **Hard tool gate (`ctx.tools.guard()`)**:
  - In `plan` and `review` phases, mutating tools (`write`, `edit`, `apply_patch`, `str_replace_editor`, `Write`, `Edit`, `MultiEdit` — customizable via `writeTools`) are rejected before execution. Even if the Planner tries to edit files directly, the gate blocks the call and directs it to `delegate_execution`.
  - Whenever `reviewDue` latches in `execute` or `review` phase, **every** tool except `return_to_lead` is rejected, compelling the active model to submit a structured status report.
- **Deterministic `reviewDue` checkpoint triggers**:
  - **Step cadence (`reviewCadence`)**: Defaults to `15` steps in `execute` phase (`maxReviewSteps` defaults to `8` in `review` phase). Tune this to the **Executor's capability margin**: stronger executors drift less and hand back more reliably, allowing larger cadences. Operators may set `reviewCadence: 0` in config to disable periodic checkpoints, whereas model-supplied `review_cadence` overrides must be positive integers (`1..maxAllowedReviewCadence`) so a model can never disable its own supervision gate.
  - **Consecutive tool failures (`failureHandbackThreshold`)**: Defaults to `2` consecutive failed tool runs in `execute` phase (gate denials and handoff tools are excluded; any succeeding tool resets the counter).
  - **User interjection (`reviewOnUserMessage`)**: Defaults to `true`. New user input arriving during `execute` phase latches `reviewDue` at `agent/pre-step` so the Planner evaluates requirement changes first.
- **`PlanHandback` fallback & anti-reset guard**:
  - If `reviewDue` is latched and the active model ignores the gate by replying with plain text instead of calling `return_to_lead`, `PlanHandback` forcibly switches `agent.model.select(planner)` for the next step and injects a `[plan review]` warning.
  - Calling `delegate_execution` while already in `execute` phase (or `request_review` while in `review` phase) is rejected so an executor cannot reset its own step budget.

Enabling or disabling orchestration can change the prompt prefix and affect prefix KV caching.

### Preserving Prefix KV Cache Across Model Switches

Switching models mid-session only saves money if prefix caches survive across transitions:

```mermaid
sequenceDiagram
    participant U as User
    participant H as DSH Host + Orchestrator
    participant L as LEAD (Strong Model)
    participant E as EXECUTOR (Fast/Cheap Model)
    participant Log as Append-Only Session Log

    Note over H,Log: Static systemPrompt section (prefix KV cache safe)
    U->>H: Normal task prompt (no mode hints)
    H->>L: Step 1..k (writes gated if blockWriteInLead=true)
    L->>Log: Read files, design contracts, core snippets
    L->>H: delegate_execution(brief, executor?)
    H->>H: agent.model.select(executor)
    H->>E: Same full history + brief tool result
    E->>Log: Edits, builds, tests (zero summary loss)
    alt Checkpoint latched (reviewCadence / 2x failures / user msg)
        H->>E: Refuse all tools except return_to_lead
        E->>H: return_to_lead(report) (or forced PlanHandback)
    end
    H->>H: agent.model.select(planner)
    H->>L: Review actual diffs & conclude
```

1. **Append-only history & static tool catalog**: Conversation history is never rewritten in place, and all configured handoff tools are registered once at startup. When control moves `Planner → Executor → Planner`, the Planner's historical prefix matches its previous turn byte-for-byte, enabling immediate prefix-cache hits on the first step back (within the provider's cache TTL).
2. **Native cross-model thinking isolation**: DSH's `dsh-llm-pi-ai` normalizes messages through `@earendil-works/pi-ai` (`transformMessages`), checking `isSameModel` (`provider + api + model`):
   - Foreign `thinking` blocks (`!isSameModel`) are stripped automatically, preventing downstream models from paying input tokens for another model's reasoning chain or mimicking its style;
   - Same-model `thinking` blocks and signatures (`isSameModel`) are preserved verbatim.
3. **Cold-start prefill boundary**: Each distinct model added to a session pays a one-time cold-start prefill over the accumulated history. Pairing **two models (`planner` + `executor`)** with a clear price gap (e.g., 5×–30×) is the default sweet spot; add a third `reviewer` model only for high-risk changes where independent verification justifies one extra prefill.

---

## Usage & Default Setup in DSH

Standard `anthropic-messages`, `openai-completions`, and `openai-responses` providers in DSH work out of the box with no CLI `--patch` flags and no external proxy processes.

### 1. Install the Plugin

```bash
dsh plugin --profile web add file:/absolute/path/to/dsh-model-orchestrator
```

### 2. Configure roles in the Web profile

Configure models in DSH under `Settings → Models`. The bundle already inserts `model-orchestrator`. Override that row by `id` in `~/.dsh/profiles/web/cordis.patch.yml`. If you previously inserted it manually, keep your roles and settings and replace the duplicate insert with the structure below. Each override replaces the entire `config`. The shared `~/.dsh/cordis.patch.yml` loads later and may override profile settings. See the [full example](../examples/model-orchestrator.patch.yml).

```yaml
# Optionally disable built-in plan-mode (its tool is `exit_plan_mode`, so no name collision with `delegate_execution`) to avoid two separate planning flows
- id: plan-mode
  disabled: true

- id: model-orchestrator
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
        description: "high-IO edits, builds, and test runs"
      standard:
        provider: my-provider
        model: balanced-executor-model
        reasoningEffort: medium
        description: "multi-file implementation"
    defaultExecutor: fast
    # Optional third read-only role (registers `request_review`)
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

Single-executor shorthand is also supported via `executor: { provider, model, reasoningEffort? }` in place of `executors`.

### 3. Verify and Run

```bash
dsh --profile web --dump-config
dsh web
```

For batch runs or CI, install and configure the plugin in the headless profile as well.

```bash
dsh headless --permission-mode workspace-write --approval-policy never "Fix the failing unit tests"
```

### 4. Hot-Swapping Models at Runtime (`/orch` Command & API)

To change bound models without editing YAML or restarting `dsh web`, use the built-in `/orch` slash command in the Web/TUI composer (validated against `ctx.llm` catalogs and atomically persisted to `$DSH_HOME/orchestrator-overrides.json`):

- `/orch status` — inspect current session phase, step count, and bound models
- `/orch models` — list every registered `<provider>/<model>` route
- `/orch planner <provider>/<model> [effort]` — switch Planner immediately
- `/orch executor [tier] <provider>/<model> [effort]` & `/orch default <tier>` — add or switch Executor tiers
- `/orch reviewer <provider>/<model> [effort] | off` — enable, switch, or disable the Reviewer
- `/orch cadence <n>` / `/orch phase <lead|plan|execute> [executor]` / `/orch reset` — tune cadence, flip phase manually, or restore YAML defaults

Other plugins can also mutate roles via `await ctx.modelOrchestrator.updateRoles(patch, { agent })`.

### Protocol Compatibility Notes

- **Anthropic & OpenAI protocols**: Native `anthropic-messages`, `openai-completions`, and `openai-responses` routes work directly without shims.
- **Gemini 3+/4 `thoughtSignature` edge case**: OpenAI-compatible Gemini wrappers that place signatures in non-standard `extra_content.google.thought_signature` fields, or strict Gemini 3+/4 endpoints that reject unsigned historical tool calls from foreign models, require adapter or proxy support (such as `"skip_thought_signature_validator"` fallback).

---

## Measuring Real Cost & Quality (A/B Evaluation)

Enable `tracePath` to write non-blocking JSONL records for every phase transition, gate denial, and completed step (capturing `sourceProvider`, `sourceModel`, `activeExecutor`, `inputTokens`, `cacheReadTokens`, `outputTokens`, and `reasoningTokens`).

When benchmarking **Pure Planner** against **Model Orchestrator** across 5–10 multi-file tasks, evaluate:

1. **Task pass rate**: build and test pass rate without human intervention;
2. **Billed cost**: `(uncached_input * input_price) + (cache_read * cached_input_price) + (output * output_price)` per model rather than raw token totals;
3. **Planner cache recovery**: `cacheReadTokens / (inputTokens + cacheReadTokens)` on the first Planner step after `return_to_lead`;
4. **Gate behavior**: frequency of `plan_mode_gate_denied`, `review_due_latched` (`cadence_cap`, `consecutive_failures`, `user_message`), and `plan_handback` events to tune `reviewCadence`.
