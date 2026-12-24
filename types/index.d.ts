import type { Context } from '@deepseek-ai/cordis';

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
  reviewer?: ModelRoleConfig;
  reviewCadence?: number;
  maxAllowedReviewCadence?: number;
  maxReviewSteps?: number;
  failureHandbackThreshold?: number;
  reviewOnUserMessage?: boolean;
  writeTools?: readonly string[];
  exitToolName?: string;
  enterToolName?: string;
  reviewToolName?: string;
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
  initSessionWithPlanner: boolean;
  injectGuidance: boolean;
  tracePath: string | null;
}>;

export declare class PlanExecuteController {
  static inject: string[];
  constructor(ctx: Context, rawConfig: PlanExecuteConfig);
  getState(sessionId: string): PlanExecuteState;
}

export default PlanExecuteController;
