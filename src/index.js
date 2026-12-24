import { Service } from '@deepseek-ai/cordis';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { ToolArgsError, ToolContextUnavailableError, defineTool } from '@deepseek-ai/dsh-tools';
import {
  DEFAULT_WRITE_TOOLS,
  applyConfigOverrides,
  formatRole,
  resolveConfig,
  resolveRole,
  roleToSelection,
} from './config.js';
import {
  formatStatusReport,
  handleSlashCommand,
  loadOverridesFile,
  parseRoleSpec,
  removeOverridesFile,
  saveOverridesFile,
} from './commands.js';
import {
  PLAN_EXECUTE_EVENT,
  consumePendingNotice,
  createInitialState,
  enterPlanMode,
  evaluateToolGate,
  exitPlanMode,
  latchReviewDue,
  onAssistantStepCompleted,
  onToolOutcome,
  replayStateFromEvents,
  requestReview,
  resolveExecutorName,
  toEventPayload,
} from './state.js';
import { appendTrace, extractUsage } from './trace.js';

export {
  DEFAULT_WRITE_TOOLS,
  resolveConfig,
  resolveRole,
  applyConfigOverrides,
  roleToSelection,
  formatRole,
} from './config.js';
export {
  parseRoleSpec,
  formatStatusReport,
  handleSlashCommand,
  loadOverridesFile,
  saveOverridesFile,
  removeOverridesFile,
} from './commands.js';
export {
  PLAN_EXECUTE_EVENT,
  createInitialState,
  exitPlanMode,
  requestReview,
  enterPlanMode,
  latchReviewDue,
  onAssistantStepCompleted,
  onToolOutcome,
  evaluateToolGate,
  consumePendingNotice,
  replayStateFromEvents,
} from './state.js';
export { appendTrace, extractUsage } from './trace.js';

function makeNoticeMessage(text) {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: {
      kind: 'model-orchestrator',
      form: 'notice',
      summary: text.slice(0, 120),
    },
  });
}

/**
 * Extract the frozen AssistantMessage from a `session/event` payload.
 * DSH 0.3.x nests it under `event.data.message`; `event.message` is retained as a fallback for mocks.
 */
function getEventMessage(event) {
  return event?.data?.message ?? event?.message ?? null;
}

/**
 * Inspect whether an assistant turn already called a handoff tool.
 * Because `assistant/message` fires before its tool calls execute, skipping step-cap
 * increments here prevents a race where `step_cap` flips the phase before the tool runs.
 */
function inspectHandoffCalls(event, config) {
  const msg = getEventMessage(event);
  const content = msg?.content ?? event?.content;
  if (!Array.isArray(content)) {
    return { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false };
  }
  let calledEnterPlan = false;
  let calledExitPlan = false;
  let calledRequestReview = false;
  for (const block of content) {
    if (!block || block.type !== 'tool-call') continue;
    if (block.name === config.enterToolName) calledEnterPlan = true;
    if (block.name === config.exitToolName) calledExitPlan = true;
    if (config.reviewer && block.name === config.reviewToolName) calledRequestReview = true;
  }
  return { calledEnterPlan, calledExitPlan, calledRequestReview };
}

function isUserInterruptMessage(msg) {
  const kind = msg?.source?.kind;
  return kind === 'user' || kind === undefined;
}

function describeExecutors(config) {
  const entries = Object.entries(config.executors);
  if (entries.length === 1) {
    return formatRole(entries[0][1]);
  }
  return entries
    .map(([name, role]) => {
      const def = name === config.defaultExecutor ? ', default' : '';
      const note = role.description ? ` — ${role.description}` : '';
      return `${name}: ${formatRole(role)}${def}${note}`;
    })
    .join('; ');
}

