import { expect, it } from 'vitest';
import { summarizeSessions } from '../src/core/metrics';
import type { SessionOutcome } from '../src/core/types';
const base: SessionOutcome = { timestamp: '2026-11-18T10:00:00Z', max_layer: 1, stuck_point_resolved: false, proof_completed: false, duration_ms: 100, diagram_viewed: false, end_reason: 'unknown' };
it('separates coarse/fine categories, measured experiments and old logs', () => {
  const value = summarizeSessions([
    { ...base, signature_id: 'fine1', signature_coarse_id: 'rw', rule_id: 'orientation', experiments: 8, experiment_rejections: 3, experiment_timeouts: 1, hint_redactions: 2 },
    { ...base, signature_id: 'fine2', signature_coarse_id: 'rw', rule_id: 'association', experiments: 4, experiment_rejections: 2 },
    { ...base, signature_id: 'old-log' }
  ]);
  expect(value.byCoarseSignature.rw).toBe(2); expect(value.byFineSignature.fine1).toBe(1);
  expect(value.experiments.measuredSessions).toBe(2); expect(value.experiments.timeoutRate).toBe(1 / 12);
  expect(value.hintRedactions).toBe(2);
  expect(value.recordedSessionRuleMatchRate).toBe(2 / 3);
});
it('does not report a measured zero rate when there is no data', () => {
  expect(summarizeSessions([]).recordedSessionRuleMatchRate).toBeNull();
  expect(summarizeSessions([base]).experiments.timeoutRate).toBeNull();
});
