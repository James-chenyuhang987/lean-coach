import { t } from '../i18n';
import type { AnalysisSnapshot, Diagnosis, HintViewModel } from './types';

export interface Lesson {
  prompt: string;
  facts?: string[];
  choices?: string[];
  tool?: string;
  stage?: string;
}

export function isStarter(source: string): boolean {
  return /^-- Lean Coach 新手村\s*$/m.test(source);
}

// Only offer executable choices for the small, recognizable goal shapes.
// The trial runner remains the authority on whether a choice works.
export function lessonFor(view: HintViewModel, snapshot?: AnalysisSnapshot, diagnosis?: Diagnosis): Lesson {
  const fallback = { prompt: view.layer === 3 ? view.nextStep || view.title : view.question || view.title };
  const goal = snapshot?.goals[0];
  if (diagnosis?.inputIssue || !goal || !snapshot || snapshot.facts.directTermProof || view.guidanceSource === 'model') return fallback;
  const { facts } = snapshot;
  const usable = goal.hypotheses.filter(h => /^[a-zA-Z_][\w']*$/.test(h.name) && !['Prop','Type','Nat','ℕ'].includes(h.type));
  const known = usable.find(h => h.type === goal.type);
  const rule = usable.find(h => h.type.split(' → ').length === 2 && h.type.endsWith(' → ' + goal.type));
  const level = view.layer - 1;
  const starter = isStarter(snapshot.source);
  const stage = starter ? snapshot.source.split(/\r?\n/).slice(0, snapshot.position.line + 1)
    .reverse().find(line => /^-- [1-4] \/ 4 /.test(line))?.slice(3, 8) : undefined;
  const make = (tool: string, prompts: string[], choices: string[], focus = usable[0]): Lesson => ({
    stage, tool, prompt: prompts[level], choices: starter ? choices : undefined,
    facts: usable.filter((h, i) => i < 3 || h === focus).map(h => h.name + ' : ' + h.type)
  });
  if (['unsolved_goals', 'type_mismatch'].includes(String(facts.diagnosticKind)) || diagnosis?.rule?.id === 'term.missing_arguments') {
    if (known) {
      const options = usable.filter((h,i) => i < 2 || h === known).map(h => 'exact ' + h.name);
      return make('exact · 用已有的证据', [
        '哪一条的冒号右边和目标一样？', '找到相同的那一行，取冒号左边的名字。', '试试 exact ' + known.name + '。'
      ], options, known);
    }
    if (rule && /^[\w]+$/.test(goal.type)) {
      return make('apply · 从结果往回推', [
        '哪条规则的箭头指向目标？', '用 apply 加规则名，目标就变成箭头左边的条件。', '试试 apply ' + rule.name + '。'
      ], ['exact ' + rule.name, 'apply ' + rule.name], rule);
    }
    if (/^\w+ ∧ \w+$/.test(goal.type)) {
      return make('constructor · 把「并且」拆开', [
        '要证明两件事，先把目标拆成两份。', '拆开后，先证明 ∧ 左边，再证明右边。', '输入 constructor，看看 Lean 列出的两个目标。'
      ], ['constructor']);
    }
  }
  const equality = usable.find(h => h.name === facts.rwTerm && h.type.includes(' = '));
  if (equality && facts.rwLocation === 'goal' && diagnosis?.rule?.id === 'rw.reverse_direction') {
    const name = equality.name;
    return make('rw · 用等式替换', [
      '目标里出现了这条等式的哪一边？', '加 ← 从右往左换，省略它就从左往右换。',
      '试试 rw [' + (facts.rwReverse ? '' : '← ') + name + ']。'
    ], ['rw [' + name + ']', 'rw [← ' + name + ']'], equality);
  }
  return fallback;
}

export function retryCue(snapshot: AnalysisSnapshot, code: string, lesson?: Lesson): string {
  const goal = snapshot.goals[0];
  if (goal && lesson?.choices?.includes(code.trim())) {
    const evidence = goal.hypotheses.find(h => code.trim() === 'exact ' + h.name);
    if (evidence) return evidence.type.includes(' → ')
      ? t('这是一条规则。试试用 apply，看看它还需要什么。','This is a rule. Try apply to see which premises it needs.')
      : t(`${evidence.name} 证明的是 ${evidence.type}，现在要证明 ${goal.type}。`, `${evidence.name} proves ${evidence.type}. The current goal is ${goal.type}.`);
    if (code.trim().startsWith('rw ')) return t('换个方向试试。← 表示从等式右边往左换。','Try the other direction. ← rewrites from right to left.');
  }
  return t('展开报错，先看第一句，再改一处试试。','Expand the error, read the first line and change one thing.');
}