function renderPolicyText(state, config) {
  const plannerDesc = formatRole(config.planner);

  if (state.phase === 'plan') {
    const execDesc = describeExecutors(config);
    const execHint = Object.keys(config.executors).length > 1
      ? ` (pass \`executor\` from [${Object.keys(config.executors).join(', ')}], default "${config.defaultExecutor}")`
      : '';
    const writeRule = config.blockWriteInLead !== false
      ? `Direct file-write tools are gated in LEAD phase — write core code snippets/pseudocode directly inside \`${config.exitToolName}\` instead of applying edits yourself.`
      : 'Use direct edits sparingly when a tiny change is cheaper than handing off.';
    const lines = [
      `LEAD phase active (${plannerDesc}).`,
      `Split steps by intelligence demand, NOT "plan vs code" and NOT just IO volume: keep steps requiring high-intelligence decisions here (root-cause analysis, trade-offs, contracts, core code snippets/pseudocode, review/correction); once the path is clear, offload routine execution steps that no longer require frontier reasoning (e.g., applying edits, running builds/tests, broad reads, log checks) to [${execDesc}].`,
      writeRule,
      `Call \`${config.exitToolName}\`${execHint} with your brief (including concrete code snippets/pseudocode) once ready (default review_cadence=${config.reviewCadence}).`,
    ];
    if (config.reviewer) {
      lines.push(
        `For focused independent read-only review (contracts, compatibility, logic, concurrency, security), call \`${config.reviewToolName}\` (${formatRole(config.reviewer)}).`,
      );
    }
    return lines.join(' ');
  }

  if (state.phase === 'review') {
    const reviewerDesc = config.reviewer ? formatRole(config.reviewer) : plannerDesc;
    const stepInfo = config.maxReviewSteps > 0
      ? `${state.reviewInvocations}/${config.maxReviewSteps} invocations`
      : `${state.reviewInvocations} invocations`;
    const base = [
      `REVIEW phase active (reviewer: ${reviewerDesc}, ${stepInfo}, read-only).`,
      'Editing tools are gated. Inspect only targeted files/diffs and run read-only verification; report only evidence-backed P0–P2 defects with exact file:line.',
      `Call \`${config.enterToolName}\` with your findings to return control to the lead model.`,
    ];
    if (state.reviewDue) {
      base.push(
        `[plan review due] Checkpoint is latched (${state.reviewDueReason ?? 'review_due'}): all tools except \`${config.enterToolName}\` are refused. Call \`${config.enterToolName}\` now.`,
      );
    }
    return base.join(' ');
  }

  const activeName = state.activeExecutor ?? config.defaultExecutor;
  const activeRole = config.executors[activeName] ?? config.executor;
  const cadenceInfo = state.reviewCadence > 0
    ? `${state.execInvocations}/${state.reviewCadence} invocations`
    : `${state.execInvocations} invocations (periodic review off)`;

  const base = [
    `EXECUTE phase active (executor "${activeName}": ${formatRole(activeRole)}, ${cadenceInfo}).`,
    `Carry out the routine execution steps defined in the brief and verify as specified.`,
    `Call \`${config.enterToolName}\` with a concise status report if a verification fails twice, assumptions break, work needs high-intelligence decisions beyond the brief, or \`[plan review due]\` is requested.`,
  ];
  if (state.reviewDue) {
    base.push(
      `[plan review due] Checkpoint is latched (${state.reviewDueReason ?? 'review_due'}): all tools except \`${config.enterToolName}\` are refused. Call \`${config.enterToolName}\` now.`,
    );
  }
  return base.join(' ');
}

/**
 * Cordis host service wiring the pure Model Orchestrator state machine into DSH 0.3.x:
 * - `ctx.tools.register` for static handoff tools (`delegate_execution`, `return_to_lead`, optional `request_review`);
 * - `ctx.tools.guard` for hard read-only and `reviewDue` enforcement;
 * - `ctx.systemPrompt.section` for compact per-phase role guidance;
 * - `ctx.commands.register` (optional) for zero-token `/orch` runtime model switching;
 * - `agent/*`, `tools/result`, and `session/event` listeners for lifecycle, failure tracking, and `PlanHandback`.
 */
export class ModelOrchestratorController extends Service {
  static inject = ['tools', 'systemPrompt', 'agents'];

