import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveConfig, roleToSelection, formatRole } from '../src/config.js';
import {
  PLAN_EXECUTE_EVENT,
  createInitialState,
  exitPlanMode,
  enterPlanMode,
  latchReviewDue,
  onAssistantStepCompleted,
  onToolOutcome,
  evaluateToolGate,
  consumePendingNotice,
  replayStateFromEvents,
  toEventPayload,
} from '../src/state.js';
import { appendTrace, extractUsage } from '../src/trace.js';

const BASE_CONFIG = resolveConfig({
  planner: { provider: 'planner-provider', model: 'planner-model', reasoningEffort: 'high' },
  executor: { provider: 'executor-provider', model: 'executor-model', reasoningEffort: 'medium' },
});

const WRITE_TOOLS = new Set(BASE_CONFIG.writeTools);

test('resolveConfig applies defaults and validates strictly', () => {
  assert.equal(BASE_CONFIG.reviewCadence, 15);
  assert.equal(BASE_CONFIG.maxAllowedReviewCadence, 50);
  assert.equal(BASE_CONFIG.failureHandbackThreshold, 2);
  assert.equal(BASE_CONFIG.reviewOnUserMessage, true);
  assert.equal(BASE_CONFIG.exitToolName, 'exit_plan_mode');
  assert.equal(BASE_CONFIG.enterToolName, 'enter_plan_mode');
  assert.deepEqual(roleToSelection(BASE_CONFIG.planner), {
    provider: 'planner-provider',
    model: 'planner-model',
    reasoningEffort: 'high',
  });
  assert.equal(formatRole(BASE_CONFIG.executor), 'executor-provider/executor-model (medium)');

  // reviewCadence = 0 disables periodic review cleanly
  const disabled = resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    reviewCadence: 0,
    failureHandbackThreshold: 0,
  });
  assert.equal(disabled.reviewCadence, 0);
  assert.equal(disabled.failureHandbackThreshold, 0);

  // Reject invalid / unknown fields
  assert.throws(() => resolveConfig({ planner: { provider: 'p', model: 'm' } }), /executor/);
  assert.throws(() => resolveConfig({ ...BASE_CONFIG, bogus: 1 }), /unknown key/);
  assert.throws(() => resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    reviewCadence: 100,
    maxAllowedReviewCadence: 50,
  }), /cannot exceed/);
  assert.throws(() => resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    exitToolName: 'same',
    enterToolName: 'same',
  }), /must differ/);
});

test('plan_mode_gate enforces read-only in plan phase and full lock on reviewDue', () => {
  const s0 = createInitialState(BASE_CONFIG);
  assert.match(evaluateToolGate(s0, 'edit', BASE_CONFIG, WRITE_TOOLS), /refused in PLAN mode/);
  assert.match(evaluateToolGate(s0, 'write', BASE_CONFIG, WRITE_TOOLS), /refused in PLAN mode/);
  assert.match(evaluateToolGate(s0, 'apply_patch', BASE_CONFIG, WRITE_TOOLS), /refused in PLAN mode/);
  assert.match(evaluateToolGate(s0, 'str_replace_editor', BASE_CONFIG, WRITE_TOOLS), /refused in PLAN mode/);
  assert.equal(evaluateToolGate(s0, 'read', BASE_CONFIG, WRITE_TOOLS), undefined);
  assert.equal(evaluateToolGate(s0, 'bash', BASE_CONFIG, WRITE_TOOLS), undefined);

  // In execute phase (not reviewDue), writes are allowed
  const exec = exitPlanMode(s0, { plan: 'Edit foo.js and run tests' }, BASE_CONFIG).state;
  assert.equal(evaluateToolGate(exec, 'edit', BASE_CONFIG, WRITE_TOOLS), undefined);
  assert.equal(evaluateToolGate(exec, 'read', BASE_CONFIG, WRITE_TOOLS), undefined);

  // When reviewDue is latched, refuse ALL tools except enter_plan_mode
  const latched = latchReviewDue(exec, 'cadence_cap', '[plan review due]').state;
  assert.match(evaluateToolGate(latched, 'read', BASE_CONFIG, WRITE_TOOLS), /\[plan review due\]/);
  assert.match(evaluateToolGate(latched, 'edit', BASE_CONFIG, WRITE_TOOLS), /\[plan review due\]/);
  assert.match(evaluateToolGate(latched, 'bash', BASE_CONFIG, WRITE_TOOLS), /\[plan review due\]/);
  assert.match(evaluateToolGate(latched, 'exit_plan_mode', BASE_CONFIG, WRITE_TOOLS), /\[plan review due\]/);
  assert.equal(evaluateToolGate(latched, 'enter_plan_mode', BASE_CONFIG, WRITE_TOOLS), undefined);
});

