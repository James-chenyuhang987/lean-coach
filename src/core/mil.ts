import { generateCandidates } from './candidates';
import { completeApply } from './incompleteApply';
import type { AnalysisSnapshot, Candidate, ErrorSignature } from './types';

// Index the goal by Lean's elaborated constants. These labels guide candidate selection only. In particular, ∣, Even and membership can all reduce to ∃.
export const guidance = {
  evaluate: ['求值表达式有误', '这个表达式没有通过类型检查。用 #check 分别看各部分的类型，确认运算符能接收这两种输入。'],
  check: ['检查的名字未找到', '检查 #check 后的拼写和命名空间。用完整名称再试，并确认文件开头导入了对应模块。'],
  data: ['把数值当成了证明', '你给了一个数，Lean 需要的是当前命题成立的证据。'],
  even: ['偶数需要一个见证', '要说明一个数是偶数，先找出它的一半，再验证两个这样的数相加等于原数。'],
  monotone: ['比较指数或对数', '比较指数可以先比较指数里的数。对数保序还要先检查真数为正。'],
  order: ['不等式尚未成立', '对照两边的大小关系。严格不等式需要严格的依据，乘法还要检查因子的符号。'],
  extrema: ['检查上界和下界', '下确界不大于任意一边，上确界不小于任意一边。看目标要比较的是左边还是右边。'],
  distance: ['距离的界', '距离非负。若要经过中间点估计距离，检查三角不等式中各点的顺序。'],
  absolute: ['绝对值的界', '先看绝对值包住整个和，还是分别包住两项。三角不等式给出从前者到后者的上界。'],
  divides: ['整除关系', '要串起两条整除关系，第一条的被除数需要是第二条的除数。也可以给出相乘得到目标的因子。'],
  implication: ['还要引入条件或变量', '先取一个任意的对象，或假设箭头左边成立。再证明剩下的结论。'],
  specialize: ['全称条件需要具体对象', '条件对每个对象都成立。先把它用在目标里的那个对象上，再检查还缺哪些条件。'],
  witness: ['需要给出见证', '先指出哪个对象满足要求，再证明它符合条件。已有的存在条件可以先拆成对象和证据。'],
  negate: ['否定与矛盾', '证明 ¬P 时可以先假设 P。目标变成 False 后，找一条陈述和它的否定。'],
  pair: ['合取需要两份证据', 'P ∧ Q 要左右两边都成立。若手里已有合取，可以分别取出第一项和第二项。'],
  iff: ['等价有两个方向', '证明 P ↔ Q 要分别证明两个方向。使用已有等价时，mp 从左到右，mpr 从右到左。'],
  either: ['析取需要选对分支', '证明 P ∨ Q 只需证明一边。若已知的是 P ∨ Q，就分两种情况讨论。'],
  convergence: ['收敛证明的量词顺序', '先固定任意正误差 ε，再选起点 N。要对所有 n ≥ N 证明误差足够小。'],
  subset: ['子集要逐个元素证明', '任取左边集合中的一个元素，再证明它也属于右边的集合。'],
  sets: ['集合相等要比较成员', '任取一个元素，证明它属于左边当且仅当它属于右边。'],
  member: ['集合的成员条件', '属于交集要满足两个条件，属于并集只需满足一个。差集还要排除右边的集合。'],
  indexed: ['带指标的集合', '属于大并集要给出一个可行的下标。属于大交集则要检查任意下标。'],
  image: ['像集需要原像', '找一个属于原集合的输入，再证明它经过函数后恰好得到目标元素。'],
  preimage: ['原像的成员条件', '把这个输入送进函数，再检查输出是否属于目标集合。'],
  functions: ['函数相等要逐点比较', '任取一个输入，证明两个函数在这个输入上的输出相等。'],
  injective: ['单射从输出推回输入', '取两个输入并假设输出相等，接下来要推出这两个输入相等。'],
  surjective: ['满射要找原像', '先取一个任意输出，再给出能映到这个输出的输入。'],
  bijective: ['双射需要两个条件', '分别证明单射和满射。前者检查输入是否唯一，后者检查每个输出是否可达。'],
  inverse: ['逆函数需要条件', '要消去 g (invFun g x)，先证明 x 有原像。要消去 invFun g (g y)，可以使用 g 的单射性。'],
  piecewise: ['先确定分段函数的分支', '展开分段定义，再找出能决定 if 条件真假的假设。两种情况要分别使用对应的分支。'],
  local: ['检查已有条件', '对照当前目标和局部条件。若已经有完全相同的结论，可以直接交给 Lean。'],
} as const;
export type MilIssue = keyof typeof guidance;
const identifier = /^[\p{L}][\p{L}\p{N}_']*$/u;
const order = ['LE.le','LT.lt','GE.ge','GT.gt'];
const extrema = ['Min.min','Max.max'];
const functions: Record<string, MilIssue> = {
  'Function.Injective':'injective', 'Function.Surjective':'surjective', 'Function.Bijective':'bijective',
};

export function milIssue(s: AnalysisSnapshot): MilIssue | undefined {
  const f = s.facts;
  if (s.diagnostic.severity !== 1 || !(f.hasDiagnostic || f.hasCurrentDiagnostic)) return;
  if (!s.goals.length) {
    const command = s.source.split('\n')[s.diagnostic.range.start.line]?.trimStart() ?? '';
    if (/^#eval\b/.test(command) && /type mismatch|failed to synthesize|numerals are data/i.test(s.diagnostic.message)) return 'evaluate';
    if (/^#check\b/.test(command) && /^unknown (identifier|constant)/i.test(s.diagnostic.message)) return 'check';
    return;
  }
  if (!f.hasDiagnostic || !s.tacticRange || s.inductionRange || f.directTermProof || f.rwTerm ||
      f.simpLocation === 'hypothesis' || f.simpLocation === 'multiple' || f.simpCanReplay === false ||
      f.implicationKind === 'converse' || /^(unknown |unexpected |no goals)/i.test(s.diagnostic.message)) return;
  const raw = String(f.goalForm), head = String(f.goalHead);
  const left = String(f.goalPenultimateForm), right = String(f.goalLastForm);
  const context = s.goals[0].hypotheses;
  if (/numerals are data/.test(s.diagnostic.message)) return 'data';
  if (raw === 'Even') return 'even';
  if (raw === 'Dvd.dvd') return 'divides';
  if (order.includes(raw)) {
    if (left === right && ['Real.exp','Real.log'].includes(left)) return 'monotone';
    if (left === 'Dist.dist' || right === 'Dist.dist') return 'distance';
    if (left === 'abs' || right === 'abs') return 'absolute';
    if (extrema.includes(left) || extrema.includes(right)) return 'extrema';
    return 'order';
  }
  if (raw === 'HasSubset.Subset') return 'subset';
  if (raw === 'Membership.mem') {
    if (left === 'Set.image' || left === 'Set.range') return 'image';
    if (left === 'Set.preimage') return 'preimage';
    if (left === 'Set.iUnion' || left === 'Set.iInter' || /(^|\.)sbSet$/.test(left)) return 'indexed';
    if (['Inter.inter','Union.union','SDiff.sdiff','Set.compl','Set.setOf'].includes(left)) return 'member';
    return;
  }
  if (raw === 'Eq') {
    if (f.equalityDomain === 'Set') return 'sets';
    if (f.equalityDomain === 'forall') return 'functions';
    if ([left,right].some(n => /(^|\.)sbFun$/.test(n) || n === 'ite')) return 'piecewise';
    if (f.usesInvFun) return 'inverse';
    if (extrema.includes(left) || extrema.includes(right)) return 'extrema';
  }
  if (Object.hasOwn(functions,raw)) return functions[raw];
  if (/(^|\.)ConvergesTo$/.test(raw) && head === 'forall') return 'convergence';
  if (['Not','Ne','False'].includes(raw)) return 'negate';
  if (head === 'forall') return 'implication';
  if (head === 'Exists') return 'witness';
  if (head === 'And' || head === 'Iff' || head === 'Or') return head === 'And' ? 'pair' : head === 'Iff' ? 'iff' : 'either';
  // A hypothesis merely being in scope is not evidence that it caused the error.
  const used = context.find(h=>h.name === String(f.subjectTerm).split(/[. ]/)[0]);
  if (used?.form === 'And') return 'pair';
  if (used?.form === 'Iff') return 'iff';
  if (used?.form === 'Or') return 'either';
  if (used?.form === 'forall' && raw !== 'Eq') return 'specialize';
  if (f.stateSelection === 'after-unsolved' || context.some(h=>h.type === s.goals[0].type)) return 'local';
}

/** Keep the established experiments and share their total budget. Only the
 * local Lean runner can promote a proposed step to a displayed repair. */
export function debugCandidates(s: AnalysisSnapshot, signature: ErrorSignature | undefined, budget: number): Candidate[] {
  const completion = completeApply(s);
  if (completion) return budget > 0 ? [completion] : [];
  const base = signature ? generateCandidates(s,signature,budget) : [];
  const issue = milIssue(s);
  const goal = s.goals[0];
  if (!issue || !goal || !s.facts.hasDiagnostic || !s.tacticRange || signature?.family === 'rw_failure') return base;
  const f = s.facts;
  const hs = goal.hypotheses.filter(h=>identifier.test(h.name)).reverse();
  const used = String(f.subjectTerm).split(/[. ]/)[0];
  const withForm = (form: string) => hs.filter(h=>h.form === form)
    .sort((a,b)=>Number(b.name===used)-Number(a.name===used)).slice(0,3).map(h=>h.name);
  const args = hs.filter(h=>!['forall','And','Or','Exists','Iff','Not'].includes(h.form ?? '') && h.type !== 'Prop').map(h=>h.name);
  const extra: Candidate[] = [];
  const add = (...codes: string[]) => {
    for (const code of codes) {
      if (extra.length >= budget || (f.stateSelection !== 'after-unsolved' && code === s.tactic.trim()) ||
          extra.some(c=>c.code === code)) continue;
      extra.push({ id: 'mil.' + issue + '.' + extra.length, code });
    }
  };
  const same = hs.find(h=>h.type === goal.type);
  if (same) add('exact ' + same.name);
  const fresh = (name: string) => {
    while (hs.some(h=>h.name === name)) name += '₁';
    return name;
  };
  const intro = (...names: string[]) => add('intro ' + names.map(fresh).join(' '));
  const pair = () => add('constructor <;> assumption','constructor');
  const either = () => add('left; assumption','right; assumption');
  const left = f.goalPenultimateForm, right = f.goalLastForm;
  switch (issue) {
    case 'data': add('rfl','norm_num','decide'); break;
    case 'even': add('exact even_two_mul _','exact ⟨_, rfl⟩','simp [parity_simps]'); break;
    case 'monotone':
      if (left === 'Real.exp') add('apply Real.exp_le_exp.mpr <;> assumption','apply Real.exp_lt_exp.mpr <;> assumption','rw [Real.exp_le_exp]','rw [Real.exp_lt_exp]');
      else add('apply Real.log_le_log <;> assumption','apply Real.log_lt_log <;> assumption','apply Real.log_le_log','apply Real.log_lt_log');
      break;
    case 'order':
      if (right === 'HPow.hPow') add('exact sq_nonneg _','positivity');
      if (left === 'HMul.hMul' && right === 'HMul.hMul') add('apply mul_le_mul_of_nonneg_right <;> assumption','apply mul_le_mul_of_nonneg_left <;> assumption');
      add('linarith','positivity','omega','nlinarith'); break;
    case 'distance': add('exact dist_nonneg','apply dist_triangle','exact dist_self _'); break;
    case 'absolute': add('apply abs_add_le','apply abs_sub_le','exact abs_nonneg _','apply le_abs_self','linarith'); break;
    case 'extrema':
      if (f.goalForm === 'Eq') add('apply le_antisymm');
      if (left === 'Min.min') add('apply min_le_left','apply min_le_right','apply inf_le_left','apply inf_le_right');
      if (right === 'Max.max') add('apply le_max_left','apply le_max_right','apply le_sup_left','apply le_sup_right');
      if (right === 'Min.min') add('apply le_min','apply le_inf');
      if (left === 'Max.max') add('apply max_le','apply sup_le');
      break;
    case 'divides':
      for (const h of withForm('Dvd.dvd')) add('apply dvd_trans ' + h + ' <;> assumption');
      add('apply dvd_mul_left','apply dvd_mul_right','apply dvd_refl','apply dvd_mul_of_dvd_left','apply dvd_mul_of_dvd_right'); break;
    case 'implication': intro('x'); break;
    case 'convergence': intro('ε','hε'); break;
    case 'negate':
      if (f.goalForm === 'False') add('contradiction');
      else intro('h');
      break;
    case 'witness': {
      for (const h of withForm('Not')) add('exact not_forall.mp ' + h);
      for (const h of withForm('Exists')) add('rcases ' + h + ' with ⟨' + fresh('x') + ', ' + fresh('hx') + '⟩');
      if (/(^|\.)FnHas[UL]b$/.test(String(f.goalForm))) {
        const bounds = withForm('Real');
        if (bounds.length > 1) add('use ' + bounds[1] + ' + ' + bounds[0]);
      }
      const ns = withForm('Nat');
      if (ns.length > 1) {
        for (const [a,b] of [[ns[0],ns[1]],[ns[1],ns[0]]])
          add('exact ⟨max ' + a + ' ' + b + ', le_max_left _ _, le_max_right _ _⟩');
      }
      add('exact ⟨_, by assumption⟩');
      for (const x of args.slice(0,4)) add('exact ⟨' + x + ', by assumption⟩');
      add('exact ⟨_, rfl⟩','exact ⟨_, Or.inl (by assumption)⟩','exact ⟨_, Or.inr (by assumption)⟩'); break;
    }
    case 'pair': case 'iff':
      if (f.goalHead === 'And' || f.goalHead === 'Iff') pair();
      break;
    case 'either':
      if (f.goalHead === 'Or') either();
      break;
    case 'subset':
      if (left === 'Inter.inter') add('exact Set.inter_subset_left','exact Set.inter_subset_right');
      if (right === 'Union.union') add('exact Set.subset_union_left','exact Set.subset_union_right');
      intro('x','hx'); break;
    case 'sets': add('ext ' + fresh('x')); break;
    case 'functions': add('apply funext <;> assumption','funext ' + fresh('x')); break;
    case 'member':
      if (f.goalHead === 'Or') either();
      if (f.goalHead === 'And') pair();
      add('simp','tauto'); break;
    case 'indexed':
      if (left === 'Set.iInter') add('apply Set.mem_iInter.mpr <;> assumption','rw [Set.mem_iInter]');
      else {
        if (/(^|\.)sbSet$/.test(String(left))) add('rw [sbSet, Set.mem_iUnion]');
        add('apply Set.mem_iUnion_of_mem _ <;> assumption','rw [Set.mem_iUnion]');
      }
      break;
    case 'image': add('exact Set.mem_image_of_mem _ (by assumption)','exact Set.mem_range_self _','exact ⟨_, by assumption, rfl⟩','simp only [Set.mem_image, Set.mem_range]'); break;
    case 'preimage': add('assumption','simp only [Set.mem_preimage]'); break;
    case 'injective': intro('x','y','h'); break;
    case 'surjective': intro('y'); break;
    case 'bijective': pair(); break;
    case 'inverse':
      for (const h of withForm('Exists')) add('exact Function.invFun_eq ' + h);
      for (const h of withForm('Function.Injective')) add('exact Function.leftInverse_invFun ' + h + ' _');
      break;
    case 'piecewise': {
      const unfold = [left,right].some(n=>String(n).endsWith('sbFun')) ? 'sbFun, ' : '';
      for (const h of hs.filter(h=>['Membership.mem','Not'].includes(h.form ?? '')).slice(0,4))
        add('simp only [' + unfold + h.name + ', if_true, if_false]');
      add('split'); break;
    }
  }
  for (const h of withForm('And')) add('exact ' + h + '.1','exact ' + h + '.2');
  for (const h of withForm('Iff')) add('apply ' + h + '.mp <;> assumption','apply ' + h + '.mpr <;> assumption');
  if (issue === 'either') for (const h of withForm('Or')) add('rcases ' + h + ' with ' + fresh('hl') + ' | ' + fresh('hr'));
  if (issue === 'specialize') for (const h of withForm('forall')) add('apply ' + h);
  add('assumption');
  return [...extra, ...base.filter(b=>!extra.some(c=>c.code === b.code))].slice(0,budget);
}
