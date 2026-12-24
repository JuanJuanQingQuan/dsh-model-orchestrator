import fs from 'node:fs';
import path from 'node:path';

/**
 * Append one structured JSONL line to `tracePath`.
 * Failures are swallowed intentionally because observability must never break an active turn.
 */
export function appendTrace(tracePath, record) {
  if (!tracePath) return;
  try {
    fs.mkdirSync(path.dirname(tracePath), { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), ...record });
    fs.appendFileSync(tracePath, `${line}\n`, 'utf8');
  } catch {
    // Observability must never interrupt orchestration.
  }
}

/**
 * Normalize token-usage fields across DSH camelCase, Anthropic snake_case,
 * and OpenAI Chat Completions nested `*_details` payload shapes.
 */
export function extractUsage(event) {
  const u = event?.usage ?? event?.message?.usage ?? event?.data?.usage;
  if (!u || typeof u !== 'object') return null;
  const inputTokens = numberOrNull(u.inputTokens ?? u.input_tokens ?? u.prompt_tokens);
  const outputTokens = numberOrNull(u.outputTokens ?? u.output_tokens ?? u.completion_tokens);
  const cacheReadTokens = numberOrNull(
    u.cacheReadTokens ??
    u.cache_read_input_tokens ??
    u.prompt_tokens_details?.cached_tokens,
  );
  const cacheCreationTokens = numberOrNull(u.cacheCreationTokens ?? u.cache_creation_input_tokens);
  const reasoningTokens = numberOrNull(
    u.reasoningTokens ??
    u.thinkingTokens ??
    u.completion_tokens_details?.reasoning_tokens ??
    u.output_tokens_details?.thinking_tokens,
  );
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    reasoningTokens,
  };
}

function numberOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