test('exit_plan_mode rejects self-reset in execute phase and clamps review_cadence', () => {
  const s0 = createInitialState(BASE_CONFIG);
  assert.equal(exitPlanMode(s0, { plan: '   ' }, BASE_CONFIG).ok, false);
  const r1 = exitPlanMode(s0, { plan: 'Step 1', reviewCadence: 999 }, BASE_CONFIG);
  assert.equal(r1.ok, true);
  assert.equal(r1.state.phase, 'execute');
  assert.equal(r1.state.reviewCadence, 50); // clamped to maxAllowedReviewCadence
  assert.equal(r1.state.switchCount, 1);

  // Calling exit_plan_mode again while executing must fail
  const r2 = exitPlanMode(r1.state, { plan: 'Reset budget' }, BASE_CONFIG);
  assert.equal(r2.ok, false);
  assert.match(r2.error, /Already in execute phase/);
});

test('review_cadence latches reviewDue then PlanHandback force-returns if executor ignores gate', () => {
  let state = exitPlanMode(createInitialState(BASE_CONFIG), { plan: 'Do work', reviewCadence: 3 }, BASE_CONFIG).state;

  // Invocations 1 and 2 just count
  let res = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false }, BASE_CONFIG);
  assert.equal(res.action, 'counted');
  assert.equal(res.state.execInvocations, 1);
  assert.equal(res.state.reviewDue, false);
  state = res.state;

  res = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false }, BASE_CONFIG);
  assert.equal(res.action, 'counted');
  assert.equal(res.state.execInvocations, 2);
  state = res.state;

  // Invocation 3 hits cadence cap -> latches reviewDue (does NOT silently switch before report!)
  res = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false }, BASE_CONFIG);
  assert.equal(res.action, 'latch_review_due');
  assert.equal(res.state.phase, 'execute');
  assert.equal(res.state.reviewDue, true);
  assert.equal(res.state.reviewDueReason, 'cadence_cap');
  assert.match(res.state.pendingNotice, /\[plan review due\]/);
  state = res.state;

  const consumed = consumePendingNotice(state);
  assert.match(consumed.notice, /3 invocations/);
  assert.equal(consumed.state.pendingNotice, null);
  state = consumed.state;

  // If executor ignores gate and emits plain text (no enter_plan_mode) -> PlanHandback forces switch back!
  res = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false }, BASE_CONFIG);
  assert.equal(res.action, 'plan_handback');
  assert.equal(res.state.phase, 'plan');
  assert.equal(res.state.reviewDue, false);
  assert.equal(res.targetRole, BASE_CONFIG.planner);
  assert.match(res.state.pendingNotice, /PlanHandback/);
});

test('voluntary enter_plan_mode returns cleanly and does not double-trigger PlanHandback', () => {
  let state = exitPlanMode(createInitialState(BASE_CONFIG), { plan: 'Do work', reviewCadence: 1 }, BASE_CONFIG).state;
  state = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false }, BASE_CONFIG).state;
  assert.equal(state.reviewDue, true);

  // Assistant step explicitly invokes enter_plan_mode -> PlanHandback must NOT fire
  const step = onAssistantStepCompleted(state, { calledEnterPlan: true, calledExitPlan: false }, BASE_CONFIG);
  assert.equal(step.action, 'none');

  const back = enterPlanMode(step.state, { reason: 'Completed steps 1-2, tests passing.' }, BASE_CONFIG);
  assert.equal(back.ok, true);
  assert.equal(back.state.phase, 'plan');
  assert.equal(back.state.reviewDue, false);
  assert.equal(back.targetRole, BASE_CONFIG.planner);
  assert.equal(back.state.switchCount, 2);
});

