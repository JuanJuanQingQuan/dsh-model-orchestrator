import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Service } from '@deepseek-ai/cordis';

import {
  resolveConfig,
  applyConfigOverrides,
  roleToSelection,
  formatRole,
} from '../src/config.js';
import {
  parseRoleSpec,
  formatStatusReport,
  handleSlashCommand,
  loadOverridesFile,
  saveOverridesFile,
  removeOverridesFile,
  validateRoleAgainstCatalog,
  type CommandControllerSurface,
} from '../src/commands.js';
import {
  PLAN_EXECUTE_EVENT,
  createInitialState,
  exitPlanMode,
  enterPlanMode,
  requestReview,
  latchReviewDue,
  onAssistantStepCompleted,
  onToolOutcome,
  evaluateToolGate,
  consumePendingNotice,
  hasSessionHistory,
  replayStateFromEvents,
  toEventPayload,
} from '../src/state.js';
import { appendTrace, extractUsage } from '../src/trace.js';
import { ModelOrchestratorController } from '../src/index.js';

const BASE_CONFIG = resolveConfig({
  planner: { provider: 'planner-provider', model: 'planner-model', reasoningEffort: 'high' },
  executor: { provider: 'executor-provider', model: 'executor-model', reasoningEffort: 'medium' },
});

const MULTI_CONFIG = resolveConfig({
  planner: { provider: 'planner-provider', model: 'planner-model', reasoningEffort: 'high' },
  executors: {
    standard: { provider: 'exec-a', model: 'model-a', reasoningEffort: 'medium', description: 'balanced' },
    fast: { provider: 'exec-b', model: 'model-b', reasoningEffort: 'low', description: 'fast IO' },
  },
  defaultExecutor: 'standard',
  reviewer: { provider: 'rev-provider', model: 'rev-model', reasoningEffort: 'medium' },
  maxReviewSteps: 3,
});

const WRITE_TOOLS = new Set(BASE_CONFIG.writeTools);

test('resolveConfig applies defaults and validates strictly', () => {
  assert.equal(BASE_CONFIG.reviewCadence, 15);
  assert.equal(BASE_CONFIG.maxAllowedReviewCadence, 50);
  assert.equal(BASE_CONFIG.maxReviewSteps, 8);
  assert.equal(BASE_CONFIG.failureHandbackThreshold, 2);
  assert.equal(BASE_CONFIG.reviewOnUserMessage, true);
  assert.equal(BASE_CONFIG.blockWriteInLead, true);
  assert.equal(BASE_CONFIG.defaultSessionEnabled, true);
  assert.equal(BASE_CONFIG.exitToolName, 'delegate_execution');
  assert.equal(BASE_CONFIG.enterToolName, 'return_to_lead');
  assert.equal(BASE_CONFIG.commandName, 'orch');
  assert.equal(BASE_CONFIG.defaultExecutor, 'default');
  assert.equal(BASE_CONFIG.reviewer, null);
  assert.deepEqual(roleToSelection(BASE_CONFIG.planner), {
    provider: 'planner-provider',
    model: 'planner-model',
    reasoningEffort: 'high',
  });
  assert.equal(formatRole(BASE_CONFIG.executor), 'executor-provider/executor-model (medium)');

  // Multi-model config
  assert.deepEqual(Object.keys(MULTI_CONFIG.executors), ['standard', 'fast']);
  assert.equal(MULTI_CONFIG.defaultExecutor, 'standard');
  assert.equal(MULTI_CONFIG.reviewer?.model, 'rev-model');

  // Mutually exclusive executor vs executors
  assert.throws(() => resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    executors: { a: { provider: 'p', model: 'm3' } },
  }), /not both/);

  // Missing defaultExecutor in map
  assert.throws(() => resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executors: { a: { provider: 'p', model: 'm2' } },
    defaultExecutor: 'missing',
  }), /not found/);

  // reviewCadence = 0 disables periodic review cleanly
  const disabled = resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    reviewCadence: 0,
    failureHandbackThreshold: 0,
  });
  assert.equal(disabled.reviewCadence, 0);
  assert.equal(disabled.failureHandbackThreshold, 0);

  // Reject invalid / unknown fields / colliding tool names
  assert.throws(() => resolveConfig({ planner: { provider: 'p', model: 'm' } }), /executor/);
  assert.throws(() => resolveConfig({ ...BASE_CONFIG, bogus: 1 }), /unknown key/);
  assert.throws(() => resolveConfig({
    planner: BASE_CONFIG.planner,
    executor: BASE_CONFIG.executor,
    defaultSessionEnabled: 'false',
  }), /defaultSessionEnabled/);
  assert.throws(() => resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    reviewer: { provider: 'p', model: 'm3' },
    exitToolName: 'same',
    reviewToolName: 'same',
  }), /must all differ/);
});

