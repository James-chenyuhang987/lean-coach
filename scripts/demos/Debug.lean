import Mathlib.Data.Nat.Basic

-- 按住 ⌘（Windows / Linux 用 Ctrl）点击报错行末的 ✦，检查建议后选择「应用修改」。
example (a : Nat) : a + 0 = a := by
  rw [Nat.zero_add] -- 演示起点

example (P Q : Prop) (h : P → Q) (hp : P) : Q := by
  exact h -- 演示起点

example (a b c : Nat) (h : a = b) (hc : a = c) : b = c := by
  rw [h] -- 演示起点

example (n : Nat) : n + 0 = n := by
  rw [Nat.zero_add] -- 演示起点
