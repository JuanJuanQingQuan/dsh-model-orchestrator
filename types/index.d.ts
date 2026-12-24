import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';

export interface ModelRoleConfig {
  provider: string;
  model: string;
  reasoningEffort?: string;
  description?: string;
}

export interface PlanExecuteConfig {
  planner: ModelRoleConfig;
  /** Single executor shorthand (mutually exclusive with `executors`). */
  executor?: ModelRoleConfig;
  /** Named executor roles selectable by `exit_plan_mode(plan, executor?)`. */
  executors?: Record<string, ModelRoleConfig>;
  /** Default executor key when `executors` is specified. */
  defaultExecutor?: string;
  /** Optional read-only reviewer role (enables `request_review` tool). */
  reviewer?: ModelRoleConfig | null;
  reviewCadence?: number;
  maxAllowedReviewCadence?: number;
  maxReviewSteps?: number;
  failureHandbackThreshold?: number;
  reviewOnUserMessage?: boolean;
  blockWriteInLead?: boolean;
  writeTools?: readonly string[];
  exitToolName?: string;
  enterToolName?: string;
  reviewToolName?: string;
  /** Slash command name registered on `ctx.commands` (default `'pe'`; `false` disables). */
  commandName?: string | false | null;
  /** JSON file persisting `/pe` runtime overrides (default `$DSH_HOME/plan-execute-overrides.json`; `false` disables). */
  overridesPath?: string | false | null;
  initSessionWithPlanner?: boolean;
  injectGuidance?: boolean;
  tracePath?: string | null;
}

export type PlanExecutePhase = 'plan' | 'execute' | 'review';

export interface PlanExecuteState {
  phase: PlanExecutePhase;
  activeExecutor: string | null;
  execInvocations: number;
  reviewInvocations: number;
  reviewCadence: number;
  reviewDue: boolean;
  reviewDueReason: string | null;
  consecutiveFailures: number;
  switchCount: number;
  lastReason: string | null;
  lastHandoffAt: number | null;
  pendingNotice: string | null;
}

export interface RoleOverridePatch {
  planner?: ModelRoleConfig;
  executors?: Record<string, ModelRoleConfig | null>;
  defaultExecutor?: string;
  reviewer?: ModelRoleConfig | null;
  reviewCadence?: number;
  maxReviewSteps?: number;
  failureHandbackThreshold?: number;
}

export declare const PLAN_EXECUTE_EVENT = 'plan-execute/state';
export declare const DEFAULT_WRITE_TOOLS: readonly string[];

export declare function resolveConfig(raw: PlanExecuteConfig): Readonly<{
  planner: Readonly<ModelRoleConfig>;
  executor: Readonly<ModelRoleConfig>;
  executors: Readonly<Record<string, Readonly<ModelRoleConfig>>>;
  defaultExecutor: string;
  reviewer: Readonly<ModelRoleConfig> | null;
  reviewCadence: number;
  maxAllowedReviewCadence: number;
  maxReviewSteps: number;
  failureHandbackThreshold: number;
  reviewOnUserMessage: boolean;
  writeTools: readonly string[];
  exitToolName: string;
  enterToolName: string;
  reviewToolName: string;
  commandName: string | null;
  overridesPath: string | null | undefined;
  initSessionWithPlanner: boolean;
  injectGuidance: boolean;
  tracePath: string | null;
}>;

export declare class PlanExecuteController {
  static inject: string[];
  constructor(ctx: Context, rawConfig: PlanExecuteConfig);
  getConfig(): ReturnType<typeof resolveConfig>;
  getState(sessionId: string): PlanExecuteState;
  updateRoles(patch: RoleOverridePatch, options?: { agent?: Agent | null; persist?: boolean }): Promise<ReturnType<typeof resolveConfig>>;
  resetRoles(options?: { agent?: Agent | null; persist?: boolean }): Promise<ReturnType<typeof resolveConfig>>;
  switchSessionPhase(agent: Agent, targetPhase: 'plan' | 'execute', executorArg?: string): Readonly<ModelRoleConfig>;
}

export default PlanExecuteController;
