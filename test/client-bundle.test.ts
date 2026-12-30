import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

interface VNode {
  $$typeof?: symbol;
  type: any;
  props: Record<string, any>;
  children: any[];
}

const REACT_ELEMENT_TYPE = Symbol.for('react.element');

interface SlotRegistration {
  name: string;
  id?: string;
  key?: string;
  order?: number;
  label?: string | (() => string);
  component?: any;
  options?: Record<string, any>;
}

function readClientCode(): string {
  return fs.readFileSync(path.resolve('dist/client.js'), 'utf8');
}

function flattenChildren(children: any[]): any[] {
  const out: any[] = [];
  for (const child of children) {
    if (Array.isArray(child)) {
      out.push(...flattenChildren(child));
    } else if (child !== null && child !== undefined && child !== false && child !== true) {
      out.push(child);
    }
  }
  return out;
}

function createBasicReactMock() {
  return {
    createElement(type: any, props: Record<string, any> | null, ...children: any[]): VNode {
      return { $$typeof: REACT_ELEMENT_TYPE, type, props: props ?? {}, children: flattenChildren(children) };
    },
    useState(initial: any) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    },
    useEffect() {},
    useMemo(fn: any) {
      return fn();
    },
    useCallback(fn: any) {
      return fn;
    },
    useRef(initial: any) {
      return { current: initial };
    },
  };
}

function createStatefulReactMock() {
  const stateSlots: any[] = [];
  const memoSlots: Array<{ value: any; deps: any[] | undefined }> = [];
  const refSlots: Array<{ current: any }> = [];
  const effectSlots: Array<{ deps: any[] | undefined; cleanup?: any; pending?: () => any }> = [];
  let cursor = 0;
  let dirty = false;
  let rerender: (() => void) | null = null;

  function depsChanged(prev: any[] | undefined, next: any[] | undefined): boolean {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  }

  const react = {
    createElement(type: any, props: Record<string, any> | null, ...children: any[]): VNode {
      const flatChildren = flattenChildren(children);
      if (typeof type === 'function') {
        return type({ ...(props ?? {}), children: flatChildren });
      }
      return { $$typeof: REACT_ELEMENT_TYPE, type, props: props ?? {}, children: flatChildren };
    },
    useState(initial: any) {
      const idx = cursor++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setState = (next: any) => {
        const prev = stateSlots[idx];
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (!Object.is(prev, resolved)) {
          stateSlots[idx] = resolved;
          dirty = true;
          if (rerender) rerender();
        }
      };
      return [stateSlots[idx], setState];
    },
    useMemo(fn: any, deps?: any[]) {
      const idx = cursor++;
      const prev = memoSlots[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        const value = fn();
        memoSlots[idx] = { value, deps };
        return value;
      }
      return prev.value;
    },
    useCallback(fn: any, deps?: any[]) {
      return react.useMemo(() => fn, deps);
    },
    useRef(initial: any) {
      const idx = cursor++;
      if (!refSlots[idx]) {
        refSlots[idx] = { current: initial };
      }
      return refSlots[idx];
    },
    useEffect(fn: any, deps?: any[]) {
      const idx = cursor++;
      const prev = effectSlots[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        effectSlots[idx] = { deps, cleanup: prev?.cleanup, pending: fn };
      }
    },
  };

  function render(Component: any, props: any): VNode {
    cursor = 0;
    const tree = Component(props);
    // Run pending effects
    for (const slot of effectSlots) {
      if (!slot) continue;
      if (slot.pending) {
        const fn = slot.pending;
        slot.pending = undefined;
        if (typeof slot.cleanup === 'function') {
          slot.cleanup();
          slot.cleanup = undefined;
        }
        const cleanup = fn();
        slot.cleanup = cleanup;
      }
    }
    return tree;
  }

  function rerenderLoop(Component: any, props: any): VNode {
    rerender = null;
    let tree = render(Component, props);
    let guard = 0;
    while (dirty && guard < 30) {
      dirty = false;
      guard += 1;
      tree = render(Component, props);
    }
    return tree;
  }

  function rerenderWith(Component: any, props: any): VNode {
    return rerenderLoop(Component, props);
  }

  function flush(Component: any, props: any): Promise<VNode> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve(rerenderLoop(Component, props));
      };
      const schedule = () => {
        dirty = true;
        setTimeout(finish, 0);
      };
      rerender = schedule;
      // Wait microtasks from immediate fetches, then re-render
      Promise.resolve().then(() => setTimeout(finish, 0));
    });
  }

  function unmount() {
    for (const slot of effectSlots) {
      if (!slot) continue;
      if (typeof slot.cleanup === 'function') {
        slot.cleanup();
        slot.cleanup = undefined;
      }
    }
  }

  return { react, render: rerenderLoop, flush, rerenderWith, unmount };
}

function collectNodes(node: any, acc: any[] = []): any[] {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, acc);
    return acc;
  }
  if ('type' in node && 'props' in node) {
    assert.equal(node.$$typeof, REACT_ELEMENT_TYPE, `Element <${String(node.type)}> must be created with React.createElement`);
    acc.push(node);
    if (Array.isArray(node.children)) {
      for (const child of node.children) collectNodes(child, acc);
    }
  }
  return acc;
}

function textOf(node: any): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'object' && Array.isArray(node.children)) {
    return node.children.map(textOf).join(' ');
  }
  return '';
}

function findAll(node: any, predicate: (n: any) => boolean): any[] {
  return collectNodes(node).filter(predicate);
}

