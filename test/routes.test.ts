import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Service } from '@deepseek-ai/cordis';
import { resolveConfig } from '../src/config.js';
import { createInitialState } from '../src/state.js';
import { registerOrchestratorRoutes, type RouteControllerSurface } from '../src/routes.js';
import { ModelOrchestratorController, listAvailableModelsCatalog } from '../src/index.js';

function createHarness() {
  const routes = new Map<string, (req: Request) => Promise<Response>>();
  let disposedObs = 0;
  let disposeRoutes: (() => void | Promise<void>) | undefined;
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
      listProviders: () => [{ id: 'lead-p' }, { id: 'exec-p' }],
      listModels: async (pid: string) =>
        pid === 'lead-p'
          ? [{ id: 'lead-m', name: 'Lead Model', reasoningEfforts: ['low', 'high'] }]
          : [{ id: 'exec-m', name: 'Exec Model', reasoningEfforts: ['high'] }],
      isModelInCatalog: async (pid: string, mid: string) =>
        (pid === 'lead-p' && mid === 'lead-m') || (pid === 'exec-p' && mid === 'exec-m'),
    },
    agents: {
      get: (id: string) => (id === 'live-1' ? liveAgent : undefined),
    },
    sessionQuery: {
      observeSession: async (id: string) => {
        if (id === 'explode-1') throw new Error('disk I/O failure');
        if (id !== 'cold-1') {
          throw Object.assign(new Error('not found'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' });
        }
        return {
          events: [
            {
              type: 'tool/call',
              seq: 1,
              time: 10,
              data: {
                turn: 1,
                step: 1,
                name: 'delegate_execution',
                arguments: JSON.stringify({ brief: 'cold task' }),
              },
            },
          ],
          [Symbol.dispose]() {
            disposedObs += 1;
          },
        };
      },
    },
    inject: (_deps: string[], cb: (sub: any) => unknown) => {
      disposeRoutes = cb({
        connection: {
          fetch: {
            register: (spec: { path: string; fetch: (req: Request) => Promise<Response> }) => {
              routes.set(spec.path, spec.fetch);
              return async () => {
                routes.delete(spec.path);
              };
            },
          },
        },
      }) as (() => void | Promise<void>) | undefined;
    },
  };

  const controller: RouteControllerSurface = {
    ctx,
    get config() {
      return cfg;
    },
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
        defaultSessionEnabled: patch.defaultSessionEnabled ?? cfg.defaultSessionEnabled,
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
    setSessionEnabled: (_agent, enabled) => {
      st = { ...st, enabled, phase: 'plan', activeExecutor: null };
      return st;
    },
  };

  registerOrchestratorRoutes(controller);
  return { routes, ctx, getDisposedObs: () => disposedObs, getDisposeRoutes: () => disposeRoutes };
}

