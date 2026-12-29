# Model Orchestrator Web GUI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a left-sidebar global configuration & ledger panel (`sidebar.panellist` + `main`) and a per-session orchestration status & history tab (`conversation.view`) to `dsh-model-orchestrator` with zero runtime dependencies.

**Architecture:** Extend the existing TypeScript `tsc` build pipeline with pure session/trace folding (`src/history.ts`), authenticated Host JSON routes on `ctx.connection.fetch` (`src/routes.ts`) wired into `ModelOrchestratorController` (`src/index.ts`), and a browser-ready `window.__ModuleLoader__.load` script (`src/client.ts` -> `dist/client.js`, no ES module `import`/`export` syntax). All UI styling uses `--dsw-alias-*` tokens and `ctx.locale` bilingual dictionaries (`locale/en.json`, `locale/zh.json`) with zero private `@deepseek-ai/dsh-client-*` runtime requires.

**Tech Stack:** TypeScript 5.8 (`tsc`), Node.js `>=22.0.0`, `node:test`, DeepSeek Harness `>=0.3.0-rc.4` (`@deepseek-ai/cordis`, `ctx.connection.fetch`, `ctx.slots`, `ctx.locale`), Browser `React.createElement`.

## Global Constraints

- Zero runtime npm dependencies (`"dependencies": {}` in `package.json`).
- Pure `tsc` build into `dist/`; `dist/client.js` MUST be valid plain browser `<script>` JavaScript (no ES module `import`/`export` keywords emitted in `dist/client.js`, because DSH loads `client.js` in a classic `<script>` tag via `window.__ModuleLoader__.load({ id: 'dsh-model-orchestrator', factory(require) { ... } })`).
- Never append custom unknown event types to DSH's core session log.
- Never `require('@deepseek-ai/dsh-client-ui-primitives')` or any other `@deepseek-ai/dsh-client-*` package at runtime in `client.js`; only `require('react')` is used.
- Style exclusively with `--dsw-alias-*` CSS custom properties under `.dmo-*` class prefix (phase accents use `var(--dsw-alias-brand-primary)` / `var(--dsw-alias-state-*)`).
- Declare `engines.dsh: ">=0.3.0-rc.4"`, export `./client`, `./history`, `./locale/*.json`, and `./icon`.

---

### Task 1: Session Event Folder & Global Trace Ledger (`src/history.ts` + `test/history.test.ts`)

**Files:**
- Create: `src/history.ts`
- Create: `test/history.test.ts`
- Modify: `package.json` (`test` script and `./history` export)

**Interfaces:**
- Consumes: `ResolvedModelOrchestratorConfig`, `formatRole` from `./config.js`; `ModelOrchestratorPhase`, `ModelOrchestratorState`, `PLAN_EXECUTE_EVENT`, `createInitialState`, `enterPlanMode`, `exitPlanMode`, `onAssistantStepCompleted`, `requestReview` from `./state.js`; `extractUsage` from `./trace.js`.
- Produces:
  - `PhaseTotals`
  - `HandoffRecord`
  - `StepRecord`
  - `SessionOrchestrationSnapshot`
  - `foldSessionOrchestration(events: unknown, config: ResolvedModelOrchestratorConfig, liveState?: ModelOrchestratorState | null): SessionOrchestrationSnapshot`
  - `TraceModelAggregate`
  - `TraceRecentEvent`
  - `GlobalTraceSummary`
  - `readGlobalTraceSummary(tracePath: string | null | undefined, options?: { maxBytes?: number; maxRecent?: number }): GlobalTraceSummary`

- [ ] **Step 1: Write the failing test**

Create `test/history.test.ts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveConfig } from '../src/config.js';
import { PLAN_EXECUTE_EVENT } from '../src/state.js';
import { foldSessionOrchestration, readGlobalTraceSummary } from '../src/history.js';

const CFG = resolveConfig({
  planner: { provider: 'lead-p', model: 'lead-m', reasoningEffort: 'low' },
  executors: {
    fast: { provider: 'exec-p', model: 'exec-m', reasoningEffort: 'high', description: 'fast executor' },
    light: { provider: 'light-p', model: 'light-m', reasoningEffort: 'low', description: 'light executor' },
  },
  defaultExecutor: 'fast',
  reviewer: { provider: 'rev-p', model: 'rev-m', reasoningEffort: 'high' },
  reviewCadence: 2,
  maxReviewSteps: 2,
});

test('foldSessionOrchestration folds multi-phase transitions, handoffs, steps, and cache metrics', () => {
  const events = [
    { type: 'step/start', seq: 1, time: 1000, data: { turn: 1, step: 1 } },
    {
      type: 'assistant/message',
      seq: 2,
      time: 1500,
      data: {
        turn: 1,
        step: 1,
        message: {
          source: { provider: 'lead-p', model: 'lead-m' },
          content: [{ type: 'tool-call', name: 'delegate_execution', arguments: JSON.stringify({ brief: 'implement feature', executor: 'fast' }) }],
        },
        usage: { inputTokens: 100, cacheReadTokens: 400, outputTokens: 50, reasoningTokens: 10 },
      },
    },
    {
      type: 'tool/call',
      seq: 3,
      time: 1550,
      data: { turn: 1, step: 1, name: 'delegate_execution', arguments: JSON.stringify({ brief: 'implement feature', executor: 'fast' }) },
    },
    { type: 'step/start', seq: 4, time: 2000, data: { turn: 1, step: 2 } },
    {
      type: 'assistant/message',
      seq: 5,
      time: 2800,
      data: {
        turn: 1,
        step: 2,
        message: { source: { provider: 'exec-p', model: 'exec-m' }, content: [] },
        usage: { inputTokens: 200, cacheReadTokens: 800, outputTokens: 120 },
      },
    },
    {
      type: 'tool/result',
      seq: 6,
      time: 2810,
      data: { turn: 1, step: 2, error: { name: 'PlanModeGateError', code: 'PLAN_MODE_READ_ONLY' }, message: { toolName: 'write' } },
    },
    {
      type: 'tool/call',
      seq: 7,
      time: 2900,
      data: { turn: 1, step: 2, name: 'request_review', arguments: JSON.stringify({ scope: 'src/index.ts' }) },
    },
    {
      type: 'tool/call',
      seq: 8,
      time: 3100,
      data: { turn: 1, step: 3, name: 'return_to_lead', arguments: JSON.stringify({ report: 'LGTM' }) },
    },
  ];

  const snap = foldSessionOrchestration(events, CFG);
  assert.equal(snap.currentState.phase, 'plan');
  assert.equal(snap.currentState.switchCount, 3);
  assert.equal(snap.currentState.activeModel, 'lead-p/lead-m (low)');
  assert.equal(snap.totalSteps, 2);
  assert.equal(snap.totalDurationMs, 1300);
  assert.equal(snap.totalUncachedInputTokens, 300);
  assert.equal(snap.totalCacheReadTokens, 1200);
  assert.equal(snap.totalOutputTokens, 170);
  assert.equal(snap.overallCacheHitRatio, 0.8);
  assert.equal(snap.handoffs.length, 3);
  assert.equal(snap.handoffs[0]?.toPhase, 'execute');
  assert.equal(snap.handoffs[0]?.executor, 'fast');
  assert.equal(snap.handoffs[0]?.summaryPayload, 'implement feature');
  assert.equal(snap.handoffs[1]?.toPhase, 'review');
  assert.equal(snap.handoffs[1]?.summaryPayload, 'src/index.ts');
  assert.equal(snap.handoffs[2]?.toPhase, 'plan');
  assert.equal(snap.handoffs[2]?.summaryPayload, 'LGTM');
  assert.deepEqual(snap.steps[1]?.gateDeniedTools, ['write']);
  assert.equal(snap.phaseTotals.plan.steps, 1);
  assert.equal(snap.phaseTotals.execute.steps, 1);
});

test('foldSessionOrchestration handles legacy events and blank sessions', () => {
  const blank = foldSessionOrchestration([], CFG);
  assert.equal(blank.currentState.phase, 'plan');
  assert.equal(blank.totalSteps, 0);
  assert.equal(blank.handoffs.length, 0);

  const legacy = foldSessionOrchestration(
    [{ type: PLAN_EXECUTE_EVENT, seq: 1, payload: { phase: 'execute', activeExecutor: 'light', execInvocations: 1, switchCount: 1 } }],
    CFG,
  );
  assert.equal(legacy.currentState.phase, 'execute');
  assert.equal(legacy.currentState.activeExecutor, 'light');
  assert.equal(legacy.currentState.activeModel, 'light-p/light-m (low)');
});

test('readGlobalTraceSummary aggregates JSONL, tolerates corrupt lines, handles missing/unconfigured', () => {
  assert.equal(readGlobalTraceSummary(null).status, 'unconfigured');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmo-trace-test-'));
  try {
    const missing = path.join(tmpDir, 'missing.jsonl');
    assert.equal(readGlobalTraceSummary(missing).status, 'missing');

    const tracePath = path.join(tmpDir, 'trace.jsonl');
    const lines = [
      JSON.stringify({ ts: '2026-12-27T01:00:00Z', sessionId: 's1', event: 'step_completed', phase: 'plan', sourceProvider: 'lead-p', sourceModel: 'lead-m', stepDurationMs: 500, usage: { inputTokens: 100, cacheReadTokens: 300, outputTokens: 40 } }),
      '{bad-json',
      JSON.stringify({ ts: '2026-12-27T01:01:00Z', sessionId: 's1', event: 'delegate_execution', phase: 'execute', activeExecutor: 'fast', target: 'exec-p/exec-m' }),
      JSON.stringify({ ts: '2026-12-27T01:02:00Z', sessionId: 's1', event: 'plan_mode_gate_denied', phase: 'plan', toolName: 'write' }),
      JSON.stringify({ ts: '2026-12-27T01:03:00Z', sessionId: 's2', event: 'plan_handback', phase: 'plan', sourceProvider: 'exec-p', sourceModel: 'exec-m', stepDurationMs: 800, usage: { inputTokens: 200, cacheReadTokens: 200, outputTokens: 60 } }),
    ];
    fs.writeFileSync(tracePath, `${lines.join('\n')}\n`, 'utf8');

    const summary = readGlobalTraceSummary(tracePath);
    assert.equal(summary.status, 'ok');
    assert.equal(summary.truncated, false);
    assert.equal(summary.corruptLines, 1);
    assert.equal(summary.sessionCount, 2);
    assert.equal(summary.totalSteps, 2);
    assert.equal(summary.totalSwitches, 2);
    assert.equal(summary.gateDenials, 1);
    assert.equal(summary.planHandbacks, 1);
    assert.equal(summary.totalDurationMs, 1300);
    assert.equal(summary.totalUncachedInputTokens, 300);
    assert.equal(summary.totalCacheReadTokens, 500);
    assert.equal(summary.totalOutputTokens, 100);
    assert.equal(summary.byModel.length, 2);
    assert.equal(summary.recentEvents.length, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run typecheck`
