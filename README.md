# dsh-plugin-plan-execute

A general-purpose, zero-dependency **shared-trajectory Plan-Execute** model orchestration plugin for **DeepSeek Harness (`dsh@0.3.x`)**.

Unlike traditional Plan Mode (write a document once, then execute blindly) or isolated-window Subagents (separate context windows, lossy summaries), this plugin keeps **all participating models on the same append-only session trajectory** and switches between them per `Step` via DSH's native `agent.model.select()` API — supervised by hard tool gates and review checkpoints.

## Features

1. **Multi-model role routing on one shared trajectory (zero vendor hardcoding)**
   - Backward-compatible with simple `planner` + `executor`, or configure named **`executors`** (selectable per handoff via `exit_plan_mode(plan, executor?, review_cadence?)`) plus an optional read-only **`reviewer`** (enables `request_review(scope, summary?)`).
   - Keeps the tool catalog static across phases to preserve prompt/KV cache hit rates.
2. **Hard tool gates (`plan_mode_gate`, via native `ctx.tools.guard()`)**
   - **Plan & Review phases**: refuse mutating tools (`write`, `edit`, `apply_patch`, `str_replace_editor`, `Write`, `Edit`, `MultiEdit` — customizable via `writeTools`).
   - **Checkpoint latched (`reviewDue=true`)**: refuses **every** tool except `enter_plan_mode`, forcing the active model to submit a structured report before returning control.
3. **Three-way `reviewDue` checkpoint triggers**
   - `reviewCadence` (default `15`, overridable per plan via `exit_plan_mode`, `0` disables periodic review) and `maxReviewSteps` (default `8`, `0` disables);
   - `failureHandbackThreshold` (default `2` consecutive tool failures; gate denials are excluded);
   - `reviewOnUserMessage` (default `true`): latches review if the user interjects during execution.
4. **`PlanHandback` safety net & anti-reset guard**
   - If `reviewDue=true` and the active executor/reviewer ignores the gate by replying with plain text, the plugin forcibly switches the next step back to `planner` with a `[plan review]` notice.
   - Rejects `exit_plan_mode` while already in `execute` phase and `request_review` while already in `review` phase.
5. **Durable replay & optional JSONL observability (`tracePath`)**
   - Persists compact `plan-execute/state` events (with safe in-memory fallback) and replays them on resume.
   - Writes structured JSONL trace records including real `sourceProvider`, `sourceModel`, `activeExecutor`, `calledExitPlan`/`calledEnterPlan`/`calledRequestReview`, and token usage (`cacheReadTokens` / `reasoningTokens`).

## Configuration

Currently configured via your DSH profile patch YAML (host-only plugin; no Web Settings UI panel yet).

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `planner` | Yes | — | `{ provider, model, reasoningEffort?, description? }` |
| `executor` | Conditional | — | Single executor role (mutually exclusive with `executors`) |
| `executors` | Conditional | — | Named map of executor roles selectable via `exit_plan_mode` |
| `defaultExecutor` | No | `'default'` or first key | Default key when using `executors` |
| `reviewer` | No | `null` | Optional read-only reviewer role (registers `request_review`) |
| `reviewCadence` | No | `15` | Default execution steps before forced review (`0` disables) |
| `maxAllowedReviewCadence` | No | `max(50, reviewCadence)` | Upper clamp for per-plan `review_cadence` overrides |
| `maxReviewSteps` | No | `8` | Reviewer step cap before forced handback (`0` disables) |
| `failureHandbackThreshold` | No | `2` | Consecutive tool failures that latch `reviewDue` (`0` disables) |
| `reviewOnUserMessage` | No | `true` | Latch `reviewDue` when user input arrives during execute phase |
| `writeTools` | No | built-in list | Tool names blocked in Plan & Review phases |
| `exitToolName` | No | `exit_plan_mode` | Tool name for switching to an executor |
| `enterToolName` | No | `enter_plan_mode` | Tool name for returning to planner |
| `reviewToolName` | No | `request_review` | Tool name for switching to reviewer (when configured) |
| `initSessionWithPlanner` | No | `true` | Automatically select `planner` for fresh sessions |
| `injectGuidance` | No | `true` | Inject concise phase-specific `plan-execute:policy` section |
| `tracePath` | No | `null` | Optional JSONL ledger path (supports `~/`) |

## Quick Start

```bash
dsh plugin --profile web add /absolute/path/to/dsh-plugin-plan-execute
dsh --profile web --patch ./examples/plan-execute.patch.yml --dump-config
dsh --profile web --patch ./examples/plan-execute.patch.yml
```

> **Note**: Disable built-in `plan-mode` in your patch (as shown in the example) when keeping the default `exit_plan_mode` tool name, or configure a custom `exitToolName`.

## Known Runtime Boundary (`dsh@0.3.x`)

- DSH's `llm/stream` waterfall passes deep-frozen request objects to preserve session-log reconstructability, so this plugin does **not** strip foreign plain-text `reasoning` blocks mid-stream. Cross-model native replay metadata (such as provider tool-call signatures) is managed by your configured DSH LLM adapter or proxy.
- Adding more models to one session increases cold-start prefill cost (each distinct model maintains its own prefix cache). For most workflows, 2 models (`planner` + `executor`) plus an optional `reviewer` is the sweet spot.

## Development & Tests

```bash
npm run check
npm test
```

## License

MIT
