import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LocalLogger } from '../src/core/logger';
it('writes only whitelisted evaluation fields and serializes concurrent appends', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lean-coach-log-'));
  try {
    const logger = new LocalLogger(dir);
    const row = { timestamp: new Date().toISOString(), max_layer: 1, stuck_point_resolved: true, proof_completed: false, duration_ms: 100, diagram_viewed: false, end_reason: 'resolved' as const, source: 'private student source' };
    await Promise.all([logger.append(row), logger.append(row)]);
    const data = await readFile(logger.file, 'utf8');
    expect(data).not.toContain('private'); expect(data.trim().split('\n')).toHaveLength(2);
    await logger.clear();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
