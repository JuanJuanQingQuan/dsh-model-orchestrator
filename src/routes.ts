import { readSessionEvents, withSessionSwitches } from './session-switch.js';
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
  setSessionEnabled(agent: AgentLike, enabled: boolean): ModelOrchestratorState;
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
      : null;
  } catch {
    return null;
  }
}

function isSessionNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; name?: unknown };
  return (
    e.code === 'SESSION_QUERY_SESSION_NOT_FOUND' ||
    e.code === 'ENOENT' ||
    e.name === 'SessionNotFoundError'
  );
}

function getOptionalService<K extends keyof ContextLike>(
  ctx: ContextLike,
  key: K,
): ContextLike[K] | undefined {
  if (typeof ctx.get === 'function') {
    try {
      const svc = ctx.get(key) as ContextLike[K] | undefined;
      if (svc !== undefined) return svc;
    } catch {
      // fall through to direct property access for non-Cordis test stubs
    }
  }
  try {
    return ctx[key];
  } catch {
    return undefined;
  }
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

    const disposers: Array<() => void | Promise<void>> = [];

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
            const sessionsSvc = getOptionalService(ctx, 'sessions');
            const sessionQuerySvc = getOptionalService(ctx, 'sessionQuery');
            const liveSession = liveAgent?.session ?? sessionsSvc?.get?.(sessionId) ?? null;
            let events: readonly unknown[] | null = null;
            let isLive = false;

            if (liveSession) {
              isLive = Boolean(liveAgent);
              events = readSessionEvents(liveSession);
            } else if (typeof sessionQuerySvc?.observeSession === 'function') {
              let obs: { events?: readonly unknown[]; [Symbol.dispose]?: () => void } | null | undefined;
              try {
                obs = await sessionQuerySvc.observeSession(sessionId, { projectionMode: 'none' });
              } catch (err) {
                if (!isSessionNotFoundError(err)) throw err;
                obs = null;
              }
              if (obs != null) {
                try {
                  events = Array.isArray(obs.events) ? obs.events : [];
                } finally {
                  if (typeof obs[Symbol.dispose] === 'function') {
                    obs[Symbol.dispose]!();
                  }
                }
              }
            }

            if (events === null) {
              return jsonErr('session_not_found', `Session "${sessionId}" not found`, 404);
            }

            const liveState = isLive ? controller.getState(sessionId) : null;
            const folded = foldSessionOrchestration(withSessionSwitches(ctx, sessionId, events), controller.config, liveState);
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

            if (type === 'set_enabled') {
              if (!controller.isConfigured) {
                return jsonErr('not_configured', 'Model Orchestrator is not configured yet', 400);
              }
              if (!sessionId || !agent) {
                return jsonErr('session_offline', 'Active live session agent is required to toggle orchestration', 409);
              }
              if (typeof body.enabled !== 'boolean') {
                return jsonErr('bad_request', 'enabled must be a boolean', 400);
              }
              const nextState = controller.setSessionEnabled(agent, body.enabled);
              return jsonOk({
                sessionId,
                enabled: nextState.enabled,
                phase: nextState.phase,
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

    return async () => {
      await Promise.all(disposers.map((dispose) => dispose()));
    };
  });
}