  constructor(ctx, rawConfig) {
    super(ctx, 'modelOrchestrator');
    this.baseConfig = resolveConfig(rawConfig);
    this.overridesFilePath = this.baseConfig.overridesPath === undefined
      ? (typeof ctx.dshHomePath === 'function' ? ctx.dshHomePath('orchestrator-overrides.json') : null)
      : this.baseConfig.overridesPath;
    this.overrides = loadOverridesFile(this.overridesFilePath, ctx.logger) ?? {};
    this.config = applyConfigOverrides(this.baseConfig, this.overrides);
    this.writeToolSet = new Set(this.config.writeTools);
    /** @type {Map<string, ReturnType<typeof createInitialState>>} */
    this.states = new Map();
    this.appendWarned = false;
    this.reviewToolDispose = null;
  }

  getConfig() {
    return this.config;
  }

  getState(sessionId) {
    let state = this.states.get(sessionId);
    if (!state) {
      state = createInitialState(this.config);
      this.states.set(sessionId, state);
    }
    return state;
  }

  setState(session, nextState, persist = true) {
    this.states.set(session.id, nextState);
    if (persist && typeof session.append === 'function') {
      try {
        session.append(PLAN_EXECUTE_EVENT, toEventPayload(nextState));
      } catch (err) {
        if (!this.appendWarned) {
          this.appendWarned = true;
          this.ctx.logger?.warn?.(
            'dsh-model-orchestrator: session.append(%s) unsupported; continuing with in-memory state: %s',
            PLAN_EXECUTE_EVENT,
            err?.message ?? err,
          );
        }
      }
    }
  }

  roleForState(state) {
    if (state.phase === 'execute') {
      const name = state.activeExecutor ?? this.config.defaultExecutor;
      return this.config.executors[name] ?? this.config.executor;
    }
    if (state.phase === 'review' && this.config.reviewer) {
      return this.config.reviewer;
    }
    return this.config.planner;
  }

  syncReviewToolRegistration() {
    if (this.config.reviewer && !this.reviewToolDispose) {
      const self = this;
      this.reviewToolDispose = this.ctx.tools.register(
        defineTool({
          name: this.config.reviewToolName,
          host: 'independent',
          description:
            'Switch this shared-trajectory session to the read-only REVIEWER model starting next step for targeted contract, compatibility, logic, concurrency, or security review.',
          parameters: {
            scope: {
              type: 'string',
              required: true,
              description: 'Exact file paths/diffs and verification focus for the reviewer.',
            },
            summary: {
              type: 'string',
              description: 'Optional concise context on changes made and suspected risks.',
            },
          },
          output: {
            schema: {
              type: 'object',
              additionalProperties: false,
              properties: {
                phase: { type: 'string', required: true },
                target: { type: 'string', required: true },
                maxReviewSteps: { type: 'integer', required: true },
                switchCount: { type: 'integer', required: true },
              },
            },
            render: (args, value) => [
              {
                type: 'text',
                text: [
                  `[review mode] The next step runs on the read-only reviewer model (${value.target}, maxReviewSteps=${value.maxReviewSteps}).`,
                  `Editing tools are refused. Report only evidence-backed P0-P2 defects with exact file:line, then call \`${self.config.enterToolName}\`.`,
                  `<review_scope>\n${args.scope}\n</review_scope>`,
                ].join('\n'),
              },
            ],
          },
          execute: async (args, exec) => {
            const agent = exec.agent;
            if (!agent) {
              throw new ToolContextUnavailableError(`${self.config.reviewToolName} requires a calling agent`);
            }
            const current = self.getState(agent.session.id);
            const result = requestReview(
              current,
              { scope: args?.scope, summary: args?.summary },
              self.config,
            );
            if (!result.ok) {
              throw new ToolArgsError([result.error]);
            }
            self.setState(agent.session, result.state);
            agent.model.select(roleToSelection(result.targetRole));
            self.writeTrace(agent.session.id, self.config.reviewToolName, result.state, {
              target: formatRole(result.targetRole),
            });
            return {
              phase: result.state.phase,
              target: formatRole(result.targetRole),
              maxReviewSteps: self.config.maxReviewSteps,
              switchCount: result.state.switchCount,
            };
          },
        }),
      );
    } else if (!this.config.reviewer && this.reviewToolDispose) {
      this.reviewToolDispose();
      this.reviewToolDispose = null;
    }
  }