function makeGlobalPayload(overrides: Partial<any> = {}) {
  return {
    configured: true,
    config: {
      planner: { provider: 'lead-p', model: 'lead-m', reasoningEffort: 'high', description: 'Lead planner' },
      executor: { provider: 'exec-p', model: 'exec-m', reasoningEffort: 'low' },
      executors: {
        fast: { provider: 'exec-p', model: 'exec-m', reasoningEffort: 'low', description: 'Fast tier' },
        deep: { provider: 'deep-p', model: 'deep-m', reasoningEffort: 'high', description: 'Deep tier' },
      },
      defaultExecutor: 'fast',
      reviewer: { provider: 'rev-p', model: 'rev-m', reasoningEffort: 'high', description: 'Reviewer' },
      reviewCadence: 15,
      maxAllowedReviewCadence: 50,
      maxReviewSteps: 8,
      failureHandbackThreshold: 2,
      reviewOnUserMessage: true,
      blockWriteInLead: true,
      defaultSessionEnabled: true,
      tracePath: '/tmp/orchestrator-trace.jsonl',
    },
    hasOverrides: true,
    overridesFilePath: '/tmp/orchestrator-overrides.json',
    catalog: {
      providers: [
        {
          id: 'lead-p',
          models: [{ id: 'lead-m', name: 'Lead Model', supportedEfforts: ['low', 'high'] }],
        },
        {
          id: 'exec-p',
          models: [{ id: 'exec-m', name: 'Exec Model', supportedEfforts: ['low', 'medium', 'high'] }],
        },
      ],
    },
    traceSummary: {
      status: 'ok',
      tracePath: '/tmp/orchestrator-trace.jsonl',
      truncated: false,
      corruptLines: 0,
      sessionCount: 3,
      totalSteps: 12,
      totalSwitches: 4,
      gateDenials: 2,
      planHandbacks: 1,
      totalDurationMs: 12345,
      totalUncachedInputTokens: 1000,
      totalCacheReadTokens: 3000,
      totalOutputTokens: 500,
      overallCacheHitRatio: 0.75,
      byModel: [
        {
          route: 'exec-p/exec-m',
          steps: 8,
          durationMs: 8000,
          uncachedInputTokens: 600,
          cacheReadTokens: 2000,
          outputTokens: 300,
          cacheHitRatio: 0.77,
        },
      ],
      recentEvents: [
        {
          ts: '2026-12-27T10:00:00.000Z',
          sessionId: 'session-abcdef123456',
          event: 'delegate_execution',
          phase: 'execute',
          activeExecutor: 'fast',
          target: 'exec-p/exec-m',
          reason: 'delegate',
          toolName: 'delegate_execution',
        },
      ],
    },
    ...overrides,
  };
}

function makeSessionPayload(overrides: Partial<any> = {}) {
  return {
    configured: true,
    sessionId: 'sess-1',
    isLive: true,
    currentState: {
      phase: 'execute',
      activeExecutor: 'fast',
      execInvocations: 3,
      reviewInvocations: 0,
      reviewCadence: 5,
      reviewDue: true,
      reviewDueReason: 'cadence_cap',
      consecutiveFailures: 1,
      switchCount: 2,
      lastReason: 'delegate_execution',
      activeModel: 'exec-p/exec-m (low)',
      activeRoleLabel: 'EXECUTE:fast',
    },
    totalSteps: 4,
    totalDurationMs: 5400,
    totalUncachedInputTokens: 400,
    totalCacheReadTokens: 1200,
    totalOutputTokens: 200,
    overallCacheHitRatio: 0.75,
    phaseTotals: {
      plan: { steps: 1, durationMs: 2000, uncachedInputTokens: 150, cacheReadTokens: 400, outputTokens: 80 },
      execute: { steps: 2, durationMs: 3000, uncachedInputTokens: 200, cacheReadTokens: 700, outputTokens: 100 },
      review: { steps: 1, durationMs: 400, uncachedInputTokens: 50, cacheReadTokens: 100, outputTokens: 20 },
    },
    handoffs: [
      {
        index: 0,
        seq: 2,
        time: 1700000000000,
        turn: 1,
        step: 1,
        fromPhase: 'plan',
        toPhase: 'execute',
        toolName: 'delegate_execution',
        executor: 'fast',
        targetModel: 'exec-p/exec-m (low)',
        summaryPayload: 'Full brief payload text',
        forced: false,
        reason: 'delegate_execution',
      },
    ],
    steps: [
      {
        index: 0,
        seq: 3,
        time: 1700000001000,
        turn: 1,
        step: 2,
        phase: 'execute',
        activeExecutor: 'fast',
        provider: 'exec-p',
        model: 'exec-m',
        durationMs: 1200,
        uncachedInputTokens: 100,
        cacheReadTokens: 300,
        outputTokens: 50,
        reasoningTokens: 10,
        cacheHitRatio: 0.75,
        gateDeniedTools: ['edit'],
        handoffTool: null,
      },
    ],
    ...overrides,
  };
}

function setupVmEnv(code: string, reactMock: any) {
  let loaded: any = null;
  const sandbox: any = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Math,
    Date,
    Error,
    RegExp,
    Map,
    Set,
    URL,
    encodeURIComponent,
    decodeURIComponent,
    __ModuleLoader__: {
      load(entry: any) {
        loaded = entry;
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'dist/client.js' });
  assert.ok(loaded, 'module loader should receive a registration');
  assert.equal(loaded.id, 'dsh-model-orchestrator');
  const requiredIds: string[] = [];
  const plugin = loaded.factory((id: string) => {
    requiredIds.push(id);
    if (id === 'react') return reactMock;
    throw new Error(`Unexpected module require: ${id}`);
  });
  return { plugin, sandbox, requiredIds };
}

function createLocaleService(initialLocale = 'zh-CN') {
  let active = initialLocale;
  let revision = 0;
  const subscribers = new Set<() => void>();
  const registrations: Array<{ ns: string; locale: string; dict: Record<string, string> }> = [];
  const registerCalls: any[][] = [];
  return {
    getLocale() {
      return { active, locales: [], revision };
    },
    getSnapshot() {
      return { active, locales: [], revision };
    },
    subscribe(fn: () => void) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    register(ns: string, localeOrDicts: any, maybeDict?: any) {
      registerCalls.push(maybeDict !== undefined ? [ns, localeOrDicts, maybeDict] : [ns, localeOrDicts]);
      if (typeof localeOrDicts === 'string') {
        registrations.push({ ns, locale: localeOrDicts, dict: maybeDict ?? {} });
      } else if (localeOrDicts && typeof localeOrDicts === 'object') {
        for (const [locale, dict] of Object.entries(localeOrDicts)) {
          registrations.push({ ns, locale, dict: dict as Record<string, string> });
        }
      }
      return () => {};
    },
    setActive(next: string) {
      active = next;
      revision += 1;
      for (const fn of subscribers) fn();
    },
    get active() {
      return active;
    },
    registrations,
    registerCalls,
    subscribers,
  };
}