Expected: FAIL because `../src/history.js` does not exist yet.

- [ ] **Step 3: Implement `src/history.ts` and update `package.json`**

Create `src/history.ts`:

```ts
import fs from 'node:fs';
import { formatRole, type ResolvedModelOrchestratorConfig } from './config.js';
import {
  PLAN_EXECUTE_EVENT,
  createInitialState,
  enterPlanMode,
  exitPlanMode,
  onAssistantStepCompleted,
  requestReview,
  type ModelOrchestratorPhase,
  type ModelOrchestratorState,
} from './state.js';
import { extractUsage } from './trace.js';

export interface PhaseTotals {
  steps: number;
  durationMs: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

export interface HandoffRecord {
  index: number;
  seq: number | null;
  time: number | null;
  turn: number | null;
  step: number | null;
  fromPhase: ModelOrchestratorPhase;
  toPhase: ModelOrchestratorPhase;
  toolName: string;
  executor: string | null;
  targetModel: string;
  summaryPayload: string | null;
  forced: boolean;
  reason: string | null;
}

export interface StepRecord {
  index: number;
  seq: number | null;
  time: number | null;
  turn: number | null;
  step: number | null;
  phase: ModelOrchestratorPhase;
  activeExecutor: string | null;
  provider: string | null;
  model: string | null;
  durationMs: number | null;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheHitRatio: number | null;
  gateDeniedTools: string[];
  handoffTool: string | null;
}

export interface SessionOrchestrationSnapshot {
  currentState: ModelOrchestratorState & {
    activeModel: string;
    activeRoleLabel: string;
  };
  totalSteps: number;
  totalDurationMs: number;
  totalUncachedInputTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  overallCacheHitRatio: number | null;
  phaseTotals: Record<ModelOrchestratorPhase, PhaseTotals>;
  handoffs: HandoffRecord[];
  steps: StepRecord[];
}

export interface TraceModelAggregate {
  route: string;
  steps: number;
  durationMs: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  cacheHitRatio: number | null;
}

export interface TraceRecentEvent {
  ts: string | null;
  sessionId: string | null;
  event: string;
  phase: string | null;
  activeExecutor: string | null;
  target: string | null;
  reason: string | null;
  toolName: string | null;
}

export interface GlobalTraceSummary {
  status: 'ok' | 'unconfigured' | 'missing' | 'error';
  tracePath: string | null;
  truncated: boolean;
  corruptLines: number;
  sessionCount: number;
  totalSteps: number;
  totalSwitches: number;
  gateDenials: number;
  planHandbacks: number;
  totalDurationMs: number;
  totalUncachedInputTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  overallCacheHitRatio: number | null;
  byModel: TraceModelAggregate[];
  recentEvents: TraceRecentEvent[];
  errorMessage?: string;
}

function emptyPhaseTotals(): PhaseTotals {
  return { steps: 0, durationMs: 0, uncachedInputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function inspectAssistantHandoffs(
  event: Record<string, unknown>,
  config: ResolvedModelOrchestratorConfig,
): { calledEnterPlan: boolean; calledExitPlan: boolean; calledRequestReview: boolean; handoffTool: string | null } {
  const data = (event.data ?? null) as Record<string, unknown> | null;
  const msg = (data?.message ?? event.message ?? null) as Record<string, unknown> | null;
  const content = msg?.content ?? event.content;
  if (!Array.isArray(content)) {
    return { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false, handoffTool: null };
  }
  let calledEnterPlan = false;
  let calledExitPlan = false;
  let calledRequestReview = false;
  let handoffTool: string | null = null;
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block as Record<string, unknown>;
    if (b.type !== 'tool-call') continue;
    if (b.name === config.enterToolName) {
      calledEnterPlan = true;
      handoffTool = config.enterToolName;
    }
    if (b.name === config.exitToolName) {
      calledExitPlan = true;
      handoffTool = config.exitToolName;
    }
    if (config.reviewer && b.name === config.reviewToolName) {
      calledRequestReview = true;
      handoffTool = config.reviewToolName;
    }
  }
  return { calledEnterPlan, calledExitPlan, calledRequestReview, handoffTool };
}

function activeRoleForState(state: ModelOrchestratorState, config: ResolvedModelOrchestratorConfig): {
  activeModel: string;
  activeRoleLabel: string;
} {
  if (state.phase === 'execute') {
    const execName = state.activeExecutor ?? config.defaultExecutor;
    const role = config.executors[execName] ?? config.executor;
    return { activeModel: formatRole(role), activeRoleLabel: `EXECUTE:${execName}` };
  }
  if (state.phase === 'review' && config.reviewer) {
    return { activeModel: formatRole(config.reviewer), activeRoleLabel: 'REVIEW' };
  }
  return { activeModel: formatRole(config.planner), activeRoleLabel: 'LEAD' };
}

function ratio(cacheRead: number, uncachedIn: number): number | null {
  const total = uncachedIn + cacheRead;
  return total > 0 ? Number((cacheRead / total).toFixed(4)) : null;
}

export function foldSessionOrchestration(
  events: unknown,
  config: ResolvedModelOrchestratorConfig,
  liveState?: ModelOrchestratorState | null,
): SessionOrchestrationSnapshot {
  let state = createInitialState(config);
  const phaseTotals: Record<ModelOrchestratorPhase, PhaseTotals> = {
    plan: emptyPhaseTotals(),
    execute: emptyPhaseTotals(),
    review: emptyPhaseTotals(),
  };
  const handoffs: HandoffRecord[] = [];
  const steps: StepRecord[] = [];
  let lastStepStartMs: number | null = null;
  let totalDurationMs = 0;
  let totalUncachedInputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalOutputTokens = 0;

  if (Array.isArray(events)) {
    for (const rawEvent of events) {
      if (!rawEvent || typeof rawEvent !== 'object') continue;
      const event = rawEvent as Record<string, unknown>;
      const seq = typeof event.seq === 'number' ? event.seq : null;
      const time = typeof event.time === 'number' ? event.time : null;
      const data = (event.data ?? event) as Record<string, unknown>;
      const turn = typeof data.turn === 'number' ? data.turn : null;
      const step = typeof data.step === 'number' ? data.step : null;

      if (event.type === 'step/start') {
        lastStepStartMs = time;
        continue;
      }

      if (event.type === PLAN_EXECUTE_EVENT) {
        const p = (event.payload ?? event.data ?? event) as Record<string, unknown>;
        if (!p || (p.phase !== 'plan' && p.phase !== 'execute' && p.phase !== 'review')) continue;
        const activeExecutor =
          typeof p.activeExecutor === 'string' && Object.hasOwn(config.executors, p.activeExecutor)
            ? p.activeExecutor
            : null;
        state = {
          ...state,
          phase: p.phase,
          activeExecutor,
          execInvocations:
            typeof p.execInvocations === 'number' && Number.isInteger(p.execInvocations) && p.execInvocations >= 0
              ? p.execInvocations
              : 0,
          reviewInvocations:
            typeof p.reviewInvocations === 'number' && Number.isInteger(p.reviewInvocations) && p.reviewInvocations >= 0
              ? p.reviewInvocations
              : 0,
          reviewCadence:
            typeof p.reviewCadence === 'number' && Number.isInteger(p.reviewCadence) && p.reviewCadence >= 0
              ? Math.min(p.reviewCadence, config.maxAllowedReviewCadence)
              : config.reviewCadence,
          reviewDue: Boolean(p.reviewDue),
          reviewDueReason: typeof p.reviewDueReason === 'string' ? p.reviewDueReason : null,
          consecutiveFailures:
            typeof p.consecutiveFailures === 'number' && Number.isInteger(p.consecutiveFailures) && p.consecutiveFailures >= 0
              ? p.consecutiveFailures
              : 0,
          switchCount:
            typeof p.switchCount === 'number' && Number.isInteger(p.switchCount) && p.switchCount >= 0
              ? p.switchCount
              : state.switchCount,
          lastReason: typeof p.lastReason === 'string' ? p.lastReason : null,
        };
        continue;
      }

      if (event.type === 'assistant/message') {
        const msg = (data.message ?? event.message ?? null) as Record<string, unknown> | null;
        const source = (msg?.source ?? null) as Record<string, unknown> | null;
        const provider = typeof source?.provider === 'string' ? source.provider : null;
        const model = typeof source?.model === 'string' ? source.model : null;
        const usage = extractUsage(data);
        const uncachedIn = usage?.inputTokens ?? 0;
        const cacheRead = usage?.cacheReadTokens ?? 0;
        const outputTok = usage?.outputTokens ?? 0;
        const reasoningTok = usage?.reasoningTokens ?? 0;
        const durationMs =
          lastStepStartMs !== null && time !== null && time >= lastStepStartMs
            ? time - lastStepStartMs
            : null;
        lastStepStartMs = null;

        const phaseBefore = state.phase;
        const execBefore = state.activeExecutor;
        const calls = inspectAssistantHandoffs(event, config);

        const bucket = phaseTotals[phaseBefore];
        bucket.steps += 1;
        bucket.durationMs += durationMs ?? 0;
        bucket.uncachedInputTokens += uncachedIn;
        bucket.cacheReadTokens += cacheRead;
        bucket.outputTokens += outputTok;

        totalDurationMs += durationMs ?? 0;
        totalUncachedInputTokens += uncachedIn;
        totalCacheReadTokens += cacheRead;
        totalOutputTokens += outputTok;

        steps.push({
          index: steps.length,
          seq,
          time,
          turn,
          step,
          phase: phaseBefore,
          activeExecutor: execBefore,
          provider,
          model,
          durationMs,
          uncachedInputTokens: uncachedIn,
          cacheReadTokens: cacheRead,
          outputTokens: outputTok,
          reasoningTokens: reasoningTok,
          cacheHitRatio: ratio(cacheRead, uncachedIn),
          gateDeniedTools: [],
          handoffTool: calls.handoffTool,
        });

        const stepOutcome = onAssistantStepCompleted(state, calls, config, time ?? Date.now());
        if (stepOutcome.action === 'plan_handback' && stepOutcome.targetRole) {
          handoffs.push({
            index: handoffs.length,
            seq,
            time,
            turn,
            step,
            fromPhase: phaseBefore,
            toPhase: 'plan',
            toolName: 'plan_handback',
            executor: null,
            targetModel: formatRole(stepOutcome.targetRole),
            summaryPayload: stepOutcome.state.pendingNotice,
            forced: true,
            reason: stepOutcome.state.lastReason,
          });
        }
        state = { ...stepOutcome.state, pendingNotice: null };
        continue;
      }

      if (event.type === 'tool/result') {
        const err = (data.error ?? null) as Record<string, unknown> | null;
        const code = typeof err?.code === 'string' ? err.code : '';
        if (
          code === 'PLAN_MODE_READ_ONLY' ||
          code === 'REVIEW_MODE_READ_ONLY' ||
          code === 'PLAN_REVIEW_DUE'
        ) {
          const msg = (data.message ?? null) as Record<string, unknown> | null;
          const toolName =
            typeof msg?.toolName === 'string'
              ? msg.toolName
              : typeof data.toolName === 'string'
                ? data.toolName
                : 'unknown';
          const lastStep = steps[steps.length - 1];
          if (lastStep) lastStep.gateDeniedTools.push(toolName);
        }
        continue;
      }

      if (event.type === 'tool/call') {
        const name = typeof data.name === 'string' ? data.name : '';
        const args = parseJsonObject(data.arguments);
        const fromPhase = state.phase;
        if (name === config.exitToolName) {
          const execArg = typeof args?.executor === 'string' && Object.hasOwn(config.executors, args.executor)
            ? args.executor
            : undefined;
          const rawCadence = args?.review_cadence;
          const cadenceArg = typeof rawCadence === 'number' && Number.isInteger(rawCadence) && rawCadence > 0
            ? rawCadence
            : undefined;
          const brief = typeof args?.brief === 'string' && args.brief.trim() ? args.brief : '(replayed)';
          const res = exitPlanMode(state, { plan: brief, executor: execArg, reviewCadence: cadenceArg }, config, time ?? Date.now());
          if (res.ok) {
            state = res.state;
            handoffs.push({
              index: handoffs.length,
              seq,
              time,
              turn,
              step,
              fromPhase,
              toPhase: 'execute',
              toolName: config.exitToolName,
              executor: res.executorName,
              targetModel: formatRole(res.targetRole),
              summaryPayload: typeof args?.brief === 'string' ? args.brief : null,
              forced: false,
              reason: config.exitToolName,
            });
          }
        } else if (config.reviewer && name === config.reviewToolName) {
          const scope = typeof args?.scope === 'string' && args.scope.trim() ? args.scope : '(replayed)';
          const summary = typeof args?.summary === 'string' ? args.summary : undefined;
          const res = requestReview(state, { scope, summary }, config, time ?? Date.now());
          if (res.ok) {
            state = res.state;
            handoffs.push({
              index: handoffs.length,
              seq,
              time,
              turn,
              step,
              fromPhase,
              toPhase: 'review',
              toolName: config.reviewToolName,
              executor: null,
              targetModel: formatRole(res.targetRole),
              summaryPayload: typeof args?.scope === 'string' ? args.scope : null,
              forced: false,
              reason: config.reviewToolName,
            });
          }
        } else if (name === config.enterToolName) {
          const report = typeof args?.report === 'string' && args.report.trim() ? args.report : '(replayed)';
          const res = enterPlanMode(state, { reason: report }, config, time ?? Date.now());
          if (res.ok) {
            state = res.state;
            handoffs.push({
              index: handoffs.length,
              seq,
              time,
              turn,
              step,
              fromPhase,
              toPhase: 'plan',
              toolName: config.enterToolName,
              executor: null,
              targetModel: formatRole(res.targetRole),
              summaryPayload: typeof args?.report === 'string' ? args.report : null,
              forced: false,
              reason: config.enterToolName,
            });
          }
        }
      }
    }
  }

  const effectiveState = liveState ?? state;
  const roleInfo = activeRoleForState(effectiveState, config);

  return {
    currentState: {
      ...effectiveState,
      activeModel: roleInfo.activeModel,
      activeRoleLabel: roleInfo.activeRoleLabel,
    },
    totalSteps: steps.length,
    totalDurationMs,
    totalUncachedInputTokens,
    totalCacheReadTokens,
    totalOutputTokens,
    overallCacheHitRatio: ratio(totalCacheReadTokens, totalUncachedInputTokens),
    phaseTotals,
    handoffs,
    steps,
  };
}

const DEFAULT_MAX_TRACE_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_RECENT_EVENTS = 50;

export function readGlobalTraceSummary(
  tracePath: string | null | undefined,
  options: { maxBytes?: number; maxRecent?: number } = {},
): GlobalTraceSummary {
  const empty: GlobalTraceSummary = {
    status: 'unconfigured',
    tracePath: tracePath ?? null,
    truncated: false,
    corruptLines: 0,
    sessionCount: 0,
    totalSteps: 0,
    totalSwitches: 0,
    gateDenials: 0,
    planHandbacks: 0,
    totalDurationMs: 0,
    totalUncachedInputTokens: 0,
    totalCacheReadTokens: 0,
    totalOutputTokens: 0,
    overallCacheHitRatio: null,
    byModel: [],
    recentEvents: [],
  };
  if (!tracePath) return empty;
  if (!fs.existsSync(tracePath)) return { ...empty, status: 'missing' };

  const maxBytes = options.maxBytes ?? DEFAULT_MAX_TRACE_BYTES;
  const maxRecent = options.maxRecent ?? DEFAULT_MAX_RECENT_EVENTS;

  try {
    const stat = fs.statSync(tracePath);
    let truncated = false;
    let rawText: string;
    if (stat.size > maxBytes) {
      truncated = true;
      const fd = fs.openSync(tracePath, 'r');
      try {
        const buffer = Buffer.alloc(maxBytes);
        fs.readSync(fd, buffer, 0, maxBytes, stat.size - maxBytes);
        rawText = buffer.toString('utf8');
        const firstNewline = rawText.indexOf('\n');
        rawText = firstNewline >= 0 ? rawText.slice(firstNewline + 1) : '';
      } finally {
        fs.closeSync(fd);
      }
    } else {
      rawText = fs.readFileSync(tracePath, 'utf8');
    }

    const sessions = new Set<string>();
    const modelMap = new Map<string, Omit<TraceModelAggregate, 'cacheHitRatio'>>();
    const recent: TraceRecentEvent[] = [];
    let corruptLines = 0;
    let totalSteps = 0;
    let totalSwitches = 0;
    let gateDenials = 0;
    let planHandbacks = 0;
    let totalDurationMs = 0;
    let totalUncachedInputTokens = 0;
    let totalCacheReadTokens = 0;
    let totalOutputTokens = 0;

    for (const line of rawText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let rec: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          corruptLines += 1;
          continue;
        }
        rec = parsed as Record<string, unknown>;
      } catch {
        corruptLines += 1;
        continue;
      }

      const sid = typeof rec.sessionId === 'string' ? rec.sessionId : null;
      if (sid) sessions.add(sid);
      const ev = typeof rec.event === 'string' ? rec.event : '';

      if (ev === 'plan_mode_gate_denied') gateDenials += 1;
      if (ev === 'plan_handback') {
        planHandbacks += 1;
        totalSwitches += 1;
      } else if (
        ev === 'delegate_execution' ||
        ev === 'request_review' ||
        ev === 'return_to_lead' ||
        ev === 'manual_phase_switch'
      ) {
        totalSwitches += 1;
      }

      if (ev === 'step_completed' || ev === 'plan_handback' || ev === 'review_due_latched') {
        const hasStepTelemetry = rec.sourceModel !== undefined || rec.usage !== undefined || ev === 'step_completed';
        if (hasStepTelemetry) {
          totalSteps += 1;
          const dur = typeof rec.stepDurationMs === 'number' && Number.isFinite(rec.stepDurationMs) ? rec.stepDurationMs : 0;
          const usage = extractUsage({ usage: rec.usage });
          const uncachedIn = usage?.inputTokens ?? 0;
          const cacheRead = usage?.cacheReadTokens ?? 0;
          const outTok = usage?.outputTokens ?? 0;

          totalDurationMs += dur;
          totalUncachedInputTokens += uncachedIn;
          totalCacheReadTokens += cacheRead;
          totalOutputTokens += outTok;

          const route =
            typeof rec.sourceProvider === 'string' && typeof rec.sourceModel === 'string'
              ? `${rec.sourceProvider}/${rec.sourceModel}`
              : typeof rec.target === 'string'
                ? rec.target
                : 'unknown';
          const prev = modelMap.get(route) ?? {
            route,
            steps: 0,
            durationMs: 0,
            uncachedInputTokens: 0,
            cacheReadTokens: 0,
            outputTokens: 0,
          };
          prev.steps += 1;
          prev.durationMs += dur;
          prev.uncachedInputTokens += uncachedIn;
          prev.cacheReadTokens += cacheRead;
          prev.outputTokens += outTok;
          modelMap.set(route, prev);
        }
      }

      if (ev !== 'step_completed') {
        recent.push({
          ts: typeof rec.ts === 'string' ? rec.ts : null,
          sessionId: sid,
          event: ev,
          phase: typeof rec.phase === 'string' ? rec.phase : null,
          activeExecutor: typeof rec.activeExecutor === 'string' ? rec.activeExecutor : null,
          target: typeof rec.target === 'string' ? rec.target : null,
          reason: typeof rec.reason === 'string' ? rec.reason : null,
          toolName: typeof rec.toolName === 'string' ? rec.toolName : null,
        });
      }
    }

    const byModel: TraceModelAggregate[] = [...modelMap.values()]
      .map((item) => ({ ...item, cacheHitRatio: ratio(item.cacheReadTokens, item.uncachedInputTokens) }))
      .sort((a, b) => b.steps - a.steps);

    return {
      status: 'ok',
      tracePath,
      truncated,
      corruptLines,
      sessionCount: sessions.size,
      totalSteps,
      totalSwitches,
      gateDenials,
      planHandbacks,
      totalDurationMs,
      totalUncachedInputTokens,
      totalCacheReadTokens,
      totalOutputTokens,
      overallCacheHitRatio: ratio(totalCacheReadTokens, totalUncachedInputTokens),
      byModel,
      recentEvents: recent.slice(-maxRecent).reverse(),
    };
  } catch (err) {
    return {
      ...empty,
      status: 'error',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}
```