test('multi-executor selection and unknown executor rejection', () => {
  const s0 = createInitialState(MULTI_CONFIG);
  const rFast = exitPlanMode(s0, { plan: 'Quick scan', executor: 'fast' }, MULTI_CONFIG);
  assert.equal(rFast.ok, true);
  assert.equal(rFast.executorName, 'fast');
  assert.equal(rFast.targetRole.model, 'model-b');
  assert.equal(rFast.state.activeExecutor, 'fast');

  assert.throws(
    () => exitPlanMode(s0, { plan: 'Bad role', executor: 'nonexistent' }, MULTI_CONFIG),
    /Unknown executor/,
  );

  const rDef = exitPlanMode(s0, { plan: 'Default run' }, MULTI_CONFIG);
  assert.equal(rDef.ok, true);
  assert.equal(rDef.executorName, 'standard');
  assert.equal(rDef.targetRole.model, 'model-a');
});

test('reviewer role enforces read-only gate, maxReviewSteps, and PlanHandback', () => {
  const s0 = createInitialState(MULTI_CONFIG);
  const rv = requestReview(s0, { scope: 'src/a.ts:1-40' }, MULTI_CONFIG);
  assert.equal(rv.ok, true);
  assert.equal(rv.state.phase, 'review');
  assert.equal(rv.targetRole.model, 'rev-model');

  assert.match(evaluateToolGate(rv.state, 'edit', MULTI_CONFIG, WRITE_TOOLS) ?? '', /REVIEW mode/);
  assert.equal(evaluateToolGate(rv.state, 'read', MULTI_CONFIG, WRITE_TOOLS), undefined);
  assert.equal(requestReview(rv.state, { scope: 'again' }, MULTI_CONFIG).ok, false);

  let st = rv.state;
  st = onAssistantStepCompleted(st, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, MULTI_CONFIG).state;
  st = onAssistantStepCompleted(st, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, MULTI_CONFIG).state;
  const cap = onAssistantStepCompleted(st, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, MULTI_CONFIG);
  assert.equal(cap.action, 'latch_review_due');
  assert.equal(cap.state.reviewDueReason, 'review_step_cap');
  assert.match(evaluateToolGate(cap.state, 'read', MULTI_CONFIG, WRITE_TOOLS) ?? '', /\[plan review due\]/);
  assert.equal(evaluateToolGate(cap.state, 'return_to_lead', MULTI_CONFIG, WRITE_TOOLS), undefined);

  const hb = onAssistantStepCompleted(cap.state, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, MULTI_CONFIG);
  assert.equal(hb.action, 'plan_handback');
  assert.equal(hb.state.phase, 'plan');
  assert.equal(hb.targetRole, MULTI_CONFIG.planner);
});

test('plan_mode_gate enforces read-only in plan phase and full lock on reviewDue', () => {
  const s0 = createInitialState(BASE_CONFIG);
  assert.match(evaluateToolGate(s0, 'edit', BASE_CONFIG, WRITE_TOOLS) ?? '', /LEAD phase/);
  assert.match(evaluateToolGate(s0, 'write', BASE_CONFIG, WRITE_TOOLS) ?? '', /LEAD phase/);
  assert.equal(evaluateToolGate(s0, 'read', BASE_CONFIG, WRITE_TOOLS), undefined);

  const allowDirect = resolveConfig({
    planner: { provider: 'p', model: 'm1' },
    executor: { provider: 'p', model: 'm2' },
    blockWriteInLead: false,
  });
  assert.equal(evaluateToolGate(s0, 'edit', allowDirect, WRITE_TOOLS), undefined);

  const exec = exitPlanMode(s0, { plan: 'Edit foo.ts and run tests' }, BASE_CONFIG).state;
  assert.equal(evaluateToolGate(exec, 'edit', BASE_CONFIG, WRITE_TOOLS), undefined);

  const latched = latchReviewDue(exec, 'cadence_cap', '[plan review due]').state;
  assert.match(evaluateToolGate(latched, 'read', BASE_CONFIG, WRITE_TOOLS) ?? '', /\[plan review due\]/);
  assert.match(evaluateToolGate(latched, 'delegate_execution', BASE_CONFIG, WRITE_TOOLS) ?? '', /\[plan review due\]/);
  assert.equal(evaluateToolGate(latched, 'return_to_lead', BASE_CONFIG, WRITE_TOOLS), undefined);
});

test('delegate_execution rejects self-reset, rejects 0 override, and clamps review_cadence', () => {
  const s0 = createInitialState(BASE_CONFIG);
  assert.throws(() => exitPlanMode(s0, { plan: 'Step 1', reviewCadence: 0 }, BASE_CONFIG), /positive integer/);
  const r1 = exitPlanMode(s0, { plan: 'Step 1', reviewCadence: 999 }, BASE_CONFIG);
  assert.equal(r1.ok, true);
  assert.equal(r1.state.reviewCadence, 50);
  const r2 = exitPlanMode(r1.state, { plan: 'Reset budget' }, BASE_CONFIG);
  assert.equal(r2.ok, false);
});