function createMockCtx(localeSvc: ReturnType<typeof createLocaleService>) {
  const slots: SlotRegistration[] = [];
  const disposers: Array<() => void> = [];
  const eventListeners = new Map<string, Array<(...args: any[]) => any>>();
  const ctx: any = {
    locale: localeSvc,
    effect(cb: () => any) {
      const d = cb();
      if (typeof d === 'function') disposers.push(d);
      else if (Array.isArray(d)) {
        for (const item of d) if (typeof item === 'function') disposers.push(item);
      }
      return () => {
        if (typeof d === 'function') d();
      };
    },
    on(event: string, fn: (...args: any[]) => any) {
      const arr = eventListeners.get(event) ?? [];
      arr.push(fn);
      eventListeners.set(event, arr);
      return () => {
        const list = eventListeners.get(event) ?? [];
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      };
    },
    slots: {
      inject(_owner: string, cb: () => any) {
        return cb();
      },
      register(options: Record<string, any>, component: any) {
        slots.push({ ...options, name: options.name, component, options });
        return () => {};
      },
    },
  };
  return { ctx, slots, disposers, eventListeners };
}

test('dist/client.js is a valid classic script without module imports, private client imports, or literal colors', () => {
  const code = readClientCode();
  assert.doesNotMatch(code, /^\s*(import|export)\s/m);
  assert.doesNotMatch(code, /^(const|let|var|function)\s/m);
  assert.doesNotMatch(code, /@deepseek-ai\/dsh-client-/);
  assert.doesNotMatch(code, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(code, /\brgba?\s*\(/);
  assert.match(code, /--dsw-alias-/);
  new vm.Script(code, { filename: 'dist/client.js' });
});

test('plugin registers expected slots with dynamic locale labels and cleans up disposers', () => {
  const code = readClientCode();
  const { plugin, requiredIds } = setupVmEnv(code, createBasicReactMock());
  assert.deepEqual(requiredIds, ['react']);

  const localeSvc = createLocaleService('zh-CN');
  const { ctx, slots, disposers } = createMockCtx(localeSvc);

  plugin.apply(ctx);

  const sidebar = slots.find((s) => s.name === 'sidebar.panellist');
  const main = slots.find((s) => s.name === 'main');
  const view = slots.find((s) => s.name === 'conversation.view');

  assert.ok(sidebar, 'sidebar.panellist must be registered');
  assert.equal(sidebar.id, 'model-orchestrator');
  assert.equal(sidebar.order, 25);
  assert.equal(typeof sidebar.label, 'function');

  assert.ok(main, 'main must be registered');
  assert.equal(main.key, 'model-orchestrator');

  assert.ok(view, 'conversation.view must be registered');
  assert.equal(view.id, 'model-orchestrator');
  assert.equal(view.order, 25);
  assert.equal(typeof view.label, 'function');

  // Dynamic Chinese labels
  assert.equal((sidebar.label as () => string)(), '模型编排');
  assert.equal((view.label as () => string)(), '编排状态');

  // Dynamic English labels after locale switch
  localeSvc.setActive('en');
  assert.equal((sidebar.label as () => string)(), 'Model orchestrator');
  assert.equal((view.label as () => string)(), 'Orchestration');

  // Dictionaries registered for both en and zh variants
  assert.equal(localeSvc.registerCalls.length, 1, 'Canonical 2-arg map register should be called first once');
  assert.equal(localeSvc.registerCalls[0]!.length, 2, 'First register call should use 2-arg map form');
  assert.equal(localeSvc.registerCalls[0]![0], 'dsh-model-orchestrator');
  const enReg = localeSvc.registrations.find((r) => r.locale === 'en');
  const zhReg = localeSvc.registrations.find((r) => r.locale === 'zh-CN' || r.locale === 'zh');
  assert.ok(enReg, 'English dictionary should be registered');
  assert.ok(zhReg, 'Chinese dictionary should be registered');
  assert.ok(enReg.dict['nav.sidebarTitle'], 'English dictionary must include nav.sidebarTitle');
  assert.ok(enReg.dict['nav.sessionTab'], 'English dictionary must include nav.sessionTab');

  // Fallback to 3-arg register when 2-arg throws
  const fallbackCalls: string[] = [];
  const fallbackLocaleSvc = {
    getLocale: () => ({ active: 'en', locales: [], revision: 0 }),
    getSnapshot: () => ({ active: 'en', locales: [], revision: 0 }),
    subscribe: () => () => {},
    register(_ns: string, localeOrDicts: any, maybeDict?: any) {
      if (typeof localeOrDicts !== 'string' || maybeDict === undefined) {
        throw new Error('2-arg unsupported');
      }
      fallbackCalls.push(localeOrDicts);
      return () => {};
    },
  };
  const fallbackEnv = createMockCtx(fallbackLocaleSvc as any);
  plugin.apply(fallbackEnv.ctx);
  assert.deepEqual(fallbackCalls, ['en', 'zh']);

  // Disposers execute cleanly
  assert.doesNotThrow(() => {
    for (const d of disposers) d();
  });
});

test('SidebarIcon renders svg without throwing in active and inactive states', () => {
  const code = readClientCode();
  const { plugin } = setupVmEnv(code, createBasicReactMock());
  const localeSvc = createLocaleService('en');
  const { ctx, slots } = createMockCtx(localeSvc);
  plugin.apply(ctx);

  const sidebar = slots.find((s) => s.name === 'sidebar.panellist')!;
  const Icon = sidebar.component;
  assert.equal(typeof Icon, 'function');

  const inactive = Icon({ size: 20, active: false });
  const active = Icon({ size: 20, active: true });
  assert.equal(inactive.type, 'svg');
  assert.equal(active.type, 'svg');
  assert.equal(inactive.props.width, 20);
});

test('GlobalPanel renders loading, standby, active, and trace states in both locales', async () => {
  const code = readClientCode();

  for (const localeId of ['zh-CN', 'en'] as const) {
    // 1. Loading + Standby state
    {
      const runtime = createStatefulReactMock();
      const { plugin, sandbox } = setupVmEnv(code, runtime.react);
      const localeSvc = createLocaleService(localeId);
      const { ctx, slots } = createMockCtx(localeSvc);
      plugin.apply(ctx);

      const fetchCalls: Array<{ url: string; init: any }> = [];
      sandbox.fetch = async (url: string, init: any) => {
        fetchCalls.push({ url, init });
        return {
          status: 200,
          async json() {
            return {
              ok: true,
              value: makeGlobalPayload({
                configured: false,
                config: null,
                hasOverrides: false,
                traceSummary: {
                  status: 'unconfigured',
                  tracePath: null,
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
                },
              }),
            };
          },
        };
      };

      const GlobalPanel = slots.find((s) => s.name === 'main')!.component;
      assert.equal(typeof GlobalPanel, 'function');

      // Initial render before async fetch resolves must not throw
      const initialTree = runtime.render(GlobalPanel, {});
      assert.ok(initialTree && typeof initialTree === 'object');
      assert.ok(initialTree.type, 'root element should render');

      const tree = await runtime.flush(GlobalPanel, {});
      assert.ok(fetchCalls.some((c) => c.url === 'api/model-orchestrator/global'));
      assert.equal(fetchCalls[0]!.init.method, 'POST');

      const styles = findAll(tree, (n) => n.type === 'style');
      assert.ok(styles.length >= 1, 'GlobalPanel must render inline <style>');

      const text = textOf(tree);
      assert.match(text, /~\/\.dsh\/orchestrator-trace\.jsonl/);
      assert.match(text, /- id: model-orchestrator/);
      const initButtons = findAll(
        tree,
        (n) =>
          n.type === 'button' &&
          /Initialize Orchestrator|初始化编排|启用编排/.test(textOf(n)),
      );
      assert.ok(initButtons.length >= 1, 'Standby mode should show Initialize Orchestrator button');

      runtime.unmount();
    }

    // 2. Active state with two executors, enabled reviewer, overrides, ok trace ledger
    {
      const runtime = createStatefulReactMock();
      const { plugin, sandbox } = setupVmEnv(code, runtime.react);
      const localeSvc = createLocaleService(localeId);
      const { ctx, slots } = createMockCtx(localeSvc);
      plugin.apply(ctx);

      sandbox.fetch = async () => ({
        status: 200,
        async json() {
          return { ok: true, value: makeGlobalPayload() };
        },
      });

      const GlobalPanel = slots.find((s) => s.name === 'main')!.component;
      runtime.render(GlobalPanel, {});
      const tree = await runtime.flush(GlobalPanel, {});

      const switches = findAll(
        tree,
        (n) => n.type === 'button' && n.props.role === 'switch',
      );
      assert.ok(switches.length >= 1, 'Reviewer toggle must use role="switch"');
      assert.equal(switches[0]!.props['aria-checked'], true);

      const text = textOf(tree);
      assert.match(text, /exec-p\/exec-m/);
      assert.match(text, /fast/);
      assert.match(text, /deep/);
      assert.match(text, /0\.\.50/);
      assert.doesNotMatch(text, /\{max\}/);

      // Reset button present because hasOverrides === true
      const resetButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Reset|恢复|重置/.test(textOf(n)),
      );
      assert.ok(resetButtons.length >= 1, 'Reset to YAML button should appear when overrides active');

      // With 2 executors, Delete buttons should be enabled
      const deleteButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Delete|删除/.test(textOf(n)),
      );
      assert.ok(deleteButtons.length >= 2, 'Each executor row should have a Delete button');
      assert.ok(
        deleteButtons.every((b) => !b.props.disabled),
        'Delete buttons should be enabled when >1 executor exists',
      );

      // Trace table & recent events present
      assert.ok(findAll(tree, (n) => n.type === 'table').length >= 1, 'By Model table should render');
      assert.match(text, /session-/);

      runtime.unmount();
    }

    // 3. Single executor protection: Delete disabled; trace missing guide
    {
      const runtime = createStatefulReactMock();
      const { plugin, sandbox } = setupVmEnv(code, runtime.react);
      const localeSvc = createLocaleService(localeId);
      const { ctx, slots } = createMockCtx(localeSvc);
      plugin.apply(ctx);

      const singlePayload = makeGlobalPayload({
        config: {
          ...makeGlobalPayload().config,
          reviewer: null,
          executors: {
            fast: { provider: 'exec-p', model: 'exec-m', reasoningEffort: 'low' },
          },
          defaultExecutor: 'fast',
        },
        traceSummary: {
          status: 'missing',
          tracePath: '/tmp/missing-trace.jsonl',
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
        },
      });
      sandbox.fetch = async () => ({
        status: 200,
        async json() {
          return { ok: true, value: singlePayload };
        },
      });

      const GlobalPanel = slots.find((s) => s.name === 'main')!.component;
      runtime.render(GlobalPanel, {});
      const tree = await runtime.flush(GlobalPanel, {});

      const deleteButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Delete|删除/.test(textOf(n)),
      );
      assert.equal(deleteButtons.length, 1);
      assert.equal(deleteButtons[0]!.props.disabled, true, 'Last executor Delete must be disabled');

      const text = textOf(tree);
      assert.match(text, /\/tmp\/missing-trace\.jsonl/);
      assert.doesNotMatch(text, /- id: model-orchestrator/);
      assert.equal(
        findAll(tree, (n) => n.type === 'pre').length,
        0,
        'Missing trace file must not render YAML setup snippet',
      );

      // Reviewer draft state clarity when config.reviewer is null
      const switches = findAll(tree, (n) => n.type === 'button' && n.props.role === 'switch' && /reviewer/i.test(String(n.props['aria-label'] ?? '')));
      assert.ok(switches.length >= 1, 'Reviewer switch should render');
      assert.equal(switches[0]!.props['aria-checked'], false);
      switches[0]!.props.onClick();
      const draftTree = runtime.rerenderWith(GlobalPanel, {});
      const draftText = textOf(draftTree);
      assert.match(draftText, /Draft \(unsaved\)|草稿（未保存）/);
      assert.doesNotMatch(draftText, /Enabled|已启用/);
      const cancelButtons = findAll(
        draftTree,
        (n) => n.type === 'button' && /^(Cancel|取消)$/.test(textOf(n).trim()),
      );
      assert.ok(cancelButtons.length >= 1, 'Draft reviewer should show Cancel button');
      cancelButtons[0]!.props.onClick();
      const canceledTree = runtime.rerenderWith(GlobalPanel, {});
      const canceledText = textOf(canceledTree);
      assert.match(canceledText, /Disabled|已禁用/);
      assert.doesNotMatch(canceledText, /Draft \(unsaved\)|草稿（未保存）/);

      // Invalid gate save shows a sticky notice banner
      const cadenceInput = findAll(canceledTree, (n) => n.type === 'input' && n.props.id === 'dmo-gate-cadence')[0];
      assert.ok(cadenceInput, 'Review cadence input should render');
      cadenceInput.props.onChange({ target: { value: '999' } });
      const invalidTree = runtime.rerenderWith(GlobalPanel, {});
      const saveGatesBtn = findAll(
        invalidTree,
        (n) => n.type === 'button' && /Save Gates|保存门控/.test(textOf(n)),
      )[0];
      assert.ok(saveGatesBtn, 'Save Gates button should render');
      saveGatesBtn.props.onClick();
      const noticeTree = runtime.rerenderWith(GlobalPanel, {});
      const stickyBanners = findAll(
        noticeTree,
        (n) => typeof n.props?.className === 'string' && n.props.className.includes('dmo-banner-sticky'),
      );
      assert.ok(stickyBanners.length >= 1, 'GlobalPanel notice banner must be sticky');
      assert.match(textOf(noticeTree), /Gates must be non-negative|门控参数/);

      runtime.unmount();
    }
  }
});