Update `package.json`:
- Add `"./history": { "types": "./dist/history.d.ts", "default": "./dist/history.js" }` under `exports`.
- Update `"test"` script to `"npm run build && tsc -p tsconfig.test.json && node --test dist-test/test/*.test.js"`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run typecheck && npm test`
Expected: PASS (all existing `plugin.test.ts` tests + 3 new `history.test.ts` tests pass).

- [ ] **Step 5: Commit**

```bash
git add src/history.ts test/history.test.ts package.json
git commit -m "feat: add session orchestration folder and global trace ledger"
```

---

### Task 2: Controller Overrides, Standby Mode & Authenticated Host Routes (`src/routes.ts`, `src/index.ts`, `src/commands.ts`, `src/dsh-ambient.d.ts`, `test/routes.test.ts`)

**Files:**
- Modify: `src/dsh-ambient.d.ts`
- Modify: `src/commands.ts`
- Modify: `src/index.ts`
- Create: `src/routes.ts`
- Create: `test/routes.test.ts`

**Interfaces:**
- Consumes: `foldSessionOrchestration`, `readGlobalTraceSummary` from `./history.js`; `validateRoleAgainstCatalog` from `./commands.js`.
- Produces:
  - `listAvailableModelsCatalog(ctx: ContextLike): Promise<ModelsCatalogSnapshot>` exported from `src/commands.ts`.
  - `ModelOrchestratorController.hasActiveOverrides(): boolean`, `isConfigured: boolean`, and `registerRoutes(): void` in `src/index.ts`.
  - `registerOrchestratorRoutes(controller: RouteControllerSurface): void` in `src/routes.ts` exposing:
    - `POST /api/model-orchestrator/global`
    - `POST /api/model-orchestrator/session`
    - `POST /api/model-orchestrator/action`

- [ ] **Step 1: Extend `src/dsh-ambient.d.ts` for `connection.fetch`, `sessions`, `sessionQuery`, and `agents.list`**

Add optional properties to `ContextLike` in `src/dsh-ambient.d.ts`:

```ts
    agents?: {
      get?: (sessionId: string) => { session: { id: string; events?: unknown[]; snapshotEvents?: () => unknown[] }; model: { select: (sel: unknown) => void } } | undefined;
      list?: () => Array<{ session: { id: string; events?: unknown[]; snapshotEvents?: () => unknown[] }; model: { select: (sel: unknown) => void } }>;
    };
    sessions?: {
      get?: (sessionId: string) => { id: string; events?: unknown[]; snapshotEvents?: () => unknown[] } | undefined;
    };
    sessionQuery?: {
      observeSession?: (
        sessionId: string,
        options?: { projectionMode?: 'all' | 'none' },
      ) => Promise<{ events?: readonly unknown[]; [Symbol.dispose]?: () => void }>;
    };
    connection?: {
      fetch?: {
        register?: (route: {
          path: string;
          methods: readonly string[];
          requestBody: 'buffered' | 'streaming';
          fetch: (request: Request) => Promise<Response>;
        }) => () => void;
      };
    };
