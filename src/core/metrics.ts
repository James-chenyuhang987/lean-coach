import type { SessionOutcome } from './types';
function grouped(rows: SessionOutcome[], key: (row: SessionOutcome) => string | undefined): Record<string, number> {
  const groups: Record<string, number> = Object.create(null);
  for (const row of rows) { const name = key(row); if (name) groups[name] = (groups[name] ?? 0) + 1; }
  return groups;
}
export function summarizeSessions(rows: SessionOutcome[]) {
  const durations = rows.map(r => r.duration_ms).sort((a, b) => a - b);
  const count = (predicate: (r: SessionOutcome) => boolean) => rows.filter(predicate).length;
  const measured = rows.filter(r => r.experiments !== undefined);
  const sum = (key: 'experiments' | 'experiment_timeouts' | 'experiment_errors' | 'experiment_rejections' | 'hint_redactions') => measured.reduce((total, r) => total + (r[key] ?? 0), 0);
  const experiments = sum('experiments');
  return {
    sessions: rows.length, diagnosed: count(r => !!r.rule_id), unknown: count(r => r.end_reason === 'unknown'),
    recordedSessionRuleMatchRate: rows.length ? count(r => !!r.rule_id) / rows.length : null,
    stuckPointResolved: count(r => r.stuck_point_resolved), proofCompleted: count(r => r.proof_completed),
    byLayer: [0, 1, 2, 3].map(layer => ({ layer, count: count(r => r.max_layer === layer) })),
    byFamily: grouped(rows, r => r.family), byRule: grouped(rows, r => r.rule_id),
    byCoarseSignature: grouped(rows, r => r.signature_coarse_id ?? r.signature_id), byFineSignature: grouped(rows, r => r.signature_id),
    experiments: { measuredSessions: measured.length, total: experiments, rejected: sum('experiment_rejections'), timeouts: sum('experiment_timeouts'), errors: sum('experiment_errors'), timeoutRate: experiments ? sum('experiment_timeouts') / experiments : null },
    hintRedactions: sum('hint_redactions'),
    durationP50Ms: durations[Math.max(0, Math.ceil(durations.length * .5) - 1)] ?? null,
    durationP95Ms: durations[Math.max(0, Math.ceil(durations.length * .95) - 1)] ?? null,
    note: '规则命中率以本地已记录会话为分母；旧版日志没有实验计数。日志和合成样例不能证明真实场景准确率或学习效果。'
  };
}