test('Add Executor keeps one draft, filters taken tiers and submits preset or custom names', async () => {
  for (const locale of ['zh-CN', 'en']) {
    const runtime = createStatefulReactMock();
    const { plugin, sandbox } = setupVmEnv(readClientCode(), runtime.react);
    const { ctx, slots } = createMockCtx(createLocaleService(locale));
    plugin.apply(ctx);
    const data = makeGlobalPayload();
    const names: string[] = [];
    sandbox.fetch = async (url: string, init: any) => {
      if (url === 'api/model-orchestrator/action') {
        const { patch } = JSON.parse(init.body);
        names.push(...Object.keys(patch.executors));
        Object.assign(data.config.executors, patch.executors);
      }
      return { status: 200, async json() { return { ok: true, value: data }; } };
    };
    const Panel = slots.find((s) => s.name === 'main')!.component;
    runtime.render(Panel, {});
    let tree = await runtime.flush(Panel, {});
    const field = (id: string) => findAll(tree, (n) => n.props.id === id)[0];
    const button = (pattern: RegExp) => findAll(tree, (n) =>
      n.type === 'button' && pattern.test(textOf(n).trim()))[0]!;
    const open = () => button(/^\+ (Add|新增) Executor$/);
    const submit = () => button(/^(Add|添加) Executor$/).props.onClick();
    const render = () => { tree = runtime.rerenderWith(Panel, {}); };
    const change = (id: string, value: string) => {
      field(id)!.props.onChange({ target: { value } });
      render();
    };
    const tier = 'dmo-add-exec-name';
    const custom = 'dmo-add-exec-custom';
    open().props.onClick();
    render();
    open().props.onClick();
    render();
    assert.ok(field(tier), 'A second click must not collapse an empty form');
    assert.equal(open().props.disabled, true);
    assert.equal(field(tier)!.type, 'select');
    const options = () => findAll(field(tier), (n) => n.type === 'option').map((n) => n.props.value);
    assert.deepEqual(options(), ['', 'default', 'light', 'standard', 'custom']);
    change(tier, 'custom');
    change(custom, 'fast');
    change('add-exec-provider', 'exec-p');
    submit();
    render();
    assert.deepEqual(names, []);
    assert.match(textOf(tree), /already exists|已存在同名/);
    change(custom, '  my-tier  ');
    open().props.onClick();
    render();
    assert.equal(field(custom)!.props.value, '  my-tier  ');
    submit();
    tree = await runtime.flush(Panel, {});
    assert.deepEqual(names, ['my-tier']);
    assert.equal(field(tier), undefined);
    open().props.onClick();
    render();
    change(tier, 'custom');
    assert.equal(field(custom)!.props.value, '');
    change(custom, 'discard-me');
    button(/^(Cancel|取消)$/).props.onClick();
    render();
    assert.equal(field(tier), undefined);
    open().props.onClick();
    render();
    assert.equal(field(tier)!.props.value, '');
    change(tier, 'custom');
    assert.equal(field(custom)!.props.value, '');
    change(tier, 'light');
    assert.equal(field(custom), undefined);
    change('add-exec-provider', 'exec-p');
    submit();
    tree = await runtime.flush(Panel, {});
    assert.deepEqual(names, ['my-tier', 'light']);
    open().props.onClick();
    render();
    assert.equal(options().includes('light'), false);
    runtime.unmount();
  }
});

