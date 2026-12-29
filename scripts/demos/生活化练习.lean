import Mathlib.Data.Nat.Basic

-- 这里故意留了四处错误，可以逐题练习。
-- 按住 ⌘（Windows / Linux 用 Ctrl）点击报错行末的 ✦→「换个生活例子」。

-- 1. 假设下过雨就会地湿。知道下过雨，怎样说明地面是湿的？
example (P Q : Prop) (h : P → Q) (hp : P) : Q := by
  exact h

-- 2. 这次要证明反方向。两条规则里，哪一条能帮上忙？
example (P Q : Prop) (h : P → Q) (k : Q → P) : Q → P := by
  exact h

-- 3. 三摞书还在原来的位置。能不能先数后两摞？
example (x y z : Nat) : (x + y) + z = (x + z) + y := by
  rw [← Nat.add_assoc]

-- 4. 两只盒子换了位置，书的总数也会变吗？
example (a : Nat) : a + 0 = a := by
  rw [Nat.zero_add]
