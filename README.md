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
    SP["ctx.systemPrompt.section()<br/>static policy"] -. "static while enabled" .-> Step["Model Step"]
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
- **Static prefix, dynamic tail**: Phase changes use tool results and trailing `agent/pre-step` notices. Enabling or disabling orchestration can change the prompt prefix and affect prefix KV caches.

For the phase state machine, prefix KV cache sequence diagram, and intelligence-demand design rationale, see [docs/DESIGN.md](docs/DESIGN.md) | [docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md).

## Highlights

- **Same-trajectory model switching (vendor-agnostic)**: Works with any provider and model configured in DSH. Both models share one append-only session history with a static tool catalog, avoiding isolated-subagent summary loss and preserving prefix KV caches.
- **Zero-prompt automatic handoffs**: Users write normal task prompts. Enabled sessions start in read-only `plan` mode; mutating tools are blocked by `ctx.tools.guard()`, guiding the Planner to investigate first and hand off a concrete `<brief>` via `delegate_execution`.
- **Hard supervision checkpoints (`reviewDue` + `PlanHandback`)**: Execution automatically latches a review checkpoint when hitting `reviewCadence` (default `15` steps), `failureHandbackThreshold` (default `2` consecutive tool errors), or new user input. Once latched, all tools except `return_to_lead` are refused; if the model replies with plain text instead, `PlanHandback` forcibly returns control to the Planner.
- **Named multi-executor tiers, optional reviewer & explicit per-role `reasoningEffort`**: Configure a single `executor` or named `executors` (e.g., `fast`, `light`), plus an optional read-only `reviewer` (`request_review`). Setting explicit `reasoningEffort` per role is strongly recommended (when a dedicated `reviewer` is enabled, pairing a fast `low`/`medium` `planner` with a `high` `reviewer` prevents runaway single-step thinking timeouts and eliminates duplicate Lead/Reviewer reasoning). Both startup checks and `/orch` validate `reasoningEffort` against model catalogs.
- **Hot-swap models without restarting (`/orch` slash command)**: Inspect or switch `planner`, `executors`, `reviewer`, `reviewCadence`, or active session phase directly from the DSH Web/TUI chat input box with zero LLM token cost, persisted automatically to `$DSH_HOME/orchestrator-overrides.json`.
- **Built-in DSH Web GUI panels**: Ships a global **Model orchestrator** sidebar panel (zero-config standby setup, live role/gate controls, one-click YAML reset, and cross-session `tracePath` ledger analytics) plus a per-session **Orchestration** tab beside `Chat` / `Trajectory` (live phase, step budget & failure counters, `reviewDue` warning, manual switching, phase breakdown, and native-transcript replay timeline).
- **Native transcript replay & rich JSONL telemetry**: Keeps active phase state in memory (without appending unknown custom events to DSH's strict session log), reconstructs phase/step state on resume directly from native DSH 0.3.x `tool/call` and `assistant/message` events (while retaining legacy `model-orchestrator/state` replay), and logs per-step `reasoningEffort`, `stepDurationMs`, `switchedFrom`, `cacheHitRatio`, and token usage to `tracePath` (summarized live in `/orch status`).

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

> If `dsh plugin add` fails with `ERR_PNPM_ADDING_TO_ROOT` on workspace-backed profiles, point `cordis.patch.yml` directly at `/absolute/path/to/dsh-model-orchestrator/dist/index.js` and symlink the host DSH `node_modules/@deepseek-ai` directory into the plugin's `node_modules/@deepseek-ai`. See [AGENT_INSTALL.md](AGENT_INSTALL.md).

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
          # Explicit reasoningEffort avoids unbounded single-step thinking; with a dedicated reviewer, low/medium keeps Lead fast and non-duplicative
          reasoningEffort: low
        executors:
          fast:
            provider: <your-fast-executor-provider>
            model: <your-fast-executor-model>
            reasoningEffort: high
            description: "primary high-throughput coding, scans, builds, and tests"
          light:
            provider: <your-light-executor-provider>
            model: <your-light-executor-model>
            reasoningEffort: low
            description: "lightweight scoped edits and log extraction"
        defaultExecutor: fast
        reviewer:
          provider: <your-reviewer-provider>
          model: <your-reviewer-model>
          reasoningEffort: high
          description: "read-only deep review (contracts, logic, concurrency, security)"
        reviewCadence: 15
        maxReviewSteps: 8
        failureHandbackThreshold: 2
        reviewOnUserMessage: true
        tracePath: ~/.dsh/orchestrator-trace.jsonl
```

For a single executor, pass `executor: { provider, model, reasoningEffort? }` instead of `executors`.

### 3. Verify and Launch

```bash
dsh --profile web --dump-config
# Note: --dump-config validates YAML merging only and does NOT import plugin modules.
# Run a 1-step smoke check to confirm zero "failed to import" warnings and a `session_init` row in tracePath:
dsh --profile headless --json "Reply OK only."
dsh web
```

## Web GUI Panels

When running `dsh web`, the plugin mounts two native panels automatically (with English and Simplified Chinese locales):

- **Left Sidebar Global Panel (`Model orchestrator`)**: Supports zero-config standby initialization when `cordis.patch.yml` starts with `config: {}`, live role mapping updates for **Planner (`LEAD`)**, named **Executors** (add/edit/delete tiers and switch **Default**), and optional read-only **Reviewer**, supervision gate controls (`reviewCadence`, `maxReviewSteps`, `failureHandbackThreshold`, `blockWriteInLead`, `reviewOnUserMessage`), one-click **Reset to YAML**, and cross-session `tracePath` JSONL ledger statistics (sessions, steps, switches, cache hit ratio, token breakdown by model, gate denials, and recent orchestration events).
- **Session View Tab (`Orchestration`, beside `Chat` / `Trajectory`)**: Displays the live phase badge (`LEAD` / `EXECUTE` / `REVIEW`) and active model, step cadence progress bar and consecutive failure indicator, `reviewDue` checkpoint warning banner, manual phase switching on live sessions, session-level phase breakdown bar, and a native-transcript replay timeline filterable by **Handoffs** vs. **Steps** (with expandable `<brief>` / `<scope>` / `<report>` payloads and per-step duration, token, and cache-hit metrics).

**Add an executor.** In the global panel, choose an unused name from `default`, `fast`, `light`, `standard` and `deep`, or select **Custom…** to enter a unique name. These names do not set the model, reasoning effort or default executor. The form stays open until you cancel or save successfully. The session tab lists only configured executors.

## Runtime Model Switching (`/orch` Slash Command)

Inside the DSH Web UI or TUI composer, type `/orch` to inspect or switch session orchestration and roles immediately. Role overrides are validated against mounted catalogs and persisted to `$DSH_HOME/orchestrator-overrides.json`:

```text
/orch on | off                                      Enable or disable orchestration for this session (aliases: enable | disable)
/orch status                                        Show session enablement, phase, step count, and bound models
/orch models                                        List all available <provider>/<model> routes in DSH
/orch planner <provider>/<model> [effort]           Switch planner model (e.g. /orch planner my-prov/strong-v2 high)
/orch executor [name] <provider>/<model> [effort]   Update default executor or add/update named tier [name]
/orch default <name>                                Change the default executor tier
/orch reviewer <provider>/<model> [effort] | off    Enable, switch, or disable the read-only reviewer role
/orch cadence <n>                                   Set reviewCadence step cap (0 disables periodic review)
/orch phase <lead|plan|execute> [executor]          Manually flip the current session phase
/orch reset                                         Clear persisted overrides and restore initial YAML config
```

### Enable orchestration on demand

New sessions start with orchestration enabled by default. To opt in per task, set `defaultSessionEnabled: false` under the plugin's `config` alongside your roles. Use `/orch on`, `/orch off`, or the **Orchestration** tab in a live Web session.

| Action | Effect on this session |
| --- | --- |
| Disable | Keep the current model. The plugin stops injecting policy, gating ordinary tools and counting steps. Handoff tools remain registered but reject calls. Other plugins retain their own restrictions. |
| Enable from OFF | Select the planner, enter `LEAD`, and reset phase counters, consecutive failures and the review lock. |
| Enable when already on | Keep the current phase, model and budget. |

Each session stores its switch settings and transcript offsets under `$DSH_HOME/orchestrator-sessions/`. Explicit choices survive restarts and `/orch reset` without requiring `tracePath`. The switch adds no custom events to the DSH log. A host without `dshHomePath` rejects switch changes because it cannot persist them. Tool calls cannot enable orchestration.

`initSessionWithPlanner` controls initial model selection only. `injectGuidance` controls policy injection only. With `config: {}`, configure roles in the global panel first.

**Check isolation** by starting sessions A and B with the default off. In A, run `/orch on`, `/orch phase execute`, then `/orch on` again. Check `/orch status` in both sessions. A should still show `EXECUTE` and B should show `OFF`. Disable A in the Web tab, restart and resume A. It should stay off until you enable it again, which returns it to `LEAD`.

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
| `defaultSessionEnabled` | No | `true` | Boolean default for session orchestration; set `false` to enable individual sessions on demand |
| `initSessionWithPlanner` | No | `true` | Select `planner` automatically on fresh sessions |
| `injectGuidance` | No | `true` | Inject the `model-orchestrator:policy` system-prompt section while enabled |
| `tracePath` | No | `null` | Optional JSONL trace output path (supports `~/`) |

> **Standby mode (`config: {}`)**: Bundle installation ships [`cordis.patch.yml`](cordis.patch.yml) with `config: {}` so the plugin loads in zero-overhead standby mode until `planner` and `executor`/`executors` are configured via `cordis.patch.yml`, `/orch`, or the **Model orchestrator** Web GUI sidebar panel.

## Development

```bash
npm run typecheck
npm test
```

## License

MIT