test('SessionTab renders initial state, live execute state, expandable handoff, gate denials, cold offline controls, and 404 new session', async () => {
  const code = readClientCode();

  function setupSessionTest(
    localeId: string,
    fetchHandler: (url: string, init: any) => Promise<any>,
  ) {
    const runtime = createStatefulReactMock();
    const { plugin, sandbox } = setupVmEnv(code, runtime.react);
    const localeSvc = createLocaleService(localeId);
    const { ctx, slots } = createMockCtx(localeSvc);
    plugin.apply(ctx);
    sandbox.fetch = fetchHandler;
    const SessionTab = slots.find((s) => s.name === 'conversation.view')!.component;
    return { runtime, SessionTab, sandbox };
  }

  for (const localeId of ['zh-CN', 'en'] as const) {
    // Live execute session with reviewDue warning and expandable handoff
    {
      const { runtime, SessionTab } = setupSessionTest(localeId, async (url: string) => {
        if (url === 'api/model-orchestrator/global') {
          return { status: 200, async json() { return { ok: true, value: makeGlobalPayload() }; } };
        }
        if (url === 'api/model-orchestrator/session') {
          return { status: 200, async json() { return { ok: true, value: makeSessionPayload() }; } };
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const props = {
        sessionId: 'sess-1',
        useSession: (selector: (s: any) => any) => selector({ seq: 5 }),
      };

      // Initial render before fetch resolves must not throw
      const initialTree = runtime.render(SessionTab, props);
      assert.ok(initialTree && typeof initialTree === 'object');
      assert.equal(initialTree.props?.style?.isolation, 'isolate', 'SessionTab root must isolate z-index stacking');

      const tree = await runtime.flush(SessionTab, props);
      assert.ok(findAll(tree, (n) => n.type === 'style').length >= 1);

      const text = textOf(tree);
      assert.match(text, /EXECUTE:fast/);
      assert.match(text, /cadence_cap/);
      assert.match(text, /delegate_execution/);
      assert.match(text, /Gate Denied|门控拦截/);
      assert.match(text, /edit/);

      // Manual switch buttons enabled in live session
      const switchButtons = findAll(
        tree,
        (n) =>
          n.type === 'button' &&
          /Switch to LEAD|Switch to EXECUTE|切回 LEAD|切入 EXECUTE|切换到 LEAD|切换到 EXECUTE/i.test(textOf(n)),
      );
      assert.ok(switchButtons.length >= 2, 'Manual switch buttons must render');
      assert.ok(switchButtons.every((b) => !b.props.disabled), 'Switch buttons must be enabled when live');

      const disableButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Disable orchestration|关闭编排/.test(textOf(n)),
      );
      assert.ok(disableButtons.length >= 1, 'Live session must show Disable orchestration button');
      assert.equal(disableButtons[0]!.props.disabled, false);

      // Handoff expandable button starts collapsed
      const expandButton = findAll(
        tree,
        (n) => n.type === 'button' && n.props['aria-expanded'] === false && /Expand|展开/.test(textOf(n)),
      )[0];
      assert.ok(expandButton, 'Handoff card must have aria-expanded toggle');
      assert.equal(text.includes('Full brief payload text'), false, 'Payload hidden until expanded');

      // Timeline filter buttons expose aria-pressed state and update on click
      const filterButtons = findAll(
        tree,
        (n) => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.includes('dmo-seg-btn'),
      );
      assert.equal(filterButtons.length, 3, 'Timeline must render three filter buttons');
      assert.deepEqual(
        filterButtons.map((b) => b.props['aria-pressed']),
        [true, false, false],
        'Initial aria-pressed state should select All',
      );
      const handoffsFilterBtn = filterButtons.find((b) => /Handoffs|交接/.test(textOf(b)));
      assert.ok(handoffsFilterBtn, 'Handoffs filter button should be present');
      handoffsFilterBtn.props.onClick();
      const filteredTree = runtime.rerenderWith(SessionTab, props);
      const filteredButtons = findAll(
        filteredTree,
        (n) => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.includes('dmo-seg-btn'),
      );
      assert.deepEqual(
        filteredButtons.map((b) => b.props['aria-pressed']),
        [false, true, false],
        'Clicking Handoffs must update aria-pressed state',
      );
      // Switch back to All so subsequent expand assertion sees the handoff card again
      filteredButtons[0]!.props.onClick();
      const resetFilterTree = runtime.rerenderWith(SessionTab, props);
      const expandButtonAfterFilter = findAll(
        resetFilterTree,
        (n) => n.type === 'button' && n.props['aria-expanded'] === false && /Expand|展开/.test(textOf(n)),
      )[0];
      assert.ok(expandButtonAfterFilter, 'Handoff card must reappear after switching filter back to All');
      // Click to expand handoff
      expandButtonAfterFilter.props.onClick();
      const expandedTree = runtime.rerenderWith(SessionTab, props);
      const expandedButton = findAll(
        expandedTree,
        (n) => n.type === 'button' && n.props['aria-expanded'] === true && /Collapse|收起/.test(textOf(n)),
      )[0];
      assert.ok(expandedButton, 'Handoff toggle should become aria-expanded=true');
      assert.match(textOf(expandedTree), /Full brief payload text/);
      assert.ok(findAll(expandedTree, (n) => n.type === 'pre').length >= 1);

      // Click a step row accordion to verify expandable step details and Copy button
      const stepHeadBtn = findAll(
        expandedTree,
        (n) => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.includes('dmo-step-head'),
      )[0];
      assert.ok(stepHeadBtn, 'Step row must have clickable accordion header');
      stepHeadBtn.props.onClick();
      const stepExpandedTree = runtime.rerenderWith(SessionTab, props);
      assert.ok(
        findAll(stepExpandedTree, (n) => typeof n.props?.className === 'string' && n.props.className.includes('dmo-step-detail')).length >= 1,
        'Clicking step header must expand step detail panel',
      );
      assert.ok(
        findAll(stepExpandedTree, (n) => n.type === 'button' && /Copy|复制/.test(textOf(n))).length >= 1,
        'Expanded step detail must expose Copy button',
      );

      runtime.unmount();
    }

    // Cold offline session: manual switch buttons disabled
    {
      const { runtime, SessionTab } = setupSessionTest(localeId, async (url: string) => {
        if (url === 'api/model-orchestrator/global') {
          return { status: 200, async json() { return { ok: true, value: makeGlobalPayload() }; } };
        }
        return {
          status: 200,
          async json() {
            return { ok: true, value: makeSessionPayload({ isLive: false }) };
          },
        };
      });

      const props = {
        sessionId: 'sess-cold',
        useSession: (selector: (s: any) => any) => selector({ seq: 1 }),
      };
      runtime.render(SessionTab, props);
      const tree = await runtime.flush(SessionTab, props);
      const switchButtons = findAll(
        tree,
        (n) =>
          n.type === 'button' &&
          /Switch to LEAD|Switch to EXECUTE|切回 LEAD|切入 EXECUTE|切换到 LEAD|切换到 EXECUTE/i.test(textOf(n)),
      );
      assert.ok(switchButtons.length >= 2);
      assert.ok(switchButtons.every((b) => b.props.disabled === true), 'Switch buttons must be disabled when offline');

      const disableButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Disable orchestration|关闭编排/.test(textOf(n)),
      );
      assert.ok(disableButtons.length >= 1);
      assert.ok(disableButtons.every((b) => b.props.disabled === true), 'Toggle must be disabled when offline');

      runtime.unmount();
    }

    // Disabled session: shows OFF + Enable orchestration, phase controls disabled
    {
      const actions: unknown[] = [];
      let enabled = false;
      const { runtime, SessionTab } = setupSessionTest(localeId, async (url: string, init: any) => {
        if (url === 'api/model-orchestrator/action') {
          const body = JSON.parse(init.body);
          actions.push(body);
          enabled = body.enabled;
          return { status: 200, async json() { return { ok: true, value: { enabled } }; } };
        }
        if (url === 'api/model-orchestrator/global') {
          return { status: 200, async json() { return { ok: true, value: makeGlobalPayload() }; } };
        }
        return {
          status: 200,
          async json() {
            return {
              ok: true,
              value: makeSessionPayload({
                currentState: {
                  ...makeSessionPayload().currentState,
                  enabled,
                  phase: 'plan',
                  activeExecutor: null,
                  reviewDue: true,
                  reviewDueReason: 'cadence_cap',
                },
              }),
            };
          },
        };
      });
      const props = {
        sessionId: 'sess-disabled',
        useSession: (selector: (s: any) => any) => selector({ seq: 1 }),
      };
      runtime.render(SessionTab, props);
      const tree = await runtime.flush(SessionTab, props);
      const text = textOf(tree);
      assert.match(text, /OFF|已关闭/);
      assert.match(text, /Enable orchestration|开启编排/);
      const enableButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Enable orchestration|开启编排/.test(textOf(n)),
      );
      assert.ok(enableButtons.length >= 1, 'Disabled session must show Enable orchestration button');
      assert.equal(enableButtons[0]!.props.disabled, false, 'Enable button should be enabled when live');
      const phaseButtons = findAll(
        tree,
        (n) => n.type === 'button' && /Switch to LEAD|Switch to EXECUTE|切回 LEAD|切入 EXECUTE/.test(textOf(n)),
      );
      assert.ok(phaseButtons.length >= 2);
      assert.ok(phaseButtons.every((b) => b.props.disabled === true), 'Phase switch controls must be disabled while orchestration is off');

      // A stale reviewDue flag must not surface a "tools are gated" warning while orchestration is off.
      const reviewDueBanners = findAll(
        tree,
        (n) => typeof n.props?.className === 'string' && n.props.className.includes('dmo-review-due'),
      );
      assert.equal(reviewDueBanners.length, 0, 'reviewDue banner must not render while orchestration is off');
      assert.doesNotMatch(text, /Active model|当前生效模型/, 'Active model readout must be hidden while orchestration is off');

      enableButtons[0]!.props.onClick();
      await runtime.flush(SessionTab, props); // The action schedules a new session fetch.
      const afterEnable = await runtime.flush(SessionTab, props);
      const disable = findAll(afterEnable, (n) =>
        n.type === 'button' && /Disable orchestration|关闭编排/.test(textOf(n)))[0];
      assert.ok(disable);
      disable.props.onClick();
      await runtime.flush(SessionTab, props);
      const afterDisable = await runtime.flush(SessionTab, props);
      assert.match(textOf(afterDisable), /Enable orchestration|开启编排/);
      assert.deepEqual(actions, [
        { type: 'set_enabled', sessionId: props.sessionId, enabled: true },
        { type: 'set_enabled', sessionId: props.sessionId, enabled: false },
      ]);
      runtime.unmount();
    }

    // 404 session_not_found -> friendly new/empty session state, not red error banner
    for (const defaultSessionEnabled of [true, false]) {
      const { runtime, SessionTab } = setupSessionTest(localeId, async (url: string) => {
        if (url === 'api/model-orchestrator/global') {
          const value = makeGlobalPayload({ config: { ...makeGlobalPayload().config, defaultSessionEnabled } });
          return { status: 200, async json() { return { ok: true, value }; } };
        }
        return {
          status: 404,
          async json() {
            return {
              ok: false,
              error: { code: 'session_not_found', message: 'Session "sess-new" not found' },
            };
          },
        };
      });

      const props = {
        sessionId: 'sess-new',
        useSession: (selector: (s: any) => any) => selector({ seq: -1 }),
      };
      runtime.render(SessionTab, props);
      const tree = await runtime.flush(SessionTab, props);
      const text = textOf(tree);
      assert.match(text, /New|Empty|新会话|空会话/);
      if (defaultSessionEnabled) {
        assert.match(text, /LEAD/);
      } else {
        assert.match(text, /OFF|已关闭/);
        assert.doesNotMatch(text, /LEAD/);
      }
      const errorBanners = findAll(
        tree,
        (n) =>
          typeof n.props?.className === 'string' &&
          n.props.className.includes('dmo-banner-error'),
      );
      assert.equal(errorBanners.length, 0, '404 session_not_found must not show an error banner');

      runtime.unmount();
    }
  }
});