```

Update `inject` signature in `ContextLike` to accept generic callback:
```ts
    inject?: (deps: string[], callback: (subCtx: any) => unknown) => void;
```

- [ ] **Step 2: Export `listAvailableModelsCatalog` from `src/commands.ts`**

Add to `src/commands.ts`:

```ts
export interface CatalogModelInfo {
  id: string;
  name: string | null;
  supportedEfforts: string[] | null;
}

export interface CatalogProviderInfo {
  id: string;
  models: CatalogModelInfo[];
}

export interface ModelsCatalogSnapshot {
  providers: CatalogProviderInfo[];
}

export async function listAvailableModelsCatalog(ctx: ContextLike): Promise<ModelsCatalogSnapshot> {
  const llm = getLlmService(ctx);
  if (!llm || typeof llm.listProviders !== 'function') {
    return { providers: [] };
  }
  const providers = llm.listProviders();
  if (!Array.isArray(providers) || providers.length === 0) {
    return { providers: [] };
  }
  const result: CatalogProviderInfo[] = [];
  for (const p of providers) {
    const pid = typeof p === 'string' ? p : (p.id ?? p.provider ?? String(p));
    let rawModels: CatalogModelEntry[] = [];
    try {
      rawModels = (await llm.listModels?.(pid)) ?? [];
    } catch {
      rawModels = [];
    }
    const models: CatalogModelInfo[] = rawModels.map((m) => {
      if (typeof m === 'string') {
        return { id: m, name: null, supportedEfforts: null };
      }
      const id = m.id ?? m.model ?? String(m);
      return {
        id,
        name: m.name && m.name !== id ? m.name : null,
        supportedEfforts: extractSupportedEfforts(m),
      };
    });
    result.push({ id: pid, models });
  }
  return { providers: result };
}
```

- [ ] **Step 3: Create `src/routes.ts`**

```ts
import type { ContextLike } from '@deepseek-ai/cordis';
import type { ModelRoleConfig, ResolvedModelOrchestratorConfig, RoleOverridePatch } from './config.js';
import type { ModelOrchestratorState } from './state.js';
import {
  listAvailableModelsCatalog,
  validateRoleAgainstCatalog,
  type AgentLike,
} from './commands.js';
import { foldSessionOrchestration, readGlobalTraceSummary } from './history.js';