  /**
   * Programmatically update planner / executors / defaultExecutor / reviewer / reviewCadence at runtime.
   * Validates before committing, persists to `overridesFilePath` (unless `persist: false`),
   * and updates the active agent's selected model if its current phase uses the modified role.
   */
  async updateRoles(patch, { agent = null, persist = true } = {}) {
    const mergedOverrides = {
      ...this.overrides,
      ...patch,
      ...(patch.executors
        ? { executors: { ...(this.overrides.executors ?? {}), ...patch.executors } }
        : {}),
    };
    const nextConfig = applyConfigOverrides(this.baseConfig, mergedOverrides);
    this.overrides = mergedOverrides;
    this.config = nextConfig;
    this.writeToolSet = new Set(this.config.writeTools);
    this.syncReviewToolRegistration();

    if (persist && this.overridesFilePath) {
      saveOverridesFile(this.overridesFilePath, this.overrides);
    }

    if (agent?.session?.id) {
      let st = this.getState(agent.session.id);
      if (patch.reviewCadence !== undefined) {
        st = { ...st, reviewCadence: nextConfig.reviewCadence };
      }
      // If reviewer was disabled while session was in review, fall back to plan
      if (st.phase === 'review' && !nextConfig.reviewer) {
        st = { ...st, phase: 'plan', reviewInvocations: 0, reviewDue: false, reviewDueReason: null };
      }
      this.setState(agent.session, st, false);
      agent.model.select(roleToSelection(this.roleForState(st)));
      this.writeTrace(agent.session.id, 'roles_updated', st, {
        target: formatRole(this.roleForState(st)),
      });
    }
    return this.config;
  }

  /**
   * Clear all runtime overrides and restore initial YAML config.
   */
  async resetRoles({ agent = null, persist = true } = {}) {
    this.overrides = {};
    this.config = this.baseConfig;
    this.writeToolSet = new Set(this.config.writeTools);
    this.syncReviewToolRegistration();
    if (persist && this.overridesFilePath) {
      removeOverridesFile(this.overridesFilePath);
    }
    if (agent?.session?.id) {
      const st = this.getState(agent.session.id);
      let safeState = st.phase === 'review' && !this.config.reviewer
        ? { ...st, phase: 'plan', reviewInvocations: 0, reviewDue: false, reviewDueReason: null }
        : { ...st, reviewCadence: this.config.reviewCadence };
      // Clear runtime-only executor names that disappeared after resetting to base YAML config.
      if (
        safeState.activeExecutor &&
        !Object.hasOwn(this.config.executors, safeState.activeExecutor)
      ) {
        safeState = {
          ...safeState,
          activeExecutor: safeState.phase === 'execute' ? this.config.defaultExecutor : null,
        };
      }
      this.setState(agent.session, safeState, false);
      agent.model.select(roleToSelection(this.roleForState(safeState)));
    }
    return this.config;
  }

  /**
   * Manually switch an active session's phase via `/orch phase <plan|execute> [executor]`.
   */
  switchSessionPhase(agent, targetPhase, executorArg) {
    const current = this.getState(agent.session.id);
    if (targetPhase === 'plan') {
      const next = {
        ...current,
        phase: 'plan',
        activeExecutor: null,
        execInvocations: 0,
        reviewInvocations: 0,
        reviewDue: false,
        reviewDueReason: null,
        consecutiveFailures: 0,
        switchCount: current.switchCount + (current.phase === 'plan' ? 0 : 1),
        lastReason: 'manual_command',
      };
      this.setState(agent.session, next);
      agent.model.select(roleToSelection(this.config.planner));
      this.writeTrace(agent.session.id, 'manual_phase_switch', next, {
        target: formatRole(this.config.planner),
      });
      return this.config.planner;
    }

    const execName = resolveExecutorName(executorArg, this.config);
    const role = this.config.executors[execName];
    const next = {
      ...current,
      phase: 'execute',
      activeExecutor: execName,
      execInvocations: 0,
      reviewInvocations: 0,
      reviewCadence: this.config.reviewCadence,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: current.switchCount + (current.phase === 'execute' && current.activeExecutor === execName ? 0 : 1),
      lastReason: 'manual_command',
    };
    this.setState(agent.session, next);
    agent.model.select(roleToSelection(role));
    this.writeTrace(agent.session.id, 'manual_phase_switch', next, {
      executor: execName,
      target: formatRole(role),
    });
    return role;
  }