test('SessionTab resets stale session state on sessionId switch without duplicate debounced fetch and surfaces refresh errors', async () => {
  const code = readClientCode();

  // 1. SessionTab sessionId switch + no duplicate debounced fetch + loadError shown
  {
    const sessionCalls: string[] = [];
    const runtime = createStatefulReactMock();
    const { plugin, sandbox } = setupVmEnv(code, runtime.react);
    const localeSvc = createLocaleService('en');
    const { ctx, slots } = createMockCtx(localeSvc);
    plugin.apply(ctx);

    sandbox.fetch = async (url: string, init: any) => {
      if (url === 'api/model-orchestrator/global') {
        return { status: 200, async json() { return { ok: true, value: makeGlobalPayload() }; } };
      }
      const body = init?.body ? JSON.parse(init.body) : {};
      sessionCalls.push(body.sessionId);
      if (body.sessionId === 'sess-a') {
        return {
          status: 200,
          async json() {
            return { ok: true, value: makeSessionPayload({ sessionId: 'sess-a' }) };
          },
        };
      }
      return {
        status: 500,
        async json() {
          return { ok: false, error: { code: 'internal_error', message: 'boom-b' } };
        },
      };
    };

    const SessionTab = slots.find((s) => s.name === 'conversation.view')!.component;
    const propsA = {
      sessionId: 'sess-a',
      useSession: (selector: (s: any) => any) => selector({ seq: 5 }),
    };
    runtime.render(SessionTab, propsA);
    const treeA = await runtime.flush(SessionTab, propsA);
    assert.match(textOf(treeA), /EXECUTE:fast/);

    // Switch to sess-b with a different seq (5 -> 99)
    const propsB = {
      sessionId: 'sess-b',
      useSession: (selector: (s: any) => any) => selector({ seq: 99 }),
    };
    runtime.rerenderWith(SessionTab, propsB);
    const treeB = await runtime.flush(SessionTab, propsB);
    const textB = textOf(treeB);
    assert.equal(textB.includes('EXECUTE:fast'), false, 'Stale sess-a data must be cleared on sessionId switch');
    assert.match(textB, /boom-b/, 'sess-b loadError must not be swallowed by stale sessionData');

    // Wait past 120ms debounce window to confirm no spurious second fetch for sess-b
    await new Promise((r) => setTimeout(r, 160));
    const sessBCalls = sessionCalls.filter((id) => id === 'sess-b');
    assert.equal(sessBCalls.length, 1, 'Switching sessionId must not trigger a duplicate debounced fetch');

    runtime.unmount();
  }

  // 2. GlobalPanel surfaces loadError when manual Refresh fails after initial load
  {
    let failNext = false;
    const runtime = createStatefulReactMock();
    const { plugin, sandbox } = setupVmEnv(code, runtime.react);
    const localeSvc = createLocaleService('en');
    const { ctx, slots } = createMockCtx(localeSvc);
    plugin.apply(ctx);

    sandbox.fetch = async () => {
      if (failNext) {
        return {
          status: 500,
          async json() {
            return { ok: false, error: { code: 'internal_error', message: 'refresh-boom' } };
          },
        };
      }
      return { status: 200, async json() { return { ok: true, value: makeGlobalPayload() }; } };
    };

    const GlobalPanel = slots.find((s) => s.name === 'main')!.component;
    runtime.render(GlobalPanel, {});
    const initialTree = await runtime.flush(GlobalPanel, {});
    const refreshBtn = findAll(
      initialTree,
      (n) => n.type === 'button' && /Refresh/.test(textOf(n)),
    )[0];
    assert.ok(refreshBtn, 'Refresh button should be present');

    failNext = true;
    refreshBtn.props.onClick();
    runtime.rerenderWith(GlobalPanel, {});
    const afterRefreshTree = await runtime.flush(GlobalPanel, {});
    assert.match(textOf(afterRefreshTree), /refresh-boom/, 'GlobalPanel must display refresh loadError');

    runtime.unmount();
  }
});

