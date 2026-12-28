import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ExperimentRunner } from '../src/lean/runner';
import { positionAt } from '../src/lean/source';
import { classify, diagnose, loadRules } from '../src/core/rules';
import { generateCandidates } from '../src/core/candidates';
import { composeHint } from '../src/core/hints';
import { renderDiagram } from '../src/ui/html';
import type { AnalysisSnapshot, Diagnosis, ExperimentResult } from '../src/core/types';
import { extensionRoot, projectRoot, testSettings } from './config';

interface CourseApi { id: string; name: string; kind: string; sections: string[]; sourceRefs: { file: string; line: number; scope: string }[]; purpose: string; requirements: string; boundaries: string }
interface ApiCase { id: string; context: string; term: string; partialTerm: string; lhs: string; rhs: string; usesCourseDefinitions: boolean; structure: string; instanceContexts: { id: string; context: string }[] }
interface Workflow { id: string; features: string[]; context: string; source: string; needle: string; definitions?: boolean; noTactic?: boolean; expectedKind?: string; expectedLemma?: string }
interface Section { id: string; file: string; solutionFile: string; sourceSha256: string; solutionSha256: string }
interface ResultRow { id: string; passed: boolean; checks?: string[]; actualType?: string; partialType?: string; actualSignature?: string; diagnosis?: string; error?: string; durationMs: number }

