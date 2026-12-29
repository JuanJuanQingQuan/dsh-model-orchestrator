import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveConfig } from '../src/config.js';
import { PLAN_EXECUTE_EVENT, createInitialState } from '../src/state.js';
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

test('foldSessionOrchestration resolves DSH 0.3.x callId -> name for tool/result gate denials', () => {
  const events = [
    { type: 'step/start', seq: 1, time: 100, data: { turn: 1, step: 1 } },
    {
      type: 'assistant/message',
      seq: 2,
      time: 200,
      data: {
        turn: 1,
        step: 1,
        message: {
          source: { provider: 'lead-p', model: 'lead-m' },
          content: [
            { type: 'tool-call', id: 'call_ast_1', name: 'edit', arguments: '{}' },
            { type: 'tool-call', callId: 'call_ast_2', name: 'apply_patch', arguments: '{}' },
          ],
        },
        usage: { inputTokens: 50, cacheReadTokens: 50, outputTokens: 20 },
      },
    },
    {
      type: 'tool/call',
      seq: 3,
      time: 210,
      data: { turn: 1, step: 1, callId: 'call_tc_1', name: 'write', arguments: '{}' },
    },
    {
      type: 'tool/result',
      seq: 4,
      time: 220,
      data: {
        turn: 1,
        step: 1,
        error: { name: 'PlanModeGateError', code: 'PLAN_MODE_READ_ONLY' },
        message: { toolCallId: 'call_tc_1', source: { callId: 'call_tc_1' } },
      },
    },
    {
      type: 'tool/result',
      seq: 5,
      time: 230,
      data: {
        turn: 1,
        step: 1,
        error: { name: 'PlanModeGateError', code: 'REVIEW_MODE_READ_ONLY' },
        message: { toolCallId: 'call_ast_1' },
      },
    },
    {
      type: 'tool/result',
      seq: 6,
      time: 240,
      data: {
        turn: 1,
        step: 1,
        error: { name: 'PlanModeGateError', code: 'PLAN_REVIEW_DUE' },
        message: { source: { callId: 'call_ast_2' } },
      },
    },
    {
      type: 'tool/result',
      seq: 7,
      time: 250,
      data: {
        turn: 1,
        step: 1,
        error: { name: 'PlanModeGateError', code: 'PLAN_MODE_READ_ONLY' },
        message: { toolCallId: 'unseen_call_id' },
      },
    },
  ];

  const snap = foldSessionOrchestration(events, CFG);
  assert.deepEqual(snap.steps[0]?.gateDeniedTools, ['write', 'edit', 'apply_patch', 'unknown']);
});

test('foldSessionOrchestration handles legacy events, liveState override, and blank sessions', () => {
  const blank = foldSessionOrchestration([], CFG);
  assert.equal(blank.currentState.phase, 'plan');
  assert.equal(blank.currentState.activeRoleLabel, 'LEAD');
  assert.equal(blank.totalSteps, 0);
  assert.equal(blank.handoffs.length, 0);

  const legacy = foldSessionOrchestration(
    [{ type: PLAN_EXECUTE_EVENT, seq: 1, payload: { phase: 'execute', activeExecutor: 'light', execInvocations: 1, switchCount: 1 } }],
    CFG,
  );
  assert.equal(legacy.currentState.phase, 'execute');
  assert.equal(legacy.currentState.activeExecutor, 'light');
  assert.equal(legacy.currentState.activeModel, 'light-p/light-m (low)');
  assert.equal(legacy.currentState.activeRoleLabel, 'EXECUTE:light');

  const live = foldSessionOrchestration([], CFG, { ...createInitialState(CFG), phase: 'review' });
  assert.equal(live.currentState.phase, 'review');
  assert.equal(live.currentState.activeModel, 'rev-p/rev-m (high)');
  assert.equal(live.currentState.activeRoleLabel, 'REVIEW');

  // Legacy snapshots carry the session-level enable flag so cold replays match live state.
  const legacyDisabled = foldSessionOrchestration(
    [{ type: PLAN_EXECUTE_EVENT, seq: 1, payload: { phase: 'plan', enabled: false } }],
    CFG,
  );
  assert.equal(legacyDisabled.currentState.enabled, false);
  assert.equal(legacyDisabled.currentState.activeRoleLabel, 'OFF');

  const legacyEnabled = foldSessionOrchestration(
    [{ type: PLAN_EXECUTE_EVENT, seq: 1, payload: { phase: 'plan', enabled: true } }],
    CFG,
  );
  assert.equal(legacyEnabled.currentState.enabled, true);
  assert.equal(legacyEnabled.currentState.activeRoleLabel, 'LEAD');
});