export interface RouteControllerSurface {
  readonly ctx: ContextLike;
  readonly config: ResolvedModelOrchestratorConfig | null;
  readonly isConfigured: boolean;
  readonly overridesFilePath: string | null;
  hasActiveOverrides(): boolean;
  getState(sessionId: string): ModelOrchestratorState;
  updateRoles(
    patch: RoleOverridePatch,
    options?: { agent?: AgentLike | null; persist?: boolean },
  ): Promise<ResolvedModelOrchestratorConfig>;
  resetRoles(
    options?: { agent?: AgentLike | null; persist?: boolean },
  ): Promise<ResolvedModelOrchestratorConfig | null>;
  switchSessionPhase(
    agent: AgentLike,
    targetPhase: 'plan' | 'execute',
    executorArg?: string,
  ): Readonly<ModelRoleConfig>;
}

function jsonOk(value: unknown, status = 200): Response {
  return Response.json({ ok: true, value }, { status, headers: { 'cache-control': 'no-store' } });
}

function jsonErr(code: string, message: string, status = 400): Response {
  return Response.json({ ok: false, error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  } catch {
    return null;
  }
}

function readSessionEvents(session: { events?: unknown[]; snapshotEvents?: () => unknown[] } | null | undefined): unknown[] {
  if (!session) return [];
  if (typeof session.snapshotEvents === 'function') {
    const snap = session.snapshotEvents();
    return Array.isArray(snap) ? snap : [];
  }
  return Array.isArray(session.events) ? session.events : [];
}

async function validatePatchRoles(ctx: ContextLike, patch: RoleOverridePatch): Promise<void> {
  if (patch.planner) {
    await validateRoleAgainstCatalog(ctx, patch.planner);
  }
  if (patch.reviewer) {
    await validateRoleAgainstCatalog(ctx, patch.reviewer);
  }
  if (patch.executors) {
    for (const role of Object.values(patch.executors)) {
      if (role !== null && role !== undefined) {
        await validateRoleAgainstCatalog(ctx, role);
      }
    }
  }
}

export function registerOrchestratorRoutes(controller: RouteControllerSurface): void {
  const ctx = controller.ctx;
  if (typeof ctx.inject !== 'function') return;

  ctx.inject(['connection'], (connCtx: ContextLike) => {
    const register = connCtx.connection?.fetch?.register;
    if (typeof register !== 'function') return;
    const reg = register.bind(connCtx.connection!.fetch);

    const disposers: Array<() => void> = [];

    disposers.push(
      reg({
        path: '/api/model-orchestrator/global',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async () => {
          try {
            const catalog = await listAvailableModelsCatalog(ctx);
            const cfg = controller.config;
            const traceSummary = readGlobalTraceSummary(cfg?.tracePath ?? null);
            return jsonOk({
              configured: controller.isConfigured,
              config: cfg,
              hasOverrides: controller.hasActiveOverrides(),
              overridesFilePath: controller.overridesFilePath,
              catalog,
              traceSummary,
            });
          } catch (err) {
            return jsonErr('internal_error', err instanceof Error ? err.message : String(err), 500);
          }
        },
      }),
    );

    disposers.push(
      reg({
        path: '/api/model-orchestrator/session',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request: Request) => {
          const body = await readJsonBody(request);
          if (!body) return jsonErr('bad_request', 'Request body must be valid JSON', 400);
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
          if (!sessionId) return jsonErr('bad_request', 'Missing sessionId', 400);

          if (!controller.isConfigured || !controller.config) {
            return jsonOk({
              configured: false,
              sessionId,
              isLive: Boolean(ctx.agents?.get?.(sessionId)),
              currentState: null,
              totalSteps: 0,
              totalDurationMs: 0,
              totalUncachedInputTokens: 0,
              totalCacheReadTokens: 0,
              totalOutputTokens: 0,
              overallCacheHitRatio: null,
              phaseTotals: null,
              handoffs: [],
              steps: [],
            });
          }

          try {
            const liveAgent = ctx.agents?.get?.(sessionId);
            const liveSession = liveAgent?.session ?? ctx.sessions?.get?.(sessionId) ?? null;
            let events: readonly unknown[] | null = null;
            let isLive = false;

            if (liveSession) {
              isLive = Boolean(liveAgent);
              events = readSessionEvents(liveSession);
            } else if (typeof ctx.sessionQuery?.observeSession === 'function') {
              const obs = await ctx.sessionQuery.observeSession(sessionId, { projectionMode: 'none' });
              try {
                events = Array.isArray(obs?.events) ? obs.events : [];
              } finally {
                if (obs && typeof obs[Symbol.dispose] === 'function') {
                  obs[Symbol.dispose]!();
                }
              }
            }

            if (events === null) {
              return jsonErr('session_not_found', `Session "${sessionId}" not found`, 404);
            }

            const liveState = isLive ? controller.getState(sessionId) : null;
            const folded = foldSessionOrchestration(events, controller.config, liveState);
            return jsonOk({
              configured: true,
              sessionId,
              isLive,
              ...folded,
            });
          } catch (err) {
            return jsonErr('internal_error', err instanceof Error ? err.message : String(err), 500);
          }
        },
      }),
    );

    disposers.push(
      reg({
        path: '/api/model-orchestrator/action',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request: Request) => {
          const body = await readJsonBody(request);
          if (!body) return jsonErr('bad_request', 'Request body must be valid JSON', 400);
          const type = typeof body.type === 'string' ? body.type : '';
          const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : null;
          const agent = sessionId ? (ctx.agents?.get?.(sessionId) ?? null) : null;

          try {
            if (type === 'update_roles') {
              const patch = (body.patch ?? null) as RoleOverridePatch | null;
              if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
                return jsonErr('bad_request', 'patch must be a plain object', 400);
              }
              await validatePatchRoles(ctx, patch);
              const nextConfig = await controller.updateRoles(patch, { agent });
              return jsonOk({
                configured: controller.isConfigured,
                config: nextConfig,
                hasOverrides: controller.hasActiveOverrides(),
              });
            }

            if (type === 'reset_roles') {
              const nextConfig = await controller.resetRoles({ agent });
              return jsonOk({
                configured: controller.isConfigured,
                config: nextConfig,
                hasOverrides: controller.hasActiveOverrides(),
              });
            }

            if (type === 'switch_phase') {
              if (!controller.isConfigured) {
                return jsonErr('not_configured', 'Model Orchestrator is not configured yet', 400);
              }
              if (!sessionId || !agent) {
                return jsonErr('session_offline', 'Active live session agent is required to switch phase', 409);
              }
              const targetPhase = body.targetPhase === 'lead' ? 'plan' : body.targetPhase;
              if (targetPhase !== 'plan' && targetPhase !== 'execute') {
                return jsonErr('bad_request', 'targetPhase must be "plan" or "execute"', 400);
              }
              const executorArg = typeof body.executor === 'string' && body.executor.trim() ? body.executor.trim() : undefined;
              const role = controller.switchSessionPhase(agent, targetPhase, executorArg);
              return jsonOk({
                sessionId,
                phase: targetPhase,
                activeExecutor: targetPhase === 'execute' ? (executorArg ?? controller.config?.defaultExecutor ?? null) : null,
                role,
              });
            }

            return jsonErr('bad_request', `Unknown action type "${type}"`, 400);
          } catch (err) {
            return jsonErr('action_failed', err instanceof Error ? err.message : String(err), 400);
          }
        },
      }),
    );

    return () => {
      for (const dispose of disposers) dispose();
    };
  });
}
```

- [ ] **Step 4: Wire `registerOrchestratorRoutes`, `hasActiveOverrides()`, and standby mode into `src/index.ts`**

In `src/index.ts`:
- Import `registerOrchestratorRoutes` from `./routes.js`.
- Export `foldSessionOrchestration`, `readGlobalTraceSummary` from `./history.js`.
- On `ModelOrchestratorController`:
  - Allow `rawConfig` to be empty (`{}` or `undefined`): if empty and `overrides` does not contain both `planner` and (`executors` or `executor`), enter standby mode (`public isConfigured = false`, `public baseConfig: ResolvedModelOrchestratorConfig | null = null`, `public config: ResolvedModelOrchestratorConfig | null = null`).
  - Wait: keep `getConfig()` returning `ResolvedModelOrchestratorConfig` when configured (for backwards compatibility with callers), or cast carefully with a clean guard in `[Service.init]()`.
  - Add `hasActiveOverrides(): boolean { return Object.keys(this.overrides).length > 0; }`.
  - In `updateRoles`: when syncing model selection, if `agent` is supplied sync it; otherwise also sync all live agents returned by `this.ctx.agents?.list?.()`.
  - In `[Service.init]()`: ALWAYS call `registerOrchestratorRoutes(this)` so the Web UI works even in standby mode; only register prompt section, tools, gate, and slash command when `this.isConfigured && this.config`.

- [ ] **Step 5: Write `test/routes.test.ts`**

Create `test/routes.test.ts` testing:
1. `POST /api/model-orchestrator/global` returns `config`, `hasOverrides`, `catalog`, and `traceSummary`.
2. `POST /api/model-orchestrator/session` returns folded state for a live session, `404` for unknown session, and works for persisted session via `sessionQuery.observeSession` (verifying `Symbol.dispose` is called!).
3. `POST /api/model-orchestrator/action` handles `update_roles`, `switch_phase`, `reset_roles`, and rejects unknown action types / offline `switch_phase` cleanly.

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig } from '../src/config.js';
import { createInitialState } from '../src/state.js';
import { registerOrchestratorRoutes, type RouteControllerSurface } from '../src/routes.js';

function createHarness() {
  const routes = new Map<string, (req: Request) => Promise<Response>>();
  let disposedObs = 0;
  let cfg = resolveConfig({
    planner: { provider: 'lead-p', model: 'lead-m', reasoningEffort: 'low' },
    executors: { fast: { provider: 'exec-p', model: 'exec-m', reasoningEffort: 'high' } },
    defaultExecutor: 'fast',
  });
  const baseCfg = cfg;
  let hasOverrides = false;
  let st = createInitialState(cfg);

  const liveAgent = {
    session: { id: 'live-1', events: [] },
    model: { select: () => {} },
  };

  const ctx: any = {
    llm: {
      listProviders: () => [{ id: 'lead-p' }],
      listModels: async () => [{ id: 'lead-m', name: 'Lead Model', reasoningEfforts: ['low', 'high'] }],
      isModelInCatalog: async () => true,
    },
    agents: {
      get: (id: string) => (id === 'live-1' ? liveAgent : undefined),
    },
    sessionQuery: {
      observeSession: async (id: string) => {
        if (id !== 'cold-1') throw new Error('not found');
        return {
          events: [{ type: 'tool/call', seq: 1, time: 10, data: { turn: 1, step: 1, name: 'delegate_execution', arguments: JSON.stringify({ brief: 'cold task' }) } }],
          [Symbol.dispose]() {
            disposedObs += 1;
          },
        };
      },
    },
    inject: (_deps: string[], cb: (sub: any) => void) => {
      cb({
        connection: {
          fetch: {
            register: (spec: { path: string; fetch: (req: Request) => Promise<Response> }) => {
              routes.set(spec.path, spec.fetch);
              return () => routes.delete(spec.path);
            },
          },
        },
      });
    },
  };

  const controller: RouteControllerSurface = {
    ctx,
    get config() { return cfg; },
    isConfigured: true,
    overridesFilePath: null,
    hasActiveOverrides: () => hasOverrides,
    getState: () => st,
    updateRoles: async (patch) => {
      hasOverrides = true;
      cfg = resolveConfig({
        planner: patch.planner ?? cfg.planner,
        executors: { ...cfg.executors },
        defaultExecutor: patch.defaultExecutor ?? cfg.defaultExecutor,
        reviewCadence: patch.reviewCadence ?? cfg.reviewCadence,
      });
      return cfg;
    },
    resetRoles: async () => {
      hasOverrides = false;
      cfg = baseCfg;
      return cfg;
    },
    switchSessionPhase: (_agent, target) => {
      st = { ...st, phase: target, activeExecutor: target === 'execute' ? cfg.defaultExecutor : null };
      return target === 'execute' ? cfg.executor : cfg.planner;
    },
  };

  registerOrchestratorRoutes(controller);
  return { routes, getDisposedObs: () => disposedObs };
}

test('routes serve global, session, and action endpoints', async () => {
  const { routes, getDisposedObs } = createHarness();
  const globalRes = await (await routes.get('/api/model-orchestrator/global')!(new Request('http://localhost/api/model-orchestrator/global', { method: 'POST' }))).json();
  assert.equal(globalRes.ok, true);
  assert.equal(globalRes.value.catalog.providers[0].id, 'lead-p');
  assert.equal(globalRes.value.traceSummary.status, 'unconfigured');

  const coldRes = await (await routes.get('/api/model-orchestrator/session')!(new Request('http://localhost/api/model-orchestrator/session', {
    method: 'POST',
    body: JSON.stringify({ sessionId: 'cold-1' }),
  }))).json();
  assert.equal(coldRes.ok, true);
  assert.equal(coldRes.value.isLive, false);
  assert.equal(coldRes.value.currentState.phase, 'execute');
  assert.equal(getDisposedObs(), 1);

  const updRes = await (await routes.get('/api/model-orchestrator/action')!(new Request('http://localhost/api/model-orchestrator/action', {
    method: 'POST',
    body: JSON.stringify({ type: 'update_roles', patch: { reviewCadence: 20 } }),
  }))).json();
  assert.equal(updRes.ok, true);
  assert.equal(updRes.value.config.reviewCadence, 20);
  assert.equal(updRes.value.hasOverrides, true);

  const swRes = await (await routes.get('/api/model-orchestrator/action')!(new Request('http://localhost/api/model-orchestrator/action', {
    method: 'POST',
    body: JSON.stringify({ type: 'switch_phase', sessionId: 'live-1', targetPhase: 'execute' }),
  }))).json();
  assert.equal(swRes.ok, true);
  assert.equal(swRes.value.phase, 'execute');

  const offlineRes = await routes.get('/api/model-orchestrator/action')!(new Request('http://localhost/api/model-orchestrator/action', {
    method: 'POST',
    body: JSON.stringify({ type: 'switch_phase', sessionId: 'cold-1', targetPhase: 'plan' }),
  }));
  assert.equal(offlineRes.status, 409);

  const rstRes = await (await routes.get('/api/model-orchestrator/action')!(new Request('http://localhost/api/model-orchestrator/action', {
    method: 'POST',
    body: JSON.stringify({ type: 'reset_roles' }),
  }))).json();
  assert.equal(rstRes.ok, true);
  assert.equal(rstRes.value.hasOverrides, false);
});
```

