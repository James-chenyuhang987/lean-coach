import Mathlib

-- 四题都故意留了一步错误。按住 ⌘（Windows / Linux 用 Ctrl）点击报错行末的 ✦。
-- 先预测下一步，再在尝试区验证。每题都可以切换「同桌对话」和「推理白板」。

-- 1. 从条件到结论。已知一条规则，使用它还缺什么？
example (P Q : Prop) (h : P → Q) (hp : P) : Q := by
  exact h

-- 2. 试试「还是没懂，换个生活例子」。看到地湿，能断定刚才下雨了吗？
example (P Q : Prop) (h : P → Q) (k : Q → P) : Q → P := by
  exact h

-- 3. 进入环。看白板里的两个乘积，a 出现在乘号哪一侧？
example {R : Type*} [Ring R] (a b c : R) : a * (b + c) = a * b + a * c := by
  rw [add_mul]

-- 4. 进入群。对照原式和规则，哪一项带着逆号？
example {G : Type*} [Group G] (a : G) : a * a⁻¹ = 1 := by
  rw [inv_mul_cancel]
