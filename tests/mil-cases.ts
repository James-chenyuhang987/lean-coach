// Original exercises, one marked error per declaration. Use the same Mathlib
// environment on CI and in a local copy of Mathematics in Lean.
export const prelude = `import Mathlib
open Function Set
namespace CoachExercises
def ConvergesTo (s : ℕ → ℝ) (a : ℝ) := ∀ ε > 0, ∃ N : ℕ, ∀ n ≥ N, |s n - a| < ε
def FnEven (f : ℝ → ℝ) := ∀ x, f (-x) = f x
def sbSet (s : ℕ → Set ℕ) := ⋃ i, s i
open Classical
noncomputable def sbFun (f g : ℕ → ℕ) (A : Set ℕ) (x : ℕ) := if x ∈ A then f x else invFun g x
`;
export const exercises: [section: string, label: string, source: string][] = [
  ['1.1','求值','#eval "Lean" ++ §3'],
  ['1.2','检查名称','#check §missingCourseLemma'],
  ['1.2','自然数与命题','example : 2 + 2 = 4 := by §exact 4'],
  ['1.2','偶数见证','example (m k : ℕ) : Even (m*k + m*k) := by §intro x'],
  ['2.1','改写','example (a : ℕ) : a + 0 = a := by §rw [Nat.zero_add]'],
  ['2.1','多项式','example (x : ℝ) : (x+1)^2 = x^2 + 2*x + 1 := by §rfl'],
  ['2.2','抽象环','example {R : Type} [Ring R] (x y : R) : x * (y + 1) = x*y + x := by §rfl'],
  ['2.2','群逆元','example {G : Type} [Group G] (x y : G) : (x*y)⁻¹ = y⁻¹*x⁻¹ := by §rfl'],
  ['2.3','线性推理','example (a b : ℝ) (h : a + 2 ≤ b) : a < b := by §exact h'],
  ['2.3','平方非负','example (a : ℝ) : 0 ≤ a^2 := by §rfl'],
  ['2.4','最小值','example (a b : ℝ) : min a b ≤ b := by §apply min_le_left'],
  ['2.4','整除传递','example (i j k : ℕ) (h : i ∣ j) (h\' : j ∣ k) : i ∣ k := by §exact h'],
  ['2.4','绝对值','example (x y : ℝ) : |x+y| ≤ |x| + |y| := by §rfl'],
  ['2.3','calc 内部','example (a b : ℝ) (h : a ≤ b) : a < b + 1 := by calc a < b + 1 := by §exact h'],
  ['2.3','have 内部','example (a b : ℝ) (h : a ≤ b) : a < b + 1 := by\n  have k : a < b + 1 := by §exact h\n  exact k'],
  ['2.5','格','example {α : Type} [Lattice α] (x y : α) : x ⊓ y ≤ y := by §apply inf_le_left'],
  ['2.5','有序环','example (a b c : ℝ) (h : a ≤ b) (hc : 0 ≤ c) : a*c ≤ b*c := by §exact h'],
  ['2.5','距离','example {X : Type} [MetricSpace X] (x y : X) : 0 ≤ dist x y := by §rfl'],
  ['2.3','指数保序','example (a b : ℝ) (h : a ≤ b) : Real.exp a ≤ Real.exp b := by §exact h'],
  ['2.3','对数保序','example (a b : ℝ) (ha : 0 < a) (h : a ≤ b) : Real.log a ≤ Real.log b := by §exact h'],
  ['3.1','蕴含','example (P : Prop) : P → P := by §intro hp'],
  ['3.1','全称','example (P : ℕ → Prop) (h : ∀ k, P k) (n : ℕ) : P n := by §exact h'],
  ['3.1','函数性质','example : FnEven (fun x => x^2) := by §constructor'],
  ['3.2','存在见证','example (P : ℕ → Prop) (n : ℕ) (hn : P n) : ∃ x, P x := by §exact hn'],
  ['3.2','拆存在','example (P : ℕ → Prop) (h : ∃ x, P x) : ∃ n, P n ∨ False := by §rcases h with a | b'],
  ['3.2','提取见证','example (P : ℕ → Prop) (h : ∃ n, P n) : ∃ n, P n ∧ True := by §exact h'],
  ['3.3','否定','example (P : Prop) (h : ¬ P) (hp : P) : False := by §exact hp'],
  ['3.3','引入反例','example (P Q : Prop) (f : P → Q) (nq : ¬Q) : ¬P := by §constructor'],
  ['3.4','合取','example (P Q : Prop) (h : P ∧ Q) : Q := by §exact h.1'],
  ['3.4','等价方向','example (P Q : Prop) (h : P ↔ Q) (hp : P) : Q := by §exact h.mpr hp'],
  ['3.4','双向证明','example (P Q : Prop) (h : P → Q) (g : Q → P) : P ↔ Q := by §exact h'],
  ['3.3','否定量词','example (P : ℕ → Prop) (h : ¬ ∀ n, P n) : ∃ n, ¬ P n := by §exact h'],
  ['3.5','析取','example (P Q : Prop) (hq : Q) : P ∨ Q := by §exact hq'],
  ['3.5','分类讨论','example (P Q : Prop) (h : P ∨ Q) : Q ∨ P := by §exact h'],
  ['3.6','引入误差','example (a : ℝ) : ConvergesTo (fun _ => a) a := by §constructor'],
  ['3.6','公共下标','example (m n : ℕ) : ∃ N, m ≤ N ∧ n ≤ N := by §exact m'],
  ['3.6','控制误差','example (ε : ℝ) (h : ε > 0) : 0 < ε/2 := by §exact h'],
  ['4.1','子集','example (s t : Set ℕ) : s ∩ t ⊆ t := by §exact t'],
  ['4.1','集合相等','example (s t : Set ℕ) : s ∩ t = t ∩ s := by §rfl'],
  ['4.1','并集','example (s t : Set ℕ) (x : ℕ) (h : x ∈ t) : x ∈ s ∪ t := by §exact h'],
  ['4.1','指标并','example (s : ℕ → Set ℕ) (n x : ℕ) (h : x ∈ s n) : x ∈ ⋃ i, s i := by §exact h'],
  ['4.2','函数相等','example (f g : ℕ → ℕ) (h : ∀ n, f n = g n) : f = g := by §exact h'],
  ['4.2','单射','example (f : ℕ → ℕ) (h : Injective f) : Injective (f ∘ f) := by §constructor'],
  ['4.2','满射','example (f : ℕ → ℕ) (h : Surjective f) : Surjective (f ∘ f) := by §constructor'],
  ['4.2','像集','example (f : ℕ → ℕ) (s : Set ℕ) (x : ℕ) (hx : x ∈ s) : f x ∈ f \'\' s := by §exact hx'],
  ['4.1','交集','example (s t : Set ℕ) (x : ℕ) (hs : x ∈ s) (ht : x ∈ t) : x ∈ s ∩ t := by §exact hs'],
  ['4.1','差集','example (s t : Set ℕ) (x : ℕ) (hs : x ∈ s) (ht : x ∉ t) : x ∈ s \\ t := by §exact hs'],
  ['4.2','双射','example (f : ℕ → ℕ) (hi : Injective f) (hs : Surjective f) : Bijective f := by §exact hi'],
  ['4.2','原像','example (f : ℕ → ℕ) (s : Set ℕ) (x : ℕ) (h : f x ∈ s) : x ∈ f ⁻¹\' s := by §exact x'],
  ['4.3','分段函数','example (f g : ℕ → ℕ) (A : Set ℕ) (x : ℕ) (h : x ∈ A) : sbFun f g A x = f x := by §rfl'],
  ['4.3','右逆','example (g : ℕ → ℕ) (x : ℕ) (h : ∃ y, g y = x) : g (invFun g x) = x := by §exact h'],
  ['4.1','指标交','example (s : ℕ → Set ℕ) (x : ℕ) (h : ∀ i, x ∈ s i) : x ∈ ⋂ i, s i := by §exact x'],
  ['4.2','值域','example (f : ℕ → ℕ) (x : ℕ) : f x ∈ range f := by §exact x'],
  ['4.3','递归集合的并','example (s : ℕ → Set ℕ) (x : ℕ) (hx : x ∈ s 0) : x ∈ sbSet s := by §exact hx'],
  ['4.3','反分支','example (f g : ℕ → ℕ) (A : Set ℕ) (x : ℕ) (h : x ∉ A) : sbFun f g A x = invFun g x := by §rfl'],
  ['4.3','左逆','example (g : ℕ → ℕ) (hg : Injective g) (x : ℕ) : invFun g (g x) = x := by §rfl'],
];