test('SessionTab auto-refreshes live on DSH 0.3.x SessionSnapshot running changes, useTrajectory updates, and ctx.sessions.binding(sessionId).eventSource revisions', async () => {
  const code = readClientCode();
  let callCount = 0;
  let evRevision = 1;
  const evSubs = new Set<() => void>();

  const runtime = createStatefulReactMock();
  const { plugin, sandbox } = setupVmEnv(code, runtime.react);
  const localeSvc = createLocaleService('en');
  const { ctx, slots } = createMockCtx(localeSvc);
  ctx.sessions = {
    binding(sid: string) {
      if (sid !== 'sess-live-dsh') return undefined;
      return {
        eventSource: {
          getSnapshot: () => ({ revision: evRevision }),
          subscribe: (fn: () => void) => {
            evSubs.add(fn);
            return () => evSubs.delete(fn);
          },
        },
      };
    },
  };
  plugin.apply(ctx);

  sandbox.fetch = async (url: string) => {
    if (url === 'api/model-orchestrator/global') {
      return { status: 200, async json() { return { ok: true, value: makeGlobalPayload() }; } };
    }
    callCount += 1;
    return {
      status: 200,
      async json() {
        return { ok: true, value: makeSessionPayload({ sessionId: 'sess-live-dsh' }) };
      },
    };
  };

  let snap: any = { sessionId: 'sess-live-dsh', openState: 'ready', running: true, pendingSubmissions: [] };
  let traj: any = { eventNodes: [{ seq: 1 }], requests: [{}], runningCalls: [{}] };
  const props = {
    sessionId: 'sess-live-dsh',
    useSession: (sel: (s: any) => any) => sel(snap),
    useTrajectory: (sel: (tr: any) => any) => sel(traj),
  };

  const SessionTab = slots.find((s) => s.name === 'conversation.view')!.component;
  runtime.render(SessionTab, props);
  await runtime.flush(SessionTab, props);
  assert.equal(callCount, 1, 'Initial mount fetches session once');

  // DSH SessionSnapshot running flips true -> false (no .seq property)
  snap = { ...snap, running: false };
  runtime.rerenderWith(SessionTab, props);
  await new Promise((r) => setTimeout(r, 160));
  await runtime.flush(SessionTab, props);
  assert.equal(callCount, 2, 'SessionSnapshot running change must trigger debounced re-fetch');

  // eventSource revision increments
  evRevision = 2;
  for (const fn of evSubs) fn();
  runtime.rerenderWith(SessionTab, props);
  await new Promise((r) => setTimeout(r, 160));
  await runtime.flush(SessionTab, props);
  assert.equal(callCount, 3, 'eventSource revision increment must trigger debounced re-fetch');

  runtime.unmount();
  assert.equal(evSubs.size, 0, 'Unmounting SessionTab must unsubscribe from eventSource');
});