test('review_cadence latches reviewDue then PlanHandback force-returns if executor ignores gate', () => {
  let state = exitPlanMode(createInitialState(BASE_CONFIG), { plan: 'Do work', reviewCadence: 2 }, BASE_CONFIG).state;
  state = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, BASE_CONFIG).state;
  const latched = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, BASE_CONFIG);
  assert.equal(latched.action, 'latch_review_due');
  const consumed = consumePendingNotice(latched.state);
  assert.match(consumed.notice ?? '', /2 invocations/);
  const hb = onAssistantStepCompleted(consumed.state, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, BASE_CONFIG);
  assert.equal(hb.action, 'plan_handback');
  assert.equal(hb.state.phase, 'plan');
  assert.equal(hb.targetRole, BASE_CONFIG.planner);
});

test('reviewCadence=0 disables periodic checkpoint but consecutive failure threshold still latches', () => {
  const cfg = resolveConfig({
    planner: { provider: 'p', model: 'strong' },
    executor: { provider: 'p', model: 'weak' },
    reviewCadence: 0,
    failureHandbackThreshold: 2,
  });
  let state = exitPlanMode(createInitialState(cfg), { plan: 'Run build' }, cfg).state;
  for (let i = 0; i < 20; i++) {
    const r = onAssistantStepCompleted(state, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, cfg);
    assert.equal(r.action, 'counted');
    state = r.state;
  }
  state = onToolOutcome(state, { toolName: 'edit', isError: true, isGateDenial: true }, cfg).state;
  assert.equal(state.consecutiveFailures, 0);
  state = onToolOutcome(state, { toolName: 'bash', isError: true, isGateDenial: false }, cfg).state;
  state = onToolOutcome(state, { toolName: 'bash', isError: false, isGateDenial: false }, cfg).state;
  assert.equal(state.consecutiveFailures, 0);
  state = onToolOutcome(state, { toolName: 'bash', isError: true, isGateDenial: false }, cfg).state;
  const f2 = onToolOutcome(state, { toolName: 'bash', isError: true, isGateDenial: false }, cfg);
  assert.equal(f2.latched, true);
  assert.equal(f2.state.reviewDueReason, 'consecutive_failures');
});

