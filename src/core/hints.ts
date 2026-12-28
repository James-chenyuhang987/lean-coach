import { createHash } from 'node:crypto';
import { courseSectionsForApi } from './course';
import { everydayExercise } from './everyday';
import { alignBoardHint, reasoningBoard } from './reasoning';
import { diagnosticHint } from './diagnostic-hints';
import type { AnalysisSnapshot, BoxSpec, Diagnosis, ExperimentPort, HintContent, HintViewModel, LemmaInfo } from './types';

const allowedFields = new Set([
  'goal_subterm', 'goal', 'literal', 'position', 'needed_shape', 'operation',
  'lemma_pattern', 'lemma_conclusion', 'hypothesis_type', 'parameter',
  'missing_premise', 'target_type', 'source_type', 'induction_variable', 'varying_parameter',
]);
const tactics = new Set(['rw', 'nth_rw', 'rewrite', 'apply', 'exact', 'simp', 'simpa', 'induction', 'induction\'', 'refine', 'show', 'unfold', 'intro', 'intros', 'constructor', 'revert', 'generalizing', 'omega', 'decide', 'push_cast', 'rfl', 'assumption', 'aesop', 'ring', 'norm_num', 'noncomm_ring', 'group']);
const genericWords = new Set(['Lean', 'Nat', 'Int', 'Real', 'Prop', 'Type', 'Sort', 'n', 'm', 'x', 'y', 'z', 'a', 'b', 'c', 'A', 'B', 'P', 'Q', 'R']);
const fallbacks = [
  '在 Lean InfoView 里读出 ⊢ 后面的命题。这就是这一步要证明的目标。',
  '展开「查看目标和类型对照」，把目标与报错里的实际类型或查找式并排读。',
  '在尝试区检查一次改动。验收时先看旧报错是否消失，再看是否还有目标。',
];
const actionFallbacks = [
  '在左侧找到报错行，再读右侧「目标」后面的命题。',
  '展开「查看目标和类型对照」。先读目标，再读 Lean 显示的实际类型或改写要找的式子。',
  '只修改这一处。在尝试区点「用 Lean 检查」，查看报错或「修改后」列出的目标。',
];
function whyFor(diagnosis: Diagnosis, layer: number): string {
  if (diagnosis.facts.implicationKind === 'premise' && diagnosis.rule?.id === 'term.missing_arguments') {
    const { implicationInput: p, implicationOutput: q } = diagnosis.facts;
    return `${p} → ${q} 说明了怎样得到 ${q}。要用它，还得给出 ${p} 成立的证据。`;
  }
  if (diagnosis.signature.family === 'induction_weak_hypothesis') {
    return '归纳过程中，固定下来的变量在归纳假设里只能取原来的值。检查变量的范围，可以判断这个假设能否用于当前分支。';
  }
  if (layer === 1) return 'Lean 用这一步执行前的目标来检查报错行。先确认 ⊢ 后面写的是什么。';
  if (layer === 2) {
    switch (diagnosis.signature.tactic) {
      case 'rw': case 'erw': case 'nth_rw': case 'rewrite':
        return 'Lean 要在目标或假设里找到当前方向所指定的模式。变量可以代入，运算顺序影响匹配。';
      case 'apply':
        return 'apply 需要先让引理的结论对上当前目标，结论对上之后，剩下的前提才会变成新的子目标。';
      case 'exact':
        return 'Lean 会比较证明项的类型和目标。如果项的类型还包含一个前提，就需要先处理这个前提。';
      case 'simp': case 'simp_all': case 'simpa':
        return 'simp 能使用的规则和当前上下文有关，先确认它已经改变了哪一部分，才能判断缺的是事实、规则还是目标结构。';
      default:
        return '先把当前操作的输入和目标对齐，是因为只有对齐后才能知道下一步是在改结构、补前提，还是调整变量范围。';
    }
  }
  return '这一步只调整 Lean 实验证明存在差异的地方，是为了让你能把一次修改的结果和原报错对应起来。';
}
function questionFor(diagnosis: Diagnosis, layer: number, box?: BoxSpec): string {
  if (diagnosis.inputIssue === 'rewrite_non_equality') {
    return [
      '方括号里的名字，Lean 说它的类型是什么？',
      '这个类型是在说明一个对象，还是在说明两个表达式相等或等价？',
      '你选的等式哪一边能匹配要替换的那一段？',
    ][layer - 1];
  }
  if (!diagnosis.rule) return '原始报错具体指出了哪一行、哪一个表达式？';
  if (diagnosis.rule.id === 'term.missing_arguments' && diagnosis.facts.implicationKind === 'premise') {
    return ['你手里的这句话，是一条规则，还是要证明的结果？',
      '看箭头左边。想用这条规则，还得先证明什么？',
      '用上这条规则以后，你猜下一步会让你证明哪句话？'][layer - 1];
  }
  if (diagnosis.signature.family === 'induction_weak_hypothesis') {
    return ['报错发生在哪个归纳分支？', '这一步需要变化的变量在归纳假设里固定了吗？', '哪个变量需要在进入归纳时保持可变？'][layer - 1];
  }
  if (layer === 1 && box?.focus && typeof diagnosis.facts.literal === 'string') {
    return `在标出的「${box.focus}」里，${diagnosis.facts.literal} 在运算符的哪一边？`;
  }
  if (layer === 1 && box?.focus) return `标出的「${box.focus}」最外层是什么运算？`;
  if (layer === 1) {
    if (diagnosis.signature.family === 'rw_failure') return '方括号里的等式要替换哪个式子？在改写范围内能找到它吗？';
    if (diagnosis.signature.family === 'apply_exact_type_mismatch') return 'Lean 报错里给出的类型，和右侧「目标」后面的命题有什么不同？';
    return '右侧「目标」后面写着哪个还没证明的命题？';
  }
  if (layer === 2) {
    switch (diagnosis.signature.tactic) {
      case 'rw': case 'erw': case 'nth_rw': case 'rewrite': return '按当前改写方向，两种形状从哪个位置开始对不上？';
      case 'apply': return '当前目标是否正好等于这个引理的结论？';
      case 'exact': return '图中所给项的实际类型和当前目标在哪一点不同？';
      case 'simp': case 'simp_all': case 'simpa': return '当前还剩下哪一个表达式需要简化？';
      default: return '当前操作要求的输入，和目标中的哪一个部分没有对上？';
    }
  }
  return diagnosis.signature.family === 'rw_failure' ? '执行改写后，你预期哪个式子会被替换？' : '点「用 Lean 检查」后，你预期还剩哪些目标？';
}
function verificationFor(diagnosis: Diagnosis, layer: number): string {
  if (diagnosis.facts.implicationKind === 'premise' && diagnosis.rule?.id === 'term.missing_arguments') {
    return '先猜猜还缺什么，再试着用这条规则。看 Lean 留下的目标，和你刚才猜的一样吗？';
  }
  if (diagnosis.inputIssue === 'rewrite_non_equality') {
    return [
      '只确认方括号里的类型已经读懂，不要同时修改证明的其他部分。',
      '修改后检查原来的“需要等式或等价关系”报错是否消失。',
      '修改后观察 Lean 是否接受这一步，以及目标是否变成了你预计的替换结果。',
    ][layer - 1];
  }
  if (!diagnosis.rule) return '重新分析后，观察 Lean 是否仍把错误标在同一行；如果位置变化，先按新的错误重新判断。';
  if (layer === 1) return '把右侧「目标」后面的命题与 Lean InfoView 中 ⊢ 后面的命题对照。';
  if (diagnosis.signature.family === 'induction_weak_hypothesis') {
    return '在出错分支查看归纳假设的类型，确认它能取这一步需要的变量值。';
  }
  switch (diagnosis.signature.tactic) {
    case 'rw': case 'erw': case 'nth_rw': case 'rewrite':
      return '修改后等待 Lean 重新检查，确认原来的改写报错消失，并观察目标中对应的子表达式是否发生预期变化。';
    case 'apply':
      return '修改后看当前目标是否被引理结论接住；如果出现新的前提目标，说明结论已经匹配，可以继续处理前提。';
    case 'exact':
      return '修改后确认类型不匹配报错消失；如果仍报错，比较 Lean 显示的实际类型和当前目标。';
    case 'simp': case 'simp_all': case 'simpa':
      return '修改后检查目标是否减少，以及剩下的目标是否正好对应你还没有提供的事实或结构。';
    default:
      return '修改后让 Lean 重新检查，只根据目标或报错的实际变化决定下一步。';
  }
}
let validationCaches = new WeakMap<ExperimentPort, Map<string, Promise<unknown>>>();