test('GlobalPanel header renders defaultSessionEnabled toggle when configured, hides in standby, and posts update_roles', async () => {
  const code = readClientCode();
  const postedActions: any[] = [];
  let defaultSessionEnabled = true;

  // Configured mode: toggle visible in header and sends update_roles patch
  {
    const runtime = createStatefulReactMock();
    const { plugin, sandbox } = setupVmEnv(code, runtime.react);
    const localeSvc = createLocaleService('zh');
    const { ctx, slots } = createMockCtx(localeSvc);
    plugin.apply(ctx);

    sandbox.fetch = async (url: string, init?: any) => {
      if (url === 'api/model-orchestrator/global') {
        const payload = makeGlobalPayload();
        payload.config.defaultSessionEnabled = defaultSessionEnabled;
        return { status: 200, async json() { return { ok: true, value: payload }; } };
      }
      if (url === 'api/model-orchestrator/action') {
        const body = JSON.parse(init.body);
        postedActions.push(body);
        if (typeof body?.patch?.defaultSessionEnabled === 'boolean') {
          defaultSessionEnabled = body.patch.defaultSessionEnabled;
        }
        return { status: 200, async json() { return { ok: true, value: { configured: true, config: { defaultSessionEnabled }, hasOverrides: true } }; } };
      }
      return { status: 404, async json() { return { ok: false }; } };
    };

    const GlobalPanel = slots.find((s) => s.name === 'main')!.component;
    runtime.render(GlobalPanel, {});
    const tree = await runtime.flush(GlobalPanel, {});
    const toggleBtn = findAll(
      tree,
      (n) => n.type === 'button' && n.props?.role === 'switch' && n.props?.['aria-label'] === '新会话默认开启',
    )[0];
    assert.ok(toggleBtn, 'Header defaultSessionEnabled switch should render in configured mode');
    assert.equal(toggleBtn.props['aria-checked'], true);

    toggleBtn.props.onClick();
    await runtime.flush(GlobalPanel, {});
    assert.equal(postedActions.length, 1);
    assert.deepEqual(postedActions[0], {
      type: 'update_roles',
      patch: { defaultSessionEnabled: false },
    });
    runtime.unmount();
  }

  // Standby mode: toggle must not render
  {
    const runtime = createStatefulReactMock();
    const { plugin, sandbox } = setupVmEnv(code, runtime.react);
    const localeSvc = createLocaleService('en');
    const { ctx, slots } = createMockCtx(localeSvc);
    plugin.apply(ctx);

    sandbox.fetch = async () => ({
      status: 200,
      async json() {
        return { ok: true, value: makeGlobalPayload({ configured: false, config: null }) };
      },
    });

    const GlobalPanel = slots.find((s) => s.name === 'main')!.component;
    runtime.render(GlobalPanel, {});
    const tree = await runtime.flush(GlobalPanel, {});
    const toggleBtn = findAll(
      tree,
      (n) => n.type === 'button' && n.props?.role === 'switch' && n.props?.['aria-label'] === 'New sessions default',
    )[0];
    assert.equal(toggleBtn, undefined, 'Header defaultSessionEnabled switch should be hidden in standby mode');
    runtime.unmount();
  }
});
