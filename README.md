# dsh-model-orchestrator

English | [简体中文](README.zh-CN.md)

A zero-runtime-dependency **Node.js + TypeScript** plugin for **shared-trajectory model orchestration** in **DeepSeek Harness (`dsh@0.3.x`)**.

Companion to [agent-model-orchestrator](https://github.com/JuanJuanQingQuan/agent-model-orchestrator) (subagent role & `PreToolUse` guard installer for Claude Code and Codex).

In long-horizon tasks, intelligence demand is uneven: only ~10–20% of steps require frontier reasoning (root-cause analysis, trade-offs, contracts, core code snippets, course-correction), while ~80–90% are routine execution steps (for example, reading files, applying batch edits, running builds/tests, or checking logs). `dsh-model-orchestrator` splits by **intelligence demand** rather than "plan vs. code": a strong **Lead** model handles key decisions and writes core code snippets/pseudocode, handing routine execution to one or more fast **Executors** (plus an optional read-only **Reviewer**) on **one shared append-only session trajectory**, switching per step via `agent.model.select()` under hard supervision checkpoints.

Read the full architecture and design guide: [docs/DESIGN.md](docs/DESIGN.md) | [docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md).

## Runtime Hook Flow

At runtime, the plugin registers a static policy section, intercepts tool calls with `ctx.tools.guard()`, tracks errors and step caps via DSH lifecycle events, and exposes `/orch` for zero-token hot-swapping:

```mermaid
flowchart TB
    Init["agent/created"] --> Sel["agent.model.select(planner)<br/>(LEAD phase)"]
    SP["ctx.systemPrompt.section()<br/>static policy"] -. "never mutates" .-> Step["Model Step"]
    Sel --> Step

    Step --> |"tool call"| Gate["ctx.tools.guard()"]
    Gate --> |"blocked: LEAD/REVIEW write<br/>or reviewDue latched"| Step
    Gate --> |"handoff tool"| Handoff["delegate_execution / request_review / return_to_lead<br/>→ agent.model.select(next role)"]
    Gate --> |"normal tool"| Res["tools/result<br/>(track consecutiveFailures)"]

    Step --> |"assistant/message"| Ev["session/event<br/>(step count / PlanHandback)"]
    Res -. "2x errors → reviewDue" .-> Pre["agent/pre-step<br/>(trailing notice only)"]
    Ev -. "cadence cap → reviewDue<br/>or forced PlanHandback" .-> Pre
    U["New User Input"] -. "reviewOnUserMessage" .-> Pre
    Pre --> Step

    Cmd["/orch command"] -. "hot-swap & persist<br/>orchestrator-overrides.json" .-> Sel
```

- **No core session-log pollution**: Active phase state stays in memory; optional `tracePath` writes a separate JSONL cost ledger.
- **Static prefix, dynamic tail**: Only tool results and trailing `agent/pre-step` notices change across phases, protecting prefix KV caches.

For the phase state machine, prefix KV cache sequence diagram, and intelligence-demand design rationale, see [docs/DESIGN.md](docs/DESIGN.md) | [docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md).

## Highlights

- **Same-trajectory model switching (vendor-agnostic)**: Works with any provider and model configured in DSH. Both models share one append-only session history with a static tool catalog, avoiding isolated-subagent summary loss and preserving prefix KV caches.
- **Zero-prompt automatic handoffs**: Users write normal task prompts. Sessions start in read-only `plan` mode; mutating tools are blocked by `ctx.tools.guard()`, guiding the Planner to investigate first and hand off a concrete `<brief>` via `delegate_execution`.
- **Hard supervision checkpoints (`reviewDue` + `PlanHandback`)**: Execution automatically latches a review checkpoint when hitting `reviewCadence` (default `15` steps), `failureHandbackThreshold` (default `2` consecutive tool errors), or new user input. Once latched, all tools except `return_to_lead` are refused; if the model replies with plain text instead, `PlanHandback` forcibly returns control to the Planner.
- **Named multi-executor tiers & optional reviewer**: Configure a single `executor` or a map of named `executors` (e.g., `fast`, `standard`), plus an optional read-only `reviewer` (`request_review`).
- **Hot-swap models without restarting (`/orch` slash command)**: Inspect or switch `planner`, `executors`, `reviewer`, `reviewCadence`, or active session phase directly from the DSH Web/TUI chat input box with zero LLM token cost, persisted automatically to `$DSH_HOME/orchestrator-overrides.json`.
- **In-memory state & JSONL cost ledger**: Keeps active phase state in memory (without appending unknown custom events to DSH's strict session log), replays legacy `model-orchestrator/state` events if present, and optionally logs per-step token and cache-read metrics to `tracePath`.

## Let Your Agent Install It

Paste this prompt into DSH (or Claude Code / Codex):

```text
Read https://github.com/JuanJuanQingQuan/dsh-model-orchestrator/blob/main/AGENT_INSTALL.md, inspect my local DSH profiles and configured models (without printing secrets), propose a Lead/Executor role mapping for my confirmation, then build, register the plugin, back up and update cordis.patch.yml, and verify with --dump-config.
```

See the full playbook in [AGENT_INSTALL.md](AGENT_INSTALL.md).

## Quick Start

### 1. Build & Install into a DSH Profile

```bash
npm install --legacy-peer-deps
npm run build
dsh plugin --profile web add /absolute/path/to/dsh-model-orchestrator
```

### 2. Add to `~/.dsh/cordis.patch.yml`

DSH loads `~/.dsh/cordis.patch.yml` automatically across profiles (or use `~/.dsh/profiles/web/cordis.patch.yml` for `web` only). Configure your models in `Settings -> Models` or `cordis.patch.yml`, then enable `model-orchestrator` (see [examples/model-orchestrator.patch.yml](examples/model-orchestrator.patch.yml)):

```yaml
# Optionally disable built-in plan-mode (its tool is `exit_plan_mode`, so no name collision with `delegate_execution`) to avoid two separate planning flows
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
            description: "high-IO edits, builds, and test runs"
          standard:
            provider: <your-executor-provider>
            model: <your-executor-model>
            reasoningEffort: medium
            description: "multi-file implementation"
        defaultExecutor: fast
        reviewCadence: 15
        failureHandbackThreshold: 2
        reviewOnUserMessage: true
        tracePath: ~/.dsh/orchestrator-trace.jsonl
```

For a single executor, pass `executor: { provider, model, reasoningEffort? }` instead of `executors`.

### 3. Verify and Launch

```bash
dsh --profile web --dump-config
dsh web
```

## Runtime Model Switching (`/orch` Slash Command)

Inside the DSH Web UI or TUI composer, type `/orch` to inspect or hot-swap roles immediately (runs on the host with zero LLM token usage, validates against mounted catalogs, and persists to `$DSH_HOME/orchestrator-overrides.json`):

```text
/orch status                                        Show current session phase, step count, and bound models
/orch models                                        List all available <provider>/<model> routes in DSH
/orch planner <provider>/<model> [effort]           Switch planner model (e.g. /orch planner my-prov/strong-v2 high)
/orch executor [name] <provider>/<model> [effort]   Update default executor or add/update named tier [name]
/orch default <name>                                Change the default executor tier
/orch reviewer <provider>/<model> [effort] | off    Enable, switch, or disable the read-only reviewer role
/orch cadence <n>                                   Set reviewCadence step cap (0 disables periodic review)
/orch phase <lead|plan|execute> [executor]          Manually flip the current session phase
/orch reset                                         Clear persisted overrides and restore initial YAML config
```

Other DSH plugins can also call `ctx.modelOrchestrator.updateRoles(patch, { agent })` and `ctx.modelOrchestrator.resetRoles({ agent })` programmatically.

## Configuration Reference

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `planner` | Yes | — | `{ provider, model, reasoningEffort?, description? }` |
| `executor` | Conditional | — | Single executor role (mutually exclusive with `executors`) |
| `executors` | Conditional | — | Named map of executor roles selectable via `delegate_execution` |
| `defaultExecutor` | No | `'default'` or first key | Default key when using `executors` |
| `reviewer` | No | `null` | Optional read-only reviewer role (registers `request_review`) |
| `reviewCadence` | No | `15` | Execution steps before forced review (`0` in config disables; model overrides must be `>= 1`) |
| `maxAllowedReviewCadence` | No | `max(50, reviewCadence)` | Upper clamp for per-plan `review_cadence` overrides |
| `maxReviewSteps` | No | `8` | Reviewer step cap before forced handback (`0` disables) |
| `failureHandbackThreshold` | No | `2` | Consecutive tool failures that latch `reviewDue` (`0` disables) |
| `reviewOnUserMessage` | No | `true` | Latch `reviewDue` when user input arrives during `execute` phase |
| `blockWriteInLead` | No | `true` | Block mutating tools in `plan` (lead) phase; `review` is always read-only |
| `writeTools` | No | built-in list | Tool names blocked in `plan` (when `blockWriteInLead` is `true`) and `review` phases |
| `exitToolName` | No | `delegate_execution` | Tool name for switching to an executor |
| `enterToolName` | No | `return_to_lead` | Tool name for returning to `planner` |
| `reviewToolName` | No | `request_review` | Tool name for switching to `reviewer` |
| `commandName` | No | `'orch'` | Slash command name registered in Web/TUI (`false` disables) |
| `overridesPath` | No | `$DSH_HOME/orchestrator-overrides.json` | File persisting `/orch` runtime changes (`false` disables) |
| `initSessionWithPlanner` | No | `true` | Select `planner` automatically on fresh sessions |
| `injectGuidance` | No | `true` | Register static `model-orchestrator:policy` system-prompt section (preserves prefix KV cache) |
| `tracePath` | No | `null` | Optional JSONL trace output path (supports `~/`) |

## Development

```bash
npm run typecheck
npm test
```

## License

MIT