export function clearHintValidationCache(): void { validationCaches = new WeakMap(); }
function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw Object.assign(new Error('分析已取消'), { name: 'AbortError' });
}
function cacheKey(snapshot: AnalysisSnapshot): string {
  return createHash('sha256').update(JSON.stringify([
    snapshot.uri, snapshot.environmentFingerprint, snapshot.documentVersion,
    snapshot.position, snapshot.source, snapshot.goals,
  ])).digest('hex');
}
async function cached<T>(port: ExperimentPort, key: string, signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T> {
  cancelled(signal);
  let cache = validationCaches.get(port);
  if (!cache) { cache = new Map(); validationCaches.set(port, cache); }
  let promise = cache.get(key) as Promise<T> | undefined;
  if (!promise) {
    promise = run();
    cache.set(key, promise);
    if (cache.size > 256) cache.delete(cache.keys().next().value!);
    promise.catch(() => cache!.delete(key));
  }
  const value = await promise;
  cancelled(signal);
  return value;
}
function escapeRegex(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function namePattern(name: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}_'.])${escapeRegex(name)}(?![\\p{L}\\p{N}_'.])`, 'gu');
}
function mentioned(text: string, name: string): boolean { return namePattern(name).test(text); }
function words(text: string): string[] { return text.match(/[A-Za-z_][A-Za-z0-9_']*(?:\.[A-Za-z_][A-Za-z0-9_']*)*/g) ?? []; }
function compact(text: string): string { return text.replace(/\s+/g, ' ').trim(); }

function matchAssignments(snapshot: AnalysisSnapshot, diagnosis: Diagnosis, typeInfo: LemmaInfo, layer: number, allowedName?: string): Record<string, string> {
  if (diagnosis.facts.matchStatus !== 'matched' || typeof diagnosis.facts.matchAssignments !== 'string') return {};
  try {
    const value: unknown = JSON.parse(diagnosis.facts.matchAssignments);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const entries = Object.entries(value);
    const binders = new Set(typeInfo.binders.map(b => b.name));
    if (entries.length > 64 || entries.some(([name, term]) => !binders.has(name) || typeof term !== 'string' || term.length > 2000)) return {};
    const checked: Record<string, string> = Object.create(null);
    for (const [name, term] of entries) {
      const text = term as string;
      // Names removed by the teaching gate must not re-enter through assignment values.
      if (redact(text, snapshot, layer, allowedName) === text) checked[name] = text;
    }
    return checked;
  } catch { return {}; }
}

async function safeExistingLemma(snapshot: AnalysisSnapshot, candidate: LemmaInfo, port: ExperimentPort, signal?: AbortSignal): Promise<LemmaInfo | undefined> {
  const shortName = candidate.name.split('.').at(-1)!;
  // A namespace-open alias is allowed only after Lean confirms its resolution.
  const writtenName = mentioned(snapshot.tactic, candidate.name) ? candidate.name
    : mentioned(snapshot.tactic, shortName) ? shortName
    : candidate.local && snapshot.tactic.includes(`${candidate.name}.`) ? candidate.name : undefined;
  if (!writtenName || !/^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(writtenName)) {
    port.recordHintRedaction?.('name-not-in-original-tactic'); return undefined;
  }
  const verdict = await cached<{ lemma?: LemmaInfo; reason?: string }>(port, `${cacheKey(snapshot)}:name:${candidate.name}:${writtenName}`, signal, async () => {
    try {
      const actual = await port.inspectName(snapshot, writtenName, signal);
      if (!actual || actual.name !== candidate.name) return { reason: 'name-not-verified' };
      if (actual.hasSorry === true) return { reason: 'name-depends-on-unfinished-proof' };
      for (const code of [`rw [${writtenName}]`, `apply ${writtenName}`, `exact ${writtenName}`]) {
        cancelled(signal);
        const result = await port.experiment(snapshot, { id: 'hint-name-check', code }, signal);
        // Inconclusive checks fail closed. A successful apply with premises is not a complete proof.
        if (result.status === 'timeout' || result.status === 'error') return { reason: 'name-check-inconclusive' };
        if (result.closed || (result.status === 'accepted' && result.remainingGoals.length === 0)) return { reason: 'name-closes-goal' };
      }
      return { lemma: { ...actual, name: writtenName } };
    } catch (error) {
      cancelled(signal);
      return { reason: 'name-check-inconclusive' };
    }
  });
  if (verdict.reason) port.recordHintRedaction?.(verdict.reason);
  return verdict.lemma;
}

function fields(snapshot: AnalysisSnapshot, diagnosis: Diagnosis): Record<string, string> {
  const result: Record<string, string> = {
    goal: snapshot.goals[0]?.type ?? '当前目标',
    goal_subterm: snapshot.goals[0]?.type ?? '当前目标',
    target_type: snapshot.goals[0]?.type ?? '当前目标',
  };
  for (const [name, value] of Object.entries(diagnosis.facts)) {
    if (allowedFields.has(name) && typeof value === 'string' && value.length <= 1000) result[name] = value;
  }
  // The enclosing source of truth is the Lean snapshot; templates cannot replace the whole goal.
  result.goal = snapshot.goals[0]?.type ?? '当前目标';
  result.target_type = result.goal;
  const lemma = snapshot.lemmas[0];
  if (lemma) {
    result.lemma_pattern = lemma.lhs ?? lemma.conclusion;
    result.lemma_conclusion = lemma.conclusion;
    result.source_type = lemma.type;
  }
  if (typeof diagnosis.facts.subjectType === 'string') result.source_type = diagnosis.facts.subjectType;
  return result;
}

function redact(text: string, snapshot: AnalysisSnapshot, layer: number, allowedName?: string): string {
  let result = text;
  for (const lemma of snapshot.lemmas) {
    if (layer === 1 || lemma.name !== allowedName) result = result.replace(namePattern(lemma.name), lemma.local ? '该假设' : '该引理');
  }
  if (layer === 1) for (const tactic of tactics) result = result.replace(namePattern(tactic), '当前操作');
  return result;
}

async function safeText(text: string, snapshot: AnalysisSnapshot, layer: number, allowedName: string | undefined, port: ExperimentPort, signal?: AbortSignal, fallback = fallbacks[layer - 1]): Promise<string> {
  const redacted = redact(text, snapshot, layer, allowedName);
  // A hand-written template may contain an accidental solution just as model output could.
  // Unknown identifiers are rejected rather than implicitly treated as prose.
  const contextWords = new Set(words(snapshot.goals.map(g => [g.type, ...g.hypotheses.flatMap(h => [h.name, h.type])].join(' ')).join(' ')));
  for (const word of words(redacted)) {
    if (genericWords.has(word) || contextWords.has(word) || (layer > 1 && tactics.has(word)) || word === allowedName) continue;
    port.recordHintRedaction?.('unverified-identifier');
    return fallback;
  }
  const snippets = [...redacted.matchAll(/```(?:lean)?\s*([\s\S]*?)```|`([^`\n]+)`/g)].map(m => (m[1] ?? m[2]).trim());
  // Also catch bare executable suggestions; Markdown fences must not be the only gate.
  for (const match of redacted.matchAll(/\b(?:exact|apply|rw|nth_rw|simp|simpa|refine|show|unfold|intro|revert|push_cast)\s+(?=[A-Za-z_0-9([{])[^。；，\n`]+/g)) snippets.push(match[0].trim());
  for (const match of redacted.matchAll(/\b(?:rfl|assumption|omega|decide|aesop|ring|noncomm_ring|group|norm_num|constructor)\b/g)) snippets.push(match[0]);
  for (const code of new Set(snippets)) {
    if (!code) continue;
    try {
      const result = await cached(port, `${cacheKey(snapshot)}:code:${code}`, signal,
        () => port.experiment(snapshot, { id: 'hint-code-check', code }, signal));
      if (result.closed || (result.status === 'accepted' && result.remainingGoals.length === 0)) {
        port.recordHintRedaction?.('code-closes-goal'); return fallback;
      }
      if (result.status === 'timeout' || result.status === 'error') {
        port.recordHintRedaction?.('code-check-inconclusive'); return fallback;
      }
    } catch {
      cancelled(signal);
      port.recordHintRedaction?.('code-check-inconclusive');
      return fallback;
    }
  }
  return redacted;
}

function makeBox(snapshot: AnalysisSnapshot, diagnosis: Diagnosis, layer: number, lemma?: LemmaInfo): BoxSpec {
  const localName = diagnosis.facts.rwLocation === 'hypothesis' && typeof diagnosis.facts.rwHypothesis === 'string' ? diagnosis.facts.rwHypothesis : undefined;
  const localTarget = localName ? snapshot.goals[0]?.hypotheses.find(h => h.name === localName) : undefined;
  const goal = localTarget?.type ?? snapshot.goals[0]?.type ?? '无法取得当前目标';
  const targetLabel = localTarget ? '正在改写的局部假设' : undefined;
  const literal = typeof diagnosis.facts.literal === 'string' ? diagnosis.facts.literal : undefined;
  const highlight = literal && /^\d+$/.test(literal) && goal.includes(literal) ? { target: literal } : undefined;
  if (diagnosis.facts.rwLocation === 'multiple') return {
    usage: 'goal', inputs: [], output: '', target: redact(goal, snapshot, layer), assigned: {},
    modelLimitNote: '本次改写涉及多个位置；图中只显示当前目标，无法用一个方框代表所有局部假设的匹配。',
  };
  const subterm = diagnosis.facts.goal_subterm;
  const focus = typeof subterm === 'string' && subterm && goal.includes(subterm)
    && goal.indexOf(subterm) === goal.lastIndexOf(subterm) ? redact(subterm, snapshot, layer, lemma?.name) : undefined;
  if (layer === 1 || !snapshot.lemmas[0]) {
    return { usage: 'goal', inputs: [], output: '', target: redact(goal, snapshot, layer), targetLabel, highlight, focus, assigned: {},
      pattern: typeof subterm === 'string' && compact(goal).includes(compact(subterm)) ? redact(subterm, snapshot, layer) : undefined };
  }
  const original = snapshot.lemmas[0];
  const typeInfo = lemma ?? original;
  const usage: BoxSpec['usage'] = diagnosis.signature.family === 'rw_failure' ? 'rw' : diagnosis.signature.tactic === 'apply' ? 'apply' : diagnosis.signature.tactic === 'exact' ? 'exact' : 'goal';
  if (usage === 'goal') return {
    usage: 'goal', inputs: [], output: '', target: redact(goal, snapshot, layer), targetLabel, highlight, assigned: {},
    modelLimitNote: '当前操作作用于整个证明状态，图中展示目标结构；它没有引理那样的参数与返回结论。',
  };
  const subjectType = typeof diagnosis.facts.subjectType === 'string' ? diagnosis.facts.subjectType : undefined;
  const subjectConclusion = typeof diagnosis.facts.subjectConclusion === 'string' ? diagnosis.facts.subjectConclusion : undefined;
  const reverse = diagnosis.facts.rwReverse === true;
  const rwPattern = typeof diagnosis.facts.rwPattern === 'string' ? diagnosis.facts.rwPattern : reverse ? typeInfo.rhs : typeInfo.lhs;
  const rwReplacement = typeof diagnosis.facts.rwReplacement === 'string' ? diagnosis.facts.rwReplacement : reverse ? typeInfo.lhs : typeInfo.rhs;
  if (usage === 'exact' && !subjectType) return {
    usage: 'goal', inputs: [], output: '', target: redact(goal, snapshot, layer), assigned: {},
    modelLimitNote: '暂时未取得所给项的完整类型，因此这里只显示当前目标。',
  };
  const note = diagnosis.facts.modelLimitNote;
  const mismatch = diagnosis.facts.mismatchDetail;
  const box: BoxSpec = {
    usage,
    name: lemma?.name,
    courseSections: lemma ? courseSectionsForApi(original.name) : undefined,
    realSignature: lemma ? `${lemma.name} : ${lemma.type}` : undefined,
    inputs: usage === 'exact' ? [] : typeInfo.binders.map(b => ({ ...b, type: redact(b.type, snapshot, layer, lemma?.name) })),
    pattern: redact(usage === 'rw' ? rwPattern ?? typeInfo.conclusion : usage === 'exact' ? subjectType! : subjectConclusion ?? typeInfo.conclusion, snapshot, layer, lemma?.name),
    output: redact(usage === 'rw' ? rwReplacement ?? typeInfo.conclusion : subjectConclusion ?? typeInfo.conclusion, snapshot, layer, lemma?.name),
    target: redact(goal, snapshot, layer, lemma?.name),
    focus,
    targetLabel,
    occurrenceNote: diagnosis.signature.tactic === 'nth_rw' && Array.isArray(diagnosis.facts.rwOccurrences)
      && diagnosis.facts.rwOccurrences.length > 0 && diagnosis.facts.rwOccurrences.every(n => /^[1-9]\d*$/.test(n))
      ? `本次只选择第 ${diagnosis.facts.rwOccurrences.join('、')} 处匹配。图展示匹配形状，不把表达式中的文字位置当作 Lean 的出现次数。` : undefined,
    comparison: typeof mismatch === 'string' && diagnosis.facts.matchStatus === 'mismatch' ? redact(mismatch, snapshot, layer, lemma?.name) : undefined,
    assigned: matchAssignments(snapshot, diagnosis, typeInfo, layer, lemma?.name),
    modelLimitNote: typeof note === 'string' ? note : '这是 Lean 返回的真实类型结构。定义展开、改写的依赖关系和实例搜索不完全由方框表达。',
  };
  if (literal && /^\d+$/.test(literal)) box.highlight = {
    target: box.target.includes(literal) ? literal : undefined,
    pattern: box.pattern?.includes(literal) ? literal : undefined,
  };
  // Third-layer direction is a shape, never a candidate's name or implementation.
  if (layer === 3 && typeof diagnosis.facts.needed_shape === 'string') {
    box.comparison = `需要关注的形状：${redact(diagnosis.facts.needed_shape, snapshot, layer, lemma?.name)}`;
  }
  return box;
}

// Report the student's own term and Lean's trial result. The accepted trial
// replaces only the failed tactic and still leaves goals for the student.
function missingArgumentsHint(snapshot: AnalysisSnapshot, diagnosis: Diagnosis, layer: number): HintContent | undefined {
  if (diagnosis.rule?.id !== 'term.missing_arguments') return;
  const trial = diagnosis.evidence.find(e => e.candidate === 'term_apply' && e.status === 'accepted' && e.changed && !e.closed);
  const goal = snapshot.goals[0];
  if (!trial || !goal) return;
  // Lean puts the new goals first and appends the goals that were already waiting.
  const count = trial.remainingGoals.length - (snapshot.goals.length - 1);
  if (count < 1) return;
  const premises = trial.remainingGoals.slice(0, count).map(g => `「${g.type}」`).join('、');
  const first = trial.remainingGoals[0];
  const known = first.hypotheses.find(h => h.type === first.type && !h.name.includes('✝'));
  const term = snapshot.facts.subjectTerm;
  const written = typeof term === 'string' && term.length <= 160 && !/[\r\n]/.test(term)
    ? `「${term}」` : undefined;
  const trialInstruction = written ? `输入「apply (${term})」` : '复制左侧报错行，把开头的 exact 改成 apply';
  const index = layer - 1;
  return {
    title: '已有表达式还缺前提',
    question: [
      `要让${written ?? '报错行里 exact 后面的表达式'}证明「${goal.type}」，还需要证明什么？`,
      `先处理第一个子目标「${first.type}」。已知条件里有这个类型吗？`,
      `如果已经有了${premises}的证明，最后能得到哪个结论？`,
    ][index],
    text: `Lean 试过把 exact 换成 apply。它产生了 ${count} 个子目标 ${premises}。`,
    nextStep: [
      `点「在尝试区试一步」，${trialInstruction}，再点「用 Lean 检查」。应看到${premises}。`,
      known ? `在 Lean InfoView 的已知条件中找到「${known.name} : ${known.type}」。冒号后面的类型和第一个子目标相同。`
        : `在尝试结果的「修改后」找到第一个子目标「${first.type}」。到 Lean InfoView 检查已有条件能否证明它。`,
      `把通过检查的 apply 写法替换左侧报错行，再在下一行证明「${first.type}」。`,
    ][index],
    why: `exact 要求后面已经有「${goal.type}」的完整证明。apply 先匹配这个结论，再把缺少的前提列成子目标。`,
    verification: `点「用 Lean 检查」后，「修改后」应列出${premises}。先完成列表中的第一个目标。`,
  };
}

function distributedHypothesisHint(snapshot: AnalysisSnapshot, diagnosis: Diagnosis, layer: number): HintContent | undefined {
  if (diagnosis.rule?.id !== 'rw.distributive_structure' || diagnosis.facts.rwLocation !== 'hypothesis') return;
  const trial = diagnosis.evidence.find(e => e.candidate === 'rw_distribute' && e.status === 'accepted' && !e.closed);
  const { rwHypothesis: name, rwPattern: pattern } = diagnosis.facts;
  const before = snapshot.goals[0]?.hypotheses.find(h => h.name === name);
  const after = trial?.remainingGoals[0]?.hypotheses.find(h => h.name === name);
  if (!before || !after || typeof pattern !== 'string') return;
  return {
    title: `先在假设 ${before.name} 里用分配律`,
    question: `假设「${before.name}」原来是「${before.type}」。要改写的「${pattern}」在哪个乘积展开后才会出现？`,
    text: `Lean 试过先用分配律，再执行原改写。假设「${before.name}」变成了「${after.type}」。`,
    nextStep: [
      `原命令末尾的 at ${before.name} 表示要改假设「${before.name}」。先在「${before.type}」里找带括号的乘法。`,
      `用分配律把假设「${before.name}」里的乘法拆开。展开后先确认「${pattern}」已经单独出现，再用原来的等式改写。`,
      `把通过 Lean 检查的展开指令写回报错行，再把原来的改写指令接在下一行。完成后查看假设「${before.name}」的新类型。`,
    ][layer - 1],
    why: `原来的改写要在假设「${before.name}」里找到「${pattern}」。分配律把括号展开后，这个乘积才会单独出现。`,
    verification: `展开并运行原改写后，「修改后」应把假设「${before.name}」列为「${after.type}」。`,
  };
}

/** The only boundary between internal experiments and student-visible content. */
export async function composeHint(snapshot: AnalysisSnapshot, diagnosis: Diagnosis, requestedLayer: number, port: ExperimentPort, signal?: AbortSignal): Promise<HintViewModel> {
  const view = await localHint(snapshot, diagnosis, requestedLayer, port, signal);
  if (view.status === 'hint' && view.box) {
    const clean = (text: string) => redact(text, snapshot, view.layer, view.box?.name);
    const exercise = everydayExercise(snapshot, diagnosis, view.box);
    if (exercise && clean(exercise.transfer.setup) === exercise.transfer.setup) view.everyday = exercise;
    view.board = reasoningBoard(diagnosis, view.box, clean, view.everyday);
    alignBoardHint(view, diagnosis);
  }
  return view;
}

async function localHint(snapshot: AnalysisSnapshot, diagnosis: Diagnosis, requestedLayer: number, port: ExperimentPort, signal?: AbortSignal): Promise<HintViewModel> {
  cancelled(signal);
  const layer = Math.max(1, Math.min(3, Math.trunc(requestedLayer) || 1));
  if (diagnosis.verifiedRepair) {
    const view = diagnosticHint(snapshot, snapshot.diagnostic.message, layer);
    const box = makeBox(snapshot, diagnosis, layer);
    const pattern = box.pattern ?? redact(String(diagnosis.facts.rwPattern ?? '改写模式'), snapshot, layer);
    const target = box.target;
    const reversed = diagnosis.verifiedRepair === 'rw_reverse_rhs';
    const thirdAction = diagnosis.verifiedRepair === 'rw_swap_arguments'
      ? '保留改写方向，试着对调引理里的两个参数。再看改写是否发生在你原来想处理的位置。'
      : '保留改写方向，只调整决定匹配内容的那个参数。用目标里实际出现的内容再试一次。';
    const nextStep = reversed ? [
      `把当前要找的「${pattern}」和等号右边摆在一起读。`,
      '把方括号里等式的另一边也读出来，看看它能否对上目标右边。',
      '在目标右边单独试反向改写，检查改写后的式子。',
    ] : [
      `Lean 正在「${target}」里找「${pattern}」。圈出你原来想替换的那一项。`,
      '把鼠标移到引理上，读出它两边的式子。找出哪个参数决定了箭头要找的内容。',
      thirdAction,
    ];
    return {
      ...view, box, status: 'hint', layer, canAdvance: layer < 3, guidanceSource: 'lean-experiment',
      title: reversed ? '把目标右边单独拿出来比较' : '核对填给引理的参数',
      question: (reversed
        ? ['等号右边有你现在要找的那一段吗？', '引理的另一边和目标右边有哪些相同的部分？', '换方向后，目标右边会变成什么？']
        : ['你本来是想改等号哪一边的哪一项？', '现在找的是你填入的第几个参数？', '要让改写找到你想处理的那一项，哪一个参数该改？'])[layer - 1],
      nextStep: nextStep[layer - 1],
      text: reversed ? 'Lean 在目标右侧验证了反向改写。' : 'Lean 验证了保留原方向、调整参数可以推进这一步。',
      why: reversed ? '反向使用等式时，等式原来的右边成了要找的内容。' : '参数一旦填进去，Lean 就按代入后的等式去找。引理本身可以成立，但代入后得到的匹配内容可能不在目标里。',
      verification: '只改这一步。检查红线是否消失，再读一遍修改后留下的目标。',
      evidence: [{label:'Lean 对照实验', result: reversed ? '仅在目标右边试反向改写，结果有进展' : '只改显式参数，结果有进展'}],
    };
  }
  if (diagnosis.inputIssue === 'implication_converse') {
    const target = redact(snapshot.goals[0].type, snapshot, layer);
    const source = redact(String(diagnosis.facts.subjectType ?? ''), snapshot, layer);
    const index = layer - 1;
    return {
      sessionId: '', status: 'hint', layer, canAdvance: layer < 3,
      title: ['看清起点', '两句话的方向', '找反方向的依据'][index],
      question: ['要证明目标里的这句话，该从哪一边的条件出发？', '手里的规则和目标，箭头左边是同一句话吗？',
        '有没有另一条条件，能帮你从目标的左边走到右边？'][index],
      text: ['把箭头读成“如果……那么……”。', '这两句话刚好把条件和结果换了个位置。',
        '已知一个方向，一般不能直接推出另一个方向。'][index],
      nextStep: ['先读目标。用“如果”接箭头左边的内容，用“那么”接右边。',
        '把手里的规则也这样读一遍。看看两次“如果”后面分别跟的是什么。',
        '看看已知条件中有没有反过来的规则，或是一个双向关系。只有原来的单向规则时，先确认题目是否还缺条件。'][index],
      why: '一个方向的条件成立，不能保证反方向也成立。要从目标的起点出发，需要另外的依据。',
      verification: '把要用的规则和目标并排读，确认起点和终点都对得上，再让 Lean 检查。',
      box: { usage: layer === 1 ? 'goal' : 'exact', target, inputs: [], output: layer === 1 ? '' : source,
        pattern: layer === 1 ? undefined : source, assigned: {} },
    };
  }
  if (diagnosis.inputIssue === 'rewrite_non_equality') {
    const inputType = typeof diagnosis.facts.rwInputType === 'string' ? diagnosis.facts.rwInputType : '';
    const typeMeaning = ['Nat', 'ℕ'].includes(inputType.trim()) ? '它表示一个自然数，' : '';
    const localName = diagnosis.facts.rwLocation === 'hypothesis' && typeof diagnosis.facts.rwHypothesis === 'string'
      ? diagnosis.facts.rwHypothesis : undefined;
    const localTarget = localName ? snapshot.goals[0]?.hypotheses.find(h => h.name === localName) : undefined;
    const bodies = [
      '先检查方括号里的那一项。改写需要一条说明“哪两边相等”的依据；Lean 检查后发现，当前项没有给出等式或等价关系。',
      `当前项的类型是「${inputType}」。${typeMeaning}没有说明哪个表达式可以替换成哪个表达式。改写需要的是等式或等价关系的证明。`,
      '先修正方括号里的输入。找到一条已证明的等式后，还要核对：它的一边是否与准备替换的表达式一致。',
    ];
    const steps = [
      '把鼠标停在方括号里的那一项上，查看冒号后面的类型：它表示一个数、一个函数，还是一条已经证明的关系？',
      '查看你准备使用的名字的类型，确认它最终给出“两边相等”或“两个命题等价”，而不是仅仅得到一个数。',
      '先说清楚“要把正在改写的表达式中的哪部分换成什么”，再据此核对所选等式；只修改方括号里的这一项，看看原报错是否消失。',
    ];
    const whys = [
      '先确认方括号里放的对象，才能判断问题来自对象本身，还是来自它与目标的匹配方式。',
      '类型决定一个对象能不能作为改写依据；先看类型可以避免把一个数或函数误当成等式。',
      '改写需要的是“两边相等”的关系，先明确替换方向才能选择形状正确的等式。',
    ];
    return {
      sessionId: '', status: 'hint', layer, title: ['先检查放进去的是什么', '看懂当前项的类型', '按需要的关系重新选择'][layer - 1],
      text: await safeText(bodies[layer - 1], snapshot, layer, undefined, port, signal),
      question: await safeText(questionFor(diagnosis, layer), snapshot, layer, undefined, port, signal),
      nextStep: await safeText(steps[layer - 1], snapshot, layer, undefined, port, signal, actionFallbacks[layer - 1]),
      why: whys[layer - 1],
      verification: verificationFor(diagnosis, layer),
      box: { usage: 'goal', inputs: [], output: '', target: redact(localTarget?.type ?? snapshot.goals[0]?.type ?? '无法取得当前目标', snapshot, layer),
        targetLabel: localTarget ? '正在改写的局部假设' : undefined, assigned: {},
        modelLimitNote: diagnosis.facts.rwLocation === 'multiple'
          ? '本次改写涉及多个位置；图中只显示当前目标，无法用一个方框代表所有局部假设的匹配。' : undefined },
      canAdvance: layer < 3,
    };
  }
  if (!diagnosis.rule) return diagnosticHint(snapshot, snapshot.diagnostic.message, layer);
  const evidence = diagnosis.rule.evidence_required.map((requirement, index) => {
    const status = diagnosis.evidence.find(e => e.candidate === requirement.candidate)?.status;
    return { label: `Lean 对照实验 ${index + 1}`, result: status === 'accepted' ? '已验证可行的局部操作' : status === 'rejected' ? '该次局部尝试未通过 Lean 检查' : '未取得确定结果' };
  });
  let safeLemma: LemmaInfo | undefined;
  if (layer > 1 && snapshot.lemmas[0]) safeLemma = await safeExistingLemma(snapshot, snapshot.lemmas[0], port, signal);
  const concrete = missingArgumentsHint(snapshot, diagnosis, layer) ?? distributedHypothesisHint(snapshot, diagnosis, layer);
  if (concrete) return {
    sessionId: '', status: 'hint', layer, canAdvance: layer < 3, ...concrete,
    box: makeBox(snapshot, diagnosis, layer, safeLemma), evidence, guidanceSource: 'lean-experiment',
  };
  const values = fields(snapshot, diagnosis);
  let missingField = false;
  const template = diagnosis.rule.hints[`L${layer}` as 'L1' | 'L2' | 'L3'];
  const composed = template.replace(/\{([a-z_]+)\}/g, (_match, name: string) => {
    if (!allowedFields.has(name) || values[name] === undefined) { missingField = true; return ''; }
    return values[name];
  });
  if (missingField) port.recordHintRedaction?.('missing-template-field');
  let body = missingField ? fallbacks[layer - 1] : composed;
  if (layer === 1) {
    const local = diagnosis.facts.rwLocation === 'hypothesis' && typeof diagnosis.facts.rwHypothesis === 'string'
      ? snapshot.goals[0]?.hypotheses.find(h => h.name === diagnosis.facts.rwHypothesis)?.type : undefined;
    const target = local ?? snapshot.goals[0]?.type ?? '';
    const subterm = diagnosis.facts.goal_subterm;
    const literal = diagnosis.facts.literal;
    const position = diagnosis.facts.position;
    if (typeof subterm === 'string' && subterm.length <= 240 && compact(target).includes(compact(subterm)) &&
        typeof literal === 'string' && /^\d+$/.test(literal) && subterm.includes(literal) &&
        typeof position === 'string' && /^(?:加号|乘号)?(?:左边|右边)$/.test(position)) {
      body = `${local ? '正在改写的假设' : '目标'}中的「${subterm}」里，${literal} 在${position}。`;
    }
  }
  const text = await safeText(body, snapshot, layer, safeLemma?.name, port, signal);
  const stepTemplate = diagnosis.rule.next_steps?.[`L${layer}` as 'L1' | 'L2' | 'L3'] ?? actionFallbacks[layer - 1];
  let missingStepField = false;
  const step = stepTemplate.replace(/\{([a-z_]+)\}/g, (_match, name: string) => {
    if (!allowedFields.has(name) || values[name] === undefined) { missingStepField = true; return ''; }
    return values[name];
  });
  if (missingStepField) port.recordHintRedaction?.('missing-step-field');
  const nextStep = await safeText(missingStepField ? actionFallbacks[layer - 1] : step,
    snapshot, layer, safeLemma?.name, port, signal, actionFallbacks[layer - 1]);
  const why = await safeText(whyFor(diagnosis, layer), snapshot, layer, safeLemma?.name, port, signal,
    '这一步是为了把当前目标与 Lean 已确认的差异对应起来。');
  const box = makeBox(snapshot, diagnosis, layer, safeLemma);
  const question = await safeText(questionFor(diagnosis, layer, box), snapshot, layer, safeLemma?.name, port, signal,
    '目标中哪一部分与这一行的操作有关？');
  const verification = await safeText(verificationFor(diagnosis, layer), snapshot, layer, safeLemma?.name, port, signal,
    '修改后等待 Lean 重新检查，只根据实际目标变化决定下一步。');
  if (diagnosis.signature.tactic === 'exact' && layer > 1 && box.usage === 'goal') port.recordHintRedaction?.('missing-subject-type');
  // Apply the same conservative text filter to free-form explanatory strings inside the figure.
  if (box.comparison) box.comparison = await safeText(box.comparison, snapshot, layer, safeLemma?.name, port, signal);
  if (box.modelLimitNote) box.modelLimitNote = await safeText(box.modelLimitNote, snapshot, layer, safeLemma?.name, port, signal);
  cancelled(signal);
  return {
    sessionId: '', status: 'hint', layer,
    title: ['先看目标结构', '再看操作要求', '尝试调整方向'][layer - 1],
    text, question, nextStep, why, verification, box, canAdvance: layer < 3, evidence,
  };
}
