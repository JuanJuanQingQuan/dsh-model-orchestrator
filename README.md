# dsh-plugin-plan-execute

English | [简体中文](README.zh-CN.md)

A zero-dependency **shared-trajectory Plan-Execute** model orchestration plugin for **DeepSeek Harness (`dsh@0.3.x`)**.

In long-horizon tasks, intelligence demand is uneven: only ~10–20% of steps require frontier reasoning (root-cause analysis, trade-offs, contracts, core code snippets, course-correction), while ~80–90% are routine execution steps (for example, reading files, applying batch edits, running builds/tests, or checking logs). `dsh-plugin-plan-execute` splits by **intelligence demand** rather than "plan vs. code": a strong **Lead** model handles key decisions and writes core code snippets/pseudocode, handing routine execution to one or more fast **Executors** (plus an optional read-only **Reviewer**) on **one shared append-only session trajectory**, switching per step via `agent.model.select()` under hard supervision checkpoints.

Read the full architecture and design guide: [docs/DESIGN.md](docs/DESIGN.md) | [docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md).

## Highlights

- **Same-trajectory model switching (vendor-agnostic)**: Works with any provider and model configured in DSH. Both models share one append-only session history with a static tool catalog, avoiding isolated-subagent summary loss and preserving prefix KV caches.
- **Zero-prompt automatic handoffs**: Users write normal task prompts. Sessions start in read-only `plan` mode; mutating tools are blocked by `ctx.tools.guard()`, guiding the Planner to investigate first and hand off a concrete `<plan>` via `handoff_to_execute`.
- **Hard supervision checkpoints (`reviewDue` + `PlanHandback`)**: Execution automatically latches a review checkpoint when hitting `reviewCadence` (default `15` steps), `failureHandbackThreshold` (default `2` consecutive tool errors), or new user input. Once latched, all tools except `handoff_to_lead` are refused; if the model replies with plain text instead, `PlanHandback` forcibly returns control to the Planner.
- **Named multi-executor tiers & optional reviewer**: Configure a single `executor` or a map of named `executors` (e.g., `fast`, `standard`), plus an optional read-only `reviewer` (`request_review`).
- **Hot-swap models without restarting (`/pe` slash command)**: Inspect or switch `planner`, `executors`, `reviewer`, `reviewCadence`, or active session phase directly from the DSH Web/TUI chat input box with zero LLM token cost, persisted automatically to `$DSH_HOME/plan-execute-overrides.json`.
- **Durable replay & JSONL cost ledger**: Persists compact `plan-execute/state` events across session resume and optionally logs per-step token and cache-read metrics to `tracePath`.

## Quick Start

### 1. Install into a DSH Profile

```bash
dsh plugin --profile web add /absolute/path/to/dsh-plugin-plan-execute
```

### 2. Add to `~/.dsh/cordis.patch.yml`

DSH loads `~/.dsh/cordis.patch.yml` automatically across profiles (or use `~/.dsh/profiles/web/cordis.patch.yml` for `web` only). Configure your models in `Settings -> Models` or `cordis.patch.yml`, then enable `plan-execute` (see [examples/plan-execute.patch.yml](examples/plan-execute.patch.yml)):

```yaml
# Disable built-in plan-mode when keeping the default `handoff_to_execute` tool name
- id: plan-mode
  disabled: true

- insert:
    - id: plan-execute
      name: dsh-plugin-plan-execute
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
        tracePath: ~/.dsh/plan-execute-trace.jsonl
```

For a single executor, pass `executor: { provider, model, reasoningEffort? }` instead of `executors`.

### 3. Verify and Launch

```bash
dsh --profile web --dump-config
dsh web
```

## Runtime Model Switching (`/pe` Slash Command)

Inside the DSH Web UI or TUI composer, type `/pe` to inspect or hot-swap roles immediately (runs on the host with zero LLM token usage, validates against mounted catalogs, and persists to `$DSH_HOME/plan-execute-overrides.json`):

```text
/pe status                                        Show current session phase, step count, and bound models
/pe models                                        List all available <provider>/<model> routes in DSH
/pe planner <provider>/<model> [effort]           Switch planner model (e.g. /pe planner my-prov/strong-v2 high)
/pe executor [name] <provider>/<model> [effort]   Update default executor or add/update named tier [name]
/pe default <name>                                Change the default executor tier
/pe reviewer <provider>/<model> [effort] | off    Enable, switch, or disable the read-only reviewer role
/pe cadence <n>                                   Set reviewCadence step cap (0 disables periodic review)
/pe phase <plan|execute> [executor]               Manually flip the current session phase
/pe reset                                         Clear persisted overrides and restore initial YAML config
```

Other DSH plugins can also call `ctx.planExecute.updateRoles(patch, { agent })` and `ctx.planExecute.resetRoles({ agent })` programmatically.

## Configuration Reference

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `planner` | Yes | — | `{ provider, model, reasoningEffort?, description? }` |
| `executor` | Conditional | — | Single executor role (mutually exclusive with `executors`) |
| `executors` | Conditional | — | Named map of executor roles selectable via `handoff_to_execute` |
| `defaultExecutor` | No | `'default'` or first key | Default key when using `executors` |
| `reviewer` | No | `null` | Optional read-only reviewer role (registers `request_review`) |
| `reviewCadence` | No | `15` | Execution steps before forced review (`0` in config disables; model overrides must be `>= 1`) |
| `maxAllowedReviewCadence` | No | `max(50, reviewCadence)` | Upper clamp for per-plan `review_cadence` overrides |
| `maxReviewSteps` | No | `8` | Reviewer step cap before forced handback (`0` disables) |
| `failureHandbackThreshold` | No | `2` | Consecutive tool failures that latch `reviewDue` (`0` disables) |
| `reviewOnUserMessage` | No | `true` | Latch `reviewDue` when user input arrives during `execute` phase |
| `writeTools` | No | built-in list | Tool names blocked in `plan` and `review` phases |
| `exitToolName` | No | `handoff_to_execute` | Tool name for switching to an executor |
| `enterToolName` | No | `handoff_to_lead` | Tool name for returning to `planner` |
| `reviewToolName` | No | `request_review` | Tool name for switching to `reviewer` |
| `commandName` | No | `'pe'` | Slash command name registered in Web/TUI (`false` disables) |
| `overridesPath` | No | `$DSH_HOME/plan-execute-overrides.json` | File persisting `/pe` runtime changes (`false` disables) |
| `initSessionWithPlanner` | No | `true` | Select `planner` automatically on fresh sessions |
| `injectGuidance` | No | `true` | Register dynamic `plan-execute:policy` system-prompt section |
| `tracePath` | No | `null` | Optional JSONL trace output path (supports `~/`) |

## Development

```bash
npm run check
npm test
```

## License

MIT
