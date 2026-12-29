import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ContextLike } from '@deepseek-ai/cordis';
import type { AgentLike } from './commands.js';
import { PLAN_EXECUTE_EVENT } from './state.js';

export function readSessionEvents(session: AgentLike['session']): readonly unknown[] {
  return session.snapshotEvents?.() ?? session.events ?? [];
}

// Offsets are positions in the append-only DSH transcript, not wall-clock times.
// Keep this metadata separate from both the transcript and global role overrides.
interface SwitchPoint {
  offset: number;
  enabled: boolean;
}

function switchFile(ctx: ContextLike, id: string): string | null {
  if (!ctx.dshHomePath) return null;
  const key = createHash('sha256').update(id).digest('hex');
  return path.join(ctx.dshHomePath('orchestrator-sessions'), key + '.json');
}

function readPoints(file: string): SwitchPoint[] {
  if (!fs.existsSync(file)) return [];
  const points = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(points) || !points.every((p, i) =>
    p && typeof p.enabled === 'boolean' && Number.isSafeInteger(p.offset) &&
    (i === 0 ? p.offset === 0 : p.offset > points[i - 1].offset))) {
    throw new Error('Invalid orchestration switch history: ' + file);
  }
  return points;
}

export function saveSessionSwitch(
  ctx: ContextLike, session: AgentLike['session'], previous: boolean, enabled: boolean,
  selectPlanner: () => void,
): void {
  const file = switchFile(ctx, session.id);
  if (!file) throw new Error('Cannot save the session switch: DSH did not provide dshHomePath.');
  const offset = session.seq ?? readSessionEvents(session).length;
  const points = readPoints(file);
  if (previous === enabled && points.at(-1)?.enabled === enabled) return;
  // Even an idempotent explicit choice should survive a change to the YAML default.
  if (points.length === 0) points.push({ offset: 0, enabled: previous });
  if (previous !== enabled) {
    while (points.length && points.at(-1)!.offset >= offset) points.pop();
    points.push({ offset, enabled });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(points), { mode: 0o600 });
    // Model selection may reject the request. Publish only after it succeeds.
    if (!previous && enabled) selectPlanner();
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// Only the plugin's two replay paths see these snapshots. Never mutate DSH events.
export function withSessionSwitches(ctx: ContextLike, id: string, events: readonly unknown[]): readonly unknown[] {
  const file = switchFile(ctx, id);
  const points = file ? readPoints(file) : [];
  if (!points.length) return events;
  const merged: unknown[] = [];
  let cursor = 0;
  for (const { offset, enabled } of points) {
    while (cursor < offset && cursor < events.length) merged.push(events[cursor++]);
    merged.push({ type: PLAN_EXECUTE_EVENT, data: { phase: 'plan', enabled } });
  }
  while (cursor < events.length) merged.push(events[cursor++]);
  return merged;
}
