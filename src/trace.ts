import fs from 'node:fs';
import path from 'node:path';

export interface NormalizedUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  reasoningTokens: number | null;
}

/**
 * Append one structured JSONL line to `tracePath`.
 * Failures are swallowed intentionally because observability must never break an active turn.
 */
export function appendTrace(tracePath: string | null | undefined, record: Record<string, unknown>): void {
  if (!tracePath) return;
  try {
    fs.mkdirSync(path.dirname(tracePath), { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), ...record });
    fs.appendFileSync(tracePath, `${line}\n`, 'utf8');
  } catch {
    // Observability must never interrupt orchestration.
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Normalize token-usage fields across DSH camelCase, Anthropic snake_case,
 * and OpenAI Chat Completions nested `*_details` payload shapes.
 */
export function extractUsage(event: unknown): NormalizedUsage | null {
  const ev = asRecord(event);
  const msg = asRecord(ev?.message);
  const data = asRecord(ev?.data);
  const u = asRecord(ev?.usage) ?? asRecord(msg?.usage) ?? asRecord(data?.usage);
  if (!u) return null;

  const promptDetails = asRecord(u.prompt_tokens_details);
  const completionDetails = asRecord(u.completion_tokens_details);
  const outputDetails = asRecord(u.output_tokens_details);

  return {
    inputTokens: numberOrNull(u.inputTokens ?? u.input_tokens ?? u.prompt_tokens),
    outputTokens: numberOrNull(u.outputTokens ?? u.output_tokens ?? u.completion_tokens),
    cacheReadTokens: numberOrNull(
      u.cacheReadTokens ?? u.cache_read_input_tokens ?? promptDetails?.cached_tokens,
    ),
    cacheCreationTokens: numberOrNull(u.cacheCreationTokens ?? u.cache_creation_input_tokens),
    reasoningTokens: numberOrNull(
      u.reasoningTokens ??
        u.thinkingTokens ??
        completionDetails?.reasoning_tokens ??
        outputDetails?.thinking_tokens,
    ),
  };
}