  initAgent(agent) {
    const session = agent.session;
    const events = Array.isArray(session.events) ? session.events : null;
    const hasHistory = Array.isArray(events) && events.some((e) => e?.type === PLAN_EXECUTE_EVENT);
    const replayed = hasHistory
      ? replayStateFromEvents(events, this.config)
      : createInitialState(this.config);
    this.states.set(session.id, replayed);

    if (!hasHistory && this.config.initSessionWithPlanner) {
      agent.model.select(roleToSelection(this.config.planner));
    }
    this.writeTrace(session.id, 'session_init', replayed, {
      replayed: hasHistory,
      target: formatRole(this.roleForState(replayed)),
    });
  }

  writeTrace(sessionId, eventName, state, extra = {}) {
    if (!this.config.tracePath) return;
    appendTrace(this.config.tracePath, {
      sessionId,
      event: eventName,
      phase: state.phase,
      activeExecutor: state.activeExecutor,
      execInvocations: state.execInvocations,
      reviewInvocations: state.reviewInvocations,
      reviewCadence: state.reviewCadence,
      reviewDue: state.reviewDue,
      reviewDueReason: state.reviewDueReason,
      consecutiveFailures: state.consecutiveFailures,
      switchCount: state.switchCount,
      reason: state.lastReason,
      ...extra,
    });
  }

  registerGate() {
    const self = this;
    const guard = (execution) => {
      const sessionId = execution?.agent?.session?.id;
      if (!sessionId) return undefined;
      const state = self.getState(sessionId);
      const denial = evaluateToolGate(state, execution.name, self.config, self.writeToolSet);
      if (denial) {
        self.writeTrace(sessionId, 'plan_mode_gate_denied', state, {
          toolName: execution.name,
        });
        const code = state.phase !== 'plan' && state.reviewDue
          ? 'PLAN_REVIEW_DUE'
          : state.phase === 'review'
            ? 'REVIEW_MODE_READ_ONLY'
            : 'PLAN_MODE_READ_ONLY';
        return {
          reason: denial,
          info: { name: 'PlanModeGateError', code },
        };
      }
      return undefined;
    };

    if (typeof this.ctx.tools.guard === 'function') {
      this.ctx.tools.guard(guard);
    }
  }