- [ ] **Step 6: Run tests and verify**

Run: `npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/dsh-ambient.d.ts src/commands.ts src/index.ts src/routes.ts test/routes.test.ts
git commit -m "feat: add authenticated orchestrator web API routes and standby mode"
```

---

### Task 3: Bundle Manifest, Patch & Bilingual Locales (`package.json`, `cordis.patch.yml`, `locale/en.json`, `locale/zh.json`)

**Files:**
- Modify: `package.json`
- Create: `cordis.patch.yml`
- Create: `locale/en.json`
- Create: `locale/zh.json`

**Interfaces:**
- Produces: DSH bundle metadata, `./client` export, `./locale/*.json` export, `./icon` export, `engines.dsh: ">=0.3.0-rc.4"`.

- [ ] **Step 1: Update `package.json`**

Add to `package.json`:
- `exports`: add `"./client": "./dist/client.js"`, `"./locale/*.json": "./locale/*.json"`, `"./icon": "./icon.svg"`.
- `files`: add `"cordis.patch.yml"` and `"locale/*.json"`.
- `engines`: `{ "node": ">=22.0.0", "dsh": ">=0.3.0-rc.4" }`.
- `dsh`:
  ```json
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": [
        "@deepseek-ai/dsh-client-locale",
        "@deepseek-ai/dsh-client-ui-conversation"
      ]
    }
  }
  ```

