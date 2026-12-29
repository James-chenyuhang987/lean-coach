import { t } from '../i18n';
import catalog from '../../data/course-c02.json';
import type { AnalysisSnapshot, LemmaInfo } from './types';

const extra = {
  'Nat.add_zero':'自然数加零，零在右边', 'Nat.zero_add':'自然数加零，零在左边',
  'Nat.add_comm':'自然数加法交换律','Nat.mul_comm':'自然数乘法交换律',
  'Nat.add_assoc':'自然数加法结合律','Nat.mul_assoc':'自然数乘法结合律',
  'Nat.mul_zero':'自然数右乘零','Nat.zero_mul':'自然数左乘零',
  'Nat.succ_eq_add_one':'后继等于加一', 'Nat.add_succ':'加后继',
  sq_nonneg:'平方非负', abs_add_le:'绝对值三角不等式',abs_nonneg:'绝对值非负',
  dist_triangle:'距离三角不等式',dist_nonneg:'距离非负',dvd_trans:'整除传递',
  le_trans:'小于等于传递',lt_trans:'严格小于传递',le_antisymm:'反对称性，两边不等式推相等',
  min_le_left:'最小值不超过左边',min_le_right:'最小值不超过右边',
  le_max_left:'最大值不小于左边',le_max_right:'最大值不小于右边',
  mul_le_mul_of_nonneg_right:'不等式右乘非负数',mul_le_mul_of_nonneg_left:'不等式左乘非负数',
  'Real.exp_le_exp':'指数函数保序','Real.log_le_log':'对数函数保序',
  'And.left':'合取取左边','And.right':'合取取右边','And.intro':'合取构造',
  'Or.inl':'析取选左边','Or.inr':'析取选右边','Or.elim':'析取分类讨论',
  'Iff.mp':'等价从左推右','Iff.mpr':'等价从右推左','Iff.intro':'证明双向等价',
  'Exists.intro':'存在量词给出见证','not_forall':'否定全称量词',
  'Set.mem_union':'属于并集','Set.mem_inter_iff':'属于交集','Set.mem_diff':'属于差集',
  'Set.mem_iUnion':'属于大并集','Set.mem_iInter':'属于大交集','Set.ext':'集合相等，逐个元素比较',
  'Set.mem_image':'像集成员条件','Set.mem_preimage':'原像成员条件','Set.mem_range':'值域成员条件',
  'Set.inter_subset_left':'交集是左侧的子集','Set.inter_subset_right':'交集是右侧的子集',
  'Set.subset_union_left':'左侧是并集的子集','Set.subset_union_right':'右侧是并集的子集',
  funext:'函数相等，逐点比较','Function.leftInverse_invFun':'单射的左逆','Function.invFun_eq':'已知原像时的逆函数',
  'Function.Injective.comp':'单射复合','Function.Surjective.comp':'满射复合',
  if_pos:'分段函数条件成立',if_neg:'分段函数条件不成立'
};
const aliases:Record<string,string> = {
  add_comm:'加法交换律',mul_comm:'乘法交换律',add_assoc:'加法结合律',mul_assoc:'乘法结合律',
  mul_add:'左乘分配律',add_mul:'右乘分配律',add_zero:'右加零',zero_add:'左加零',pow_two:'平方展开',
};
// Search both vocabularies in either UI language. Local names and types are
// supplied by Lean and must never be translated.
const purposes: Record<string,string> = {
  mul_comm:'Commutativity of multiplication', mul_assoc:'Associativity of multiplication',
  mul_add:'Left distributivity over addition', add_mul:'Right distributivity over addition',
  add_assoc:'Associativity of addition', two_mul:'Twice a term as a sum', pow_two:'Expand a square',
  mul_sub:'Distribute multiplication over subtraction', add_sub:'Regroup addition and subtraction',
  sub_sub:'Regroup successive subtractions', add_zero:'Add zero on the right', sub_self:'Subtract a term from itself',
  add_comm:'Commutativity of addition', zero_add:'Add zero on the left', neg_add_cancel:'Cancel the additive inverse on the left',
  mul_one:'Multiply by one on the right', one_mul:'Multiply by one on the left', sub_eq_add_neg:'Subtract by adding a negative',
  inv_mul_cancel:'Cancel the multiplicative inverse on the left', add_neg_cancel:'Cancel the additive inverse on the right',
  neg_add_cancel_left:'Cancel opposite terms on the left', add_neg_cancel_right:'Cancel opposite terms on the right',
  add_left_cancel:'Cancel a shared left summand', add_right_cancel:'Cancel a shared right summand',
  mul_zero:'Multiply by zero on the right',zero_mul:'Multiply by zero on the left',
  neg_eq_of_add_eq_zero:'A zero sum gives an additive inverse',eq_neg_of_add_eq_zero:'Solve a zero sum for the first term',
  neg_zero:'The negative of zero',neg_neg:'Double negation',self_sub:'Subtract a term from itself',
  one_add_one_eq_two:'One plus one is two',mul_inv_cancel:'Cancel the inverse on the right',
  mul_inv_rev:'Reverse factors in the inverse of a product',succ_eq_add_one:'Successor as addition by one',
  add_succ:'Add a successor',sq_nonneg:'A square is nonnegative',abs_add_le:'Triangle inequality for absolute values',
  abs_nonneg:'Absolute value is nonnegative',dist_triangle:'Triangle inequality for distance',dist_nonneg:'Distance is nonnegative',
  dvd_trans:'Transitivity of divisibility',le_trans:'Transitivity of ≤',lt_trans:'Transitivity of <',
  le_antisymm:'Antisymmetry proves equality from two inequalities',min_le_left:'Minimum is at most the left argument',
  min_le_right:'Minimum is at most the right argument',le_max_left:'Left argument is at most the maximum',
  le_max_right:'Right argument is at most the maximum',mul_le_mul_of_nonneg_right:'Multiply an inequality by a nonnegative right factor',
  mul_le_mul_of_nonneg_left:'Multiply an inequality by a nonnegative left factor',
  exp_le_exp:'Monotonicity of the exponential',log_le_log:'Monotonicity of the logarithm',
  'And.left':'Left conjunct', 'And.right':'Right conjunct','And.intro':'Prove a conjunction',
  'Or.inl':'Prove a disjunction on the left','Or.inr':'Prove a disjunction on the right','Or.elim':'Split a disjunction into cases',
  'Iff.mp':'Equivalence from left to right','Iff.mpr':'Equivalence from right to left','Iff.intro':'Prove both directions of an equivalence',
  'Exists.intro':'Give an existential witness',not_forall:'Negate a universal quantifier',
  mem_union:'Union membership',mem_inter_iff:'Intersection membership',mem_diff:'Set difference membership',
  mem_iUnion:'Indexed union membership',mem_iInter:'Indexed intersection membership',ext:'Set equality by extensionality',
  mem_image:'Image membership',mem_preimage:'Preimage membership',mem_range:'Range membership',
  inter_subset_left:'Intersection is a subset of the left set',inter_subset_right:'Intersection is a subset of the right set',
  subset_union_left:'Left set is a subset of the union',subset_union_right:'Right set is a subset of the union',
  funext:'Function extensionality from pointwise equality',leftInverse_invFun:'Left inverse of an injection',
  invFun_eq:'Inverse at a point in the range','Function.Injective.comp':'Composition of injective functions',
  'Function.Surjective.comp':'Composition of surjective functions',if_pos:'If condition is true',if_neg:'If condition is false'
};
function purposeEn(name:string) {
  const key = name.split('.').at(-1)!;
  const value = purposes[name] ?? purposes[key] ?? key.replaceAll('_',' ');
  return name.startsWith('Nat.') ? 'Natural numbers · '+value : value;
}
function searchTerms(text:string) {
  return text.toLowerCase().replace(/commutative|commutativity/g,'commutativ')
    .replace(/associative|associativity/g,'associativ').replace(/non[- ]negative/g,'nonnegative');
}
const index = new Map(catalog.apis.map(a=>[a.name,[aliases[a.name],a.purpose].filter(Boolean).join(' · ')]));
for(const [name,label] of Object.entries(extra)) index.set(name,label);
export const safeName = /^[\p{L}_][\p{L}\p{N}_']*(?:\.[\p{L}_][\p{L}\p{N}_']*)*$/u;
export function lookup(query:string, s?:Pick<AnalysisSnapshot, 'goals'|'lemmas'>) {
  const pool = new Map([...index].map(([name,zh]) => [name,t(zh,purposeEn(name))]));
  const goal = s?.goals[0];
  for (const h of goal?.hypotheses ?? []) if (safeName.test(h.name)) pool.set(h.name,t('当前条件 · ','Hypothesis · ')+h.type);
  for (const l of s?.lemmas ?? []) if (safeName.test(l.name) && !pool.has(l.name)) pool.set(l.name,l.type);
  const q=query.trim().toLowerCase();
  const tokens=searchTerms(q).split(/\s+/).filter(Boolean);
  const target=goal?.type ?? '';
  const relevant = new Set<string>();
  for(const [pattern,terms] of [
    [/\+ 0/,'Nat.add_zero add_zero'],[/0 \+/,'Nat.zero_add zero_add'],[/\+/,'add_comm add_assoc'],[/\*/,'mul_comm mul_assoc'],
    [/\* .*\+/,'mul_add add_mul'],[/\^ 2/,'sq_nonneg pow_two'],[/≤/,'le_trans le_antisymm'],[/∣/,'dvd_trans'],
    [/∩/,'Set.mem_inter_iff'],[/∪/,'Set.mem_union'],[/∈/,'Set.mem_image Set.mem_preimage'],[/∧/,'And.intro'],
    [/↔/,'Iff.intro Iff.mp Iff.mpr'],[/∨/,'Or.inl Or.inr'],[/∃/,'Exists.intro']
  ] as const) if(pattern.test(target)) for(const name of terms.split(' ')) relevant.add(name);
  const rows = [];
  for(const [name,purpose] of pool) {
    const text=searchTerms(name+' '+purpose+(index.has(name) ? ' '+index.get(name)+' '+purposeEn(name) : ''));
    let score = (goal?.hypotheses.some(h=>h.name===name && h.type===target) ? 60 : 0) +
      (relevant.has(name)? 10 : 0) + (name.startsWith('Nat.') && goal?.hypotheses.some(h=>/^(Nat|ℕ)$/.test(h.type)) ? 2 : 0);
    if(q) {
      if(name.toLowerCase()===q) score+=200;
      else if(tokens.every(t=>text.includes(t))) score+=100;
      else {
        const matches = [...q.matchAll(/(?=([\u4e00-\u9fff]{2}))/g)].map(m=>m[1]).filter(t=>text.includes(t));
        if (!matches.length) continue;
        score+=matches.length*15;
      }
    }
    rows.push({name,purpose,score});
  }
  return rows.sort((a,b)=>b.score-a.score).slice(0,30);
}
export function trialsFor(name:string, lemma:LemmaInfo) {
  if (!safeName.test(name) || lemma.hasSorry) return [];
  return [...(lemma.lhs && lemma.rhs ? ['rw ['+name+']','rw [← '+name+']'] : []),'apply '+name,'exact '+name];
}
