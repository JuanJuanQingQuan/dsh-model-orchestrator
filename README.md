# dsh-plugin-plan-execute

A general-purpose, zero-dependency **shared-trajectory Plan-Execute** model orchestration plugin for **DeepSeek Harness (`dsh@0.3.x`)**.

Unlike traditional Plan Mode (write a document once, then execute blindly) or isolated-window Subagents (separate context windows, lossy summaries), this plugin keeps **both models on the same append-only trajectory** and switches between them per `Step` via DSH's native `agent.model.select()` API — supervised by hard tool gates and review checkpoints.

## Features

1. **Shared-trajectory model switching (zero vendor hardcoding)**
   - Works with **any** `planner` and `executor` provider/model pair configured in your DSH profile.
   - Keeps the tool catalog static (`exit_plan_mode` / `enter_plan_mode`, both renamable via config) across phases to preserve prompt/KV cache hit rates.
2. **Hard tool gates (`plan_mode_gate`, via native `ctx.tools.guard()`)**
   - **Plan phase**: refuses mutating tools (`write`, `edit`, `apply_patch`, `str_replace_editor`, `Write`, `Edit`, `MultiEdit` — customizable via `writeTools`), keeping the strong model strictly read-only until it hands off a concrete `<plan>`.
   - **Execute phase with `reviewDue=true`**: refuses **every** tool except `enter_plan_mode`, forcing the execution model to submit a structured status report before returning control.
3. **Three-way `reviewDue` checkpoint triggers**
   - `reviewCadence` (default `15`, overridable per plan via `exit_plan_mode`, set `0` to disable periodic review);
   - `failureHandbackThreshold` (default `2` consecutive tool failures; gate denials are excluded);
   - `reviewOnUserMessage` (default `true`): latches review if the user interjects during execution.
4. **`PlanHandback` safety net**
   - If `reviewDue=true` and the execution model ignores the gate by replying with plain text (without calling `enter_plan_mode`), the plugin forcibly switches the next step back to `planner` with a `[plan review]` notice.
5. **Anti-reset guard & durable replay**
   - Calling `exit_plan_mode` while already in `execute` phase is rejected so the executor cannot reset its own step budget.
   - Persists compact `plan-execute/state` events (with safe fallback to in-memory state if `session.append` rejects custom event types) and replays them on resume.
6. **Optional JSONL observability (`tracePath`)**
   - Records phase switches, gate denials, checkpoint latches, `PlanHandback` events, and per-step token usage (including `cacheReadTokens` / `reasoningTokens`) without blocking or failing agent turns.

## Configuration

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `planner` | Yes | — | `{ provider, model, reasoningEffort? }` |
| `executor` | Yes | — | `{ provider, model, reasoningEffort? }` |
| `reviewCadence` | No | `15` | Default execution steps before forced review (`0` disables periodic review) |
| `maxAllowedReviewCadence` | No | `max(50, reviewCadence)` | Upper clamp for per-plan `review_cadence` overrides |
| `failureHandbackThreshold` | No | `2` | Consecutive tool failures that latch `reviewDue` (`0` disables) |
| `reviewOnUserMessage` | No | `true` | Latch `reviewDue` when user input arrives during execute phase |
| `writeTools` | No | built-in list | Tool names blocked in Plan phase |
| `exitToolName` | No | `exit_plan_mode` | Tool name for `plan -> execute` handoff |
| `enterToolName` | No | `enter_plan_mode` | Tool name for `execute -> plan` handoff |
| `initSessionWithPlanner` | No | `true` | Automatically select `planner` for fresh sessions |
| `injectGuidance` | No | `true` | Inject concise phase-specific `plan-execute:policy` system prompt section |
| `tracePath` | No | `null` | Optional JSONL ledger path (supports `~/`) |

## Quick Start

1. Install into a DSH profile:
   ```bash
   dsh plugin --profile web add /absolute/path/to/dsh-plugin-plan-execute
   ```
2. Copy [examples/plan-execute.patch.yml](examples/plan-execute.patch.yml), fill in your own `provider` / `model` / `reasoningEffort` values, and validate the composed config:
   ```bash
   dsh --profile web --patch ./plan-execute.patch.yml --dump-config
   ```
3. Launch DSH with the patch:
   ```bash
   dsh --profile web --patch ./plan-execute.patch.yml
   ```

> **Note**: Disable the built-in `plan-mode` entry in your patch (as shown in the example) if keeping the default `exit_plan_mode` tool name, or configure a custom `exitToolName`.

## Known Runtime Boundary (`dsh@0.3.x`)

- DSH's `llm/stream` waterfall passes deep-frozen request objects to preserve session-log reconstructability, so this plugin does **not** strip foreign plain-text `reasoning` blocks mid-stream. Cross-model native replay metadata (such as tool-call signatures) is managed by your configured DSH LLM adapter.
- If your upstream provider ignores `prompt_tokens_details.cached_tokens` or requires specific `output` token limits, ensure those are configured on your provider profile rather than in this plugin.

## Development & Tests

```bash
npm run check
npm test
```

## License

MIT
