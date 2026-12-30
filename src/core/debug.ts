import { variantFor, type Variant } from './drills';
import type { AnalysisSnapshot, Diagnosis, HintViewModel } from './types';
import { guidance, milIssue, type MilIssue } from './mil';
import { diagnoses, variants } from './english';
import { english, t } from '../i18n';
import { incompleteApply, completionId } from './incompleteApply';

function labels(index: 0 | 1) {
  return Object.fromEntries(Object.entries(guidance).map(([id, texts]) => [id, texts[index]])) as Record<MilIssue,string>;
}
const explanations = labels(1);
export const errors = {
  ...labels(0),
  direction: '改写方向相反', side: '运算两侧不匹配', pattern: '改写找不到对应项',
  equality: '改写依据不成立', premise: '缺少参数或前提', converse: '推理方向相反',
  mismatch: '类型不匹配', pending: '还有目标', simplify: '简化未完成', induction: '归纳卡住',
  algebra: '代数运算未完成', name: '找不到名称', syntax: '语法错误', other: '其他报错',
  incompleteApply: 'apply 后缺少引理'
};
export type Issue = keyof typeof errors;
export const topics = ['exact','apply','rw','intro','simp','induction','其他'] as const;
export type Topic = typeof topics[number];
export interface Entry { review?: {due:number;stage:number}; variant?: Variant; key: string; topic: Topic; issue: Issue; at: number; fixed: boolean }
const variantLabels: Record<Variant,string> = {
  intersection:'交集的两个条件', difference:'差集的排除条件', complement:'补集与否定', setOf:'按条件定义的集合',
  buildPair:'构造合取', buildIff:'证明双向等价', everyIndex:'大交集的任意下标', range:'值域中的原像',
};
export function issueLabel({issue,variant}: Pick<Entry,'issue'|'variant'>) {
  if (english()) return (variant && variants[variant] || diagnoses[issue])?.[0] ?? diagnoses.other[0];
  return variant ? variantLabels[variant] ?? errors[issue] : errors[issue];
}
export function topicLabel(topic: Topic) { return topic === '其他' ? t(topic,'Other') : topic; }
export const defaults = { enabled:true, plain:true, visual:true, recall:true, reveal:true };
export type Preferences = typeof defaults;
export interface Memory { rows: Entry[]; prefs: Preferences }
export interface DebugInfo {
  issue: Issue; variant?: Variant; coaching?: 'repeat'|'revisit'|'stuck';
  title: string; why: string; compare?: [string, string, string, string]; recall?: string; prefs: Preferences;
}

export function classifyIssue(s: AnalysisSnapshot, d?: Diagnosis): Issue {
  if (incompleteApply(s)) return 'incompleteApply';
  const rule = d?.rule?.id;
  if (d?.inputIssue === 'rewrite_non_equality') return 'equality';
  if (d?.inputIssue === 'implication_converse') return 'converse';
  const course = milIssue(s);
  if (course && !rule?.startsWith('rw.') && course !== 'local') return course;
  if (rule === 'term.missing_arguments') return 'premise';
  if (rule === 'rw.reverse_direction' || d?.verifiedRepair === 'rw_reverse_rhs') return 'direction';
  if (['rw.orientation_mismatch','rw.identity_side','rw.distributive_side'].includes(rule ?? '')) return 'side';
  if (d?.signature.family === 'induction_weak_hypothesis') return 'induction';
  if (d?.signature.family === 'simp_unsolved_goals') return 'simplify';
  if (d?.signature.family === 'algebra_failure') return 'algebra';
  if (/^Unknown (identifier|constant|tactic|declaration)/i.test(s.diagnostic.message)) return 'name';
  if (/^unexpected /i.test(s.diagnostic.message)) return 'syntax';
  if (s.facts.diagnosticKind === 'unsolved_goals') return 'pending';
  if (d?.signature.family === 'rw_failure' || String(s.facts.diagnosticKind).startsWith('rw_')) return 'pattern';
  if (s.facts.diagnosticKind === 'type_mismatch') return 'mismatch';
  return 'other';
}

export const month = 30 * 86400000;
export function recent(rows: Entry[], now = Date.now()) {
  return rows.filter(r => now - r.at < month).slice(-300);
}
export function record(memory: Memory, key: string, snapshot: AnalysisSnapshot, diagnosis?: Diagnosis, now = Date.now()) {
  if (!memory.prefs.enabled || snapshot.diagnostic.severity !== 1 || (snapshot.facts.hasDiagnostic === false && !snapshot.facts.hasCurrentDiagnostic)) return;
  memory.rows = recent(memory.rows, now);
  const existing = memory.rows.find(r => r.key === key && !r.fixed);
  if (existing) return existing;
  const kind = snapshot.facts.tacticKind;
  const topic = topics.find(t => t === kind) ?? (['nth_rw','erw'].includes(String(kind)) ? 'rw' : '其他');
  const issue = classifyIssue(snapshot, diagnosis);
  const row: Entry = { key, topic, issue, variant:variantFor(issue,snapshot.facts), at:now, fixed:false };
  memory.rows = memory.rows.slice(-299).concat(row);
  return row;
}