test('foldSessionOrchestration excludes OFF steps and ignores explicitly failed handoffs', () => {
  const events = [
    { type: 'step/start', seq: 1, time: 100 },
    { type: 'assistant/message', seq: 2, time: 130, data: { usage: { inputTokens: 10, cacheReadTokens: 20, outputTokens: 3 } } },
    { type: PLAN_EXECUTE_EVENT, seq: 3, payload: { phase: 'plan', enabled: false } },
    { type: 'step/start', seq: 4, time: 200 },
    { type: 'assistant/message', seq: 5, time: 290, data: { usage: { inputTokens: 100, cacheReadTokens: 200, outputTokens: 30 } } },
    { type: 'tool/call', seq: 6, data: { name: 'delegate_execution', arguments: '{"brief":"while off"}' } },
    { type: PLAN_EXECUTE_EVENT, seq: 7, payload: { phase: 'plan', enabled: true } },
    { type: 'tool/call', seq: 8, data: { callId: 'failed', name: 'delegate_execution', arguments: '{"brief":"failed attempt"}' } },
    { type: 'tool/result', seq: 9, data: { message: { toolCallId: 'failed', isError: true } } },
    { type: 'step/start', seq: 10, time: 300 },
    { type: 'assistant/message', seq: 11, time: 340, data: { usage: { inputTokens: 20, cacheReadTokens: 40, outputTokens: 6 } } },
  ];

  const snapshot = foldSessionOrchestration(events, CFG);
  assert.equal(snapshot.currentState.activeRoleLabel, 'LEAD');
  assert.equal(snapshot.currentState.switchCount, 0);
  assert.deepEqual(snapshot.handoffs, []);
  assert.deepEqual(snapshot.steps.map(({ seq, phase }) => ({ seq, phase })), [
    { seq: 2, phase: 'plan' },
    { seq: 11, phase: 'plan' },
  ]);
  assert.equal(snapshot.totalSteps, 2);
  assert.equal(snapshot.totalDurationMs, 70);
  assert.equal(snapshot.totalUncachedInputTokens, 30);
  assert.equal(snapshot.totalCacheReadTokens, 60);
  assert.equal(snapshot.totalOutputTokens, 9);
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

test('readGlobalTraceSummary applies bounded tail windowing (maxBytes) cleanly without counting cut line as corrupt', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmo-trace-tail-'));
  try {
    const tracePath = path.join(tmpDir, 'large-trace.jsonl');
    const oldLine = JSON.stringify({
      ts: '2026-12-27T00:00:00Z',
      sessionId: 'old-session',
      event: 'step_completed',
      phase: 'plan',
      sourceProvider: 'old-p',
      sourceModel: 'old-m',
      stepDurationMs: 9999,
      padding: 'x'.repeat(300),
      usage: { inputTokens: 9000, cacheReadTokens: 9000, outputTokens: 9000 },
    });
    const recentLine1 = JSON.stringify({
      ts: '2026-12-27T02:00:00Z',
      sessionId: 'new-s1',
      event: 'delegate_execution',
      phase: 'execute',
      activeExecutor: 'fast',
      target: 'exec-p/exec-m',
    });
    const recentLine2 = JSON.stringify({
      ts: '2026-12-27T02:01:00Z',
      sessionId: 'new-s1',
      event: 'step_completed',
      phase: 'execute',
      sourceProvider: 'exec-p',
      sourceModel: 'exec-m',
      stepDurationMs: 250,
      usage: { inputTokens: 50, cacheReadTokens: 150, outputTokens: 30 },
    });

    const tailContent = `${recentLine1}\n${recentLine2}\n`;
    const fullContent = `${oldLine}\n${tailContent}`;
    fs.writeFileSync(tracePath, fullContent, 'utf8');

    const maxBytes = Buffer.byteLength(tailContent, 'utf8') + 40;
    assert.ok(Buffer.byteLength(fullContent, 'utf8') > maxBytes);

    const summary = readGlobalTraceSummary(tracePath, { maxBytes });
    assert.equal(summary.status, 'ok');
    assert.equal(summary.truncated, true);
    assert.equal(summary.corruptLines, 0);
    assert.equal(summary.sessionCount, 1);
    assert.equal(summary.totalSteps, 1);
    assert.equal(summary.totalSwitches, 1);
    assert.equal(summary.totalDurationMs, 250);
    assert.equal(summary.totalUncachedInputTokens, 50);
    assert.equal(summary.totalCacheReadTokens, 150);
    assert.equal(summary.totalOutputTokens, 30);
    assert.equal(summary.byModel.length, 1);
    assert.equal(summary.byModel[0]?.route, 'exec-p/exec-m');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readGlobalTraceSummary clamps non-positive maxBytes and maxRecent', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmo-trace-bounds-'));
  try {
    const tracePath = path.join(tmpDir, 'trace.jsonl');
    const lines = [
      JSON.stringify({ ts: '2026-12-27T01:00:00Z', sessionId: 's1', event: 'step_completed', phase: 'plan' }),
      JSON.stringify({ ts: '2026-12-27T01:01:00Z', sessionId: 's1', event: 'delegate_execution', phase: 'execute' }),
    ];
    fs.writeFileSync(tracePath, `${lines.join('\n')}\n`, 'utf8');

    const zeroRecent = readGlobalTraceSummary(tracePath, { maxRecent: 0 });
    assert.equal(zeroRecent.status, 'ok');
    assert.equal(zeroRecent.recentEvents.length, 0);

    const negRecent = readGlobalTraceSummary(tracePath, { maxRecent: -5 });
    assert.equal(negRecent.status, 'ok');
    assert.equal(negRecent.recentEvents.length, 0);

    const zeroBytes = readGlobalTraceSummary(tracePath, { maxBytes: 0 });
    assert.equal(zeroBytes.status, 'ok');
    assert.equal(zeroBytes.truncated, true);
    assert.equal(zeroBytes.corruptLines, 0);
    assert.equal(zeroBytes.recentEvents.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
