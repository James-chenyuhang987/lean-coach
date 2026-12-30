import type { Issue } from './debug';
import type { AnalysisSnapshot } from './types';

// Only these fixed subcategories can be saved. No user terms enter a drill.
export function variantFor(issue: Issue, facts: AnalysisSnapshot['facts']) {
  if (issue === 'member') {
    switch (facts.goalPenultimateForm) {
      case 'Inter.inter': return 'intersection';
      case 'SDiff.sdiff': return 'difference';
      case 'Set.compl': return 'complement';
      case 'Set.setOf': return 'setOf';
    }
  }
  if (issue === 'pair' && facts.goalHead === 'And') return 'buildPair';
  if (issue === 'iff' && facts.goalHead === 'Iff') return 'buildIff';
  if (issue === 'indexed' && facts.goalPenultimateForm === 'Set.iInter') return 'everyIndex';
  if (issue === 'image' && facts.goalPenultimateForm === 'Set.range') return 'range';
}
export type Variant = NonNullable<ReturnType<typeof variantFor>>;
export type DrillKey = Exclude<Issue,'other'> | Variant;
function drill(given:string, goal:string, answer:string, distractor:string, hint:string, why:string) {
  return {given,goal,answer,distractor,hint,why};
}

// The exact text shown to the learner also forms the Lean regression suite.
export const drills: Record<DrillKey, ReturnType<typeof drill>> = {
  incompleteApply: drill('{α : Type} [Lattice α] (a b c : α) (h : a ≤ b) (k : a ≤ c)','a ≤ b ⊓ c','apply le_inf <;> assumption','apply inf_le_left','哪个引理能把右边的 ⊓ 拆成两个目标？','le_inf 让你分别证明 a ≤ b 和 a ≤ c，刚好可以用 h 和 k。'),
  side: drill('(n : ℕ)','0 + n = n','rw [Nat.zero_add]','rw [Nat.add_zero]','零在加号的哪一边？','zero_add 匹配左边的零。'),
  direction: drill('(a b : ℕ) (h : a = b) (ha : a = 0)','b = 0','rw [← h, ha]','rw [h, ha]','目标中只有 b。','先把 b 换成 a，再用 ha。'),
  pattern: drill('(a b : ℕ) (h : a = b) (ha : a = 0)','b = 0','rw [h] at ha; exact ha','rw [h]; exact ha','要替换的 a 在哪个条件里？','at ha 把改写限定在 ha 中。'),
  equality: drill('(x y : ℕ) (h : x = y)','x + 1 = y + 1','rw [h]','rw [x]','x 是数，哪一项说明了两边相等？','h 是等式，可以用来改写。'),
  premise: drill('(P Q : Prop) (f : P → Q) (hp : P)','Q','exact f hp','exact f','f 还在等一份 P 的证据。','把 hp 交给 f，得到 Q。'),
  converse: drill('(P Q : Prop) (f : P → Q) (g : Q → P) (hq : Q)','P','exact g hq','exact f hq','从 Q 出发，看看箭头左边。','g 接收 Q，返回 P。'),
  mismatch: drill('(P Q : Prop) (hp : P) (hq : Q)','Q','exact hq','exact hp','对照冒号后面的类型。','hq 的类型正好是 Q。'),
  local: drill('(P : Prop) (hp : P)','P','assumption','exact P','要证明的是 P，手里有它的证据吗？','assumption 找到了类型恰好是 P 的 hp。'),
  pending: drill('(P Q : Prop) (hp : P) (hq : Q)','P ∧ Q','constructor <;> assumption','constructor','拆分以后还剩几个目标？','拆成 P 和 Q 后，分别用已有条件。'),
  simplify: drill('(x y : ℕ) (h : x = y)','x + 0 = y','simp [h]','simp','去掉零后还差哪条等式？','把 h 加进简化规则，才能把 x 换成 y。'),
  induction: drill('(P : ℕ → Prop) (step : ∀ n, P n → P (n+1)) (k : ℕ) (ih : P k)','P (k+1)','exact step k ih','exact ih','归纳假设只覆盖 k。','用 step 把结论从 k 推到 k+1。'),
  algebra: drill('(x : ℝ)','(x+1)^2 = x^2+2*x+1','ring','rfl','两边还需要展开和合并同类项。','ring 能把两个多项式化成同一种形式。'),
  name: drill('(n : ℕ)','n + 0 = n','exact Nat.add_zero n','exact Nat.add_zer n','核对最后一个单词的拼写。','自然数加零的定理名是 Nat.add_zero。'),
  syntax: drill('(P Q : Prop) (p : P) (q : Q)','P ∧ Q','exact ⟨p, q⟩','exact [p, q]','方括号在这里表示列表。','尖括号按顺序组合两份证据。'),
  evaluate: drill('','"Lean" ++ "4" = "Lean4"','rfl','exact "Lean4"','目标要求证明等式，不能只交出计算结果。','两边计算结果相同，可以用 rfl。'),
  check: drill('(n : ℕ)','0 + n = n','exact Nat.zero_add n','exact Nat.zeroAdd n','回想 #check 时定理名的分词方式。','用 #check Nat.zero_add 可以查看它的类型。'),
  data: drill('','2 + 2 = 4','rfl','exact 4','4 是一个数。目标要什么？','计算后两边相同，rfl 就能证明。'),
  even: drill('(n : ℕ)','Even (n+n)','exact ⟨n, rfl⟩','exact n','除了给出一半，还要验证什么？','见证是 n，等式由 rfl 验证。'),
  monotone: drill('(x y : ℝ) (h : x ≤ y)','Real.exp x ≤ Real.exp y','exact Real.exp_le_exp.mpr h','exact h','h 比较的是指数里的两个数。','指数函数保序，把 x ≤ y 提升到指数值之间。'),
  order: drill('(x y : ℝ) (h : x < y)','x ≤ y','exact h.le','exact h','注意 < 和 ≤ 的区别。','严格小于可以推出小于等于。'),
  extrema: drill('(x y : ℕ)','min x y ≤ y','exact min_le_right _ _','exact min_le_left _ _','右侧 y 是 min 的第几个参数？','right 指第二个参数 y。'),
  distance: drill('(x y : ℝ)','0 ≤ dist x y','exact dist_nonneg','exact dist_self x','x 和 y 一定相同吗？','任意两点的距离都非负。'),
  absolute: drill('(x y : ℝ)','|x+y| ≤ |x| + |y|','exact abs_add_le x y','exact abs_sub_le x y','绝对值里面是和还是差？','abs_add_le 给出和的绝对值上界。'),
  divides: drill('(a b c : ℕ) (h : a ∣ b) (k : b ∣ c)','a ∣ c','exact dvd_trans h k','exact dvd_trans k h','让中间的 b 首尾相接。','先用 a ∣ b，再用 b ∣ c。'),
  implication: drill('(P : Prop)','P → P','intro h; exact h','assumption','现在还没有 P 的证据。','先引入箭头左侧的条件，再交出它。'),
  specialize: drill('(P : ℕ → Prop) (h : ∀ k, P k)','P 3','exact h 3','exact h','目标指定了哪个数？','把全称条件用在 3 上。'),
  witness: drill('(P : ℕ → Prop) (h : P 2)','∃ n, P n','exact ⟨2, h⟩','exact h','需要指出哪个数满足条件。','2 是见证，h 说明它满足 P。'),
  negate: drill('(P : Prop) (hn : ¬P) (hp : P)','False','exact hn hp','exact hp hn','哪一个条件可以接收 P？','¬P 表示从 P 得到矛盾。'),
  pair: drill('(P Q : Prop) (h : P ∧ Q)','Q','exact h.2','exact h.1','Q 在 ∧ 的哪边？','第二项正好是 Q 的证据。'),
  buildPair: drill('(P Q : Prop) (hp : P) (hq : Q)','Q ∧ P','exact ⟨hq, hp⟩','exact ⟨hp, hq⟩','按目标的顺序排证据。','先交 Q 的证据，再交 P 的。'),
  iff: drill('(P Q : Prop) (h : P ↔ Q) (hq : Q)','P','exact h.mpr hq','exact h.mp hq','已有右边，目标在左边。','mpr 沿等价关系从右往左推。'),
  buildIff: drill('(P Q : Prop) (f : P → Q) (g : Q → P)','P ↔ Q','exact ⟨f, g⟩','exact f','还缺反向的一半。','先证明从左到右，再证明从右到左。'),
  either: drill('(P Q : Prop) (hp : P)','P ∨ Q','left; exact hp','right; exact hp','hp 能证明哪边？','选左边后只需证明 P。'),
  convergence: drill('(a : ℝ)','∀ ε > (0 : ℝ), ∃ N : ℕ, ∀ n ≥ N, |a-a| < ε','intro ε h; use 0; simp [h]','use 0','先看最外层是 ∀ 还是 ∃。','先固定正误差，常数列从第 0 项就满足要求。'),
  subset: drill('(s t : Set ℕ)','s ∩ t ⊆ s','exact Set.inter_subset_left','exact Set.inter_subset_right','目标是交集的哪一边？','属于交集就一定属于左边的 s。'),
  sets: drill('(s t : Set ℕ)','s ∩ t = t ∩ s','ext x; simp [and_comm]','rfl','交换前后的写法不相同。','逐个元素比较，再交换两个成员条件。'),
  member: drill('(s t : Set ℕ) (x : ℕ) (ht : x ∈ t)','x ∈ s ∪ t','right; exact ht','left; exact ht','ht 证明的是属于 s 还是 t？','并集只需一边，t 在右边。'),
  intersection: drill('(s t : Set ℕ) (x : ℕ) (h : x ∈ s) (k : x ∈ t)','x ∈ s ∩ t','exact ⟨h, k⟩','exact h','交集要满足几个条件？','h 和 k 分别证明两边。'),
  difference: drill('(s t : Set ℕ) (x : ℕ) (h : x ∈ s) (k : x ∉ t)','x ∈ s \\ t','exact ⟨h, k⟩','exact k','除了排除 t，还缺哪边？','属于 s，同时不属于 t。'),
  complement: drill('(s : Set ℕ) (x : ℕ) (h : x ∉ s)','x ∈ sᶜ','exact h','exact x','x 是元素。哪个条件说明它不在 s 中？','不属于 s 就是属于补集。'),
  setOf: drill('(x : ℕ) (h : x < 5)','x ∈ {n : ℕ | n < 5}','exact h','exact x','检查竖线右边的条件。','代入 x 后，条件正是 x < 5。'),
  indexed: drill('(s : ℕ → Set ℕ) (x : ℕ) (h : x ∈ s 2)','x ∈ ⋃ i, s i','exact Set.mem_iUnion_of_mem 2 h','exact h','还需要指出下标。','给出下标 2 以及在这一项里的证据。'),
  everyIndex: drill('(s : ℕ → Set ℕ) (x : ℕ) (h : ∀ i, x ∈ s i)','x ∈ ⋂ i, s i','exact Set.mem_iInter.mpr h','exact h 2','只检查下标 2 足够吗？','属于大交集需要对所有下标成立。'),
  image: drill('(f : ℕ → ℕ) (s : Set ℕ) (x : ℕ) (h : x ∈ s)',"f x ∈ f '' s",'exact ⟨x, h, rfl⟩','exact h','还需要给出输入和输出等式。','输入 x 属于 s，输出正好是 f x。'),
  range: drill('(f : ℕ → ℕ) (x : ℕ)','f x ∈ Set.range f','exact ⟨x, rfl⟩','exact x','除了输入还要给出输出等式。','x 是原像，等式由 rfl 验证。'),
  preimage: drill('(f : ℕ → ℕ) (s : Set ℕ) (x : ℕ) (h : f x ∈ s)','x ∈ f ⁻¹\' s','exact h','exact x','把输入送进 f 后检查成员条件。','属于原像恰好要求 f x 属于 s。'),
  functions: drill('(f g : ℕ → ℕ) (h : ∀ x, f x = g x)','f = g','exact funext h','exact h','h 给出逐点相等，目标是函数相等。','funext 把逐点相等变成函数相等。'),
  injective: drill('(f : ℕ → ℕ) (h : Function.Injective f) (a b : ℕ) (k : f a = f b)','a = b','exact h k','exact k','从输出相等怎样推回输入相等？','单射性 h 可以接收等式 k。'),
  surjective: drill('(f : ℕ → ℕ) (h : Function.Surjective f)','∃ x, f x = 3','exact h 3','exact h','这次需要哪一个输出？','满射保证输出 3 也有原像。'),
  bijective: drill('(f : ℕ → ℕ) (i : Function.Injective f) (s : Function.Surjective f)','Function.Bijective f','exact ⟨i, s⟩','exact i','单射只保证输入唯一。','把单射和满射两份证明组合起来。'),
  inverse: drill('(f : ℕ → ℕ) (h : Function.Injective f) (x : ℕ)','Function.invFun f (f x) = x','exact Function.leftInverse_invFun h x','exact h','注意先作用 f，再作用逆函数。','单射性保证从输出取回原输入。'),
  piecewise: drill('(p : Prop) [Decidable p] (h : ¬p)','(if p then 1 else 2) = 2','rw [if_neg h]','rw [if_pos h]','条件 h 肯定还是否定了 p？','p 不成立，走 else 分支。'),
};