  registerTools() {
    const self = this;
    // Keep parameter schema static (`type: 'string'` without a fixed enum) so runtime `/orch executor`
    // additions never invalidate prompt-cache tool schemas.
    const exitParameters = {
      brief: {
        type: 'string',
        required: true,
        description: 'Execution brief containing concrete core code snippets/pseudocode, exact target files, contracts, verification commands, and stop conditions (NOT just a high-level prose outline).',
      },
      executor: {
        type: 'string',
        description: 'Optional named executor role to run this delegated work (omit to use defaultExecutor; available names are listed in the system policy).',
      },
      review_cadence: {
        type: 'integer',
        description: `Optional positive step cadence before forced review checkpoint (1..${this.config.maxAllowedReviewCadence}, default ${this.config.reviewCadence}). Omit unless adjusting budget for task size.`,
      },
    };

    this.ctx.tools.register(
      defineTool({
        name: this.config.exitToolName,
        host: 'independent',
        description:
          'Hand off routine execution steps that no longer require frontier reasoning (e.g., applying edits, running builds/tests, broad reads, log checks) to an EXECUTOR model starting next step. Include core code snippets/pseudocode, contracts, verification commands, and stop conditions directly in `brief`. Refused if already in execute phase.',
        parameters: exitParameters,
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              phase: { type: 'string', required: true },
              executor: { type: 'string', required: true },
              target: { type: 'string', required: true },
              reviewCadence: { type: 'integer', required: true },
              switchCount: { type: 'integer', required: true },
            },
          },
          render: (args, value) => {
            const cadenceText = value.reviewCadence > 0
              ? `review_cadence=${value.reviewCadence}`
              : 'periodic review disabled';
            return [
              {
                type: 'text',
                text: [
                  `Switched to EXECUTE on "${value.executor}" (${value.target}, ${cadenceText}).`,
                  `Carry out the delegated brief below in order, verify as specified, and call \`${self.config.enterToolName}\` if a verification fails twice, assumptions break, work goes outside scope, or \`[plan review due]\` is requested.`,
                  `<brief>\n${args.brief}\n</brief>`,
                ].join('\n'),
              },
            ];
          },
        },
        execute: async (args, exec) => {
          const agent = exec.agent;
          if (!agent) {
            throw new ToolContextUnavailableError(`${self.config.exitToolName} requires a calling agent`);
          }
          const current = self.getState(agent.session.id);
          let result;
          try {
            result = exitPlanMode(
              current,
              {
                plan: args?.brief,
                executor: args?.executor,
                reviewCadence: args?.review_cadence,
              },
              self.config,
            );
          } catch (err) {
            throw new ToolArgsError([err?.message ?? String(err)]);
          }
          if (!result.ok) {
            throw new ToolArgsError([result.error]);
          }
          self.setState(agent.session, result.state);
          agent.model.select(roleToSelection(result.targetRole));
          self.writeTrace(agent.session.id, self.config.exitToolName, result.state, {
            executor: result.executorName,
            target: formatRole(result.targetRole),
          });
          return {
            phase: result.state.phase,
            executor: result.executorName,
            target: formatRole(result.targetRole),
            reviewCadence: result.state.reviewCadence,
            switchCount: result.state.switchCount,
          };
        },
      }),
    );

    this.syncReviewToolRegistration();

    this.ctx.tools.register(
      defineTool({
        name: this.config.enterToolName,
        host: 'independent',
        description:
          'Return control from EXECUTE or REVIEW phase back to the LEAD model starting next step. Provide a factual status report or evidence-backed review findings.',
        parameters: {
          report: {
            type: 'string',
            required: true,
            description: 'Structured status report (completed work, verification outputs, repeated failures, open decisions) or review findings.',
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              phase: { type: 'string', required: true },
              target: { type: 'string', required: true },
              switchCount: { type: 'integer', required: true },
            },
          },
          render: (args, value) => [
            {
              type: 'text',
              text: [
                `[lead review] Switched back to LEAD (${value.target}). Report received:`,
                `<report>\n${args.report}\n</report>`,
              ].join('\n'),
            },
          ],
        },
        execute: async (args, exec) => {
          const agent = exec.agent;
          if (!agent) {
            throw new ToolContextUnavailableError(`${self.config.enterToolName} requires a calling agent`);
          }
          const current = self.getState(agent.session.id);
          const result = enterPlanMode(current, { reason: args?.report }, self.config);
          if (!result.ok) {
            throw new ToolArgsError([result.error]);
          }
          self.setState(agent.session, result.state);
          agent.model.select(roleToSelection(result.targetRole));
          self.writeTrace(agent.session.id, self.config.enterToolName, result.state, {
            target: formatRole(result.targetRole),
          });
          return {
            phase: result.state.phase,
            target: formatRole(result.targetRole),
            switchCount: result.state.switchCount,
          };
        },
      }),
    );
  }

  registerSlashCommand() {
    if (!this.config.commandName) return;
    const self = this;
    const cmdName = this.config.commandName;
    if (typeof this.ctx.inject === 'function') {
      this.ctx.inject(['commands'], (cmdCtx) => {
        cmdCtx.commands.register({
          name: cmdName,
          description: 'Inspect or hot-switch Model Orchestrator lead/executor/reviewer models and step cadence',
          input: {
            hint: '[status | models | planner <p>/<m> [effort] | executor [name] <p>/<m> [effort] | default <name> | reviewer <p>/<m>|off | cadence <n> | phase <lead|execute> | reset]',
          },
          handler: (invocation) => handleSlashCommand(self, invocation),
        });
      });
    }
  }

  async [Service.init]() {
    const ctx = this.ctx;

    if (this.config.injectGuidance) {
      const order = typeof ctx.systemPrompt.getSectionOrder === 'function'
        ? ctx.systemPrompt.getSectionOrder('PLAN_POLICY') + 2
        : 202;
      ctx.systemPrompt.section({
        name: 'model-orchestrator:policy',
        retirement: 'Model Orchestrator orchestration is no longer active.',
        order,
        text: (context) => {
          if (!context?.agent) return '';
          return renderPolicyText(this.getState(context.agent.session.id), this.config);
        },
      });
    }

    this.registerTools();
    this.registerGate();
    this.registerSlashCommand();

    ctx.on('agent/created', ({ agent }) => {
      this.initAgent(agent);
    });

    ctx.on('agent/disposed', ({ agent }) => {
      this.states.delete(agent.session.id);
    });

    ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
      const decision = await next();
      if (decision.kind === 'reject' || signal?.aborted) return decision;

      let current = this.getState(agent.session.id);
      if (
        this.config.reviewOnUserMessage &&
        current.phase === 'execute' &&
        !current.reviewDue &&
        Array.isArray(messages) &&
        messages.some(isUserInterruptMessage)
      ) {
        const notice =
          `[plan review due] New user input arrived during execute phase. ` +
          `All tools except \`${this.config.enterToolName}\` are now refused. ` +
          `Call \`${this.config.enterToolName}\` with current progress so the planner can evaluate the updated request.`;
        const latched = latchReviewDue(current, 'user_message', notice);
        current = latched.state;
        this.setState(agent.session, current);
        this.writeTrace(agent.session.id, 'review_due_latched', current, {
          trigger: 'user_message',
        });
      }

      const { notice, state: nextState } = consumePendingNotice(current);
      if (!notice) return decision;
      this.states.set(agent.session.id, nextState);
      return {
        ...decision,
        messages: [...decision.messages, makeNoticeMessage(notice)],
      };
    });

    ctx.on('tools/result', (exec, result) => {
      const sessionId = exec?.agent?.session?.id;
      if (!sessionId) return;
      const current = this.getState(sessionId);
      const isError = Boolean(result?.isError || result?.error || result?.ok === false || result?.kind === 'error');
      const errCode = result?.error?.code ?? result?.info?.code;
      const isGateDenial =
        errCode === 'PLAN_MODE_READ_ONLY' ||
        errCode === 'REVIEW_MODE_READ_ONLY' ||
        errCode === 'PLAN_REVIEW_DUE';
      const outcome = onToolOutcome(
        current,
        { toolName: exec.name, isError, isGateDenial },
        this.config,
      );
      if (outcome.state !== current) {
        this.setState(exec.agent.session, outcome.state, outcome.latched);
        if (outcome.latched) {
          this.writeTrace(sessionId, 'review_due_latched', outcome.state, {
            trigger: 'consecutive_failures',
            toolName: exec.name,
          });
        }
      }
    });

    ctx.on('session/event', (session, event) => {
      if (!event || event.type !== 'assistant/message') return;
      const current = this.getState(session.id);
      const msg = getEventMessage(event);
      const usage = extractUsage(event?.data ?? event);
      const sourceModel = msg?.source?.model ?? null;
      const sourceProvider = msg?.source?.provider ?? null;
      const calls = inspectHandoffCalls(event, this.config);

      const stepOutcome = onAssistantStepCompleted(current, calls, this.config);
      if (stepOutcome.action === 'plan_handback') {
        const agent = ctx.agents?.get?.(session.id);
        this.setState(session, stepOutcome.state);
        if (agent) {
          agent.model.select(roleToSelection(stepOutcome.targetRole));
        }
        this.writeTrace(session.id, 'plan_handback', stepOutcome.state, {
          sourceProvider,
          sourceModel,
          target: formatRole(stepOutcome.targetRole),
          usage,
        });
      } else if (stepOutcome.action === 'latch_review_due') {
        this.setState(session, stepOutcome.state);
        this.writeTrace(session.id, 'review_due_latched', stepOutcome.state, {
          trigger: current.phase === 'review' ? 'review_step_cap' : 'cadence_cap',
          sourceProvider,
          sourceModel,
          usage,
        });
      } else {
        this.states.set(session.id, stepOutcome.state);
        this.writeTrace(session.id, 'step_completed', stepOutcome.state, {
          sourceProvider,
          sourceModel,
          calledEnterPlan: calls.calledEnterPlan,
          calledExitPlan: calls.calledExitPlan,
          calledRequestReview: calls.calledRequestReview,
          usage,
        });
      }
    });
  }
}

export default ModelOrchestratorController;
