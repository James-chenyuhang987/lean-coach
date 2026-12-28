import { appendFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { SessionOutcome } from './types';
export class LocalLogger {
  readonly file: string;
  private tail = Promise.resolve();
  constructor(directory: string) { this.file = path.join(directory, 'sessions.jsonl'); }
  append(value: SessionOutcome): Promise<void> {
    // Explicit whitelist: never serialize a session or a diagnostic here.
    const row: SessionOutcome = {
      timestamp: value.timestamp, family: value.family, signature_id: value.signature_id, rule_id: value.rule_id,
      signature_coarse_id: value.signature_coarse_id,
      max_layer: value.max_layer, stuck_point_resolved: value.stuck_point_resolved, proof_completed: value.proof_completed,
      duration_ms: value.duration_ms, diagram_viewed: value.diagram_viewed, end_reason: value.end_reason,
      experiments: value.experiments, experiment_timeouts: value.experiment_timeouts, experiment_errors: value.experiment_errors,
      experiment_rejections: value.experiment_rejections,
      hint_redactions: value.hint_redactions
    };
    this.tail = this.tail.catch(() => {}).then(async () => { await mkdir(path.dirname(this.file), { recursive: true }); await appendFile(this.file, `${JSON.stringify(row)}\n`, 'utf8'); });
    return this.tail;
  }
  clear(): Promise<void> { this.tail = this.tail.catch(() => {}).then(() => rm(this.file, { force: true })); return this.tail; }
  flush(): Promise<void> { return this.tail; }
}
