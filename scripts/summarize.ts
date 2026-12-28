import { readFile } from 'node:fs/promises';
import type { SessionOutcome } from '../src/core/types';
import { summarizeSessions } from '../src/core/metrics';
async function main(): Promise<void> {
  const file = process.argv[2]; if (!file) throw new Error('用法：npm run summarize -- /path/to/sessions.jsonl');
  const rows = (await readFile(file, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as SessionOutcome);
  console.log(JSON.stringify(summarizeSessions(rows), null, 2));
}
main().catch(e => { console.error(String(e)); process.exitCode = 1; });