- [ ] **Step 2: Create `cordis.patch.yml`**

```yaml
- insert:
    - id: model-orchestrator
      name: dsh-model-orchestrator
      config: {}
```

- [ ] **Step 3: Create `locale/en.json` and `locale/zh.json`**

`locale/en.json`:
```json
{
  "meta": {
    "title": "Model orchestrator",
    "description": "Shared-trajectory multi-model orchestration with a global sidebar panel for role mappings and cross-session ledger stats, plus a per-session Orchestration tab showing live phase, handoff history, and step telemetry."
  }
}
```

`locale/zh.json`:
```json
{
  "meta": {
    "title": "模型编排",
    "description": "同轨迹多模型编排插件：提供左侧边栏全局模型角色与跨会话账本面板，以及会话内「编排状态」标签页，实时查看当前阶段、交接历史与步骤耗时/Token/缓存命中率。"
  }
}
```

- [ ] **Step 4: Validate JSON and manifest**

Run: `node -e "JSON.parse(require('fs').readFileSync('package.json','utf8')); JSON.parse(require('fs').readFileSync('locale/en.json','utf8')); JSON.parse(require('fs').readFileSync('locale/zh.json','utf8')); console.log('OK')"`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add package.json cordis.patch.yml locale/en.json locale/zh.json
git commit -m "chore: add DSH bundle manifest, patch, and bilingual locales"
```

---

### Task 4: Web Client UI — Global Sidebar Panel & Session Orchestration Tab (`src/client.ts` + `test/client-bundle.test.ts`)

**Files:**
- Create: `src/client.ts`
- Create: `test/client-bundle.test.ts`

**Interfaces:**
- Consumes: `POST /api/model-orchestrator/global`, `/session`, `/action`; `ctx.slots`, `ctx.locale`, `React = require('react')`.
- Produces: `dist/client.js` classic browser script registering:
  - `sidebar.panellist` (`id: 'model-orchestrator'`, `order: 25`)
  - `main` (`key: 'model-orchestrator'`)
  - `conversation.view` (`id: 'model-orchestrator'`, `order: 25`)

- [ ] **Step 1: Write `src/client.ts`**

Author `src/client.ts` as a self-contained classic script (NO top-level `import`/`export` statements!) wrapping everything in:
```ts
(globalThis as Record<string, any>).__ModuleLoader__.load({
  id: 'dsh-model-orchestrator',
  factory(require: (id: string) => any) {
    const React = require('react');
    const h = React.createElement;
    // Complete bilingual i18n dict (zh + en), CSS string using only --dsw-alias-* tokens under .dmo-*,
    // SidebarIcon, RoleEditor, GlobalPanel (Planner, Executors CRUD + default, Reviewer switch, Gates,
    // Cross-session trace ledger table + recent events + unconfigured/missing guide),
    // and SessionTab (Live state card, progress bar, reviewDue warning, manual phase switch,
    // phase breakdown stacked bar, timeline filter All/Handoffs/Steps, expandable brief/scope/report cards).
    return {
      inject: ['slots'],
      apply(ctx: any) {
        // Register locale dict if ctx.locale available
        // Register sidebar.panellist, main, and conversation.view via ctx.slots.inject
      },
    };
  },
});
```

- [ ] **Step 2: Write `test/client-bundle.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