test('routes serve global, session (live/cold/404), and action endpoints', async () => {
  const { routes, ctx, getDisposedObs, getDisposeRoutes } = createHarness();
  const globalRes = await (
    await routes.get('/api/model-orchestrator/global')!(
      new Request('http://localhost/api/model-orchestrator/global', { method: 'POST' }),
    )
  ).json();
  assert.equal(globalRes.ok, true);
  assert.equal(globalRes.value.configured, true);
  assert.equal(globalRes.value.catalog.providers[0].id, 'lead-p');
  assert.deepEqual(globalRes.value.catalog.providers[0].models[0], {
    id: 'lead-m',
    name: 'Lead Model',
    supportedEfforts: ['low', 'high'],
  });
  assert.equal(globalRes.value.traceSummary.status, 'unconfigured');

  const catalog = await listAvailableModelsCatalog(ctx);
  assert.equal(catalog.providers.length, 2);

  const liveRes = await (
    await routes.get('/api/model-orchestrator/session')!(
      new Request('http://localhost/api/model-orchestrator/session', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 'live-1' }),
      }),
    )
  ).json();
  assert.equal(liveRes.ok, true);
  assert.equal(liveRes.value.isLive, true);
  assert.equal(liveRes.value.currentState.phase, 'plan');

  const coldRes = await (
    await routes.get('/api/model-orchestrator/session')!(
      new Request('http://localhost/api/model-orchestrator/session', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 'cold-1' }),
      }),
    )
  ).json();
  assert.equal(coldRes.ok, true);
  assert.equal(coldRes.value.isLive, false);
  assert.equal(coldRes.value.currentState.phase, 'execute');
  assert.equal(getDisposedObs(), 1);

  // Unknown session when sessionQuery is mounted and throws SESSION_QUERY_SESSION_NOT_FOUND
  const notFoundHttp = await routes.get('/api/model-orchestrator/session')!(
    new Request('http://localhost/api/model-orchestrator/session', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 'unknown-session' }),
    }),
  );
  assert.equal(notFoundHttp.status, 404);
  const notFoundBody = await notFoundHttp.json();
  assert.equal(notFoundBody.ok, false);
  assert.equal(notFoundBody.error.code, 'session_not_found');

  // Genuine persistence error from observeSession becomes 500 internal_error
  const explodeHttp = await routes.get('/api/model-orchestrator/session')!(
    new Request('http://localhost/api/model-orchestrator/session', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 'explode-1' }),
    }),
  );
  assert.equal(explodeHttp.status, 500);
  const explodeBody = await explodeHttp.json();
  assert.equal(explodeBody.ok, false);
  assert.equal(explodeBody.error.code, 'internal_error');
  assert.match(explodeBody.error.message, /disk I\/O failure/);

  // Non-object JSON body returns 400 bad_request
  const arrayBodyHttp = await routes.get('/api/model-orchestrator/session')!(
    new Request('http://localhost/api/model-orchestrator/session', {
      method: 'POST',
      body: JSON.stringify(['not', 'object']),
    }),
  );
  assert.equal(arrayBodyHttp.status, 400);
  assert.equal((await arrayBodyHttp.json()).error.code, 'bad_request');

  const updRes = await (
    await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'update_roles', patch: { reviewCadence: 20 } }),
      }),
    )
  ).json();
  assert.equal(updRes.ok, true);
  assert.equal(updRes.value.config.reviewCadence, 20);
  assert.equal(updRes.value.hasOverrides, true);

  const defToggleRes = await (
    await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'update_roles', patch: { defaultSessionEnabled: false } }),
      }),
    )
  ).json();
  assert.equal(defToggleRes.ok, true);
  assert.equal(defToggleRes.value.config.defaultSessionEnabled, false);

  const badDefToggleHttp = await routes.get('/api/model-orchestrator/action')!(
    new Request('http://localhost/api/model-orchestrator/action', {
      method: 'POST',
      body: JSON.stringify({ type: 'update_roles', patch: { defaultSessionEnabled: 'invalid' } }),
    }),
  );
  assert.equal(badDefToggleHttp.status, 400);

  const swRes = await (
    await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'switch_phase', sessionId: 'live-1', targetPhase: 'execute' }),
      }),
    )
  ).json();
  assert.equal(swRes.ok, true);
  assert.equal(swRes.value.phase, 'execute');

  const disableRes = await (
    await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'set_enabled', sessionId: 'live-1', enabled: false }),
      }),
    )
  ).json();
  assert.equal(disableRes.ok, true);
  assert.equal(disableRes.value.enabled, false);
  assert.equal(disableRes.value.phase, 'plan');

  const enableRes = await (
    await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'set_enabled', sessionId: 'live-1', enabled: true }),
      }),
    )
  ).json();
  assert.equal(enableRes.ok, true);
  assert.equal(enableRes.value.enabled, true);
  assert.equal(enableRes.value.phase, 'plan');

  const badEnabledRes = await routes.get('/api/model-orchestrator/action')!(
    new Request('http://localhost/api/model-orchestrator/action', {
      method: 'POST',
      body: JSON.stringify({ type: 'set_enabled', sessionId: 'live-1', enabled: 'yes' }),
    }),
  );
  assert.equal(badEnabledRes.status, 400);
  assert.equal((await badEnabledRes.json()).error.code, 'bad_request');

  const offlineToggleRes = await routes.get('/api/model-orchestrator/action')!(
    new Request('http://localhost/api/model-orchestrator/action', {
      method: 'POST',
      body: JSON.stringify({ type: 'set_enabled', sessionId: 'cold-1', enabled: false }),
    }),
  );
  assert.equal(offlineToggleRes.status, 409);
  assert.equal((await offlineToggleRes.json()).error.code, 'session_offline');

  const offlineRes = await routes.get('/api/model-orchestrator/action')!(
    new Request('http://localhost/api/model-orchestrator/action', {
      method: 'POST',
      body: JSON.stringify({ type: 'switch_phase', sessionId: 'cold-1', targetPhase: 'plan' }),
    }),
  );
  assert.equal(offlineRes.status, 409);

  const unknownActionRes = await routes.get('/api/model-orchestrator/action')!(
    new Request('http://localhost/api/model-orchestrator/action', {
      method: 'POST',
      body: JSON.stringify({ type: 'bogus_action' }),
    }),
  );
  assert.equal(unknownActionRes.status, 400);
  assert.equal((await unknownActionRes.json()).error.code, 'bad_request');

  const rstRes = await (
    await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'reset_roles' }),
      }),
    )
  ).json();
  assert.equal(rstRes.ok, true);
  assert.equal(rstRes.value.hasOverrides, false);

  // Async route disposers clean up all registered routes
  await getDisposeRoutes()?.();
  assert.equal(routes.size, 0);
});

