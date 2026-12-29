// Minimal ambient declarations for DSH 0.3.x peer packages so this plugin
// builds and typechecks cleanly without vendoring the DSH monorepo.

declare module '@deepseek-ai/cordis' {
  export interface LoggerLike {
    warn?: (...args: unknown[]) => void;
    info?: (...args: unknown[]) => void;
    error?: (...args: unknown[]) => void;
  }

  export interface ContextLike {
    dshHomePath?: (name: string) => string;
    logger?: LoggerLike;
    llm?: {
      listProviders?: () => Array<{ id?: string; provider?: string } | string>;
      listModels?: (providerId: string) => Promise<
        Array<
          | {
              id?: string;
              model?: string;
              name?: string;
              reasoningEfforts?: Record<string, unknown> | readonly string[];
              reasoning?: { efforts?: readonly string[] } | boolean;
            }
          | string
        >
      >;
      isModelInCatalog?: (providerId: string, modelId: string) => Promise<boolean>;
    };
    get?: (name: string) => unknown;
    tools: {
      register: (tool: unknown) => () => void;
      guard?: (fn: (execution: { name: string; agent?: { session?: { id?: string } } }) => unknown) => void;
    };
    systemPrompt: {
      getSectionOrder?: (key: string) => number;
      section: (spec: {
        name: string;
        retirement: string;
        order: number;
        text: (context: { agent?: unknown } | null | undefined) => string;
      }) => void;
    };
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
        }) => () => void | Promise<void>;
      };
    };
    inject?: (deps: string[], callback: (subCtx: any) => unknown) => void;
    on: (event: string, listener: (...args: any[]) => unknown) => void;
  }

  export class Service {
    static readonly init: unique symbol;
    protected ctx: ContextLike;
    constructor(ctx: ContextLike, name: string);
  }
}

declare module '@deepseek-ai/dsh-llm' {
  export interface UserMessageInput {
    content: Array<{ type: 'text'; text: string }>;
    source: {
      kind: string;
      form: string;
      summary: string;
    };
  }
  export function createUserMessage(input: UserMessageInput): unknown;
}

declare module '@deepseek-ai/dsh-tools' {
  export class ToolArgsError extends Error {
    constructor(errors: string[]);
  }
  export class ToolContextUnavailableError extends Error {
    constructor(message: string);
  }
  export function defineTool<TArgs extends Record<string, any>, TOut>(spec: {
    name: string;
    host: string;
    description: string;
    parameters: Record<string, unknown>;
    output: {
      schema: Record<string, unknown>;
      render: (args: TArgs, value: TOut) => Array<{ type: 'text'; text: string }>;
    };
    execute: (
      args: TArgs,
      exec: {
        agent?: {
          session: { id: string; events?: unknown[] };
          model: { select: (selection: unknown) => void };
        };
      },
    ) => Promise<TOut>;
  }): unknown;
}