test('dist/client.js is a valid classic script registering expected slots without private imports', () => {
  const clientPath = path.resolve('dist/client.js');
  const code = fs.readFileSync(clientPath, 'utf8');
  assert.doesNotMatch(code, /^\s*(import|export)\s/m);
  assert.doesNotMatch(code, /@deepseek-ai\/dsh-client-/);

  // Verify valid JS syntax
  new vm.Script(code, { filename: 'dist/client.js' });

  let loaded: any = null;
  const registeredSlots: Array<{ name: string; id?: string; key?: string }> = [];
  const sandbox: any = {
    globalThis: {},
    __ModuleLoader__: {
      load(entry: any) {
        loaded = entry;
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);

  assert.equal(loaded?.id, 'dsh-model-orchestrator');
  const plugin = loaded.factory((id: string) => {
    assert.equal(id, 'react');
    return {
      createElement: () => null,
      useState: (v: any) => [typeof v === 'function' ? v() : v, () => {}],
      useEffect: () => {},
      useMemo: (fn: any) => fn(),
      useCallback: (fn: any) => fn,
      useRef: (v: any) => ({ current: v }),
    };
  });

  plugin.apply({
    get: () => undefined,
    slots: {
      inject: (_owner: string, cb: () => void) => cb(),
      register: (meta: { name: string; id?: string; key?: string }) => {
        registeredSlots.push(meta);
        return () => {};
      },
    },
  });

  assert.ok(registeredSlots.some((s) => s.name === 'sidebar.panellist' && s.id === 'model-orchestrator'));
  assert.ok(registeredSlots.some((s) => s.name === 'main' && s.key === 'model-orchestrator'));
  assert.ok(registeredSlots.some((s) => s.name === 'conversation.view' && s.id === 'model-orchestrator'));
});
```

- [ ] **Step 3: Build and run tests**

Run: `npm run typecheck && npm test`
Expected: PASS (all test files including `client-bundle.test.ts` pass).

- [ ] **Step 4: Commit**

```bash
git add src/client.ts test/client-bundle.test.ts
git commit -m "feat: add global orchestrator sidebar panel and session status tab UI"
```

---

### Task 5: Documentation Update & Package Verification (`README.md`, `README.zh-CN.md`)

**Files:**
- Modify: `README.md`
- Modify: `README.zh-CN.md`

- [ ] **Step 1: Update `README.zh-CN.md` and `README.md`**

Add a concise **Web GUI 编排面板 / Web GUI Panels** section documenting:
1. Left sidebar **模型编排 / Model orchestrator** global panel (role mappings, gates, reset, cross-session `tracePath` ledger).
2. Per-session **编排状态 / Orchestration** tab (live phase, progress bar, `reviewDue` warning, manual switch, handoff history & step telemetry).

- [ ] **Step 2: Run full typecheck, test suite, and pack dry-run**

Run: `npm run typecheck && npm test && npm pack --dry-run`
Expected: All tests pass; pack output includes `dist/client.js`, `dist/history.js`, `dist/routes.js`, `cordis.patch.yml`, `locale/en.json`, `locale/zh.json`, and `icon.svg`.

- [ ] **Step 3: Commit**

```bash
git add README.md README.zh-CN.md
git commit -m "docs: document orchestrator web GUI panels"
```