test('ModelOrchestratorController boots in standby mode with {} config, activates live via update_roles, syncs agents, and resets back to standby', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mo-standby-'));
  const overridesFile = path.join(tmpDir, 'orchestrator-overrides.json');

  try {
    const routes = new Map<string, (req: Request) => Promise<Response>>();
    const registeredTools: string[] = [];
    let guardFn: any = null;
    let promptSectionFn: ((ctx: { agent?: unknown }) => string) | null = null;
    let registeredCommand: any = null;
    const listeners = new Map<string, Array<(...args: any[]) => any>>();
    const selectedModels: Array<{ id: string; selection: any }> = [];
    const getPromptSectionFn = () =>
      promptSectionFn as ((ctx: { agent?: unknown }) => string) | null;
    const getGuardFn = () => guardFn as ((exec: any) => any) | null;

    const liveAgentA = {
      session: { id: 'sess-a', events: [] },
      model: {
        select: (sel: unknown) => {
          selectedModels.push({ id: 'sess-a', selection: sel });
        },
      },
    };

    const ctx: any = {
      reflect: {
        provide: () => {},
      },
      dshHomePath: (name: string) => path.join(tmpDir, name),
      llm: {
        listProviders: () => [{ id: 'p-lead' }, { id: 'p-exec' }],
        listModels: async (pid: string) =>
          pid === 'p-lead'
            ? [{ id: 'm-lead', reasoningEfforts: ['high'] }]
            : [{ id: 'm-exec', reasoningEfforts: ['low'] }],
        isModelInCatalog: async (pid: string, mid: string) =>
          (pid === 'p-lead' && mid === 'm-lead') || (pid === 'p-exec' && mid === 'm-exec'),
      },
      tools: {
        register: (tool: any) => {
          const name = tool?.name ?? `tool-${registeredTools.length}`;
          registeredTools.push(name);
          return () => {
            const idx = registeredTools.indexOf(name);
            if (idx >= 0) registeredTools.splice(idx, 1);
          };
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
        get: (id: string) => (id === 'sess-a' ? liveAgentA : undefined),
        list: () => [liveAgentA],
      },
      inject: (deps: string[], cb: (sub: any) => void) => {
        if (deps.includes('connection')) {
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
        } else if (deps.includes('commands')) {
          cb({
            commands: {
              register: (cmd: any) => {
                registeredCommand = cmd;
              },
            },
          });
        }
      },
      on: (ev: string, fn: (...args: any[]) => any) => {
        const arr = listeners.get(ev) ?? [];
        arr.push(fn);
        listeners.set(ev, arr);
      },
    };

    const controller = new ModelOrchestratorController(ctx, {} as any);
    assert.equal(controller.overridesFilePath, overridesFile);
    assert.equal(controller.isConfigured, false);
    assert.equal(controller.config, null);
    assert.equal(controller.hasActiveOverrides(), false);

    await controller[Service.init]();

    assert.equal(routes.size, 3);
    assert.equal(registeredTools.length, 0);
    assert.equal(guardFn, null);
    assert.equal(promptSectionFn, null);
    assert.equal(registeredCommand, null);

    const globalStandby = await (
      await routes.get('/api/model-orchestrator/global')!(
        new Request('http://localhost/api/model-orchestrator/global', { method: 'POST' }),
      )
    ).json();
    assert.equal(globalStandby.ok, true);
    assert.equal(globalStandby.value.configured, false);
    assert.equal(globalStandby.value.config, null);

    const sessionStandby = await (
      await routes.get('/api/model-orchestrator/session')!(
        new Request('http://localhost/api/model-orchestrator/session', {
          method: 'POST',
          body: JSON.stringify({ sessionId: 'sess-a' }),
        }),
      )
    ).json();
    assert.equal(sessionStandby.ok, true);
    assert.equal(sessionStandby.value.configured, false);
    assert.equal(sessionStandby.value.isLive, true);

    // Partial update_roles while still in standby fails cleanly with 400 and stays unconfigured
    const partialActivateHttp = await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'update_roles', patch: { reviewCadence: 20 } }),
      }),
    );
    assert.equal(partialActivateHttp.status, 400);
    const partialActivateBody = await partialActivateHttp.json();
    assert.equal(partialActivateBody.ok, false);
    assert.equal(partialActivateBody.error.code, 'action_failed');
    assert.match(partialActivateBody.error.message, /Initial configuration requires both planner and executor/);
    assert.equal(controller.isConfigured, false);

    const standbyToggleHttp = await routes.get('/api/model-orchestrator/action')!(
      new Request('http://localhost/api/model-orchestrator/action', {
        method: 'POST',
        body: JSON.stringify({ type: 'set_enabled', sessionId: 'sess-a', enabled: false }),
      }),
    );
    assert.equal(standbyToggleHttp.status, 400);
    assert.equal((await standbyToggleHttp.json()).error.code, 'not_configured');

    const activateRes = await (
      await routes.get('/api/model-orchestrator/action')!(
        new Request('http://localhost/api/model-orchestrator/action', {
          method: 'POST',
          body: JSON.stringify({
            type: 'update_roles',
            patch: {
              planner: { provider: 'p-lead', model: 'm-lead', reasoningEffort: 'high' },
              executors: { fast: { provider: 'p-exec', model: 'm-exec', reasoningEffort: 'low' } },
              defaultExecutor: 'fast',
            },
          }),
        }),
      )
    ).json();
    assert.equal(activateRes.ok, true);
    assert.equal(activateRes.value.configured, true);
    assert.equal(activateRes.value.hasOverrides, true);
    assert.equal(controller.isConfigured, true);
    assert.ok(controller.config);

    assert.equal(registeredTools.length, 2);
    assert.ok(guardFn);
    assert.ok(promptSectionFn);
    assert.ok(registeredCommand);
    assert.match(getPromptSectionFn()!({ agent: liveAgentA }), /p-lead\/m-lead/);
    assert.equal(getGuardFn()!({ name: 'edit', agent: liveAgentA })?.info?.code, 'PLAN_MODE_READ_ONLY');
    assert.equal(selectedModels.at(-1)?.selection.model, 'm-lead');

    const globalActive = await (
      await routes.get('/api/model-orchestrator/global')!(
        new Request('http://localhost/api/model-orchestrator/global', { method: 'POST' }),
      )
    ).json();
    assert.equal(globalActive.value.configured, true);
    assert.equal(globalActive.value.config.planner.model, 'm-lead');

    const controller2 = new ModelOrchestratorController(ctx, {} as any);
    assert.equal(controller2.isConfigured, true);
    assert.equal(controller2.config?.planner.model, 'm-lead');

    const resetRes = await (
      await routes.get('/api/model-orchestrator/action')!(
        new Request('http://localhost/api/model-orchestrator/action', {
          method: 'POST',
          body: JSON.stringify({ type: 'reset_roles' }),
        }),
      )
    ).json();
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.value.configured, false);
    assert.equal(resetRes.value.config, null);
    assert.equal(controller.isConfigured, false);
    assert.equal(controller.config, null);
    assert.equal(getPromptSectionFn()!({ agent: liveAgentA }), '');
    assert.equal(getGuardFn()!({ name: 'edit', agent: liveAgentA }), undefined);

    assert.throws(() => new ModelOrchestratorController(ctx, { planner: { provider: 'p', model: 'm' } } as any), /executor/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