test('replayStateFromEvents restores activeExecutor and review phase across resume', () => {
  const s1 = exitPlanMode(createInitialState(MULTI_CONFIG), { plan: 'P1', executor: 'fast', reviewCadence: 12 }, MULTI_CONFIG).state;
  const s2 = onAssistantStepCompleted(s1, { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false }, MULTI_CONFIG).state;
  const replayed = replayStateFromEvents([
    { type: PLAN_EXECUTE_EVENT, payload: toEventPayload(s1) },
    { type: PLAN_EXECUTE_EVENT, payload: toEventPayload(s2) },
  ], MULTI_CONFIG);
  assert.equal(replayed.phase, 'execute');
  assert.equal(replayed.activeExecutor, 'fast');
  assert.equal(replayed.reviewCadence, 12);
  assert.equal(replayed.execInvocations, 1);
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

  const uAnthropic = extractUsage({
    usage: {
      input_tokens: 1200,
      output_tokens: 80,
      cache_read_input_tokens: 1024,
      output_tokens_details: { thinking_tokens: 33 },
    },
  });
  assert.equal(uAnthropic?.cacheReadTokens, 1024);
  assert.equal(uAnthropic?.reasoningTokens, 33);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pe-test-'));
  const traceFile = path.join(tmpDir, 'nested', 'trace.jsonl');
  try {
    appendTrace(traceFile, { sessionId: 's1', event: 'delegate_execution', usage: u });
    const parsed = JSON.parse(fs.readFileSync(traceFile, 'utf8').trim());
    assert.equal(parsed.event, 'delegate_execution');
    assert.equal(parsed.usage.cacheReadTokens, 50791);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runtime /orch slash command hot-swaps models, validates catalog, persists overrides, and resets', async () => {
  assert.deepEqual(parseRoleSpec('prov/org/model-v2', 'high'), {
    provider: 'prov',
    model: 'org/model-v2',
    reasoningEffort: 'high',
  });
  assert.throws(() => parseRoleSpec('no-slash'), /Expected <provider>\/<model>/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pe-ovr-'));
  const ovrFile = path.join(tmpDir, 'overrides.json');

  try {
    const selected: Array<{ provider: string; model: string; reasoningEffort?: string }> = [];
    const agent = {
      session: { id: 's-cmd', events: [] },
      model: {
        select(s: unknown) {
          selected.push(s as { provider: string; model: string; reasoningEffort?: string });
        },
      },
    };

    const baseConfig = resolveConfig({
      planner: { provider: 'p1', model: 'm-plan', reasoningEffort: 'high' },
      executors: {
        fast: { provider: 'p1', model: 'm-fast', description: 'fast tier' },
      },
      defaultExecutor: 'fast',
      overridesPath: ovrFile,
    });

    const states = new Map([['s-cmd', createInitialState(baseConfig)]]);
    let overrides: Record<string, any> = {};

    const controller: CommandControllerSurface & { config: typeof baseConfig } = {
      config: baseConfig,
      overridesFilePath: ovrFile,
      ctx: {
        tools: { register: () => () => {} },
        systemPrompt: { section: () => {} },
        on: () => {},
        llm: {
          listProviders: () => [{ id: 'p1' }, { id: 'p2' }],
          listModels: async (pid) =>
            pid === 'p1'
              ? [{ id: 'm-plan' }, { id: 'm-fast' }, { id: 'm-pro' }]
              : [{ id: 'm-alt', name: 'Alt Model' }],
          isModelInCatalog: async (pid, mid) =>
            pid === 'p1' ? ['m-plan', 'm-fast', 'm-pro'].includes(mid) : mid === 'm-alt',
        },
      },
      getState(id) {
        return states.get(id)!;
      },
      async updateRoles(patch, { agent: ag } = {}) {
        const merged = {
          ...overrides,
          ...patch,
          ...(patch.executors ? { executors: { ...(overrides.executors ?? {}), ...patch.executors } } : {}),
        };
        controller.config = applyConfigOverrides(baseConfig, merged);
        overrides = merged;
        saveOverridesFile(ovrFile, overrides);
        if (ag) {
          const st = states.get(ag.session.id)!;
          const role = st.phase === 'execute'
            ? controller.config.executors[st.activeExecutor ?? controller.config.defaultExecutor]!
            : st.phase === 'review' && controller.config.reviewer
              ? controller.config.reviewer
              : controller.config.planner;
          ag.model.select(roleToSelection(role));
        }
        return controller.config;
      },
      async resetRoles({ agent: ag } = {}) {
        overrides = {};
        controller.config = baseConfig;
        removeOverridesFile(ovrFile);
        if (ag) {
          const st = states.get(ag.session.id)!;
          const safe = st.activeExecutor && !Object.hasOwn(controller.config.executors, st.activeExecutor)
            ? { ...st, activeExecutor: st.phase === 'execute' ? controller.config.defaultExecutor : null }
            : st;
          states.set(ag.session.id, safe);
          const role = safe.phase === 'execute'
            ? controller.config.executors[safe.activeExecutor ?? controller.config.defaultExecutor]!
            : controller.config.planner;
          ag.model.select(roleToSelection(role));
        }
        return controller.config;
      },
      switchSessionPhase(ag, phase, execName) {
        const cur = states.get(ag.session.id)!;
        const next = {
          ...cur,
          phase,
          activeExecutor: phase === 'execute' ? (execName ?? controller.config.defaultExecutor) : null,
        };
        states.set(ag.session.id, next);
        const role = phase === 'execute'
          ? controller.config.executors[next.activeExecutor!]!
          : controller.config.planner;
        ag.model.select(roleToSelection(role));
        return role;
      },
      setSessionEnabled(ag, enabled) {
        const cur = states.get(ag.session.id)!;
        const next = { ...cur, enabled, phase: 'plan' as const, activeExecutor: null };
        states.set(ag.session.id, next);
        if (enabled) ag.model.select(roleToSelection(controller.config.planner));
        return next;
      },
    };

    const stRes = await handleSlashCommand(controller, { agent, rawInput: 'status' });
    assert.equal(stRes.kind, 'success');
    assert.match(stRes.text, /p1\/m-plan/);

    const modRes = await handleSlashCommand(controller, { agent, rawInput: 'models' });
    assert.equal(modRes.kind, 'success');
    assert.match(modRes.text, /p2\/m-alt \(Alt Model\)/);

    const badModel = await handleSlashCommand(controller, { agent, rawInput: 'planner p1/not-a-model' });
    assert.equal(badModel.kind, 'error');
    assert.match(badModel.text, /not in provider "p1" catalog/);

    const okPlan = await handleSlashCommand(controller, { agent, rawInput: 'planner p1/m-pro medium' });
    assert.equal(okPlan.kind, 'success');
    assert.equal(selected.at(-1)?.model, 'm-pro');
    assert.equal(selected.at(-1)?.reasoningEffort, 'medium');
    assert.equal(loadOverridesFile(ovrFile)?.planner?.model, 'm-pro');

    const addExec = await handleSlashCommand(controller, { agent, rawInput: 'executor heavy p2/m-alt high' });
    assert.equal(addExec.kind, 'success');
    const setDef = await handleSlashCommand(controller, { agent, rawInput: 'default heavy' });
    assert.equal(setDef.kind, 'success');
    assert.equal(controller.config.defaultExecutor, 'heavy');

    assert.equal((await handleSlashCommand(controller, { agent, rawInput: 'reviewer p1/m-pro medium' })).kind, 'success');
    assert.equal(controller.config.reviewer?.model, 'm-pro');
    assert.equal((await handleSlashCommand(controller, { agent, rawInput: 'reviewer off' })).kind, 'success');
    assert.equal(controller.config.reviewer, null);

    assert.equal((await handleSlashCommand(controller, { agent, rawInput: 'cadence 20' })).kind, 'success');
    assert.equal(controller.config.reviewCadence, 20);
    assert.equal((await handleSlashCommand(controller, { agent, rawInput: 'phase execute' })).kind, 'success');
    assert.equal(selected.at(-1)?.model, 'm-alt');

    assert.equal((await handleSlashCommand(controller, { agent, rawInput: 'reset' })).kind, 'success');
    assert.equal(controller.config.planner.model, 'm-plan');
    assert.equal(fs.existsSync(ovrFile), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('disabled orchestration skips gates, step handling, and handoffs', () => {
  const optInConfig = resolveConfig({
    planner: { provider: 'planner-provider', model: 'planner-model', reasoningEffort: 'high' },
    executor: { provider: 'executor-provider', model: 'executor-model', reasoningEffort: 'medium' },
    reviewer: { provider: 'review-provider', model: 'review-model' },
    defaultSessionEnabled: false,
  });
  assert.equal(optInConfig.defaultSessionEnabled, false);
  assert.equal(applyConfigOverrides(optInConfig, { reviewCadence: 5 }).defaultSessionEnabled, false);

  const s0 = createInitialState(optInConfig);
  assert.equal(s0.enabled, false);
  assert.equal(evaluateToolGate(s0, 'write', optInConfig, WRITE_TOOLS), undefined);
  assert.equal(latchReviewDue(s0, 'cadence_cap', 'notice').latched, false);

  const exitRes = exitPlanMode(s0, { plan: 'Do work' }, optInConfig);
  assert.equal(exitRes.ok, false);
  assert.match(exitRes.error, /\/orch on/);
  const reviewRes = requestReview(s0, { scope: 'a.ts' }, optInConfig);
  assert.equal(reviewRes.ok, false);
  assert.match(reviewRes.error, /\/orch on/);
  const enterRes = enterPlanMode(s0, { reason: 'done' }, optInConfig);
  assert.equal(enterRes.ok, false);
  assert.match(enterRes.error, /\/orch on/);

  const step = onAssistantStepCompleted(
    s0,
    { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false },
    optInConfig,
  );
  assert.equal(step.action, 'none');
  assert.equal(step.state, s0);
  const outcome = onToolOutcome(s0, { toolName: 'edit', isError: true, isGateDenial: false }, optInConfig);
  assert.equal(outcome.latched, false);
  assert.equal(outcome.state, s0);

  const handoffReplay = replayStateFromEvents(
    [
      {
        type: 'tool/call',
        data: { name: 'delegate_execution', arguments: JSON.stringify({ brief: 'Do work' }) },
      },
    ],
    optInConfig,
  );
  assert.equal(handoffReplay.enabled, false);
  assert.equal(handoffReplay.phase, 'plan');
  assert.equal(handoffReplay.switchCount, 0);
});

test('controller isolates and restores session toggles made through /orch', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mo-optin-'));
  try {
    const listeners = new Map<string, Array<(...args: any[]) => any>>();
    let promptSectionFn: ((context: { agent?: unknown }) => string) | null = null;
    let guardFn: any = null;
    let runOrch!: (invocation: Parameters<typeof handleSlashCommand>[1]) => ReturnType<typeof handleSlashCommand>;
    const getPromptSectionFn = () =>
      promptSectionFn as ((context: { agent?: unknown }) => string) | null;
    const getGuardFn = () => guardFn as ((exec: any) => any) | null;
    const registeredTools: string[] = [];
    const selected: any[] = [];
    const events: unknown[] = [];
    const agent = {
      session: { id: 's-optin', snapshotEvents: () => events.slice() },
      model: { select: (sel: any) => selected.push(sel) },
    };
    const anotherAgent = { ...agent, session: { id: 's-untouched', events: [] } };
    const ctx: any = {
      reflect: { provide: () => {} },
      dshHomePath: (name: string) => path.join(tmpDir, name),
      llm: {
        listProviders: () => [{ id: 'p-lead' }, { id: 'p-exec' }],
        listModels: async (pid: string) =>
          pid === 'p-lead' ? [{ id: 'm-lead', reasoningEfforts: ['high'] }] : [{ id: 'm-exec', reasoningEfforts: ['low'] }],
        isModelInCatalog: async (pid: string, mid: string) =>
          (pid === 'p-lead' && mid === 'm-lead') || (pid === 'p-exec' && mid === 'm-exec'),
      },
      tools: {
        register: (tool: any) => {
          registeredTools.push(tool?.name ?? '');
          return () => {};
        },
        guard: (fn: any) => {
          guardFn = fn;
        },
      },
      systemPrompt: {
        section: (spec: any) => {
          promptSectionFn = spec.text;
        },
      },
      agents: {
        get: (id: string) => [agent, anotherAgent].find(({ session }) => session.id === id),
        list: () => [agent, anotherAgent],
      },
      inject: (deps: string[], cb: (sub: any) => void) => {
        if (deps.includes('connection')) {
          cb({ connection: { fetch: { register: () => () => {} } } });
        } else if (deps.includes('commands')) {
          cb({ commands: { register: (command: { handler: typeof runOrch }) => { runOrch = command.handler; } } });
        }
      },
      on: (event: string, fn: any) => {
        const arr = listeners.get(event) ?? [];
        arr.push(fn);
        listeners.set(event, arr);
      },
    };

    const rawConfig = {
      planner: { provider: 'p-lead', model: 'm-lead', reasoningEffort: 'high' as const },
      executors: { fast: { provider: 'p-exec', model: 'm-exec', reasoningEffort: 'low' as const } },
      defaultExecutor: 'fast',
      reviewer: { provider: 'p-lead', model: 'm-lead' },
      defaultSessionEnabled: false,
    };
    const controller = new ModelOrchestratorController(ctx, rawConfig);
    await controller[Service.init]();
    assert.ok(getPromptSectionFn());
    assert.ok(getGuardFn());
    assert.ok(registeredTools.includes('delegate_execution'));

    // Disabled session: no forced planner selection, no policy text, no gate denial.
    controller.initAgent(agent);
    controller.initAgent(anotherAgent);
    assert.equal(selected.length, 0);
    assert.equal(getPromptSectionFn()!({ agent }), '');
    assert.equal(getGuardFn()!({ name: 'edit', agent }), undefined);

    // Listeners stay silent while disabled.
    const preStep = listeners.get('agent/pre-step')![0]!;
    const decision = { kind: 'continue', messages: [] as any[] };
    const preResult = await preStep(
      { agent, messages: [{ source: { kind: 'user' } }], signal: undefined },
      async () => decision,
    );
    assert.equal(preResult, decision);
    listeners.get('tools/result')![0]!({ agent, name: 'read' }, { isError: true });
    assert.equal(controller.getState(agent.session.id).consecutiveFailures, 0);
    listeners.get('session/event')![0]!(
      { id: agent.session.id },
      { type: 'assistant/message', time: 10, data: { message: { content: [], source: {} } } },
    );
    assert.equal(controller.getSessionMetrics(agent.session.id), null);
    assert.throws(() => controller.switchSessionPhase(agent, 'execute'), /\/orch on/);
    const offStatus = await runOrch({ agent, rawInput: 'status' });
    assert.equal(offStatus.kind, 'success');
    assert.match(offStatus.text, /Session orchestration: OFF \(run \/orch on to enable\)/);
    assert.equal((await runOrch({ rawInput: 'off' })).kind, 'error');
    assert.equal((await runOrch({ rawInput: 'on' })).kind, 'error');

    // Enabling restores planner selection, policy prompt, and gating for this session only.
    assert.equal((await runOrch({ agent, rawInput: 'on' })).kind, 'success');
    assert.equal(controller.getState(agent.session.id).phase, 'plan');
    assert.equal(controller.getState(anotherAgent.session.id).enabled, false);
    assert.equal(selected.length, 1);
    assert.equal(selected[0]?.model, 'm-lead');
    assert.match(getPromptSectionFn()!({ agent }), /p-lead\/m-lead/);
    assert.equal(getGuardFn()!({ name: 'edit', agent })?.info?.code, 'PLAN_MODE_READ_ONLY');

    controller.switchSessionPhase(agent, 'execute');
    const repeatedOn = await runOrch({ agent, rawInput: 'on' });
    assert.equal(repeatedOn.kind, 'success');
    assert.doesNotMatch(repeatedOn.text, /\bLEAD\b|m-lead/);
    assert.equal(controller.getState(agent.session.id).phase, 'execute');
    assert.equal(selected.length, 2);
    assert.equal(selected.at(-1)?.model, 'm-exec');

    assert.equal((await runOrch({ agent, rawInput: 'off' })).kind, 'success');
    assert.equal(selected.length, 2, 'Disabling must leave the current model selection untouched');
    assert.equal(getPromptSectionFn()!({ agent }), '');
    assert.equal(getGuardFn()!({ name: 'edit', agent }), undefined);

    events.push({
      type: 'tool/call', seq: 1, data: { name: 'delegate_execution', arguments: '{"brief":"while off"}' },
    });
    const normallyOn = new ModelOrchestratorController(ctx, { ...rawConfig, defaultSessionEnabled: true });
    normallyOn.initAgent(agent);
    assert.equal(normallyOn.getState(agent.session.id).enabled, false);
    assert.equal(normallyOn.getState(agent.session.id).phase, 'plan');
    assert.equal(selected.length, 2);
    normallyOn.initAgent(anotherAgent);
    assert.equal(normallyOn.getState(anotherAgent.session.id).enabled, true);

    normallyOn.registerSlashCommand();
    assert.equal((await runOrch({ agent, rawInput: 'on' })).kind, 'success');
    assert.equal(normallyOn.getState(agent.session.id).phase, 'plan');
    assert.equal(selected.at(-1)?.model, 'm-lead');
    events.push({
      type: 'tool/call', seq: 2, data: { name: 'delegate_execution', arguments: '{"brief":"after enabling"}' },
    });
    const agentWithLegacyEvents = { ...agent, session: { id: agent.session.id, events } };
    for (const resumedAgent of [agent, agentWithLegacyEvents]) {
      const restarted = new ModelOrchestratorController(ctx, rawConfig);
      restarted.initAgent(resumedAgent);
      assert.equal(restarted.getState(agent.session.id).enabled, true);
      assert.equal(restarted.getState(agent.session.id).phase, 'execute');
      assert.equal(selected.at(-1)?.model, 'm-exec');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('failed enable leaves the session off and a later retry selects the planner', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mo-retry-'));
  try {
    const ctx = { reflect: { provide() {} }, dshHomePath: (name: string) => path.join(tmpDir, name) };
    const config = { planner: BASE_CONFIG.planner, executor: BASE_CONFIG.executor, defaultSessionEnabled: false };
    const session = { id: 'retry', events: [] };
    const broken = { session, model: { select() { throw new Error('selection failed'); } } };
    const controller = new ModelOrchestratorController(ctx as any, config);
    assert.throws(() => controller.setSessionEnabled(broken, true), /selection failed/);
    assert.equal(controller.getState(session.id).enabled, false);
    assert.equal(new ModelOrchestratorController(ctx as any, config).getState(session.id).enabled, false);

    const selected: unknown[] = [];
    const agent = { session, model: { select: (role: unknown) => selected.push(role) } };
    const noHome = new ModelOrchestratorController({ reflect: ctx.reflect } as any, config);
    assert.throws(() => noHome.setSessionEnabled(agent, true), /dshHomePath/);
    assert.equal(noHome.getState(session.id).enabled, false);
    controller.setSessionEnabled(agent, true);
    assert.deepEqual(selected, [roleToSelection(config.planner)]);
    assert.equal(new ModelOrchestratorController(ctx as any, config).getState(session.id).enabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('hasSessionHistory and replayStateFromEvents reconstruct native DSH 0.3.x handoff transcripts', () => {
  const nativeEvents = [
    { type: 'session', id: 's-native' },
    {
      type: 'assistant/message',
      data: {
        message: {
          content: [{ type: 'tool-call', name: 'delegate_execution', arguments: '{"brief":"step 1","executor":"fast","review_cadence":3}' }],
        },
      },
    },
    {
      type: 'tool/call',
      data: {
        name: 'delegate_execution',
        arguments: JSON.stringify({ brief: 'step 1', executor: 'fast', review_cadence: 3 }),
      },
    },
    { type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', name: 'read' }] } } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', name: 'edit' }] } } },
  ];

  assert.equal(hasSessionHistory([{ type: 'session' }], MULTI_CONFIG), false);
  assert.equal(hasSessionHistory(nativeEvents, MULTI_CONFIG), true);

  const inExec = replayStateFromEvents(nativeEvents, MULTI_CONFIG);
  assert.equal(inExec.phase, 'execute');
  assert.equal(inExec.activeExecutor, 'fast');
  assert.equal(inExec.execInvocations, 2);
  assert.equal(inExec.reviewCadence, 3);
  assert.equal(inExec.reviewDue, false);

  const afterReviewHandoff = replayStateFromEvents(
    [
      ...nativeEvents,
      { type: 'tool/call', data: { name: 'request_review', arguments: JSON.stringify({ scope: 'a.ts' }) } },
      { type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', name: 'read' }] } } },
    ],
    MULTI_CONFIG,
  );
  assert.equal(afterReviewHandoff.phase, 'review');
  assert.equal(afterReviewHandoff.reviewInvocations, 1);

  const afterReturn = replayStateFromEvents(
    [
      ...nativeEvents,
      { type: 'tool/call', data: { name: 'return_to_lead', arguments: JSON.stringify({ report: 'done' }) } },
    ],
    MULTI_CONFIG,
  );
  assert.equal(afterReturn.phase, 'plan');
  assert.equal(afterReturn.activeExecutor, null);
});

test('replayStateFromEvents ignores native handoffs with a matching failed result', () => {
  const call = {
    type: 'tool/call',
    data: { callId: 'handoff-1', name: 'delegate_execution', arguments: '{"brief":"Do work"}' },
  };
  const result = (isError: boolean) => ({
    type: 'tool/result',
    data: { message: { toolCallId: 'handoff-1', isError } },
  });
  const failed = replayStateFromEvents([call, result(true)], MULTI_CONFIG);
  assert.equal(failed.phase, 'plan');
  assert.equal(failed.switchCount, 0);
  const successful = replayStateFromEvents([call, result(false)], MULTI_CONFIG);
  assert.equal(successful.phase, 'execute');
  assert.equal(successful.switchCount, 1);
});

test('validateRoleAgainstCatalog rejects unsupported reasoningEffort and formatStatusReport shows session metrics', async () => {
  const ctx: any = {
    llm: {
      listProviders: () => [{ id: 'p1' }],
      listModels: async () => [
        { id: 'm-carbon', reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' } },
      ],
      isModelInCatalog: async (_p: string, m: string) => m === 'm-carbon',
    },
  };

  await validateRoleAgainstCatalog(ctx, { provider: 'p1', model: 'm-carbon', reasoningEffort: 'low' });
  await assert.rejects(
    () => validateRoleAgainstCatalog(ctx, { provider: 'p1', model: 'm-carbon', reasoningEffort: 'minimal' }),
    /reasoningEffort "minimal" is not supported by p1\/m-carbon/,
  );

  const cfg = resolveConfig({
    planner: { provider: 'p1', model: 'm-carbon', reasoningEffort: 'low' },
    executor: { provider: 'p1', model: 'm-carbon', reasoningEffort: 'high' },
  });
  const st = createInitialState(cfg);
  const surface: CommandControllerSurface = {
    ctx,
    config: cfg,
    overridesFilePath: null,
    getState: () => st,
    getSessionMetrics: () => ({
      steps: 4,
      totalDurationMs: 12500,
      totalUncachedInputTokens: 20000,
      totalCacheReadTokens: 80000,
      totalOutputTokens: 1500,
    }),
    updateRoles: async () => cfg,
    resetRoles: async () => cfg,
    switchSessionPhase: () => cfg.planner,
    setSessionEnabled: () => st,
  };
  const report = formatStatusReport(surface, 's-metrics', 'orch');
  assert.match(report, /Metrics : steps=4, llmTime=12\.5s, cacheHit=80\.0%, out=1500/);
});

test('defaultSessionEnabled runtime override persists, affects new sessions only, and resets to YAML default', async () => {
  const base = resolveConfig({
    planner: { provider: 'p1', model: 'm-lead' },
    executor: { provider: 'p1', model: 'm-exec' },
    defaultSessionEnabled: true,
  });
  const overridden = applyConfigOverrides(base, { defaultSessionEnabled: false });
  assert.equal(overridden.defaultSessionEnabled, false);
  assert.throws(
    () => applyConfigOverrides(base, { defaultSessionEnabled: 'no' as unknown as boolean }),
    /defaultSessionEnabled must be a boolean/,
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-orch-def-'));
  try {
    const selected: Array<{ sid: string; selection: any }> = [];
    const existingAgent = {
      session: { id: 'sess-existing', events: [] },
      model: { select: (selection: any) => selected.push({ sid: 'sess-existing', selection }) },
    };
    const newAgent = {
      session: { id: 'sess-new', events: [] },
      model: { select: (selection: any) => selected.push({ sid: 'sess-new', selection }) },
    };
    const agentsMap = new Map<string, any>([['sess-existing', existingAgent]]);
    const ctx: any = {
      reflect: { provide: () => {} },
      dshHomePath: (name: string) => path.join(tmpDir, name),
      tools: { register: () => () => {}, guard: () => {} },
      systemPrompt: { section: () => {} },
      agents: { get: (id: string) => agentsMap.get(id), list: () => [...agentsMap.values()] },
      llm: {},
      on: () => {},
    };

    const ctrl = new ModelOrchestratorController(ctx, {
      planner: { provider: 'p1', model: 'm-lead' },
      executor: { provider: 'p1', model: 'm-exec' },
      defaultSessionEnabled: true,
    });
    ctrl.initAgent(existingAgent);
    assert.equal(ctrl.getState('sess-existing').enabled, true);

    await ctrl.updateRoles({ defaultSessionEnabled: false });
    assert.equal(ctrl.config?.defaultSessionEnabled, false);
    // Existing initialized session stays enabled
    assert.equal(ctrl.getState('sess-existing').enabled, true);

    // Newly initialized session picks up the updated default
    agentsMap.set('sess-new', newAgent);
    ctrl.initAgent(newAgent);
    assert.equal(ctrl.getState('sess-new').enabled, false);

    // Persisted in overrides file for both YAML-backed and standby-bootstrapped controllers
    const reloaded = new ModelOrchestratorController(ctx, {
      planner: { provider: 'p1', model: 'm-lead' },
      executor: { provider: 'p1', model: 'm-exec' },
      defaultSessionEnabled: true,
    });
    assert.equal(reloaded.config?.defaultSessionEnabled, false);

    await ctrl.resetRoles();
    assert.equal(ctrl.config?.defaultSessionEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