async function main(): Promise<void> {
  const catalog = JSON.parse(await readFile(path.join(extensionRoot, 'data/course-c02.json'), 'utf8')) as { sections: Section[]; apis: CourseApi[]; structures: { id: string }[]; languageFeatures: { id: string }[] };
  const cases = JSON.parse(await readFile(path.join(extensionRoot, 'tests/course-c02/api-cases.json'), 'utf8')) as ApiCase[];
  const workflows = JSON.parse(await readFile(path.join(extensionRoot, 'tests/course-c02/workflows.json'), 'utf8')) as Workflow[];
  const definitions = await readFile(path.join(extensionRoot, 'tests/course-c02/definitions.lean'), 'utf8');
  assert(!/\b(?:sorry|admit)\b/.test(definitions.replace(/--[^\n]*/g, '')), 'Course declarations must be proved in the isolated fixture');
  assert.deepEqual(cases.map(c => c.id).sort(), catalog.apis.map(a => a.id).sort(), 'Every catalog API needs a full test case');
  assert.equal(new Set(catalog.apis.map(a => a.id)).size, catalog.apis.length);
  assert(catalog.apis.every(a => a.sourceRefs.length && a.sections.length), 'Every API needs a source location');
  assert.deepEqual([...new Set(workflows.flatMap(w => w.features))].sort(), catalog.languageFeatures.map(f => f.id).sort(), 'Every language feature needs a working course example');
  const checkedSources: string[] = [];
  for (const section of catalog.sections) for (const [file, expectedHash] of [[section.file, section.sourceSha256], [section.solutionFile, section.solutionSha256]]) {
    let text: string;
    try { text = await readFile(path.join(projectRoot, file), 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
    assert.equal(createHash('sha256').update(text).digest('hex'), expectedHash, `${file} changed; refresh the API inventory before claiming complete coverage`);
    let namespace = '';
    for (const line of text.split('\n')) {
      const ns = /^namespace (\w+)/.exec(line); if (ns) namespace = ns[1];
      const theorem = /^theorem (\w+)/.exec(line);
      if (theorem) assert(catalog.apis.some(a => a.id === (namespace ? `${namespace}.` : '') + theorem[1]), `Missing course declaration ${namespace}.${theorem[1]}`);
      if (/^end (MyRing|MyGroup)/.test(line)) namespace = '';
    }
    checkedSources.push(file);
  }
  const rules = await loadRules(path.join(extensionRoot, 'rules'));
  const runner = new ExperimentRunner(projectRoot, extensionRoot, path.join(extensionRoot, '.cache'), testSettings);
  const apis: ResultRow[] = [], workflowRows: ResultRow[] = [], structureRows: ResultRow[] = [];
  const filter = process.env.LEAN_COACH_COURSE_FILTER;
  let version = 0;
  const snapshot = (source: string, needle: string) => {
    const offset = source.lastIndexOf(needle); assert(offset >= 0, `Missing marker: ${needle}`);
    return runner.snapshot('file:///LeanCoachCourseC02.lean', source, ++version, positionAt(source, offset + Math.max(0, needle.search(/\S/))));
  };
  const expectComplete = (s: AnalysisSnapshot) => {
    assert.equal(s.facts.hasErrorsInDeclaration, false, s.diagnostic.message);
    assert.equal(s.facts.declarationComplete, true, JSON.stringify(s.facts));
    assert.equal(s.facts.declarationHasSorry, false, 'A completed course proof may not depend on sorryAx');
  };
  const run = async (rows: ResultRow[], id: string, work: (checks: string[]) => Promise<Omit<ResultRow, 'id' | 'passed' | 'durationMs'>>) => {
    const start = Date.now(), checks: string[] = [];
    try { const details = await work(checks); rows.push({ id, passed: true, checks, ...details, durationMs: Date.now() - start }); console.log(`PASS course ${id}`); }
    catch (error) { rows.push({ id, passed: false, checks, error: String(error), durationMs: Date.now() - start }); console.error(`FAIL course ${id}: ${String(error)}`); }
  };
  // Rendering checks deliberately exercise the composer without claiming a
  // diagnosis on healthy code. Actual rule matches are recorded separately.
  const renderCheck = async (s: AnalysisSnapshot, usage: 'rw' | 'apply' | 'exact', evidence: ExperimentResult) => {
    const d: Diagnosis = {
      signature: { id: 'course-rendering-check', family: usage === 'rw' ? 'rw_failure' : 'apply_exact_type_mismatch', error_kind: 'rendering_check', tactic: usage, goal_head: 'Eq', lemma_pattern_head: 'Eq', flags: { implicit: true, instance: true, coercion: false } },
      facts: s.facts, evidence: [evidence],
      rule: { id: 'course.rendering_only', family: usage === 'rw' ? 'rw_failure' : 'apply_exact_type_mismatch', diagnosis: 'rendering_only', trigger: {}, evidence_required: [{ candidate: evidence.candidate, status: 'accepted', closed: true }], hints: { L1: '观察当前目标两端的结构。', L2: '对照当前项的类型和目标。', L3: '根据目标的结构调整使用方向。' }, tests: { positive: '', negative: '' } },
    };
    for (const layer of [1, 2, 3]) {
      const view = await composeHint(s, d, layer, runner);
      assert.equal(view.status, 'hint'); assert(view.box);
      assert.equal(view.box.usage, layer === 1 ? 'goal' : usage);
      assert(view.box.target.length > 0);
      if (layer > 1) {
        assert(view.box.pattern?.length, 'Real pattern/type must reach the diagram');
        if (usage === 'rw') assert(view.box.output.length, 'Real replacement must reach the diagram');
        if (usage === 'exact') assert.equal(view.box.pattern, s.facts.subjectType);
        if (usage === 'apply') assert(view.box.inputs.some(b => b.kind === 'instance'), 'Abstract structure requires its actual class binder');
      }
      assert(renderDiagram(view.box).includes('class="diagram"'));
      assert(!view.text.includes(s.tactic), 'The hint must not contain a complete tactic');
    }
  };
  try {
    for (const c of cases.filter(c => !filter || c.id.includes(filter))) await run(apis, c.id, async checks => {
      const prelude = c.usesCourseDefinitions ? definitions : 'import Mathlib\n';
      const source = (target: string, tactic: string) => `${prelude}\nexample ${c.context} : ${target} := by\n  ${tactic}\n`;
      const target = `${c.lhs} = ${c.rhs}`;
      const full = await snapshot(source(target, `exact (${c.term})`), '  exact');
      expectComplete(full); checks.push('complete-proof-without-sorry');
      const lemma = await runner.inspectName(full, c.id);
      assert(lemma && lemma.name === c.id, `Missing or incorrectly resolved name ${c.id}`);
      assert.equal(lemma.hasSorry, false, 'Course names cannot rely on unfinished declarations');
      assert(lemma.binders.some(b => b.kind === 'implicit') && lemma.binders.some(b => b.kind === 'instance'));
      assert(lemma.type && lemma.conclusion && lemma.lhs && lemma.rhs);
      checks.push('name-and-real-binders');
      assert.equal(full.facts.subjectType, full.goals[0].type, JSON.stringify(full.facts));
      checks.push('fully-applied-type');
      const forward = await runner.experiment(full, { id: 'course-forward', code: `rw [(${c.term})]` });
      assert.equal(forward.status, 'accepted', forward.message); assert.equal(forward.closed, true); checks.push('forward-rewrite');
      const reverse = await snapshot(source(`${c.rhs} = ${c.lhs}`, `exact (${c.term})`), '  exact');
      // Expanding a variable/zero with an identity can also affect the right
      // side. Limit this check to the selected left side, then check reflexivity.
      const reversed = await runner.experiment(reverse, { id: 'course-reverse', code: `conv_lhs => rw [← (${c.term})]\nall_goals rfl` });
      assert.equal(reversed.status, 'accepted', reversed.message); assert.equal(reversed.closed, true, JSON.stringify(reversed)); checks.push('reverse-rewrite-at-selected-side');
      const partial = await snapshot(source('False', `exact (${c.partialTerm})`), '  exact');
      assert(typeof partial.facts.subjectType === 'string' && partial.facts.subjectType.length > 0, JSON.stringify(partial.facts));
      checks.push('partially-applied-type');
      const unrelated = await snapshot(source('False', `exact (${c.term})`), '  exact');
      const rejected = await runner.experiment(unrelated, { id: 'course-unrelated', code: `exact (${c.term})` });
      assert.equal(rejected.status, 'rejected'); assert.equal(rejected.closed, false); checks.push('unrelated-goal-rejected');
      for (const instance of c.instanceContexts) {
        const concrete = await snapshot(`${prelude}\nexample ${instance.context} : ${target} := by\n  exact (${c.term})\n`, '  exact');
        expectComplete(concrete);
        assert.equal(concrete.facts.subjectType, concrete.goals[0].type);
        checks.push(`context-${instance.id}`);
      }
      await renderCheck(full, 'exact', forward);
      const applied = await snapshot(source(target, `apply (${c.term})`), '  apply'); expectComplete(applied);
      await renderCheck(applied, 'apply', forward);
      const rewritten = await snapshot(source(target, `rw [(${c.term})]`), '  rw'); expectComplete(rewritten);
      await renderCheck(rewritten, 'rw', forward); checks.push('three-diagram-usages-and-three-layers');
      let matched: string | undefined;
      const signature = classify(reverse);
      if (signature) {
        const evidence = [];
        for (const candidate of generateCandidates(reverse, signature).slice(0, testSettings.maxCandidates)) evidence.push(await runner.experiment(reverse, candidate));
        matched = diagnose(reverse, signature, evidence, rules).rule?.id;
      }
      // A definitionally equal reversed goal is healthy, not a missed diagnosis.
      return { actualType: String(full.facts.subjectType), partialType: String(partial.facts.subjectType), actualSignature: lemma.type, diagnosis: matched ?? (reverse.facts.hasErrorsInDeclaration === false ? 'healthy-reversed-goal' : 'unknown') };
    });
    if (!filter) {
      const base = await snapshot('import Mathlib\nexample : True := by\n  trivial\n', 'trivial');
      for (const structure of catalog.structures) await run(structureRows, structure.id, async checks => {
        const info = await runner.inspectName(base, structure.id); assert(info, structure.id); assert(info.type); checks.push('current-environment-type');
        return { actualSignature: info.type };
      });
      for (const w of workflows) await run(workflowRows, w.id, async checks => {
        const source = (w.definitions ? definitions + '\n' : '') + w.source;
        const diagnostics = await runner.diagnostics('file:///LeanCoachCourseC02.lean', source);
        assert.equal(diagnostics.filter(d => d.severity === 1).length, 0, JSON.stringify(diagnostics)); checks.push('all-commands-accepted');
        const s = await snapshot(source, w.needle); expectComplete(s); checks.push('complete-proof-without-sorry');
        if (w.expectedKind) assert.equal(s.facts.tacticKind, w.expectedKind, JSON.stringify(s.facts));
        if (w.expectedLemma) assert(s.lemmas.some(l => l.name === w.expectedLemma), JSON.stringify(s.lemmas));
        assert.equal(classify(s), undefined, 'Valid course code must not be classified as a failure'); checks.push('healthy-code-not-diagnosed');
        return {};
      });
    }
  } finally { runner.dispose(); }
  const passed = (rows: ResultRow[]) => rows.filter(r => r.passed).length;
  const result = { timestamp: new Date().toISOString(), version: '0.2.0', toolchain: '4.30.0', sections: ['C02S01', 'C02S02'], checkedSourceHashes: checkedSources, filter: filter ?? null, totals: { apis: { passed: passed(apis), total: apis.length }, structures: { passed: passed(structureRows), total: structureRows.length }, workflows: { passed: passed(workflowRows), total: workflowRows.length }, actualReverseDiagnosis: apis.filter(a => a.passed).reduce<Record<string, number>>((counts, row) => { const key = row.diagnosis ?? 'unknown'; counts[key] = (counts[key] ?? 0) + 1; return counts; }, {}) }, apis, structures: structureRows, workflows: workflowRows, note: 'API checks cover names, actual types, clean contextual uses, bidirectional rewrites, rejection and diagram rendering. Rendering-only test diagnoses are not counted as real rule coverage; actual reverse-error matches are reported separately. This finite course suite does not prove coverage of every possible student error.' };
  const output = path.join(extensionRoot, filter ? '.cache/course-c02-filter-results.json' : 'reports/course-c02-coverage.json');
  await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(result, null, 2));
  if (!filter) {
    const rows = apis.map(row => {
      const api = catalog.apis.find(a => a.id === row.id)!;
      const seen = new Set<string>();
      const refs = api.sourceRefs.filter(ref => { const key = ref.file; if (seen.has(key)) return false; seen.add(key); return true; }).map(ref => `${path.basename(ref.file)}:${ref.line}`).join('<br>');
      return `| \`${row.id}\` | ${row.passed ? '通过' : '失败'} | ${row.diagnosis ?? '未完成'} | ${refs} | ${api.requirements} |`;
    }).join('\n');
    const workflowTable = workflowRows.map(row => `| ${row.id} | ${row.passed ? '通过' : '失败'} | ${workflows.find(w => w.id === row.id)!.features.join('、')} |`).join('\n');
    const localTimestamp = new Date(result.timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Singapore', hour12: false });
    const report = `# C02S01–C02S02 API 验收\n\n实测时间：${localTimestamp}（Asia/Singapore）；Lean / Mathlib 4.30.0。\n\n命名 API：${passed(apis)} / ${apis.length}；类型/结构：${passed(structureRows)} / ${structureRows.length}；章节工作流：${passed(workflowRows)} / ${workflowRows.length}。\n\n每个命名 API 验证：当前环境名称、真实隐式/类型类 binder、完整与部分应用类型、无 sorry 的完整使用、正向及指定左侧反向改写、无关目标拒绝，以及 rw/apply/exact 三种图在三层提示中的结构生成。按章节补测 Real、Nat、Ring、Group 等对应实例。本节自定义定理使用隔离夹具中的实际证明，不依赖课程未完成的 sorry。\n\n图生成检查用测试专用 diagnosis 驱动渲染，不作为真实错误诊断命中；下表单独列出反向目标上实际运行规则管线的结果。healthy-reversed-goal 表示 Lean 本身接受该目标，不应制造错误。有限测试不代表所有学生错误都能诊断。\n\n| API | 使用与图结构检查 | 反向目标的真实诊断 | 来源（每文件首次出现） | 章节条件与边界 |\n| --- | --- | --- | --- | --- |\n${rows}\n\n章节条件不是 Mathlib 定理的最弱约束；实际签名以 Lean 读取结果为准。所有 API 的共同边界：名称与类型必须在学生当前环境成立，错误的前提、实例、参数或任意复杂改写不因存在于清单就自动得到诊断。\n\n| 工作流 | 结果 | 覆盖用法 |\n| --- | --- | --- |\n${workflowTable}\n\n原始结果、每项检查及真实签名见 course-c02-coverage.json。完整来源、使用环境和语法清单见 data/course-c02.json。\n`;
    await writeFile(path.join(extensionRoot, 'reports/course-c02-coverage.md'), report);
  }
  console.log(JSON.stringify(result.totals));
  assert.equal([...apis, ...structureRows, ...workflowRows].filter(r => !r.passed).length, 0, 'Course API verification failed; see the generated report');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