export function debugInfo(s: AnalysisSnapshot, d: Diagnosis | undefined, memory: Memory, entry?: Entry): DebugInfo {
  const issue = classifyIssue(s, d);
  const prefs = memory.prefs;
  const variant = variantFor(issue,s.facts);
  const prior = prefs.recall && prefs.enabled ? recent(memory.rows).filter(r => r !== entry && r.issue === issue && r.variant === variant) : [];
  const fixed = prior.filter(r=>r.fixed).length;
  const label = issueLabel({issue,variant});
  const recall = prior.length && issue !== 'other' ? t(
    `近 30 天还遇到过 ${prior.length} 次「${label}」，其中 ${fixed} 次已确认修复。`,
    `${label} in the last 30 days · ${prior.length} previous, ${fixed} confirmed fixed.`
  ) : undefined;
  if (recall) {
    const coaching = prior.at(-1)?.fixed ? 'revisit' : prior.length>=2 ? 'stuck' : 'repeat';
    // No individual exercise or past source is sent to the model.
    return describe(s,d,prefs,issue,variant,recall,coaching);
  }
  return describe(s,d,prefs,issue,variant);
}
function describe(s: AnalysisSnapshot, d: Diagnosis | undefined, prefs:Preferences, issue: Issue, variant:Variant|undefined, recall?:string, coaching?:DebugInfo['coaching']):DebugInfo {
  const goal = s.goals[0];
  const f = s.facts;
  const target = f.rwLocation === 'hypothesis' ? goal?.hypotheses.find(h => h.name === f.rwHypothesis)?.type : goal?.type;
  const pattern = typeof f.rwPattern === 'string' ? f.rwPattern : undefined;
  const actual = typeof f.subjectType === 'string' ? f.subjectType : undefined;
  const copy: Record<Issue,string> = {
    ...explanations,
    incompleteApply:'apply 后面需要一个引理。Lean 把下一行的第一个词当成了引理名，所以红线标在下一行。',
    side:'规则和式子的左右位置对不上。检查零、单位元或括号在哪一侧。',
    pattern: '这条规则找不到能直接替换的部分。检查括号、参数和改写位置。',
    direction: '你写的方向找不到对应项。加上或去掉 ←，让等式反过来用。',
    equality:'方括号里的内容没有说明哪两边相等。换成一条等式或等价关系。',
    premise:'你交给 Lean 的是一条规则，还要补上它需要的条件。',
    converse:'知道从 A 可以推出 B，仍然需要另一条依据才能从 B 推出 A。',
    mismatch:'这一步给出的内容和当前目标要求的类型对不上。',
    pending:'上一步执行完了。保留它，在下一行继续证明剩下的目标。',
    simplify:'现有的简化规则没能完成证明。检查剩余目标里还有什么没有展开。',
    induction:'当前分支还没有证完。对照归纳假设和目标，看看哪些参数发生了变化。',
    algebra:'这条运算指令没能完成当前等式或不等式的证明。',
    name:'Lean 在这里找不到这个名字。检查拼写、作用范围和导入。',
    syntax:'Lean 没读懂这一行。先检查红线前面的括号和符号。',
    other:'还无法确定具体原因。展开 Lean 报错，先检查它标出的位置。'
  };
  if (issue === 'member') {
    if (f.goalPenultimateForm === 'Union.union') copy.member = '并集只要求属于其中一边。对照已有条件，看看它能证明左边还是右边。';
    if (f.goalPenultimateForm === 'Inter.inter') copy.member = '交集要求同时属于两个集合。只给出一边的证据还缺另一边。';
    if (f.goalPenultimateForm === 'SDiff.sdiff') copy.member = '要属于差集，需要证明它在左边的集合里，并且不在右边的集合里。';
  }
  if (variant === 'complement') copy.member = '属于补集，就是不属于原集合。检查手里有没有这个否定条件。';
  if (variant === 'setOf') copy.member = '把目标中的元素代入竖线右边的条件，再证明这个条件。';
  if (variant === 'everyIndex') copy.indexed = '要属于大交集，需要证明对每个下标都成立。';
  if (variant === 'range') copy.image = '找一个输入，让它的输出等于目标元素。';
  if (issue === 'iff' && f.goalHead !== 'Iff') copy.iff = '核对已有条件在等价式的哪一侧。从左推右用 mp，从右推左用 mpr。';
  if (issue === 'pair' && f.goalHead !== 'And') copy.pair = '已有的合取包含两份证据。用 .1 取左边，用 .2 取右边。';
  if (issue === 'order' && f.goalLastForm === 'HPow.hPow') copy.order = '先检查右侧的幂次。如果它是实数的平方，就可以直接用平方非负。';
  if (english()) {
    copy[issue] = variant ? variants[variant][1] : diagnoses[issue][1];
    if (issue === 'member' && f.goalPenultimateForm === 'Union.union') copy.member = 'A union only needs one side. Which set does your hypothesis cover?';
    if (issue === 'iff' && !variant) copy.iff = 'Check which side you already have. Use mp from left to right and mpr from right to left.';
    if (issue === 'pair' && !variant) copy.pair = 'Use .1 for the left part of a conjunction or .2 for the right part.';
    if (issue === 'order' && f.goalLastForm === 'HPow.hPow') copy.order = 'Check the exponent on the right. The square of a real number is nonnegative.';
  }
  const technical = (!english() && d?.rule?.diagnosis) || s.diagnostic.message.split('\n')[0];
  const info: DebugInfo = { issue, variant, coaching, title:issueLabel({issue,variant}), why: prefs.plain ? copy[issue] : technical || copy[issue], prefs, recall };
  if (issue === 'incompleteApply' && s.tacticRange) {
    const line = s.tacticRange.start.line + 1;
    const word = s.diagnostic.message.match(/`([^`]+)`/)?.[1];
    info.title = t(`第 ${line} 行的 apply 缺少引理`, `Missing lemma after apply on line ${line}`);
    info.why = t(`Lean 把第 ${line+1} 行的 ${word} 当成了上一行要用的引理名，所以在这里标红。请补全第 ${line} 行，保留下一行。`,
      `Lean read ${word} on line ${line+1} as the lemma name for the previous apply. Complete line ${line} and keep the next line.`);
    if (s.relatedDiagnostic) info.why += t(`第 ${s.relatedDiagnostic.range.start.line+1} 行的报错也会一起消失。`,
      ` This also clears the error on line ${s.relatedDiagnostic.range.start.line+1}.`);
  }
  if (f.stateSelection === 'after-unsolved' && goal) {
    info.title = t('继续证明剩余目标','Continue with the remaining goals');
    if (prefs.plain && issue !== 'pending') info.why = t('保留上一步。','Keep the previous step. ') + info.why;
  }
  if (prefs.visual && pattern && target) info.compare = [t('要找','Pattern'),pattern,f.rwLocation === 'hypothesis' ? String(f.rwHypothesis) : t('当前目标','Goal'),target];
  else if (prefs.visual && actual && goal && f.stateSelection !== 'after-unsolved') info.compare = [t('实际给出','Given'),actual,t('需要','Expected'),goal.type];
  return info;
}

export function rankedRepairs(checks: HintViewModel['checks']) {
  return (checks ?? []).filter(c => c.status === 'accepted' && (c.closed || (c.changed && c.remainingGoals.length))
    && (c.candidate !== completionId || c.declarationPassed === true)
    && !c.code.includes('fail_if_success') && !/\b(sorry|admit)\b/.test(c.code))
    .sort((a,b) => {
      if (a.closed !== b.closed) return Number(b.closed)-Number(a.closed);
      // Prefer the first verified, goal-specific template over shorter automation.
      const rank = (id:string) => id === 'rw_sibling' ? 2 : id.startsWith('mil.') ? 1 : 0;
      return rank(b.candidate)-rank(a.candidate) || (rank(a.candidate) ? 0 : a.code.length-b.code.length);
    });
}

export function recommended(checks: HintViewModel['checks']) {
  return rankedRepairs(checks)[0];
}

// Only compare complete solutions for this goal. A probe can change the
// target by making it harder, so a changed state alone is not enough.
export function alternatives(ranked: ReturnType<typeof rankedRepairs>) {
  const [best,...rest] = ranked;
  if (!best?.closed || best.block) return [];
  const seen = new Set([best.code.trim()]);
  return rest.filter(c=>{
    if (!c.closed || c.block || c.remainingGoals.length || /[\r\n]/.test(c.code) ||
        !c.code.trim() || c.code.length > 2000 || seen.has(c.code.trim())) return false;
    seen.add(c.code.trim());
    return true;
  }).slice(0,2);
}