test('reviewCadence=0 disables periodic checkpoint but consecutive failure threshold still latches', () => {
  const cfg = resolveConfig({
    planner: { provider: 'p', model: 'strong' },
    executor: { provider: 'p', model: 'weak' },
    reviewCadence: 0,
    failureHandbackThreshold: 2,
  });
  let state = exitPlanMode(createInitialState(cfg), { plan: 'Run build' }, cfg).state;
  for (let i = 0; i < 30; i++) {
    const r = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false }, cfg);
    assert.equal(r.action, 'counted');
    state = r.state;
  }
  assert.equal(state.reviewDue, false);

  // Gate denials and handoff tools do not increment consecutiveFailures
  state = onToolOutcome(state, { toolName: 'edit', isError: true, isGateDenial: true }, cfg).state;
  assert.equal(state.consecutiveFailures, 0);

  // 1st failure increments, success resets
  state = onToolOutcome(state, { toolName: 'bash', isError: true, isGateDenial: false }, cfg).state;
  assert.equal(state.consecutiveFailures, 1);
  state = onToolOutcome(state, { toolName: 'bash', isError: false, isGateDenial: false }, cfg).state;
  assert.equal(state.consecutiveFailures, 0);

  // 2 consecutive failures latch reviewDue
  state = onToolOutcome(state, { toolName: 'bash', isError: true, isGateDenial: false }, cfg).state;
  const f2 = onToolOutcome(state, { toolName: 'bash', isError: true, isGateDenial: false }, cfg);
  assert.equal(f2.latched, true);
  assert.equal(f2.state.reviewDue, true);
  assert.equal(f2.state.reviewDueReason, 'consecutive_failures');
});

test('replayStateFromEvents restores durable state across resume', () => {
  const s1 = exitPlanMode(createInitialState(BASE_CONFIG), { plan: 'P1', reviewCadence: 12 }, BASE_CONFIG).state;
  const s2 = onAssistantStepCompleted(s1, { calledEnterPlan: false, calledExitPlan: false }, BASE_CONFIG).state;
  const events = [
    { type: 'user/message', payload: { text: 'hi' } },
    { type: PLAN_EXECUTE_EVENT, payload: toEventPayload(s1) },
    { type: PLAN_EXECUTE_EVENT, payload: toEventPayload(s2) },
  ];
  const replayed = replayStateFromEvents(events, BASE_CONFIG);
  assert.equal(replayed.phase, 'execute');
  assert.equal(replayed.reviewCadence, 12);
  assert.equal(replayed.execInvocations, 1);
  assert.equal(replayed.switchCount, 1);
});

test('extractUsage captures cached_tokens and reasoning_tokens; appendTrace writes valid JSONL', () => {
  const u = extractUsage({
    message: {
      usage: {
        prompt_tokens: 52904,
        completion_tokens: 94,
        prompt_tokens_details: { cached_tokens: 50791 },
        completion_tokens_details: { reasoning_tokens: 40 },
      },
    },
  });
  assert.deepEqual(u, {
    inputTokens: 52904,
    outputTokens: 94,
    cacheReadTokens: 50791,
    cacheCreationTokens: null,
    reasoningTokens: 40,
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pe-test-'));
  const traceFile = path.join(tmpDir, 'nested', 'trace.jsonl');
  try {
    appendTrace(traceFile, { sessionId: 's1', event: 'exit_plan_mode', usage: u });
    const lines = fs.readFileSync(traceFile, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.event, 'exit_plan_mode');
    assert.equal(parsed.usage.cacheReadTokens, 50791);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
